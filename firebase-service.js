import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import { getStorage } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-storage.js';
import { firebaseConfig, firebaseConfigReady } from './firebase-config.js';

export const APP_VERSION = '2.2.0';
export { firebaseConfigReady };

export const app = firebaseConfigReady ? initializeApp(firebaseConfig) : null;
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
