// Firebase v2 瀏覽器端：Authentication 登入 + Firestore 即時訊息／已讀／在線心跳
// + Cloud Storage 傳相／頭像 + emoji + 引用／編輯／刪除／搜尋
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytes,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-storage.js';
import { httpsCallable } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-functions.js';
import { auth, db, storage, functions, firebaseConfigReady, restGetDoc } from './firebase-service.js?v=2.4.6';

let me = null; // { uid, username, role, avatarUrl, avatarPath, backgroundUrl, backgroundPath, lastSeenAt }
let roomName = '私人 Chatroom';
let usersById = new Map();
let replyTo = null;
let unsubscribers = [];
let heartbeatTimer = null;
let presenceTimer = null;
let markingRead = false;
let oldestDocSnap = null;
let hasMoreOlder = false;
let loadingOlder = false;
let initialMessagesLoaded = false;
const renderedRows = new Map(); // id -> { el, signature }
// 房間狀態：currentView = {kind:'main'} | {kind:'room',id} | {kind:'folder',id}
let currentView = { kind: 'main' };
let topicRooms = new Map(); // id -> {id,name}
// 資料夾：每個有名稱 + domains 陣列，含任一 domain link 嘅訊息自動入該資料夾。
const DEFAULT_FOLDERS = [
  { id: 'instagram', name: 'Instagram', domains: ['instagram.com'] },
  { id: 'threads', name: 'Threads', domains: ['threads.com', 'threads.net'] },
];
let folderList = DEFAULT_FOLDERS.map((f) => ({ ...f, domains: [...f.domains] }));
let foldersMigrated = false;
let pinnedIds = [];
// 共用對話背景（settings/background）：任何一方更改，另一方即時同步。
let sharedBackground = null; // { backgroundUrl, backgroundPath }，null = 未載入
let sharedBackgroundLoaded = false;
let sharedBackgroundExists = false;
let sharedBackgroundChecked = false; // server 已確認共用文件存唔存在
let membersLoadedFromServer = false;
let backgroundMigrated = false;
let pinnedMessages = new Map();
let pinIndex = 0;
const VAPID_PUBLIC_KEY = 'BI44iZDs4vm-guu8hX38Ktp6Z08low5AaAOF9MWt2C0IZ0H321hznePxKnChmojp4lhZihBX5WIoTXiTS-xSagY';
const renderedDays = new Map(); // dayKey -> el
const readQueue = new Set();

const messages = new Map();
const authWrap = document.getElementById('authWrap');
const configBox = document.getElementById('configBox');
const loginBox = document.getElementById('loginBox');
const chatWrap = document.getElementById('chatWrap');
const list = document.getElementById('messages');
const form = document.getElementById('input');
const emojiPanel = document.getElementById('emojiPanel');
const loginBtn = document.getElementById('loginBtn');
const splash = document.getElementById('splash');
let splashDone = false;
function hideSplash() {
  splashDone = true;
  if (splash) splash.style.display = 'none';
}
// splash logo：優先用上次記低嘅 appIcon（後台上傳嗰張），未有就 icon.svg
try {
  const cachedIcon = localStorage.getItem('cchatAppIconUrl');
  if (cachedIcon) document.getElementById('splashLogo').src = cachedIcon;
} catch { /* localStorage 唔可用就用預設 logo */ }

const IMAGE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

// ---------- iOS 鍵盤：Visual Viewport ----------
// 沿用舊版驗證過嘅做法：.wrap 固定喺畫面，再用冇鍵盤嗰陣嘅高度做基準，
// 判斷鍵盤係咪彈出；唔用 vv.height 同 window.innerHeight 直接比較。
let fullHeight = window.innerHeight;
function syncViewportHeight() {
  const vv = window.visualViewport;
  if (!vv) return;
  fullHeight = Math.max(fullHeight, window.innerHeight);
  const wraps = document.querySelectorAll('.wrap');
  if (vv.height < fullHeight - 50) {
    wraps.forEach((w) => { w.style.height = vv.height + 'px'; });
  } else {
    wraps.forEach((w) => { w.style.height = ''; });
  }
  if (window.scrollY !== 0) window.scrollTo(0, 0);
}
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', syncViewportHeight);
  window.visualViewport.addEventListener('scroll', syncViewportHeight);
}
window.addEventListener('resize', syncViewportHeight);
window.addEventListener('orientationchange', syncViewportHeight);
syncViewportHeight();

form.addEventListener('focus', () => {
  setTimeout(() => { list.scrollTop = list.scrollHeight; }, 300);
});

const EMOJIS = ['😀','😁','😂','🤣','😊','😍','😘','😎','🤔','🙂','😉','😅','😭','😡','😴','🤯','🥰','😜','😇','🤗','👍','👎','🙏','👏','🙌','💪','👀','✌️','🤞','🫶','❤️','💔','💯','🔥','✨','🎉','🎂','🍕','🍔','☕','🍺','⚽','🏀','🎮','🎵','🎬','📚','💻','📱','🚗','✈️','🏠','🌙','☀️','🌧️','❄️','🌸','🐶','🐱','🦄','👻','💩','🤖','👑','💎','🎁','💡','📌','✅','❌','❓','❗','💬','😺','😹','😻','🙈','🙉','🙊','💋','👋','🖐️','👌','🤝','💰','🛒','🎓','🏆','🥇','⚠️','🔔','📅','📍','🧸','🍎','🍓','🍦','🍩','🥤'];

function timestampToMs(value) {
  if (!value) return Date.now();
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (value instanceof Date) return value.getTime();
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? Date.now() : ms;
}

function friendlyError(err) {
  const code = err && err.code ? err.code : '';
  const map = {
    'auth/invalid-credential': 'Email 或密碼唔啱',
    'auth/invalid-email': 'Email 格式唔啱',
    'auth/user-disabled': '呢個帳號已經停用',
    'auth/too-many-requests': '嘗試太多次，請遲啲再試',
    'auth/network-request-failed': '網絡連唔到 Firebase，請檢查連線',
    'permission-denied': '冇權限：請檢查 Firestore／Storage Security Rules 同 members profile',
    'storage/unauthorized': '冇權限上傳：請檢查 Storage Rules 入面兩個 UID 有冇填啱',
    'storage/quota-exceeded': 'Storage 額度已滿',
    'unavailable': '暫時連唔到 Firebase，請遲啲再試',
  };
  return map[code] || (err && err.message) || '出錯';
}

function showAuth() {
  hideSplash();
  authWrap.style.display = 'flex';
  chatWrap.style.display = 'none';
  configBox.style.display = firebaseConfigReady ? 'none' : 'block';
  loginBox.style.display = firebaseConfigReady ? 'block' : 'none';
}

function stopChatListeners() {
  unsubscribers.forEach((unsubscribe) => {
    try { unsubscribe(); } catch { /* 已停止 */ }
  });
  unsubscribers = [];
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  if (presenceTimer) clearInterval(presenceTimer);
  heartbeatTimer = null;
  presenceTimer = null;
}

function setRoomName(nextRoomName) {
  if (!nextRoomName || typeof nextRoomName !== 'string') return;
  roomName = nextRoomName;
  updateHeaderTitle();
  document.title = roomName;
  const authTitle = document.getElementById('authTitle');
  if (authTitle) authTitle.textContent = roomName;
}

function watchRoomName() {
  if (!firebaseConfigReady) return;
  onSnapshot(
    doc(db, 'settings', 'room'),
    (snap) => {
      if (snap.exists()) setRoomName(snap.data().roomName);
    },
    () => { /* 未建立 settings/room 或未 publish rules 時保留預設名 */ },
  );
}

async function heartbeat() {
  if (!me || document.visibilityState !== 'visible') return;
  try {
    await updateDoc(doc(db, 'members', me.uid), { lastSeenAt: serverTimestamp() });
  } catch {
    // 心跳失敗唔好打擾用戶；下一個週期會再試。
  }
}

