// Firebase v2 後台：只顯示 members 同清走對話；
// 帳號新增／刪除／重設密碼喺 Firebase Console 做，呢頁唔接觸密碼。
import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  collection,
  doc,
  getDoc,
  getDocFromCache,
  getDocFromServer,
  getDocs,
  getDocsFromCache,
  getDocsFromServer,
  onSnapshot,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytes,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-storage.js';
import { auth, db, storage, firebaseConfigReady, restGetDoc, restListCollection, APP_VERSION } from './firebase-service.js?v=2.4.6';
const versionEl = document.getElementById('versionText');
if (versionEl) versionEl.textContent = 'v' + APP_VERSION;

let me = null;

function friendlyError(err) {
  if (err && err.code === 'permission-denied') {
    return '冇權限：請檢查自己係咪 admin，同 Security Rules 有冇 publish。';
  }
  if (err && err.code === 'storage/unauthorized') {
    return '有圖片刪唔到：請檢查 Storage Rules 入面管理員 UID 有冇填啱。';
  }
  const code = err && err.code ? '（' + err.code + '）' : '';
  return ((err && err.message) || '出錯') + code;
}

function formatLastSeen(value) {
  if (!value) return '未上線';
  const ms = typeof value.toMillis === 'function' ? value.toMillis() : new Date(value).getTime();
  if (!ms || Number.isNaN(ms)) return '未上線';
  if (Date.now() - ms < 75000) return '在線';
  return new Date(ms).toLocaleString('zh-HK');
}

async function loadUsers() {
  const tbody = document.getElementById('userRows');
  tbody.innerHTML = '';
  let users;
  try {
    users = (await restListCollection('members')).map((d) => ({ uid: d.id, ...d.data }));
    if (!users.length) throw Object.assign(new Error('REST 用戶一覽係空'), { code: 'rest/empty' });
  } catch (restErr) {
    const snap = await readCollectionLayered(collection(db, 'members'));
    users = [];
    snap.forEach((memberDoc) => users.push({ uid: memberDoc.id, ...memberDoc.data() }));
  }
  users.sort((a, b) => String(a.username || '').localeCompare(String(b.username || ''), 'zh-HK'));

  users.forEach((user) => {
    const tr = document.createElement('tr');

    const nameCell = document.createElement('td');
    const name = document.createElement('div');
    name.textContent = `${user.username || '用戶'}${me && user.uid === me.uid ? '（你）' : ''}`;
    const uid = document.createElement('div');
    uid.className = 'uid';
    uid.textContent = user.uid;
    nameCell.appendChild(name);
    nameCell.appendChild(uid);

    const roleCell = document.createElement('td');
    roleCell.textContent = user.role === 'admin' ? '管理員' : '普通用戶';

    const seenCell = document.createElement('td');
    seenCell.textContent = formatLastSeen(user.lastSeenAt);

    tr.appendChild(nameCell);
    tr.appendChild(roleCell);
    tr.appendChild(seenCell);
    tbody.appendChild(tr);
  });
}

