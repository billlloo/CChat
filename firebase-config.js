// Firebase web config：喺 Firebase Console 建立 Web app 之後，
// 將成個 firebaseConfig 物件貼嚟取代下面啲 REPLACE_ 值。
// 呢啲值係公開嘅 app 識別資料，唔係密碼；真正保安靠 Authentication + Security Rules。
// 千祈唔好將 service account key、private key 或任何密碼放喺呢度。
export const firebaseConfig = {
  apiKey: "AIzaSyD0SxtGLVxnO74FF8OVHPvGwamnTN35wDo",
  authDomain: "cchat-881d2.firebaseapp.com",
  projectId: "cchat-881d2",
  storageBucket: "cchat-881d2.firebasestorage.app",
  messagingSenderId: "511358413837",
  appId: "1:511358413837:web:152427c4a443693f227944",
  measurementId: "G-3NFD0ZC7B6"
};

export const firebaseConfigReady = Object.values(firebaseConfig)
  .every((value) => typeof value === 'string' && value && !value.startsWith('REPLACE_'));