function enterChat() {
  stopChatListeners();
  messages.clear();
  renderedRows.clear();
  renderedDays.clear();
  readQueue.clear();
  list.innerHTML = '';
  oldestDocSnap = null;
  hasMoreOlder = false;
  loadingOlder = false;
  initialMessagesLoaded = false;
  topicRooms = new Map();
  pinnedIds = [];
  sharedBackground = null;
  sharedBackgroundLoaded = false;
  sharedBackgroundExists = false;
  sharedBackgroundChecked = false;
  membersLoadedFromServer = false;
  backgroundMigrated = false;
  pinnedMessages = new Map();
  pinIndex = 0;
  const roomParam = new URLSearchParams(location.search).get('room');
  currentView = roomParam && roomParam !== 'main' ? { kind: 'room', id: roomParam } : { kind: 'main' };
  hideSplash();
  authWrap.style.display = 'none';
  chatWrap.style.display = 'flex';
  document.getElementById('adminLink').style.display = me.role === 'admin' ? 'block' : 'none';
  renderPartnerAvatar();
  applyBackground();
  renderPresence();

  const membersQuery = query(collection(db, 'members'));
  unsubscribers.push(onSnapshot(membersQuery, (snap) => {
    const nextUsers = new Map();
    snap.forEach((memberDoc) => {
      const data = memberDoc.data();
      nextUsers.set(memberDoc.id, {
        uid: memberDoc.id,
        username: data.username || '用戶',
        role: data.role || 'user',
        avatarUrl: data.avatarUrl || null,
        avatarPath: data.avatarPath || null,
        backgroundUrl: data.backgroundUrl || null,
        backgroundPath: data.backgroundPath || null,
        lastSeenAt: data.lastSeenAt || null,
      });
    });

    const profileSignature = (users) => [...users.values()]
      .map((u) => `${u.uid}|${u.username}|${u.role}|${u.avatarUrl || ''}|${u.backgroundUrl || ''}`)
      .sort()
      .join('\n');
    const profileChanged = profileSignature(usersById) !== profileSignature(nextUsers);
    usersById = nextUsers;

    const updatedMe = usersById.get(me.uid);
    if (updatedMe) {
      me = { ...me, ...updatedMe };
      document.getElementById('adminLink').style.display = me.role === 'admin' ? 'block' : 'none';
      renderPartnerAvatar();
      applyBackground();
    }
    renderPresence();
    if (profileChanged) renderAll();
    if (!snap.metadata.fromCache) {
      membersLoadedFromServer = true;
      maybeMigrateBackground();
    }
  }, (err) => {
    document.getElementById('presenceText').textContent = friendlyError(err);
  }));

  const messagesQuery = query(collection(db, 'messages'), orderBy('createdAt', 'desc'), limit(200));
  unsubscribers.push(onSnapshot(messagesQuery, (snap) => {
    const docs = snap.docs;
    docs.forEach((messageDoc) => {
      const data = messageDoc.data({ serverTimestamps: 'estimate' });
      messages.set(messageDoc.id, normalizeMessage(messageDoc.id, data));
    });
    // 刪除即時範圍內已消失嘅訊息；已載入嘅舊訊息保留。
    snap.docChanges().forEach((change) => {
      if (change.type === 'removed' && messages.size <= 200) messages.delete(change.doc.id);
    });
    if (!initialMessagesLoaded) {
      initialMessagesLoaded = true;
      hasMoreOlder = docs.length === 200;
      oldestDocSnap = docs.length ? docs[docs.length - 1] : null;
    } else if (!oldestDocSnap && docs.length) {
      oldestDocSnap = docs[docs.length - 1];
      hasMoreOlder = docs.length === 200;
    }
    renderAll();
    queueMissingPreviews();
  }, (err) => {
    document.getElementById('presenceText').textContent = friendlyError(err);
  }));

  unsubscribers.push(onSnapshot(collection(db, 'rooms'), (snap) => {
    topicRooms = new Map();
    snap.forEach((d) => topicRooms.set(d.id, { id: d.id, name: d.data().name || '雜物房' }));
    if (currentView.kind === 'room' && !topicRooms.has(currentView.id)) currentView = { kind: 'main' };
    updateHeaderTitle();
    renderRoomList();
    renderAll();
  }, () => {}));
  unsubscribers.push(onSnapshot(doc(db, 'settings', 'folders'), async (snap) => {
    if (snap.exists() && Array.isArray(snap.data().folders)) {
      folderList = snap.data().folders;
      foldersMigrated = true;
    } else if (!foldersMigrated) {
      // 遷移：讀舊 settings/domains 清單轉做資料夾，寫入新文件；舊 domain 唔會唔見。
      foldersMigrated = true;
      try {
        const old = await getDoc(doc(db, 'settings', 'domains'));
        const oldDomains = old.exists() && Array.isArray(old.data().domains) ? old.data().domains : null;
        folderList = migrateDomainsToFolders(oldDomains);
        await setDoc(doc(db, 'settings', 'folders'), {
          folders: folderList, updatedAt: serverTimestamp(), updatedBy: me.uid,
        });
      } catch { /* 遷移失敗就用本地轉換結果顯示，下次再試 */ }
    }
    if (currentView.kind === 'folder' && !folderList.some((f) => f.id === currentView.id)) {
      currentView = { kind: 'main' };
      updateHeaderTitle();
    }
    renderRoomList();
    renderFoldersPanel();
    renderAll();
  }, () => {}));
  unsubscribers.push(onSnapshot(doc(db, 'settings', 'pins'), async (snap) => {
    pinnedIds = snap.exists() && Array.isArray(snap.data().messageIds) ? snap.data().messageIds.slice(0, 3) : [];
    pinIndex = Math.min(pinIndex, Math.max(0, pinnedIds.length - 1));
    await refreshPinnedMessages();
    renderPinBar();
    renderAll();
  }, () => {}));
  unsubscribers.push(onSnapshot(doc(db, 'settings', 'background'), (snap) => {
    sharedBackgroundExists = snap.exists();
    if (!snap.metadata.fromCache) sharedBackgroundChecked = true;
    if (snap.exists()) {
      const data = snap.data();
      sharedBackground = {
        backgroundUrl: data.backgroundUrl || null,
        backgroundPath: data.backgroundPath || null,
      };
      sharedBackgroundLoaded = true;
      backgroundMigrated = true;
      applyBackground();
    } else if (!snap.metadata.fromCache) {
      // 共用設定未建立：等 members 由 server 載入後做一次遷移。
      // 用 server snapshot 先決定，避免 cache 誤判唔存在而覆蓋對方新背景。
      maybeMigrateBackground();
    }
  }, () => {}));
  unsubscribers.push(onSnapshot(doc(db, 'settings', 'appIcon'), (snap) => {
    if (snap.exists() && snap.data().iconUrl) {
      document.getElementById('appleTouchIcon').href = snap.data().iconUrl;
      document.getElementById('favicon').href = snap.data().iconUrl;
      try { localStorage.setItem('cchatAppIconUrl', snap.data().iconUrl); } catch { /* 唔記得都唔緊要 */ }
    }
  }, () => {}));
  refreshPushSubscription();
  setTimeout(maybePromptNotification, 800);

  heartbeat();
  heartbeatTimer = setInterval(heartbeat, 30000);
  presenceTimer = setInterval(renderPresence, 15000);
}

function normalizeMessage(id, data) {
  const createdAtMs = timestampToMs(data.createdAt);
  const editedAtMs = data.editedAt ? timestampToMs(data.editedAt) : null;
  return {
    id,
    senderUid: data.senderUid,
    senderName: data.senderName || '用戶',
    type: data.type || 'text',
    text: data.text || '',
    mediaUrl: data.mediaUrl || null,
    storagePath: data.storagePath || null,
    replyToId: data.replyToId || null,
    roomId: data.roomId || 'main',
    durationSec: typeof data.durationSec === 'number' ? data.durationSec : null,
    linkPreview: data.linkPreview || null,
    createdAtMs,
    created_at: new Date(createdAtMs).toISOString(),
    editedAtMs,
    readBy: data.readBy || {},
  };
}

function isReadByOther(msg) {
  return Object.keys(msg.readBy || {}).some((uid) => uid !== me.uid);
}

async function loadOlderMessages() {
  if (!me || loadingOlder || !hasMoreOlder || !oldestDocSnap) return false;
  loadingOlder = true;
  const prevHeight = list.scrollHeight;
  const prevTop = list.scrollTop;
  try {
    const snap = await getDocs(query(
      collection(db, 'messages'),
      orderBy('createdAt', 'desc'),
      startAfter(oldestDocSnap),
      limit(100),
    ));
    snap.docs.forEach((messageDoc) => {
      messages.set(messageDoc.id, normalizeMessage(messageDoc.id, messageDoc.data({ serverTimestamps: 'estimate' })));
    });
    if (snap.docs.length) oldestDocSnap = snap.docs[snap.docs.length - 1];
    hasMoreOlder = snap.docs.length === 100;
    renderAll({ preserveScroll: true });
    list.scrollTop = prevTop + (list.scrollHeight - prevHeight);
    return snap.docs.length > 0;
  } catch {
    return false;
  } finally {
    loadingOlder = false;
  }
}

function distanceFromBottom() {
  return list.scrollHeight - list.scrollTop - list.clientHeight;
}
function updateUnreadPill() {
  const pill = document.getElementById('unreadPill');
  if (!me) { pill.style.display = 'none'; return; }
  const count = [...messages.values()].filter((msg) => (
    msgInView(msg, currentView)
    && msg.type !== 'system' && msg.senderUid !== me.uid && !(msg.readBy && msg.readBy[me.uid])
  )).length;
  if (count > 0 && distanceFromBottom() > 160) {
    pill.textContent = `下面有 ${count} 則未讀訊息 ↓`;
    pill.style.display = 'block';
  } else {
    pill.style.display = 'none';
  }
}
document.getElementById('unreadPill').addEventListener('click', () => {
  list.scrollTo({ top: list.scrollHeight, behavior: 'smooth' });
});
list.addEventListener('scroll', () => {
  updateUnreadPill();
  if (list.scrollTop < 80) loadOlderMessages();
});

// ---------- 圖片全屏預覽（頁內 lightbox） ----------
function openImageViewer(src) {
  const viewer = document.getElementById('imageViewer');
  document.getElementById('imageViewerImg').src = src;
  viewer.style.display = 'flex';
}
function closeImageViewer() {
  const viewer = document.getElementById('imageViewer');
  viewer.style.display = 'none';
  document.getElementById('imageViewerImg').removeAttribute('src');
}
document.getElementById('imageViewer').addEventListener('click', closeImageViewer);
document.getElementById('imageViewerClose').addEventListener('click', closeImageViewer);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.getElementById('imageViewer').style.display !== 'none') closeImageViewer();
});

function isOnline(user) {
  if (!user || !user.lastSeenAt) return false;
  return Date.now() - timestampToMs(user.lastSeenAt) < 75000;
}

function renderPresence() {
  if (!me) return;
  const others = [...usersById.values()].filter((u) => u.uid !== me.uid);
  const dot = document.getElementById('presenceDot');
  const text = document.getElementById('presenceText');
  if (others.length === 0) {
    dot.className = 'dot';
    text.textContent = '等緊另一位用戶加入';
  } else if (others.length === 1) {
    const online = isOnline(others[0]);
    dot.className = 'dot' + (online ? ' online' : '');
    text.textContent = `${others[0].username} · ${online ? '在線' : '離線'}`;
  } else {
    const count = others.filter(isOnline).length;
    dot.className = 'dot' + (count > 0 ? ' online' : '');
    text.textContent = `${count}/${others.length} 人在線`;
  }
}

// ---------- 頭像 ----------
function avatarColor(username) {
  const colors = ['#00a884', '#008069', '#667781', '#d97706', '#7c3aed', '#db2777', '#0284c7', '#65a30d'];
  let h = 0;
  for (const c of username) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return colors[h % colors.length];
}

function avatarEl(user, cls) {
  if (user && user.avatarUrl) {
    const img = document.createElement('img');
    img.className = cls || 'avatar';
    img.src = user.avatarUrl;
    img.alt = user.username;
    return img;
  }
  const div = document.createElement('div');
  div.className = cls || 'avatar';
  div.style.background = avatarColor(user ? user.username : '?');
  div.textContent = (user ? user.username : '?').slice(0, 1).toUpperCase();
  return div;
}

function partnerUser() {
  return [...usersById.values()].find((u) => u.uid !== me.uid) || null;
}

function renderPartnerAvatar() {
  const holder = document.getElementById('partnerAvatar');
  if (!holder || !me) return;
  holder.innerHTML = '';
  holder.appendChild(avatarEl(partnerUser(), 'avatar'));
}

function currentBackgroundUrl() {
  if (sharedBackgroundLoaded) return sharedBackground.backgroundUrl;
  return me ? me.backgroundUrl : null; // 共用設定未載入前，先用自己舊背景避免閃爍
}

function applyBackground() {
  if (!me) return;
  const url = currentBackgroundUrl();
  list.style.backgroundImage = url ? `url("${url}")` : '';
}

