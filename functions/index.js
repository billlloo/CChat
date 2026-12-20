// CChat 新訊息 Web Push：Firestore messages onCreate 觸發，
// 推去對方所有已登記裝置。自己 send 唔通知自己；system 訊息唔通知；
// 對方開住 CChat（lastSeenAt 60 秒內）就唔推，避免重複。
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const webpush = require('web-push');

initializeApp();
const db = getFirestore();

webpush.setVapidDetails(
  process.env.VAPID_SUBJECT || 'mailto:chaosss@muse.ai',
  process.env.VAPID_PUBLIC_KEY,
  process.env.VAPID_PRIVATE_KEY,
);

exports.notifyOnMessage = onDocumentCreated(
  { document: 'messages/{messageId}', region: 'asia-east2' },
  async (event) => {
    const msg = event.data && event.data.data();
    if (!msg || msg.type === 'system' || !msg.senderUid) return;
    // 只有主對話推播；主題房（side chat）新訊息唔推，靠抽屜未讀 badge。
    if (msg.roomId && msg.roomId !== 'main') return;

    const membersSnap = await db.collection('members').get();
    const recipients = membersSnap.docs.filter((d) => d.id !== msg.senderUid);
    const now = Date.now();
    const activeUids = new Set();
    recipients.forEach((d) => {
      const lastSeen = d.data().lastSeenAt;
      const ms = lastSeen && typeof lastSeen.toMillis === 'function' ? lastSeen.toMillis() : 0;
      if (now - ms > 60000) activeUids.add(d.id);
    });
    if (!activeUids.size) return;

    const subsSnap = await db.collection('pushSubscriptions').get();
    const subs = subsSnap.docs.filter((d) => activeUids.has(d.data().uid));
    if (!subs.length) return;

    let roomLabel = '';
    if (msg.roomId && msg.roomId !== 'main') {
      const roomSnap = await db.doc('rooms/' + msg.roomId).get();
      if (roomSnap.exists) roomLabel = '（' + (roomSnap.data().name || '主題房') + '）';
    }
    const body = msg.type === 'image' ? '📷 圖片'
      : msg.type === 'voice' ? '🎤 語音訊息'
        : String(msg.text || '').slice(0, 120);
    let iconUrl = '';
    try {
      const iconSnap = await db.doc('settings/appIcon').get();
      if (iconSnap.exists && iconSnap.data().iconUrl) iconUrl = iconSnap.data().iconUrl;
    } catch { /* 冇自訂圖示就用預設 */ }
    const payload = JSON.stringify({
      title: (msg.senderName || 'CChat') + roomLabel,
      body,
      messageId: event.params.messageId,
      url: './?room=' + encodeURIComponent(msg.roomId || 'main'),
      icon: iconUrl,
    });

    await Promise.all(subs.map(async (subDoc) => {
      const sub = subDoc.data();
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: sub.keys },
          payload,
          { TTL: 86400 },
        );
      } catch (err) {
        if (err && (err.statusCode === 404 || err.statusCode === 410)) {
          await subDoc.ref.delete().catch(() => {});
        } else {
          console.error('push failed', err && err.statusCode, err && err.message);
        }
      }
    }));
  },
);

// ---------- Hyperlink 預覽 ----------
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { extractFirstUrl, fetchPreview } = require('./link-preview');

async function processLinkPreview(messageId) {
  const ref = db.doc('messages/' + messageId);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const msg = snap.data();
  if (msg.type !== 'text') return null;
  const existing = msg.linkPreview;
  if (existing && (existing.status === 'ok' || existing.status === 'failed')) return existing;
  if (existing && existing.status === 'pending'
    && Date.now() - (existing.attemptedAt || 0) < 60000) return existing;
  const url = extractFirstUrl(msg.text);
  if (!url) return null;
  await ref.update({ linkPreview: { status: 'pending', url, attemptedAt: Date.now() } });
  try {
    const preview = await fetchPreview(url);
    await ref.update({ linkPreview: { ...preview, attemptedAt: Date.now() } });
    return preview;
  } catch (err) {
    const failed = { status: 'failed', url, attemptedAt: Date.now() };
    await ref.update({ linkPreview: failed }).catch(() => {});
    return failed;
  }
}

exports.linkPreviewOnMessage = onDocumentCreated(
  { document: 'messages/{messageId}', region: 'asia-east2' },
  async (event) => { await processLinkPreview(event.params.messageId); },
);

// 舊訊息補攞：client 載入時發現冇預覽就逐則叫呢個（client 有節流）。
exports.requestLinkPreview = onCall(
  { region: 'asia-east2', enforceAppCheck: true },
  async (request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', '要登入');
    const member = await db.doc('members/' + request.auth.uid).get();
    if (!member.exists) throw new HttpsError('permission-denied', '唔係成員');
    const messageId = request.data && request.data.messageId;
    if (typeof messageId !== 'string' || !messageId || messageId.length > 128) {
      throw new HttpsError('invalid-argument', 'messageId 唔啱');
    }
    const preview = await processLinkPreview(messageId);
    return { status: preview ? preview.status : 'none' };
  },
);
