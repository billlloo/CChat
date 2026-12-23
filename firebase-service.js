import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import { getStorage } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-storage.js';
import { getFunctions } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-functions.js';
import {
  getToken as getAppCheckToken,
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app-check.js';
import { firebaseConfig, firebaseConfigReady } from './firebase-config.js';

export const APP_VERSION = '2.5.0';
export { firebaseConfigReady };

export const app = firebaseConfigReady ? initializeApp(firebaseConfig) : null;
let appCheck = null;
if (app) {
  try {
    // App Check（Fraud Defense / reCAPTCHA Enterprise 隱形驗證）：證明請求嚟自真網站，
    // 擋 script 撞密碼。site key 係公開值。先監察模式：Console 未開強制執行之前，
    // 驗證失敗都唔會擋正常登入；確認兩位成員登入正常先開強制。
    appCheck = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider('6LeuUUwuAAAAAJkHCRb9vXvdK4XuGmUcrN_CJs-F'),
      isTokenAutoRefreshEnabled: true,
    });
  } catch {
    // App Check 初始化失敗唔好阻住登入；監察模式下照常運作。
  }
}
export const auth = app ? getAuth(app) : null;
function createDb() {
  if (!app) return null;
  try {
    // 離線快取：冇網重新整理都睇到舊訊息，離線傳送會排隊，返網自動補發。
    // 多分頁管理器令幾個分頁可以同時開；瀏覽器唔支援 IndexedDB 時退回一般模式。
    return initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  } catch {
    return getFirestore(app);
  }
}
export const db = createDb();
export const storage = app ? getStorage(app) : null;
export const functions = app ? getFunctions(app, 'asia-east2') : null;


// Firestore REST 後備讀取：SDK persistent cache / channel 卡住嗰陣（例如主頁跳去後台
// 舊頁揸住 multi-tab lock），REST 唔經 SDK cache 同 channel，可以直接攞到數據。
// 用登入 token + App Check token，Security Rules 照樣生效。
function parseRestValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return new Date(v.timestampValue);
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(parseRestValue);
  if ('mapValue' in v) return parseRestFields(v.mapValue.fields || {});
  return null;
}
function parseRestFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields || {})) out[k] = parseRestValue(v);
  return out;
}
async function restFetch(path) {
  const user = auth && auth.currentUser;
  if (!user) { const e = new Error('未登入'); e.code = 'rest/no-user'; throw e; }
  const headers = { Authorization: 'Bearer ' + await user.getIdToken() };
  if (appCheck) {
    try { headers['X-Firebase-AppCheck'] = (await getAppCheckToken(appCheck, false)).token; } catch { /* 冇 token 就照試 */ }
  }
  const url = 'https://firestore.googleapis.com/v1/projects/' + firebaseConfig.projectId
    + '/databases/(default)/documents/' + path;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, { headers, signal: ctrl.signal });
    if (res.status === 404) return null;
    if (!res.ok) {
      const e = new Error('REST 讀取失敗 HTTP ' + res.status);
      e.code = 'rest/http-' + res.status;
      throw e;
    }
    return await res.json();
  } catch (err) {
    if (err && err.name === 'AbortError') { const e = new Error('REST 讀取逾時'); e.code = 'rest/timeout'; throw e; }
    throw err;
  } finally { clearTimeout(timer); }
}
export async function restGetDoc(path) {
  const json = await restFetch(path);
  if (!json) return { exists: false, data: null };
  return { exists: true, data: parseRestFields(json.fields) };
}
export async function restListCollection(path, pageSize = 100) {
  const json = await restFetch(path + '?pageSize=' + pageSize);
  const docs = (json && json.documents) || [];
  return docs.map((d) => ({ id: d.name.split('/').pop(), data: parseRestFields(d.fields) }));
}
// REST 查詢訊息（v2.4.7）：主頁 onSnapshot 卡住嗰陣攞初始對話，唔經 SDK channel/cache。
// beforeMs 有值就攞嗰個時間之前嘅舊訊息（分頁後備）。登入 token + App Check，Rules 照生效。
export async function restQueryMessages({ limit: pageLimit = 200, beforeMs = null } = {}) {
  const structuredQuery = {
    from: [{ collectionId: 'messages' }],
    orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
    limit: pageLimit,
  };
  if (beforeMs) {
    structuredQuery.where = {
      fieldFilter: {
        field: { fieldPath: 'createdAt' },
        op: 'LESS_THAN',
        value: { timestampValue: new Date(beforeMs).toISOString() },
      },
    };
  }
  const url = 'https://firestore.googleapis.com/v1/projects/' + firebaseConfig.projectId
    + '/databases/(default)/documents:runQuery';
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const res = await fetchWithTimeout(url, {
    method: 'POST', headers, body: JSON.stringify({ structuredQuery }),
  }, 15000, 'REST 讀取對話');
  const rows = await res.json();
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => row && row.document)
    .map((row) => ({
      id: row.document.name.split('/').pop(),
      data: parseRestFields(row.document.fields),
    }));
}

