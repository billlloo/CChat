// Firebase web config：喺 Firebase Console 建立 Web app 之後，
// 將成個 firebaseConfig 物件貼嚟取代下面啲 REPLACE_ 值。
// 呢啲值係公開嘅 app 識別資料，唔係密碼；真正保安靠 Authentication + Security Rules。
// 千祈唔好將 service account key、private key 或任何密碼放喺呢度。
export const firebaseConfig = {
  apiKey: 'REPLACE_API_KEY',
  authDomain: 'REPLACE_PROJECT_ID.firebaseapp.com',
  projectId: 'REPLACE_PROJECT_ID',
  storageBucket: 'REPLACE_PROJECT_ID.firebasestorage.app',
  messagingSenderId: 'REPLACE_MESSAGING_SENDER_ID',
  appId: 'REPLACE_APP_ID',
};

export const firebaseConfigReady = Object.values(firebaseConfig)
  .every((value) => typeof value === 'string' && value && !value.startsWith('REPLACE_'));