// 遷移起點：優先 admin 嘅舊個人背景，冇就另一位成員嘅，都冇就預設（null）。
function pickMigrationBackground(users) {
  const all = [...users.values()];
  const admin = all.find((u) => u.role === 'admin' && u.backgroundUrl);
  const anyone = all.find((u) => u.backgroundUrl);
  const picked = admin || anyone || null;
  return picked
    ? { backgroundUrl: picked.backgroundUrl, backgroundPath: picked.backgroundPath || null }
    : { backgroundUrl: null, backgroundPath: null };
}

async function maybeMigrateBackground() {
  if (backgroundMigrated || sharedBackgroundExists || !sharedBackgroundChecked || !membersLoadedFromServer || !me) return;
  backgroundMigrated = true;
  const picked = pickMigrationBackground(usersById);
  try {
    await setDoc(doc(db, 'settings', 'background'), {
      ...picked, updatedAt: serverTimestamp(), updatedBy: me.uid,
    });
    // listener 會收到新文件並 apply；本地先即時套用避免等 round-trip。
    sharedBackground = picked;
    sharedBackgroundLoaded = true;
    sharedBackgroundExists = true;
    applyBackground();
  } catch {
    backgroundMigrated = false; // 失敗下次 snapshot 再試
  }
}

function validateImage(file, maxBytes) {
  if (!file) throw new Error('未揀圖片');
  if (!IMAGE_TYPES[file.type]) throw new Error('只接受 JPG、PNG、GIF 或 WebP 圖片');
  if (file.size > maxBytes) throw new Error(`圖片太大，最多 ${Math.round(maxBytes / 1024 / 1024)}MB`);
  return IMAGE_TYPES[file.type];
}

document.getElementById('changeAvatarBtn').addEventListener('click', () => {
  document.getElementById('avatarOverlay').style.display = 'none';
  document.getElementById('avatarInput').click();
});

document.getElementById('avatarInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || !me) return;
  let uploadedPath = null;
  try {
    const ext = validateImage(file, 2 * 1024 * 1024);
    uploadedPath = `avatars/${me.uid}/avatar-${Date.now()}.${ext}`;
    const storageRef = ref(storage, uploadedPath);
    await uploadBytes(storageRef, file, { contentType: file.type });
    const avatarUrl = await getDownloadURL(storageRef);
    const oldPath = me.avatarPath;
    await updateDoc(doc(db, 'members', me.uid), { avatarUrl, avatarPath: uploadedPath });
    me.avatarUrl = avatarUrl;
    me.avatarPath = uploadedPath;
    renderAll();
    if (oldPath && oldPath !== uploadedPath) {
      deleteObject(ref(storage, oldPath)).catch(() => {});
    }
  } catch (err) {
    if (uploadedPath) deleteObject(ref(storage, uploadedPath)).catch(() => {});
    showAlert(friendlyError(err));
  }
});

// ---------- 自訂彈窗（取代原生 prompt／alert／confirm） ----------
let modalResolve = null;
function closeModal(value) {
  document.getElementById('modalOverlay').style.display = 'none';
  if (modalResolve) modalResolve(value);
  modalResolve = null;
}
function openModal({ title, message = '', inputValue = null, confirmText = '確定', cancelText = '取消', danger = false }) {
  return new Promise((resolve) => {
    modalResolve = resolve;
    document.getElementById('modalTitle').textContent = title;
    const msg = document.getElementById('modalMessage');
    msg.textContent = message;
    msg.style.display = message ? 'block' : 'none';
    const input = document.getElementById('modalInput');
    input.style.display = inputValue === null ? 'none' : 'block';
    input.value = inputValue || '';
    const cancel = document.getElementById('modalCancel');
    cancel.textContent = cancelText;
    cancel.style.display = cancelText ? 'block' : 'none';
    const confirmBtn = document.getElementById('modalConfirm');
    confirmBtn.textContent = confirmText;
    confirmBtn.className = danger ? 'danger' : '';
    document.getElementById('modalOverlay').style.display = 'flex';
    if (inputValue !== null) setTimeout(() => { input.focus(); input.select(); }, 50);
  });
}
document.getElementById('modalCancel').addEventListener('click', () => closeModal(null));
document.getElementById('modalConfirm').addEventListener('click', () => {
  const input = document.getElementById('modalInput');
  closeModal(input.style.display === 'none' ? true : input.value);
});
document.getElementById('modalOverlay').addEventListener('click', (e) => {
  if (e.target.id === 'modalOverlay') closeModal(null);
});
document.getElementById('modalInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('modalConfirm').click();
});
function showPrompt(title, value) {
  return openModal({ title, inputValue: value, confirmText: '儲存' });
}
function showAlert(message) {
  return openModal({ title: '提示', message, confirmText: '好', cancelText: '' });
}
function showConfirm(message) {
  return openModal({ title: '確認', message, confirmText: '刪除', danger: true });
}

// ---------- 設定選單 ----------
const settingsMenu = document.getElementById('settingsMenu');
function closeSettingsMenu() {
  settingsMenu.style.display = 'none';
  document.getElementById('settingsBtn').setAttribute('aria-expanded', 'false');
}
document.getElementById('settingsBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  const open = settingsMenu.style.display !== 'none';
  settingsMenu.style.display = open ? 'none' : 'block';
  document.getElementById('settingsBtn').setAttribute('aria-expanded', String(!open));
});
settingsMenu.addEventListener('click', (e) => e.stopPropagation());
document.addEventListener('click', closeSettingsMenu);

async function renameUser(target, next) {
  if (!me || !target || next === null) return false;
  const trimmed = next.trim();
  if (!trimmed || trimmed.length > 30) {
    showAlert('名稱要 1 至 30 個字');
    return false;
  }
  if (trimmed === target.username) return true;
  const oldName = target.username;
  const actorName = target.uid === me.uid ? trimmed : me.username;
  try {
    await updateDoc(doc(db, 'members', target.uid), { username: trimmed });
    if (target.uid === me.uid) me.username = trimmed;
    const notice = target.uid === me.uid
      ? `${oldName} 已將自己嘅名稱改為 ${trimmed}`
      : `${actorName} 已將 ${oldName} 嘅名稱改為 ${trimmed}`;
    await addDoc(collection(db, 'messages'), {
      senderUid: me.uid,
      senderName: actorName,
      type: 'system',
      text: notice,
      mediaUrl: null,
      storagePath: null,
      replyToId: null,
      roomId: 'main',
      durationSec: null,
      createdAt: serverTimestamp(),
      editedAt: null,
      readBy: {},
      linkPreview: null,
    });
    return true;
  } catch (err) {
    showAlert(friendlyError(err));
    return false;
  }
}
function showRenameSaved(text) {
  const status = document.getElementById('renameStatus');
  status.textContent = text;
  status.style.display = 'block';
}
function openRenamePanel() {
  document.getElementById('renameStatus').style.display = 'none';
  const partner = partnerUser();
  document.getElementById('renameSelfInput').value = me.username;
  document.getElementById('renamePartnerInput').value = partner ? partner.username : '';
  document.getElementById('renamePartnerInput').disabled = !partner;
  document.getElementById('renamePartnerSave').disabled = !partner;
  document.getElementById('renameOverlay').style.display = 'flex';
}
document.getElementById('renameBtn').addEventListener('click', () => {
  closeSettingsMenu();
  openRenamePanel();
});
document.getElementById('renameClose').addEventListener('click', () => {
  document.getElementById('renameOverlay').style.display = 'none';
});
document.getElementById('renameOverlay').addEventListener('click', (e) => {
  if (e.target.id === 'renameOverlay') e.target.style.display = 'none';
});
document.getElementById('renameSelfSave').addEventListener('click', async () => {
  const name = document.getElementById('renameSelfInput').value.trim();
  if (await renameUser(me, name)) showRenameSaved(`✓ 已儲存，自己嘅名稱已改為「${name}」`);
});
document.getElementById('renamePartnerSave').addEventListener('click', async () => {
  const partner = partnerUser();
  const name = document.getElementById('renamePartnerInput').value.trim();
  if (partner && await renameUser(partner, name)) showRenameSaved(`✓ 已儲存，對方嘅名稱已改為「${name}」`);
});

document.getElementById('myAvatarBtn').addEventListener('click', () => {
  closeSettingsMenu();
  const preview = document.getElementById('avatarPreview');
  preview.innerHTML = '';
  preview.appendChild(avatarEl(me, 'avatar'));
  document.getElementById('avatarPreviewName').textContent = me.username;
  document.getElementById('avatarOverlay').style.display = 'flex';
});
document.getElementById('avatarClose').addEventListener('click', () => {
  document.getElementById('avatarOverlay').style.display = 'none';
});
document.getElementById('avatarOverlay').addEventListener('click', (e) => {
  if (e.target.id === 'avatarOverlay') e.target.style.display = 'none';
});

document.getElementById('backgroundBtn').addEventListener('click', () => {
  closeSettingsMenu();
  document.getElementById('backgroundPreview').style.backgroundImage = currentBackgroundUrl() ? `url("${currentBackgroundUrl()}")` : '';
  document.getElementById('backgroundOverlay').style.display = 'flex';
});
document.getElementById('backgroundClose').addEventListener('click', () => {
  document.getElementById('backgroundOverlay').style.display = 'none';
});
document.getElementById('backgroundOverlay').addEventListener('click', (e) => {
  if (e.target.id === 'backgroundOverlay') e.target.style.display = 'none';
});
document.getElementById('changeBackgroundBtn').addEventListener('click', () => {
  document.getElementById('backgroundOverlay').style.display = 'none';
  document.getElementById('backgroundInput').click();
});
document.getElementById('backgroundInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || !me) return;
  let uploadedPath = null;
  try {
    const ext = validateImage(file, 5 * 1024 * 1024);
    uploadedPath = `backgrounds/${me.uid}/background-${Date.now()}.${ext}`;
    const storageRef = ref(storage, uploadedPath);
    await uploadBytes(storageRef, file, { contentType: file.type });
    const backgroundUrl = await getDownloadURL(storageRef);
    const oldPath = sharedBackgroundLoaded ? sharedBackground.backgroundPath : me.backgroundPath;
    await setDoc(doc(db, 'settings', 'background'), {
      backgroundUrl, backgroundPath: uploadedPath,
      updatedAt: serverTimestamp(), updatedBy: me.uid,
    });
    sharedBackground = { backgroundUrl, backgroundPath: uploadedPath };
    sharedBackgroundLoaded = true;
    sharedBackgroundExists = true;
    backgroundMigrated = true;
    applyBackground();
    if (oldPath && oldPath !== uploadedPath) deleteObject(ref(storage, oldPath)).catch(() => {});
  } catch (err) {
    if (uploadedPath) deleteObject(ref(storage, uploadedPath)).catch(() => {});
    showAlert(friendlyError(err));
  }
});
document.getElementById('resetBackgroundBtn').addEventListener('click', async () => {
  document.getElementById('backgroundOverlay').style.display = 'none';
  if (!me || !currentBackgroundUrl()) return;
  const oldPath = sharedBackgroundLoaded ? sharedBackground.backgroundPath : me.backgroundPath;
  try {
    await setDoc(doc(db, 'settings', 'background'), {
      backgroundUrl: null, backgroundPath: null,
      updatedAt: serverTimestamp(), updatedBy: me.uid,
    });
    sharedBackground = { backgroundUrl: null, backgroundPath: null };
    sharedBackgroundLoaded = true;
    sharedBackgroundExists = true;
    backgroundMigrated = true;
    applyBackground();
    if (oldPath) deleteObject(ref(storage, oldPath)).catch(() => {});
  } catch (err) {
    showAlert(friendlyError(err));
  }
});

