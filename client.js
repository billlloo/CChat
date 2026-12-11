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
  Timestamp,
  updateDoc,
  writeBatch,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytes,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-storage.js';
import { auth, db, storage, firebaseConfigReady } from './firebase-service.js';

let me = null; // { uid, username, role, avatarUrl, avatarPath, backgroundUrl, backgroundPath, lastSeenAt }
let roomName = '私人 Chatroom';
let usersById = new Map();
let replyTo = null;
let unsubscribers = [];
let heartbeatTimer = null;
let presenceTimer = null;
let markingRead = false;

const messages = new Map();
const authWrap = document.getElementById('authWrap');
const configBox = document.getElementById('configBox');
const loginBox = document.getElementById('loginBox');
const chatWrap = document.getElementById('chatWrap');
const list = document.getElementById('messages');
const form = document.getElementById('input');
const emojiPanel = document.getElementById('emojiPanel');
const loginBtn = document.getElementById('loginBtn');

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
  document.getElementById('roomName').textContent = roomName;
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
  authWrap.style.display = 'none';
  chatWrap.style.display = 'flex';
  document.getElementById('adminLink').style.display = me.role === 'admin' ? 'inline' : 'none';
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
      document.getElementById('adminLink').style.display = me.role === 'admin' ? 'inline' : 'none';
      renderPartnerAvatar();
      applyBackground();
    }
    renderPresence();
    if (profileChanged) renderAll();
  }, (err) => {
    document.getElementById('presenceText').textContent = friendlyError(err);
  }));

  const messagesQuery = query(collection(db, 'messages'), orderBy('createdAt', 'desc'), limit(100));
  unsubscribers.push(onSnapshot(messagesQuery, (snap) => {
    messages.clear();
    snap.forEach((messageDoc) => {
      const data = messageDoc.data({ serverTimestamps: 'estimate' });
      messages.set(messageDoc.id, normalizeMessage(messageDoc.id, data));
    });
    renderAll();
    markAsRead();
  }, (err) => {
    document.getElementById('presenceText').textContent = friendlyError(err);
  }));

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
    createdAtMs,
    created_at: new Date(createdAtMs).toISOString(),
    editedAtMs,
    readBy: data.readBy || {},
  };
}

function isReadByOther(msg) {
  return Object.keys(msg.readBy || {}).some((uid) => uid !== me.uid);
}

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

function applyBackground() {
  if (!me) return;
  list.style.backgroundImage = me.backgroundUrl ? `url("${me.backgroundUrl}")` : '';
}

function validateImage(file, maxBytes) {
  if (!file) throw new Error('未揀圖片');
  if (!IMAGE_TYPES[file.type]) throw new Error('只接受 JPG、PNG、GIF 或 WebP 圖片');
  if (file.size > maxBytes) throw new Error(`圖片太大，最多 ${Math.round(maxBytes / 1024 / 1024)}MB`);
  return IMAGE_TYPES[file.type];
}

document.getElementById('changeAvatarBtn').addEventListener('click', () => {
  closeSettingsMenu();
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
    alert(friendlyError(err));
  }
});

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

async function renameUser(target) {
  if (!me || !target) return;
  const next = prompt(`將${target.uid === me.uid ? '自己' : target.username}嘅名稱改做咩？`, target.username);
  if (next === null) return;
  const trimmed = next.trim();
  if (!trimmed || trimmed.length > 30) {
    alert('名稱要 1 至 30 個字');
    return;
  }
  if (trimmed === target.username) return;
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
      createdAt: serverTimestamp(),
      editedAt: null,
      readBy: {},
    });
  } catch (err) {
    alert(friendlyError(err));
  }
}
document.getElementById('renameSelfBtn').addEventListener('click', () => {
  closeSettingsMenu();
  renameUser(me);
});
document.getElementById('renamePartnerBtn').addEventListener('click', () => {
  closeSettingsMenu();
  const partner = partnerUser();
  if (!partner) {
    alert('未搵到對方用戶');
    return;
  }
  renameUser(partner);
});

document.getElementById('changeBackgroundBtn').addEventListener('click', () => {
  closeSettingsMenu();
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
    const oldPath = me.backgroundPath;
    await updateDoc(doc(db, 'members', me.uid), { backgroundUrl, backgroundPath: uploadedPath });
    me.backgroundUrl = backgroundUrl;
    me.backgroundPath = uploadedPath;
    applyBackground();
    if (oldPath && oldPath !== uploadedPath) deleteObject(ref(storage, oldPath)).catch(() => {});
  } catch (err) {
    if (uploadedPath) deleteObject(ref(storage, uploadedPath)).catch(() => {});
    alert(friendlyError(err));
  }
});
document.getElementById('resetBackgroundBtn').addEventListener('click', async () => {
  closeSettingsMenu();
  if (!me || !me.backgroundUrl) return;
  const oldPath = me.backgroundPath;
  try {
    await updateDoc(doc(db, 'members', me.uid), { backgroundUrl: null, backgroundPath: null });
    me.backgroundUrl = null;
    me.backgroundPath = null;
    applyBackground();
    if (oldPath) deleteObject(ref(storage, oldPath)).catch(() => {});
  } catch (err) {
    alert(friendlyError(err));
  }
});