// REST 寫入後備（v2.4.7）：同 REST 讀取同一原因——SDK channel/cache 卡住嗰陣
// uploadBytes/setDoc 會無限等、畫面冇任何反應。REST 唔經 SDK，另加逾時，
// 失敗即刻有 error code 顯示。Security Rules 同 App Check 照樣生效。
async function authHeaders(extra) {
  const user = auth && auth.currentUser;
  if (!user) { const e = new Error('未登入'); e.code = 'rest/no-user'; throw e; }
  const headers = { Authorization: 'Bearer ' + await user.getIdToken(), ...(extra || {}) };
  if (appCheck) {
    try { headers['X-Firebase-AppCheck'] = (await getAppCheckToken(appCheck, false)).token; } catch { /* 冇 token 就照試 */ }
  }
  return headers;
}
async function fetchWithTimeout(url, options, ms, label) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal });
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.text()).slice(0, 200); } catch { /* ignore */ }
      const e = new Error(label + '失敗 HTTP ' + res.status + (detail ? '：' + detail : ''));
      e.code = res.status === 401 || res.status === 403 ? 'permission-denied' : 'rest/http-' + res.status;
      throw e;
    }
    return res;
  } catch (err) {
    if (err && err.name === 'AbortError') {
      const e = new Error(label + '逾時（' + Math.round(ms / 1000) + ' 秒），請檢查網絡後再試。');
      e.code = 'rest/timeout';
      throw e;
    }
    throw err;
  } finally { clearTimeout(timer); }
}
// 上傳檔案去 Storage（REST media upload），回傳 download URL。
export async function restUploadStorage(path, file) {
  const bucket = firebaseConfig.storageBucket;
  const url = 'https://firebasestorage.googleapis.com/v0/b/' + bucket
    + '/o?uploadType=media&name=' + encodeURIComponent(path);
  const headers = await authHeaders({ 'Content-Type': file.type });
  const res = await fetchWithTimeout(url, { method: 'POST', headers, body: file }, 30000, '上傳圖片');
  const json = await res.json();
  const token = String(json.downloadTokens || '').split(',')[0];
  return 'https://firebasestorage.googleapis.com/v0/b/' + bucket + '/o/'
    + encodeURIComponent(path) + '?alt=media' + (token ? '&token=' + token : '');
}
export async function restDeleteStorage(path) {
  const bucket = firebaseConfig.storageBucket;
  const url = 'https://firebasestorage.googleapis.com/v0/b/' + bucket
    + '/o/' + encodeURIComponent(path);
  const headers = await authHeaders();
  await fetchWithTimeout(url, { method: 'DELETE', headers }, 15000, '刪除舊圖');
}
// 寫一份文件（字串欄位 + 一個 server time 欄位），用 commit transform
// setToServerValue，令 Rules 入面 updatedAt == request.time 成立。
export async function restSetDocWithServerTime(path, stringFields, serverTimeField) {
  const fields = {};
  for (const [k, v] of Object.entries(stringFields)) fields[k] = { stringValue: String(v) };
  const url = 'https://firestore.googleapis.com/v1/projects/' + firebaseConfig.projectId
    + '/databases/(default)/documents:commit';
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const body = JSON.stringify({
    writes: [{
      update: {
        name: 'projects/' + firebaseConfig.projectId + '/databases/(default)/documents/' + path,
        fields,
      },
      updateTransforms: [{ fieldPath: serverTimeField, setToServerValue: 'REQUEST_TIME' }],
    }],
  });
  await fetchWithTimeout(url, { method: 'POST', headers, body }, 15000, '寫入設定');
}