// ---------- 房名 ----------
document.getElementById('roomName').addEventListener('click', async () => {
  if (!me) return;
  if (currentView.kind === 'folder') { showAlert('呢個係資料夾，喺設定入面「資料夾設定」改名'); return; }
  if (currentView.kind === 'room') {
    const room = topicRooms.get(currentView.id);
    const nextRoom = await showPrompt('改雜物房名做咩？', room ? room.name : '');
    if (nextRoom === null) return;
    const trimmedRoom = nextRoom.trim();
    if (!trimmedRoom || trimmedRoom.length > 50) { showAlert('房名要 1 至 50 個字'); return; }
    try {
      await updateDoc(doc(db, 'rooms', currentView.id), {
        name: trimmedRoom, updatedAt: serverTimestamp(), updatedBy: me.uid,
      });
    } catch (err) { showAlert(friendlyError(err)); }
    return;
  }
  const next = await showPrompt('改房名做咩？', roomName);
  if (next === null) return;
  const trimmed = next.trim();
  if (!trimmed || trimmed.length > 50) {
    showAlert('房名要 1 至 50 個字');
    return;
  }
  try {
    await setDoc(doc(db, 'settings', 'room'), {
      roomName: trimmed,
      updatedAt: serverTimestamp(),
      updatedBy: me.uid,
    });
    setRoomName(trimmed);
  } catch (err) {
    showAlert(friendlyError(err));
  }
});

// ---------- 訊息顯示 ----------
function fmtTime(iso) {
  return new Date(iso).toLocaleTimeString('zh-HK', { hour: '2-digit', minute: '2-digit' });
}
function fmtDuration(sec) {
  const m = Math.floor(sec / 60);
  const r = Math.round(sec % 60);
  return m + ':' + String(r).padStart(2, '0');
}
function fmtDay(iso) {
  return new Date(iso).toLocaleDateString('zh-HK', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });
}
function sameDay(a, b) {
  const da = new Date(a);
  const dbDate = new Date(b);
  return da.getFullYear() === dbDate.getFullYear()
    && da.getMonth() === dbDate.getMonth()
    && da.getDate() === dbDate.getDate();
}
function shouldShowTime(msg, prevMsg) {
  if (!prevMsg) return true;
  if (!sameDay(msg.created_at, prevMsg.created_at)) return true;
  return msg.createdAtMs - prevMsg.createdAtMs >= 60000;
}
function textDomains(text) {
  const hosts = new Set();
  // 只 match 真 hyperlink（http/https/www. 開頭）；純文字提及 domain 名、email 唔算。
  const re = /(?:https?:\/\/|www\.)([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:\/[^\s]*)?/gi;
  let m;
  while ((m = re.exec(text || '')) !== null) hosts.add(m[1].toLowerCase());
  return hosts;
}
function migrateDomainsToFolders(oldDomains) {
  if (!oldDomains || !oldDomains.length) {
    return DEFAULT_FOLDERS.map((f) => ({ ...f, domains: [...f.domains] }));
  }
  const folders = [];
  const rest = [];
  const has = (d) => oldDomains.includes(d);
  if (has('instagram.com')) folders.push({ id: 'instagram', name: 'Instagram', domains: ['instagram.com'] });
  if (has('threads.net') || has('threads.com')) {
    folders.push({ id: 'threads', name: 'Threads', domains: ['threads.com', 'threads.net'] });
  }
  oldDomains.forEach((d) => {
    if (!['instagram.com', 'threads.net', 'threads.com'].includes(d)) rest.push(d);
  });
  rest.forEach((d) => folders.push({ id: 'folder-' + d.replace(/[^a-z0-9]+/g, '-'), name: d, domains: [d] }));
  return folders.length ? folders : DEFAULT_FOLDERS.map((f) => ({ ...f, domains: [...f.domains] }));
}
function folderById(id) { return folderList.find((f) => f.id === id) || null; }
function msgMatchesFolder(msg, folder) {
  if (!folder) return false;
  return (folder.domains || []).some((d) => msgMatchesDomain(msg, d));
}
function msgMatchesDomain(msg, domain) {
  if (msg.type !== 'text') return false;
  for (const host of textDomains(msg.text)) {
    if (host === domain || host.endsWith('.' + domain)) return true;
  }
  return false;
}
function msgInView(msg, view) {
  if (view.kind === 'main') return (msg.roomId || 'main') === 'main';
  if (view.kind === 'room') return msg.roomId === view.id;
  return msgMatchesFolder(msg, folderById(view.id));
}
function viewTitle(view) {
  if (view.kind === 'main') return roomName;
  if (view.kind === 'room') { const r = topicRooms.get(view.id); return r ? r.name : '雜物房'; }
  const f = folderById(view.id); return '📁 ' + (f ? f.name : '資料夾');
}
function updateHeaderTitle() {
  document.getElementById('roomName').textContent = viewTitle(currentView);
  document.title = roomName;
}
function targetRoomId() {
  return currentView.kind === 'room' ? currentView.id : 'main';
}
function sortedMessages() {
  return [...messages.values()].filter((msg) => msgInView(msg, currentView)).sort((a, b) => (
    a.createdAtMs - b.createdAtMs || a.id.localeCompare(b.id)
  ));
}

function rowSignature(msg, showTime) {
  const quoted = msg.replyToId ? messages.get(msg.replyToId) : null;
  return JSON.stringify([
    msg.senderUid, msg.senderName, msg.type, msg.text, msg.mediaUrl,
    msg.editedAtMs, msg.replyToId, quoted ? quoted.senderName : '',
    quoted ? quoteSnippet(quoted) : '', showTime,
    msg.senderUid === me.uid ? isReadByOther(msg) : '', JSON.stringify(msg.linkPreview || null),
    me.role, pinnedIds.includes(msg.id), msg.durationSec,
  ]);
}

const readObserver = ('IntersectionObserver' in window)
  ? new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting && document.visibilityState === 'visible') {
          queueMarkRead(entry.target.dataset.id);
        }
      });
    }, { root: list, threshold: 0.5 })
  : null;

function renderAll(options = {}) {
  if (!me) return;
  const wasAtBottom = distanceFromBottom() < 80;
  const prevTop = list.scrollTop;
  const sorted = sortedMessages();
  const wantedIds = new Set(sorted.map((m) => m.id));
  const wantedDays = new Set();

  // 增量更新：只移除消失嘅、只重砌有變化嘅，其餘 DOM 原封不動。
  renderedRows.forEach((entry, id) => {
    if (!wantedIds.has(id)) {
      if (readObserver) readObserver.unobserve(entry.el);
      entry.el.remove();
      renderedRows.delete(id);
    }
  });

  let cursor = list.firstChild;
  let prev = null;
  sorted.forEach((msg) => {
    if (!prev || !sameDay(msg.created_at, prev.created_at)) {
      const dayKey = fmtDay(msg.created_at);
      wantedDays.add(dayKey);
      let sep = renderedDays.get(dayKey);
      if (!sep) {
        sep = document.createElement('div');
        sep.className = 'day-sep';
        sep.dataset.day = dayKey;
        const span = document.createElement('span');
        span.textContent = dayKey;
        sep.appendChild(span);
        renderedDays.set(dayKey, sep);
      }
      if (sep !== cursor) list.insertBefore(sep, cursor);
      cursor = sep.nextSibling;
    }
    const showTime = shouldShowTime(msg, prev);
    const signature = rowSignature(msg, showTime);
    let entry = renderedRows.get(msg.id);
    if (!entry || entry.signature !== signature) {
      const el = buildRow(msg, showTime);
      el.dataset.id = msg.id;
      if (entry) {
        if (readObserver) readObserver.unobserve(entry.el);
        entry.el.replaceWith(el);
        if (cursor === entry.el) cursor = el.nextSibling;
      }
      entry = { el, signature };
      renderedRows.set(msg.id, entry);
      if (readObserver && msg.type !== 'system' && msg.senderUid !== me.uid && !(msg.readBy && msg.readBy[me.uid])) {
        readObserver.observe(el);
      }
    }
    if (entry.el !== cursor) list.insertBefore(entry.el, cursor);
    cursor = entry.el.nextSibling;
    prev = msg;
  });
  renderedDays.forEach((el, dayKey) => {
    if (!wantedDays.has(dayKey)) { el.remove(); renderedDays.delete(dayKey); }
  });

  if (options.preserveScroll) list.scrollTop = prevTop;
  else if (wasAtBottom) list.scrollTop = list.scrollHeight;
  else list.scrollTop = prevTop;
  updateUnreadPill();
}

function quoteSnippet(msg) {
  if (!msg) return '原訊息';
  if (msg.type === 'image') return '圖片';
  if (msg.type === 'voice') return '🎤 語音訊息';
  return msg.text.length > 40 ? msg.text.slice(0, 40) + '…' : msg.text;
}