// ---------- 房名 ----------
document.getElementById('roomName').addEventListener('click', async () => {
  if (!me) return;
  const next = prompt('改房名做咩？', roomName);
  if (next === null) return;
  const trimmed = next.trim();
  if (!trimmed || trimmed.length > 50) {
    alert('房名要 1 至 50 個字');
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
    alert(friendlyError(err));
  }
});

// ---------- 訊息顯示 ----------
function fmtTime(iso) {
  return new Date(iso).toLocaleTimeString('zh-HK', { hour: '2-digit', minute: '2-digit' });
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
function sortedMessages() {
  return [...messages.values()].sort((a, b) => (
    a.createdAtMs - b.createdAtMs || a.id.localeCompare(b.id)
  ));
}

function renderAll() {
  if (!me) return;
  const wasAtBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  const prevTop = list.scrollTop;
  list.innerHTML = '';
  let prev = null;
  sortedMessages().forEach((msg) => {
    if (!prev || !sameDay(msg.created_at, prev.created_at)) {
      const sep = document.createElement('div');
      sep.className = 'day-sep';
      const span = document.createElement('span');
      span.textContent = fmtDay(msg.created_at);
      sep.appendChild(span);
      list.appendChild(sep);
    }
    list.appendChild(buildRow(msg, shouldShowTime(msg, prev)));
    prev = msg;
  });
  if (wasAtBottom) list.scrollTop = list.scrollHeight;
  else list.scrollTop = prevTop;
}

function quoteSnippet(msg) {
  if (!msg) return '原訊息';
  if (msg.type === 'image') return '圖片';
  return msg.text.length > 40 ? msg.text.slice(0, 40) + '…' : msg.text;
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
  } else {
    const text = document.createElement('div');
    text.className = 'text';
    text.textContent = msg.text;
    bubble.appendChild(text);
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
    r.textContent = read ? '✓✓' : '✓';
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

async function markAsRead() {
  if (!me || markingRead || document.visibilityState !== 'visible') return;
  const unread = [...messages.values()].filter((msg) => (
    msg.senderUid !== me.uid && !(msg.readBy && msg.readBy[me.uid])
  ));
  if (unread.length === 0) return;
  markingRead = true;
  try {
    const batch = writeBatch(db);
    unread.slice(0, 400).forEach((msg) => {
      batch.update(doc(db, 'messages', msg.id), { [`readBy.${me.uid}`]: serverTimestamp() });
    });
    await batch.commit();
  } catch {
    // 已讀更新失敗唔好阻住聊天；下次收到 snapshot 或返到前景會再試。
  } finally {
    markingRead = false;
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    heartbeat();
    markAsRead();
  }
});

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
  const text = prompt('編輯訊息：', msg.text);
  if (text === null) return;
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 2000) {
    alert('訊息要 1 至 2000 個字');
    return;
  }
  try {
    await updateDoc(doc(db, 'messages', msg.id), {
      text: trimmed,
      editedAt: serverTimestamp(),
    });
  } catch (err) {
    alert(friendlyError(err));
  }
}

async function deleteMessage(msg) {
  if (!confirm('確定刪除呢則訊息？')) return;
  try {
    await deleteDoc(doc(db, 'messages', msg.id));
    if (replyTo && replyTo.id === msg.id) cancelReply();
    if (msg.storagePath) {
      deleteObject(ref(storage, msg.storagePath)).catch(() => {});
    }
  } catch (err) {
    alert(friendlyError(err));
  }
}

// ---------- 傳送 ----------
async function sendText() {
  const text = form.value.trim();
  if (!text || !me) return;
  if (text.length > 2000) {
    alert('訊息最多 2000 個字');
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
      createdAt: serverTimestamp(),
      editedAt: null,
      readBy: {},
    });
  } catch (err) {
    form.value = text;
    alert(friendlyError(err));
  }
}
document.getElementById('sendBtn').addEventListener('click', sendText);
form.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    sendText();
  }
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
      createdAt: serverTimestamp(),
      editedAt: null,
      readBy: {},
    });
    cancelReply();
  } catch (err) {
    if (storagePath) deleteObject(ref(storage, storagePath)).catch(() => {});
    alert(friendlyError(err));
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
      if (msg.type === 'text' && msg.text.toLowerCase().includes(q)) results.push(msg);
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
        item.addEventListener('click', () => {
          if (messages.has(msg.id)) scrollToMessage(msg.id);
          else alert('呢則訊息唔喺而家顯示嘅範圍（只載入最近 100 則）');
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
    const profileSnap = await getDoc(doc(db, 'members', user.uid));
    if (!profileSnap.exists()) {
      throw new Error(`登入成功，但 Firestore members 未有你嘅 profile。請管理員用 UID ${user.uid} 建立 members 文件，或者檢查 Security Rules 有冇 publish。`);
    }
    const profile = profileSnap.data();
    if (!profile.username || !['admin', 'user'].includes(profile.role)) {
      throw new Error('members profile 格式唔正確：username 要有值，role 只可以係 admin 或 user。');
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
    document.getElementById('loginError').textContent = err.message || friendlyError(err);
    await signOut(auth).catch(() => {});
  }
}

showAuth();
watchRoomName();
if (firebaseConfigReady) {
  loginBtn.disabled = true;
  loginBtn.textContent = '載入緊…';
  onAuthStateChanged(auth, async (user) => {
    await handleAuthUser(user);
    loginBtn.disabled = false;
    loginBtn.textContent = '登入';
  });
}
