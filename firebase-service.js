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
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app-check.js';
import { firebaseConfig, firebaseConfigReady } from './firebase-config.js';

export const APP_VERSION = '2.4.2';
export { firebaseConfigReady };

export const app = firebaseConfigReady ? initializeApp(firebaseConfig) : null;
if (app) {
  try {
    // App Check（Fraud Defense / reCAPTCHA Enterprise 隱形驗證）：證明請求嚟自真網站，
    // 擋 script 撞密碼。site key 係公開值。先監察模式：Console 未開強制執行之前，
    // 驗證失敗都唔會擋正常登入；確認 Bill 同 Annb 登入正常先開強制。
    initializeAppCheck(app, {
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