async function clearAllMessages() {
  let cleared = 0;
  let failedImages = 0;

  while (true) {
    const snap = await getDocs(query(
      collection(db, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(400),
    ));
    if (snap.empty) break;

    const docs = [];
    snap.forEach((messageDoc) => docs.push(messageDoc));

    // 先刪 Storage 圖片，再 batch 刪 Firestore 訊息。
    for (const messageDoc of docs) {
      const storagePath = messageDoc.data().storagePath;
      if (storagePath) {
        try {
          await deleteObject(ref(storage, storagePath));
        } catch (err) {
          if (!err || err.code !== 'storage/object-not-found') failedImages += 1;
        }
      }
    }

    const batch = writeBatch(db);
    docs.forEach((messageDoc) => batch.delete(messageDoc.ref));
    await batch.commit();
    cleared += docs.length;
  }

  return { cleared, failedImages };
}

document.getElementById('clearBtn').addEventListener('click', async () => {
  if (!confirm('確定要清走所有對話同聊天圖片？呢個動作唔可以還原。')) return;
  const btn = document.getElementById('clearBtn');
  btn.disabled = true;
  btn.textContent = '清緊…';
  document.getElementById('clearError').textContent = '';
  document.getElementById('clearOk').textContent = '';
  try {
    const result = await clearAllMessages();
    document.getElementById('clearOk').textContent = result.failedImages
      ? `清走咗 ${result.cleared} 則訊息；有 ${result.failedImages} 張圖片未能刪除，請去 Storage 檢查。`
      : `清走咗 ${result.cleared} 則訊息。`;
  } catch (err) {
    document.getElementById('clearError').textContent = friendlyError(err);
  } finally {
    btn.disabled = false;
    btn.textContent = '清走所有對話';
  }
});

function hideLoading() {
  document.getElementById('loading').style.display = 'none';
}
function deny(message) {
  hideLoading();
  document.getElementById('admin').style.display = 'none';
  document.getElementById('denied').style.display = 'block';
  document.getElementById('deniedText').textContent = message;
}
// 任何未捕捉錯誤都顯示出嚟，唔好空白。
window.addEventListener('error', (e) => {
  if (document.getElementById('loading').style.display !== 'none') {
    deny('載入出錯：' + (e.message || '未知錯誤'));
  }
});
window.addEventListener('unhandledrejection', (e) => {
  if (document.getElementById('loading').style.display !== 'none') {
    deny('載入出錯：' + friendlyError(e.reason));
  }
});
function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(
      () => reject(new Error(label + '逾時，請檢查網絡後重新載入。')), ms)),
  ]);
}

function timeoutError(label, ms) {
  const err = new Error(label + '逾時（' + Math.round(ms / 1000) + ' 秒）');
  err.code = 'cchat/timeout';
  return err;
}
function raceTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(timeoutError(label, ms)), ms)),
  ]);
}
// 後台讀取分層：先 cache（主頁已載入 members，cache 即有，唔使等 server channel；
// 導航後舊頁可能喺 bfcache 揸住 persistent cache multi-tab lock，getDoc 等 server
// 確認會 hang），cache 冇先去 server（retry 一次），最後 onSnapshot 後備。
// 全部失敗先報錯，並帶齊各層 error code 方便診斷。
async function readDocLayered(ref, label) {
  const codes = [];
  try {
    const cached = await raceTimeout(getDocFromCache(ref), 3000, label + '（cache）');
    if (cached.exists()) return cached;
    codes.push('cache:empty');
  } catch (err) { codes.push('cache:' + (err.code || err.message)); }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await raceTimeout(getDocFromServer(ref), 15000, label + '（server）');
    } catch (err) {
      codes.push('server' + (attempt + 1) + ':' + (err.code || err.message));
      if (err && err.code === 'permission-denied') break;
    }
  }
  try {
    return await raceTimeout(new Promise((resolve, reject) => {
      const unsub = onSnapshot(ref, (snap) => { unsub(); resolve(snap); },
        (err) => { unsub(); reject(err); });
    }), 10000, label + '（snapshot）');
  } catch (err) { codes.push('snapshot:' + (err.code || err.message)); }
  const err = new Error(label + '失敗，請重新載入。');
  err.code = codes.join(' / ');
  throw err;
}
async function readCollectionLayered(colRef) {
  const codes = [];
  try {
    const cached = await raceTimeout(getDocsFromCache(colRef), 3000, '讀取用戶一覽（cache）');
    if (!cached.empty) return cached;
    codes.push('cache:empty');
  } catch (err) { codes.push('cache:' + (err.code || err.message)); }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await raceTimeout(getDocsFromServer(colRef), 15000, '讀取用戶一覽（server）');
    } catch (err) {
      codes.push('server' + (attempt + 1) + ':' + (err.code || err.message));
      if (err && err.code === 'permission-denied') break;
    }
  }
  const err = new Error('讀取用戶一覽失敗，請重新載入。');
  err.code = codes.join(' / ');
  throw err;
}

