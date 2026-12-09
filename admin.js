// Firebase v2 後台：只顯示 members 同清走對話；
// 帳號新增／刪除／重設密碼喺 Firebase Console 做，呢頁唔接觸密碼。
import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  writeBatch,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import {
  deleteObject,
  ref,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-storage.js';
import { auth, db, storage, firebaseConfigReady } from './firebase-service.js';

let me = null;

function friendlyError(err) {
  if (err && err.code === 'permission-denied') {
    return '冇權限：請檢查自己係咪 admin，同 Security Rules 有冇 publish。';
  }
  if (err && err.code === 'storage/unauthorized') {
    return '有圖片刪唔到：請檢查 Storage Rules 入面管理員 UID 有冇填啱。';
  }
  return (err && err.message) || '出錯';
}

function formatLastSeen(value) {
  if (!value) return '未上線';
  const ms = typeof value.toMillis === 'function' ? value.toMillis() : new Date(value).getTime();
  if (!ms || Number.isNaN(ms)) return '未上線';
  if (Date.now() - ms < 75000) return '在線';
  return new Date(ms).toLocaleString('zh-HK');
}

async function loadUsers() {
  const snap = await getDocs(collection(db, 'members'));
  const tbody = document.getElementById('userRows');
  tbody.innerHTML = '';

  const users = [];
  snap.forEach((memberDoc) => users.push({ uid: memberDoc.id, ...memberDoc.data() }));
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

function deny(message) {
  document.getElementById('admin').style.display = 'none';
  document.getElementById('denied').style.display = 'block';
  document.getElementById('deniedText').textContent = message;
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
      const profileSnap = await getDoc(doc(db, 'members', user.uid));
      if (!profileSnap.exists()) {
        deny(`Firestore members 未有你嘅 profile。你的 UID：${user.uid}`);
        return;
      }
      const profile = profileSnap.data();
      me = { uid: user.uid, username: profile.username, role: profile.role };
      if (me.role !== 'admin') {
        deny('需要管理員權限先入到呢頁。');
        return;
      }
      document.getElementById('denied').style.display = 'none';
      document.getElementById('admin').style.display = 'block';
      await loadUsers();
    } catch (err) {
      deny(friendlyError(err));
    }
  });
}
