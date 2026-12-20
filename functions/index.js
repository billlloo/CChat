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
    const payload = JSON.stringify({
      title: (msg.senderName || 'CChat') + roomLabel,
      body,
      messageId: event.params.messageId,
      url: './?room=' + encodeURIComponent(msg.roomId || 'main'),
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
