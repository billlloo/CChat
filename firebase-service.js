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

export const APP_VERSION = '2.4.6';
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
export async function restListCollection(path) {
  const json = await restFetch(path + '?pageSize=100');
  const docs = (json && json.documents) || [];
  return docs.map((d) => ({ id: d.name.split('/').pop(), data: parseRestFields(d.fields) }));
}