function appendLinkified(el, text) {
  const re = /https?:\/\/[^\s<>"']+/gi;
  let last = 0;
  let m;
  while ((m = re.exec(text || '')) !== null) {
    if (m.index > last) el.appendChild(document.createTextNode(text.slice(last, m.index)));
    const href = m[0].replace(/[)\].,，。；;：:！!？?]+$/u, '');
    const a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = href;
    a.addEventListener('click', (e) => e.stopPropagation());
    el.appendChild(a);
    last = m.index + href.length;
    re.lastIndex = last;
  }
  if (last < (text || '').length) el.appendChild(document.createTextNode(text.slice(last)));
}
function buildLinkPreviewCard(msg) {
  const p = msg.linkPreview;
  if (!p || p.status !== 'ok' || !p.url) return null;
  const card = document.createElement('a');
  card.className = 'link-preview';
  card.href = p.url;
  card.target = '_blank';
  card.rel = 'noopener noreferrer';
  card.addEventListener('click', (e) => e.stopPropagation());
  if (p.image && /^https:\/\//.test(p.image)) {
    const img = document.createElement('img');
    img.className = 'link-preview-img';
    img.src = p.image;
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    card.appendChild(img);
  }
  const body = document.createElement('div');
  body.className = 'link-preview-body';
  const title = document.createElement('div');
  title.className = 'link-preview-title';
  title.textContent = p.title || p.domain || p.url;
  body.appendChild(title);
  if (p.description) {
    const desc = document.createElement('div');
    desc.className = 'link-preview-desc';
    desc.textContent = p.description;
    body.appendChild(desc);
  }
  const dom = document.createElement('div');
  dom.className = 'link-preview-domain';
  dom.textContent = p.domain || '';
  body.appendChild(dom);
  card.appendChild(body);
  return card;
}
// 舊訊息補攞預覽：逐則排隊，最多同時 2 個、每則隔 300ms、每節最多 50 則。
const previewAttempted = new Set();
let previewRunning = 0;
let previewSessionCount = 0;
function queueMissingPreviews() {
  if (!me || !functions) return;
  for (const msg of messages.values()) {
    if (previewSessionCount >= 50) return;
    if (msg.type !== 'text' || msg.linkPreview || previewAttempted.has(msg.id)) continue;
    if (!/https?:\/\//i.test(msg.text || '')) continue;
    previewAttempted.add(msg.id);
    previewSessionCount += 1;
    const run = async () => {
      while (previewRunning >= 2) await new Promise((r) => setTimeout(r, 300));
      previewRunning += 1;
      try {
        await httpsCallable(functions, 'requestLinkPreview')({ messageId: msg.id });
      } catch { /* 補攞失敗唔打擾用戶，Function 會標記 failed */ }
      previewRunning -= 1;
    };
    setTimeout(run, previewSessionCount * 300);
  }
}
function buildRow(msg, showTime) {
  if (msg.type === 'system') {
    const notice = document.createElement('div');
    notice.className = 'system-notice';
    const span = document.createElement('span');
    span.textContent = msg.text;
    notice.appendChild(span);
    return notice;
  }
  const own = msg.senderUid === me.uid;
  const row = document.createElement('div');
  row.className = 'msg-row' + (own ? ' own' : '');
  row.dataset.id = msg.id;


  const bubble = document.createElement('div');
  bubble.className = 'bubble';

  if (!own) {
    const sender = document.createElement('div');
    sender.className = 'sender';
    sender.textContent = msg.senderName;
    bubble.appendChild(sender);
  }

  if (msg.replyToId) {
    const quoted = messages.get(msg.replyToId);
    const q = document.createElement('div');
    q.className = 'quote';
    const qs = document.createElement('div');
    qs.className = 'q-sender';
    qs.textContent = quoted ? quoted.senderName : '原訊息';
    const qt = document.createElement('div');
    qt.className = 'q-text';
    qt.textContent = quoteSnippet(quoted);
    q.appendChild(qs);
    q.appendChild(qt);
    q.addEventListener('click', () => scrollToMessage(msg.replyToId));
    bubble.appendChild(q);
  }

  if (msg.type === 'image' && msg.mediaUrl) {
    const img = document.createElement('img');
    img.className = 'msg-img';
    img.src = msg.mediaUrl;
    img.alt = '圖片';
    img.loading = 'lazy';
    img.addEventListener('click', () => openImageViewer(msg.mediaUrl));
    bubble.appendChild(img);
  } else if (msg.type === 'voice' && msg.mediaUrl) {
    const vr = document.createElement('div');
    vr.className = 'voice-row';
    const audio = document.createElement('audio');
    audio.controls = true;
    audio.preload = 'metadata';
    audio.src = msg.mediaUrl;
    vr.appendChild(audio);
    const dur = document.createElement('span');
    dur.className = 'voice-dur';
    dur.textContent = msg.durationSec ? fmtDuration(msg.durationSec) : '';
    vr.appendChild(dur);
    bubble.appendChild(vr);
  } else {
    const text = document.createElement('div');
    text.className = 'text';
    appendLinkified(text, msg.text);
    bubble.appendChild(text);
    const card = buildLinkPreviewCard(msg);
    if (card) bubble.appendChild(card);
  }

  const meta = document.createElement('div');
  meta.className = 'meta-line';
  if (showTime) {
    const t = document.createElement('span');
    t.textContent = fmtTime(msg.created_at);
    meta.appendChild(t);
  }
  if (msg.editedAtMs) {
    const edited = document.createElement('span');
    edited.className = 'edited';
    edited.textContent = '已編輯';
    meta.appendChild(edited);
  }
  if (own) {
    const read = isReadByOther(msg);
    const r = document.createElement('span');
    r.className = 'read' + (read ? ' read-done' : '');
    if (read) {
      // 雙剔痴埋一齊（兩個剔重疊，好似 WhatsApp 咁）
      r.innerHTML = '<svg class="double-tick" viewBox="0 0 18 11" aria-hidden="true"><path d="M1 6.2 4.4 9.6 11 2.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M7 6.2 10.4 9.6 17 2.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    } else {
      r.textContent = '✓';
    }
    r.title = read ? '已讀' : '未讀';
    meta.appendChild(r);
  }
  bubble.appendChild(meta);

  const actions = document.createElement('div');
  actions.className = 'actions';
  const replyBtn = document.createElement('button');
  replyBtn.type = 'button';
  replyBtn.textContent = '回覆';
  replyBtn.addEventListener('click', (e) => { e.stopPropagation(); setReply(msg); });
  actions.appendChild(replyBtn);
  const pinBtn = document.createElement('button');
  pinBtn.type = 'button';
  pinBtn.textContent = pinnedIds.includes(msg.id) ? '取消置頂' : '📌 置頂';
  pinBtn.addEventListener('click', (e) => { e.stopPropagation(); togglePin(msg); });
  actions.appendChild(pinBtn);

  if (own && msg.type === 'text') {
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.textContent = '編輯';
    editBtn.addEventListener('click', (e) => { e.stopPropagation(); editMessage(msg); });
    actions.appendChild(editBtn);
  }
  if (own || me.role === 'admin') {
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.textContent = '刪除';
    delBtn.addEventListener('click', (e) => { e.stopPropagation(); deleteMessage(msg); });
    actions.appendChild(delBtn);
  }
  bubble.appendChild(actions);
  bubble.addEventListener('click', () => row.classList.toggle('show-actions'));
  row.appendChild(bubble);
  return row;
}

function scrollToMessage(id) {
  const selector = window.CSS && CSS.escape ? `[data-id="${CSS.escape(id)}"]` : `[data-id="${id}"]`;
  const row = list.querySelector(selector);
  if (!row) return;
  row.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const bubble = row.querySelector('.bubble');
  bubble.classList.remove('flash');
  void bubble.offsetWidth;
  bubble.classList.add('flash');
}

function queueMarkRead(id) {
  const msg = messages.get(id);
  if (!me || !msg || msg.type === 'system' || msg.senderUid === me.uid) return;
  if (msg.readBy && msg.readBy[me.uid]) return;
  readQueue.add(id);
  markAsRead();
}

async function markAsRead() {
  if (!me || markingRead || document.visibilityState !== 'visible' || readQueue.size === 0) return;
  const ids = [...readQueue].slice(0, 400);
  ids.forEach((id) => readQueue.delete(id));
  markingRead = true;
  try {
    const batch = writeBatch(db);
    ids.forEach((id) => {
      batch.update(doc(db, 'messages', id), { [`readBy.${me.uid}`]: serverTimestamp() });
    });
    await batch.commit();
  } catch {
    ids.forEach((id) => readQueue.add(id));
  } finally {
    markingRead = false;
    updateUnreadPill();
  }
}
async function markAway() {
  // 離開畫面即刻將 lastSeenAt 清返去過去，通知唔使等 60 秒盲區先推。
  if (!me) return;
  try {
    await updateDoc(doc(db, 'members', me.uid), {
      lastSeenAt: Timestamp.fromMillis(Date.now() - 120000),
    });
  } catch { /* 離開畫面更新失敗唔打擾用戶 */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') markAway();
  if (document.visibilityState === 'visible') {
    heartbeat();
    // 返到前景：重新檢查邊啲未讀訊息而家真係喺畫面入面。
    renderedRows.forEach((entry, id) => {
      const msg = messages.get(id);
      if (!msg || msg.senderUid === me.uid || (msg.readBy && msg.readBy[me.uid])) return;
      const r = entry.el.getBoundingClientRect();
      const lr = list.getBoundingClientRect();
      if (r.bottom > lr.top && r.top < lr.bottom) queueMarkRead(id);
    });
    markAsRead();
  }
});

window.addEventListener('pagehide', () => { markAway(); });

// ---------- 引用／編輯／刪除 ----------
function setReply(msg) {
  replyTo = msg;
  document.getElementById('replyText').textContent = `回覆 ${msg.senderName}：${quoteSnippet(msg)}`;
  document.getElementById('replyBar').classList.add('open');
  form.focus();
}
function cancelReply() {
  replyTo = null;
  document.getElementById('replyBar').classList.remove('open');
}
document.getElementById('replyCancel').addEventListener('click', cancelReply);

async function editMessage(msg) {
  const text = await showPrompt('編輯訊息', msg.text);
  if (text === null) return;
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 2000) {
    showAlert('訊息要 1 至 2000 個字');
    return;
  }
  try {
    await updateDoc(doc(db, 'messages', msg.id), {
      text: trimmed,
      editedAt: serverTimestamp(),
    });
  } catch (err) {
    showAlert(friendlyError(err));
  }
}