if (!firebaseConfigReady) {
  deny('未完成 Firebase 設定：firebase-config.js 入面仲係範例值。');
} else {
  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      deny('請先返去聊天室登入管理員帳號。');
      return;
    }
    try {
      let profile;
      try {
        const rest = await restGetDoc('members/' + user.uid);
        if (!rest.exists) {
          deny(`Firestore members 未有你嘅 profile。你的 UID：${user.uid}`);
          return;
        }
        profile = rest.data;
      } catch (restErr) {
        const profileSnap = await readDocLayered(doc(db, 'members', user.uid), '讀取用戶資料')
          .catch((sdkErr) => {
            const e = new Error('讀取用戶資料失敗（REST：' + (restErr.code || restErr.message)
              + '；SDK：' + (sdkErr.code || sdkErr.message) + '），請重新載入。');
            e.code = 'rest+sdk-failed';
            throw e;
          });
        if (!profileSnap.exists()) {
          deny(`Firestore members 未有你嘅 profile。你的 UID：${user.uid}`);
          return;
        }
        profile = profileSnap.data();
      }
      me = { uid: user.uid, username: profile.username, role: profile.role };
      if (me.role !== 'admin') {
        deny('需要管理員權限先入到呢頁。');
        return;
      }
      hideLoading();
      document.getElementById('denied').style.display = 'none';
      document.getElementById('admin').style.display = 'block';
      await loadUsers();
      await loadAppIcon();
    } catch (err) {
      deny(friendlyError(err));
    }
  }, (err) => {
    deny('登入狀態讀取失敗：' + friendlyError(err));
  });
}

let currentIconPath = null;
async function loadAppIcon() {
  try {
    const snap = await getDoc(doc(db, 'settings', 'appIcon'));
    if (snap.exists() && snap.data().iconUrl) {
      const img = document.getElementById('appIconPreview');
      img.src = snap.data().iconUrl;
      img.style.display = 'block';
      currentIconPath = snap.data().iconPath || null;
    }
  } catch { /* 未設定圖示就用預設 */ }
}
document.getElementById('appIconBtn').addEventListener('click', async () => {
  const file = document.getElementById('appIconInput').files[0];
  const errEl = document.getElementById('appIconError');
  const okEl = document.getElementById('appIconOk');
  errEl.textContent = ''; okEl.textContent = '';
  if (!file) { errEl.textContent = '請先揀一張圖片'; return; }
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[file.type];
  if (!ext) { errEl.textContent = '只接受 PNG／JPG／WebP'; return; }
  if (file.size > 2 * 1024 * 1024) { errEl.textContent = '圖片最多 2MB'; return; }
  const btn = document.getElementById('appIconBtn');
  btn.disabled = true;
  try {
    const path = 'app-icon/icon-' + Date.now() + '.' + ext;
    const storageRef = ref(storage, path);
    await uploadBytes(storageRef, file, { contentType: file.type });
    const iconUrl = await getDownloadURL(storageRef);
    await setDoc(doc(db, 'settings', 'appIcon'), {
      iconUrl, iconPath: path, updatedAt: serverTimestamp(), updatedBy: me.uid,
    });
    if (currentIconPath && currentIconPath !== path) {
      deleteObject(ref(storage, currentIconPath)).catch(() => {});
    }
    currentIconPath = path;
    const img = document.getElementById('appIconPreview');
    img.src = iconUrl; img.style.display = 'block';
    okEl.textContent = '✓ 圖示已更新。主畫面圖示要刪除再重新加入先會換新圖。';
  } catch (err) {
    errEl.textContent = friendlyError(err);
  } finally { btn.disabled = false; }
});