async function deleteMessage(msg) {
  if (!await showConfirm('確定刪除呢則訊息？')) return;
  try {
    await deleteDoc(doc(db, 'messages', msg.id));
    if (pinnedIds.includes(msg.id)) {
      await setDoc(doc(db, 'settings', 'pins'), {
        messageIds: pinnedIds.filter((id) => id !== msg.id),
        updatedAt: serverTimestamp(), updatedBy: me.uid,
      }).catch(() => {});
    }
    if (replyTo && replyTo.id === msg.id) cancelReply();
    if (msg.storagePath) {
      deleteObject(ref(storage, msg.storagePath)).catch(() => {});
    }
  } catch (err) {
    showAlert(friendlyError(err));
  }
}

// ---------- 傳送 ----------
async function sendText() {
  const text = form.value.trim();
  if (!text || !me) return;
  if (text.length > 2000) {
    showAlert('訊息最多 2000 個字');
    return;
  }
  const replyToId = replyTo ? replyTo.id : null;
  form.value = '';
  cancelReply();
  try {
    await addDoc(collection(db, 'messages'), {
      senderUid: me.uid,
      senderName: me.username,
      type: 'text',
      text,
      mediaUrl: null,
      storagePath: null,
      replyToId,
      roomId: targetRoomId(),
      durationSec: null,
      createdAt: serverTimestamp(),
      editedAt: null,
      readBy: {},
      linkPreview: null,
    });
    if (currentView.kind === 'folder' && !msgMatchesFolder({ type: 'text', text }, folderById(currentView.id))) {
      const f = folderById(currentView.id);
      showAlert('訊息已傳去主房。因為冇含「' + (f ? f.name : '資料夾') + '」嘅 link，唔會出現喺呢個資料夾。');
    }
  } catch (err) {
    form.value = text;
    showAlert(friendlyError(err));
  }
}
document.getElementById('sendBtn').addEventListener('click', sendText);
form.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    sendText();
  }
});

// ---------- ＋ 合併掣（emoji／傳相／語音） ----------
const attachMenu = document.getElementById('attachMenu');
function closeAttachMenu() {
  attachMenu.style.display = 'none';
  document.getElementById('attachBtn').setAttribute('aria-expanded', 'false');
}
document.getElementById('attachBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  const open = attachMenu.style.display !== 'none';
  attachMenu.style.display = open ? 'none' : 'flex';
  document.getElementById('attachBtn').setAttribute('aria-expanded', String(!open));
});
['emojiBtn', 'imageBtn', 'voiceBtn'].forEach((id) => {
  document.getElementById(id).addEventListener('click', closeAttachMenu);
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('#attachWrap')) closeAttachMenu();
});

// ---------- Emoji ----------
EMOJIS.forEach((em) => {
  const span = document.createElement('span');
  span.textContent = em;
  span.addEventListener('click', () => {
    const start = form.selectionStart || form.value.length;
    const end = form.selectionEnd || form.value.length;
    form.value = form.value.slice(0, start) + em + form.value.slice(end);
    form.focus();
    form.selectionStart = form.selectionEnd = start + em.length;
  });
  emojiPanel.appendChild(span);
});
document.getElementById('emojiBtn').addEventListener('click', () => {
  emojiPanel.classList.toggle('open');
});

// ---------- 傳相 ----------
document.getElementById('imageBtn').addEventListener('click', () => {
  document.getElementById('imageInput').click();
});

document.getElementById('imageInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || !me) return;
  let storagePath = null;
  try {
    const ext = validateImage(file, 5 * 1024 * 1024);
    const messageRef = doc(collection(db, 'messages'));
    storagePath = `chat-images/${me.uid}/${messageRef.id}.${ext}`;
    const storageRef = ref(storage, storagePath);
    await uploadBytes(storageRef, file, { contentType: file.type });
    const mediaUrl = await getDownloadURL(storageRef);
    await setDoc(messageRef, {
      senderUid: me.uid,
      senderName: me.username,
      type: 'image',
      text: '',
      mediaUrl,
      storagePath,
      replyToId: replyTo ? replyTo.id : null,
      roomId: targetRoomId(),
      durationSec: null,
      createdAt: serverTimestamp(),
      editedAt: null,
      readBy: {},
      linkPreview: null,
    });
    cancelReply();
  } catch (err) {
    if (storagePath) deleteObject(ref(storage, storagePath)).catch(() => {});
    showAlert(friendlyError(err));
  }
});

// ---------- 搜尋 ----------
document.getElementById('searchToggleBtn').addEventListener('click', () => {
  const bar = document.getElementById('searchBar');
  bar.classList.toggle('open');
  if (bar.classList.contains('open')) document.getElementById('searchInput').focus();
  else closeSearch();
});
document.getElementById('searchClose').addEventListener('click', closeSearch);

function closeSearch() {
  document.getElementById('searchBar').classList.remove('open');
  const res = document.getElementById('searchResults');
  res.classList.remove('open');
  res.innerHTML = '';
  document.getElementById('searchInput').value = '';
}

async function doSearch() {
  const q = document.getElementById('searchInput').value.trim().toLowerCase();
  const res = document.getElementById('searchResults');
  if (!q || !me) {
    res.classList.remove('open');
    res.innerHTML = '';
    return;
  }
  res.innerHTML = '<div class="search-item">搜尋緊…</div>';
  res.classList.add('open');
  try {
    const snap = await getDocs(query(
      collection(db, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(1000),
    ));
    const results = [];
    snap.forEach((messageDoc) => {
      const msg = normalizeMessage(messageDoc.id, messageDoc.data({ serverTimestamps: 'estimate' }));
      if (msg.type === 'text' && msgInView(msg, currentView) && msg.text.toLowerCase().includes(q)) results.push(msg);
    });

    res.innerHTML = '';
    if (results.length === 0) {
      res.innerHTML = '<div class="search-item">搵唔到相關訊息</div>';
    } else {
      results.slice(0, 50).forEach((msg) => {
        const item = document.createElement('div');
        item.className = 'search-item';
        const meta = document.createElement('div');
        meta.className = 'meta';
        meta.textContent = `${msg.senderName} · ${new Date(msg.created_at).toLocaleString('zh-HK')}`;
        const snippet = document.createElement('div');
        snippet.textContent = msg.text;
        item.appendChild(meta);
        item.appendChild(snippet);
        item.addEventListener('click', async () => {
          let guard = 0;
          while (!messages.has(msg.id) && hasMoreOlder && guard < 20) {
            guard += 1;
            if (!await loadOlderMessages()) break;
          }
          if (messages.has(msg.id)) scrollToMessage(msg.id);
          else showAlert('搵唔到呢則訊息，可能已經刪除');
        });
        res.appendChild(item);
      });
    }
  } catch (err) {
    res.innerHTML = '';
    const item = document.createElement('div');
    item.className = 'search-item';
    item.textContent = friendlyError(err);
    res.appendChild(item);
  }
}
document.getElementById('searchBtn').addEventListener('click', doSearch);
document.getElementById('searchInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') doSearch();
});

// ---------- 登入／登出 ----------
document.getElementById('logoutBtn').addEventListener('click', async () => {
  const uid = me && me.uid;
  stopChatListeners();
  if (uid) {
    try {
      await updateDoc(doc(db, 'members', uid), {
        lastSeenAt: Timestamp.fromMillis(Date.now() - 120000),
      });
    } catch { /* 登出唔好畀心跳更新阻住 */ }
  }
  me = null;
  messages.clear();
  renderedRows.clear();
  renderedDays.clear();
  readQueue.clear();
  list.innerHTML = '';
  usersById.clear();
  cancelReply();
  await signOut(auth).catch(() => {});
  showAuth();
});

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!firebaseConfigReady) return;
  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  loginBtn.disabled = true;
  loginBtn.textContent = '登入緊…';
  document.getElementById('loginError').textContent = '';
  try {
    await signInWithEmailAndPassword(auth, email, password);
    document.getElementById('loginPassword').value = '';
  } catch (err) {
    document.getElementById('loginError').textContent = friendlyError(err);
  } finally {
    loginBtn.disabled = false;
    loginBtn.textContent = '登入';
  }
});

async function handleAuthUser(user) {
  stopChatListeners();
  if (!user) {
    me = null;
    showAuth();
    return;
  }

  try {
    let profile;
    try {
      const profileSnap = await Promise.race([
        getDoc(doc(db, 'members', user.uid)),
        new Promise((_, reject) => setTimeout(
          () => reject(Object.assign(new Error('SDK 讀取逾時'), { code: 'cchat/timeout' })), 6000)),
      ]);
      if (!profileSnap.exists()) {
        throw Object.assign(new Error(`登入成功，但 Firestore members 未有你嘅 profile。請管理員用 UID ${user.uid} 建立 members 文件，或者檢查 Security Rules 有冇 publish。`), { code: 'cchat/no-profile' });
      }
      profile = profileSnap.data();
    } catch (sdkErr) {
      if (sdkErr && sdkErr.code === 'cchat/no-profile') throw sdkErr;
      // SDK channel/cache 卡住：用 REST 後備，唔好卡喺登入頁。
      const rest = await restGetDoc('members/' + user.uid);
      if (!rest.exists) {
        throw Object.assign(new Error(`登入成功，但 Firestore members 未有你嘅 profile。請管理員用 UID ${user.uid} 建立 members 文件，或者檢查 Security Rules 有冇 publish。`), { code: 'cchat/no-profile' });
      }
      profile = rest.data;
    }
    if (!profile.username || !['admin', 'user'].includes(profile.role)) {
      throw Object.assign(new Error('members profile 格式唔正確：username 要有值，role 只可以係 admin 或 user。'), { code: 'cchat/bad-profile' });
    }
    me = {
      uid: user.uid,
      username: profile.username,
      role: profile.role,
      avatarUrl: profile.avatarUrl || null,
      avatarPath: profile.avatarPath || null,
      backgroundUrl: profile.backgroundUrl || null,
      backgroundPath: profile.backgroundPath || null,
      lastSeenAt: profile.lastSeenAt || null,
    };
    document.getElementById('loginError').textContent = '';
    enterChat();
  } catch (err) {
    me = null;
    showAuth();
    const code = err && err.code ? '（' + err.code + '）' : '';
    document.getElementById('loginError').textContent =
      (err.message || friendlyError(err)) + code + ' 請重新整理頁面再試。';
    // 暫時性錯誤（網絡／逾時／權限驗證）唔好登出，保留登入狀態俾用戶重試；
    // 只有 profile 真係唔存在或者格式錯先登出。
    if (err && (err.code === 'cchat/no-profile' || err.code === 'cchat/bad-profile')) {
      await signOut(auth).catch(() => {});
    }
  }
}

watchRoomName();
if (!firebaseConfigReady) {
  showAuth();
} else {
  loginBtn.disabled = true;
  loginBtn.textContent = '載入緊…';
  // 開 app 先停喺 splash 等 auth 狀態：session 未斷直接入聊天室（skip login page，
  // 唔閃登入頁），冇 session 先 showAuth。10 秒都未有結果就先去登入頁，
  // 唔無限卡 splash；之後 auth 有結果仍然會入聊天室，暫時錯誤唔自動登出。
  setTimeout(() => { if (!splashDone) showAuth(); }, 10000);
  onAuthStateChanged(auth, async (user) => {
    await handleAuthUser(user);
    loginBtn.disabled = false;
    loginBtn.textContent = '登入';
  });
}

// ---------- v2.4.0：房間列表／雜物房／資料夾 ----------
function unreadCountFor(view) {
  if (!me) return 0;
  return [...messages.values()].filter((msg) => (
    msgInView(msg, view) && msg.type !== 'system'
    && msg.senderUid !== me.uid && !(msg.readBy && msg.readBy[me.uid])
  )).length;
}
function renderRoomList() {
  const holder = document.getElementById('roomsList');
  if (!holder) return;
  holder.innerHTML = '';
  const addItem = (view, label, kind) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'room-item' + (JSON.stringify(view) === JSON.stringify(currentView) ? ' active' : '');
    const lab = document.createElement('span');
    lab.className = 'room-label';
    lab.textContent = label;
    btn.appendChild(lab);
    const k = document.createElement('span');
    k.className = 'room-kind';
    k.textContent = kind;
    btn.appendChild(k);
    const unread = unreadCountFor(view);
    if (unread > 0) {
      const badge = document.createElement('span');
      badge.className = 'unread-badge';
      badge.textContent = String(unread);
      btn.appendChild(badge);
    }
    btn.addEventListener('click', () => switchView(view));
    holder.appendChild(btn);
  };
  addItem({ kind: 'main' }, roomName, '主房');
  [...topicRooms.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-HK'))
    .forEach((room) => addItem({ kind: 'room', id: room.id }, room.name, '雜物房'));
  folderList.forEach((folder) => addItem({ kind: 'folder', id: folder.id }, '📁 ' + folder.name, '資料夾'));
}
async function ensureViewLoaded() {
  // 房入面載入咗嘅訊息太少就向舊方向掃描載入（資料夾同雜物房都適用，包括舊訊息）。
  let guard = 0;
  while (sortedMessages().length < 50 && hasMoreOlder && guard < 20) {
    guard += 1;
    if (!await loadOlderMessages()) break;
  }
}
function switchView(view) {
  currentView = view;
  cancelReply();
  closeSearch();
  document.getElementById('roomsDrawer').style.display = 'none';
  updateHeaderTitle();
  renderRoomList();
  renderAll();
  list.scrollTop = list.scrollHeight;
  ensureViewLoaded().then(() => { renderAll(); list.scrollTop = list.scrollHeight; });
}
document.getElementById('roomsBtn').addEventListener('click', () => {
  renderRoomList();
  document.getElementById('roomsDrawer').style.display = 'block';
});
document.getElementById('roomsClose').addEventListener('click', () => {
  document.getElementById('roomsDrawer').style.display = 'none';
});
document.getElementById('roomsDrawer').addEventListener('click', (e) => {
  if (e.target.id === 'roomsDrawer') e.target.style.display = 'none';
});
document.getElementById('newRoomBtn').addEventListener('click', async () => {
  if (!me) return;
  const name = await showPrompt('新雜物房叫咩名？', '');
  if (name === null) return;
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 50) { showAlert('房名要 1 至 50 個字'); return; }
  try {
    const roomRef = await addDoc(collection(db, 'rooms'), {
      name: trimmed,
      createdAt: serverTimestamp(),
      createdBy: me.uid,
      updatedAt: serverTimestamp(),
      updatedBy: me.uid,
    });
    switchView({ kind: 'room', id: roomRef.id });
  } catch (err) { showAlert(friendlyError(err)); }
});

// ---------- 資料夾設定（一個資料夾可含多個 domain） ----------
function cleanDomain(raw) {
  return raw.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
}
async function saveFolders(next) {
  try {
    await setDoc(doc(db, 'settings', 'folders'), {
      folders: next, updatedAt: serverTimestamp(), updatedBy: me.uid,
    });
    const status = document.getElementById('foldersStatus');
    status.textContent = '✓ 已儲存，資料夾即時更新（包括舊訊息）';
    status.style.display = 'block';
  } catch (err) { showAlert(friendlyError(err)); }
}
function renderFoldersPanel() {
  const holder = document.getElementById('foldersList');
  if (!holder) return;
  holder.innerHTML = '';
  folderList.forEach((folder) => {
    const box = document.createElement('div');
    box.className = 'folder-box';
    const head = document.createElement('div');
    head.className = 'folder-head';
    const title = document.createElement('span');
    title.textContent = '📁 ' + folder.name;
    head.appendChild(title);
    const rename = document.createElement('button');
    rename.type = 'button'; rename.textContent = '改名';
    rename.addEventListener('click', async () => {
      const next = await showPrompt('資料夾改做咩名？', folder.name);
      if (next === null) return;
      const trimmed = next.trim();
      if (!trimmed || trimmed.length > 50) { showAlert('資料夾名要 1 至 50 個字'); return; }
      saveFolders(folderList.map((f) => (f.id === folder.id ? { ...f, name: trimmed } : f)));
    });
    head.appendChild(rename);
    const delFolder = document.createElement('button');
    delFolder.type = 'button'; delFolder.textContent = '刪除資料夾'; delFolder.className = 'danger-btn';
    delFolder.addEventListener('click', async () => {
      if (!await showConfirm('刪除資料夾「' + folder.name + '」？訊息本身唔會刪。')) return;
      saveFolders(folderList.filter((f) => f.id !== folder.id));
    });
    head.appendChild(delFolder);
    box.appendChild(head);
    (folder.domains || []).forEach((domain) => {
      const row = document.createElement('div');
      row.className = 'domain-row';
      const label = document.createElement('span');
      label.textContent = domain;
      row.appendChild(label);
      const del = document.createElement('button');
      del.type = 'button'; del.textContent = '移除';
      del.addEventListener('click', () => saveFolders(folderList.map((f) => (
        f.id === folder.id ? { ...f, domains: f.domains.filter((d) => d !== domain) } : f
      ))));
      row.appendChild(del);
      box.appendChild(row);
    });
    const addRow = document.createElement('div');
    addRow.className = 'field-row';
    const input = document.createElement('input');
    input.placeholder = '加 domain，例如 youtube.com';
    input.autocomplete = 'off';
    const add = document.createElement('button');
    add.type = 'button'; add.textContent = '加入';
    add.addEventListener('click', () => {
      const raw = cleanDomain(input.value);
      if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(raw)) { showAlert('Domain 格式唔啱，例如 youtube.com'); return; }
      if ((folder.domains || []).includes(raw)) { showAlert('呢個 domain 已經喺呢個資料夾入面'); return; }
      if ((folder.domains || []).length >= 20) { showAlert('每個資料夾最多 20 個 domain'); return; }
      input.value = '';
      saveFolders(folderList.map((f) => (
        f.id === folder.id ? { ...f, domains: [...(f.domains || []), raw] } : f
      )));
    });
    addRow.appendChild(input);
    addRow.appendChild(add);
    box.appendChild(addRow);
    holder.appendChild(box);
  });
}
// 後台係真連結 <a href="admin.html">，唔靠 JS 跳轉，避免快取錯配變死掣。
document.getElementById('foldersBtn').addEventListener('click', () => {
  closeSettingsMenu();
  document.getElementById('foldersStatus').style.display = 'none';
  renderFoldersPanel();
  document.getElementById('foldersOverlay').style.display = 'flex';
});
document.getElementById('foldersClose').addEventListener('click', () => {
  document.getElementById('foldersOverlay').style.display = 'none';
});
document.getElementById('foldersOverlay').addEventListener('click', (e) => {
  if (e.target.id === 'foldersOverlay') e.target.style.display = 'none';
});
document.getElementById('folderAdd').addEventListener('click', () => {
  const name = document.getElementById('folderNameInput').value.trim();
  if (!name || name.length > 50) { showAlert('資料夾名要 1 至 50 個字'); return; }
  if (folderList.length >= 20) { showAlert('最多 20 個資料夾'); return; }
  document.getElementById('folderNameInput').value = '';
  const id = 'folder-' + Date.now().toString(36);
  saveFolders([...folderList, { id, name, domains: [] }]);
});

// ---------- v2.4.0：Pin（全局上限 3 條，兩邊同步） ----------
async function refreshPinnedMessages() {
  const next = new Map();
  for (const id of pinnedIds) {
    if (messages.has(id)) { next.set(id, messages.get(id)); continue; }
    try {
      const snap = await getDoc(doc(db, 'messages', id));
      if (snap.exists()) next.set(id, normalizeMessage(id, snap.data({ serverTimestamps: 'estimate' })));
    } catch { /* 讀唔到就當已刪除顯示 */ }
  }
  pinnedMessages = next;
}
function pinSnippet(msg) {
  if (!msg) return '（訊息已刪除）';
  if (msg.type === 'image') return msg.senderName + '：圖片';
  if (msg.type === 'voice') return msg.senderName + '：🎤 語音訊息';
  return msg.senderName + '：' + msg.text;
}
function renderPinBar() {
  const bar = document.getElementById('pinBar');
  if (!pinnedIds.length) { bar.style.display = 'none'; return; }
  bar.style.display = 'flex';
  const msg = pinnedMessages.get(pinnedIds[pinIndex]);
  document.getElementById('pinText').textContent = pinSnippet(msg);
  document.getElementById('pinCount').textContent = (pinIndex + 1) + '/' + pinnedIds.length;
  document.getElementById('pinPrev').style.display = pinnedIds.length > 1 ? '' : 'none';
  document.getElementById('pinNext').style.display = pinnedIds.length > 1 ? '' : 'none';
}
async function savePins(next) {
  await setDoc(doc(db, 'settings', 'pins'), {
    messageIds: next, updatedAt: serverTimestamp(), updatedBy: me.uid,
  });
}
async function togglePin(msg) {
  if (!me) return;
  try {
    if (pinnedIds.includes(msg.id)) {
      await savePins(pinnedIds.filter((id) => id !== msg.id));
    } else if (pinnedIds.length >= 3) {
      showAlert('最多 pin 3 條，請先取消置頂一條');
    } else {
      await savePins([...pinnedIds, msg.id]);
    }
  } catch (err) { showAlert(friendlyError(err)); }
}
document.getElementById('pinPrev').addEventListener('click', () => {
  pinIndex = (pinIndex - 1 + pinnedIds.length) % pinnedIds.length;
  renderPinBar();
});
document.getElementById('pinNext').addEventListener('click', () => {
  pinIndex = (pinIndex + 1) % pinnedIds.length;
  renderPinBar();
});
document.getElementById('pinRemove').addEventListener('click', async () => {
  const id = pinnedIds[pinIndex];
  if (!id || !me) return;
  try { await savePins(pinnedIds.filter((x) => x !== id)); } catch (err) { showAlert(friendlyError(err)); }
});
document.getElementById('pinText').addEventListener('click', async () => {
  const id = pinnedIds[pinIndex];
  const msg = pinnedMessages.get(id);
  if (!msg) { showAlert('呢則訊息已經刪除'); return; }
  const view = (msg.roomId || 'main') === 'main' ? { kind: 'main' } : { kind: 'room', id: msg.roomId };
  if (JSON.stringify(view) !== JSON.stringify(currentView)) switchView(view);
  let guard = 0;
  while (!messages.has(id) && hasMoreOlder && guard < 20) {
    guard += 1;
    if (!await loadOlderMessages()) break;
  }
  if (messages.has(id)) { renderAll(); scrollToMessage(id); }
  else showAlert('搵唔到呢則訊息，可能已經刪除');
});

// ---------- v2.4.0：語音訊息 ----------
let mediaRecorder = null;
let recordChunks = [];
let recordStartedAt = 0;
let recordTimer = null;
let recordCancelled = false;
function pickAudioMime() {
  const candidates = [
    ['audio/mp4', 'm4a'],
    ['audio/x-m4a', 'm4a'],
    ['audio/webm;codecs=opus', 'webm'],
    ['audio/webm', 'webm'],
    ['audio/ogg;codecs=opus', 'ogg'],
  ];
  for (const [mime, ext] of candidates) {
    if (window.MediaRecorder && MediaRecorder.isTypeSupported(mime)) return { mime, ext };
  }
  return { mime: '', ext: 'm4a' };
}
function stopRecordingUI() {
  document.getElementById('recordBar').style.display = 'none';
  if (recordTimer) clearInterval(recordTimer);
  recordTimer = null;
}
document.getElementById('voiceBtn').addEventListener('click', async () => {
  if (!me) return;
  if (!navigator.mediaDevices || !window.MediaRecorder) {
    showAlert('呢個瀏覽器唔支援錄音');
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const { mime } = pickAudioMime();
    mediaRecorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    recordChunks = [];
    recordCancelled = false;
    mediaRecorder.addEventListener('dataavailable', (e) => { if (e.data.size) recordChunks.push(e.data); });
    mediaRecorder.addEventListener('stop', async () => {
      stream.getTracks().forEach((t) => t.stop());
      const durationSec = Math.max(1, Math.min(120, Math.round((Date.now() - recordStartedAt) / 1000)));
      stopRecordingUI();
      if (recordCancelled || !recordChunks.length) return;
      const { ext } = pickAudioMime();
      const blobType = (mediaRecorder.mimeType || 'audio/mp4').split(';')[0];
      const blob = new Blob(recordChunks, { type: blobType });
      if (blob.size > 10 * 1024 * 1024) { showAlert('錄音檔案太大'); return; }
      let storagePath = null;
      try {
        const messageRef = doc(collection(db, 'messages'));
        storagePath = 'voice/' + me.uid + '/' + messageRef.id + '.' + ext;
        const storageRef = ref(storage, storagePath);
        await uploadBytes(storageRef, blob, { contentType: blobType });
        const mediaUrl = await getDownloadURL(storageRef);
        await setDoc(messageRef, {
          senderUid: me.uid,
          senderName: me.username,
          type: 'voice',
          text: '',
          mediaUrl,
          storagePath,
          replyToId: replyTo ? replyTo.id : null,
          roomId: targetRoomId(),
          durationSec,
          createdAt: serverTimestamp(),
          editedAt: null,
          readBy: {},
          linkPreview: null,
        });
        cancelReply();
      } catch (err) {
        if (storagePath) deleteObject(ref(storage, storagePath)).catch(() => {});
        showAlert(friendlyError(err));
      }
    });
    mediaRecorder.start();
    recordStartedAt = Date.now();
    document.getElementById('recordTime').textContent = '0:00';
    document.getElementById('recordBar').style.display = 'flex';
    recordTimer = setInterval(() => {
      const sec = Math.floor((Date.now() - recordStartedAt) / 1000);
      document.getElementById('recordTime').textContent = fmtDuration(sec);
      if (sec >= 120 && mediaRecorder && mediaRecorder.state === 'recording') mediaRecorder.stop();
    }, 250);
  } catch {
    showAlert('開唔到咪高峰，請檢查瀏覽器權限');
  }
});
document.getElementById('recordCancel').addEventListener('click', () => {
  recordCancelled = true;
  if (mediaRecorder && mediaRecorder.state === 'recording') mediaRecorder.stop();
  else stopRecordingUI();
});
document.getElementById('recordSend').addEventListener('click', () => {
  if (mediaRecorder && mediaRecorder.state === 'recording') mediaRecorder.stop();
});

// ---------- v2.4.0：Web Push 通知 ----------
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
function endpointDocId(uid, endpoint) {
  let h = 0;
  for (const c of endpoint) h = ((h * 31) + c.charCodeAt(0)) >>> 0;
  return uid + '_' + h.toString(16);
}
async function savePushSubscription(subscription) {
  const json = subscription.toJSON();
  await setDoc(doc(db, 'pushSubscriptions', endpointDocId(me.uid, json.endpoint)), {
    uid: me.uid,
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
    userAgent: navigator.userAgent.slice(0, 512),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }, { merge: true });
}
async function subscribePush() {
  const registration = await navigator.serviceWorker.register('sw.js', { scope: './' });
  await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
  }
  await savePushSubscription(subscription);
  return subscription;
}
async function refreshPushSubscription() {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    if (Notification.permission !== 'granted') return;
    await subscribePush();
  } catch { /* 背景刷新失敗唔打擾用戶 */ }
}
async function enableNotifications() {
  if (!me) return false;
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    showAlert(isIOS && !standalone
      ? 'iPhone 要先用 Safari「分享 → 加入主畫面」，再由主畫面圖示開 CChat，先開到通知。'
      : '呢個瀏覽器唔支援 Web Push 通知。');
    return false;
  }
  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      showAlert('通知權限未允許。iPhone 請去「設定 → 通知 → CChat」開返「允許通知」。');
      return false;
    }
    await subscribePush();
    try { localStorage.removeItem(NOTIFY_PROMPT_SNOOZE_KEY); } catch { /* ignore */ }
    showAlert('✓ 通知已開啟。對方 send 訊息而你冇開住 CChat 嗰陣，會收到通知。');
    return true;
  } catch (err) {
    showAlert('開啟通知失敗：' + friendlyError(err));
    return false;
  }
}
document.getElementById('notifyBtn').addEventListener('click', async () => {
  closeSettingsMenu();
  await enableNotifications();
});

// ---------- 提早提示開啟通知 ----------
// 狀態判斷（純邏輯）：
// - 已訂閱 → none（唔提示）
// - iOS 未加入主畫面（唔支援 Push）→ install（提示加入主畫面步驟）
// - permission denied → denied（提示去系統設定，唔重複彈系統窗）
// - 其餘未開啟（default，或 granted 但未訂閱）→ enable（一撳訂閱）
function notificationPromptState({ isIOS, standalone, supported, permission, subscribed }) {
  if (subscribed) return 'none';
  if (!supported) return isIOS && !standalone ? 'install' : 'none';
  if (permission === 'denied') return 'denied';
  if (permission === 'granted') return 'enable';
  return 'enable';
}
const NOTIFY_PROMPT_SNOOZE_KEY = 'cchatNotifyPromptSnoozeUntil';
const NOTIFY_PROMPT_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000; // 「稍後」後 7 日唔再彈
let notifyPromptShownThisSession = false;
function snoozeNotifyPrompt() {
  try {
    localStorage.setItem(NOTIFY_PROMPT_SNOOZE_KEY, String(Date.now() + NOTIFY_PROMPT_SNOOZE_MS));
  } catch { /* localStorage 唔可用就淨係今次唔彈 */ }
}
async function maybePromptNotification() {
  if (!me || notifyPromptShownThisSession) return;
  if (document.getElementById('modalOverlay').style.display === 'flex') return;
  try {
    const until = Number(localStorage.getItem(NOTIFY_PROMPT_SNOOZE_KEY) || 0);
    if (until > Date.now()) return;
  } catch { /* ignore */ }
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const permission = supported ? Notification.permission : 'default';
  let subscribed = false;
  if (supported && permission === 'granted') {
    try {
      const registration = await navigator.serviceWorker.getRegistration('./');
      subscribed = !!(registration && await registration.pushManager.getSubscription());
    } catch { /* 當未訂閱處理 */ }
  }
  const state = notificationPromptState({ isIOS, standalone, supported, permission, subscribed });
  if (state === 'none' || !me) return;
  notifyPromptShownThisSession = true;
  if (state === 'install') {
    await openModal({
      title: '開啟通知',
      message: '想收到對方訊息通知，要先將 CChat 加入主畫面：\n1. 撳 Safari 下面嘅「分享」掣\n2. 揀「加入主畫面」\n3. 之後用主畫面圖示開 CChat，再撳「開啟通知」',
      confirmText: '知道了',
      cancelText: '稍後',
    });
    snoozeNotifyPrompt();
  } else if (state === 'denied') {
    await openModal({
      title: '通知未開啟',
      message: 'CChat 通知權限俾系統擋住咗。請去 iPhone「設定 → 通知 → CChat」，開返「允許通知」，之後返嚟設定撳「開啟通知」。',
      confirmText: '好',
      cancelText: '稍後',
    });
    snoozeNotifyPrompt();
  } else {
    const ok = await openModal({
      title: '開啟通知？',
      message: '開啟後，對方 send 訊息而你冇開住 CChat 嗰陣，會收到通知，唔使成日入嚟睇。',
      confirmText: '開啟通知',
      cancelText: '稍後',
    });
    if (ok) await enableNotifications();
    else snoozeNotifyPrompt();
  }
}
