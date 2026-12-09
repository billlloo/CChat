# CChat — 私人 Chatroom v2.0.0

兩個人用嘅私人聊天室。前端係靜態網站，部署喺 GitHub Pages；登入、訊息同圖片分別用 Firebase Authentication、Cloud Firestore 同 Cloud Storage。舊訊息唔遷移，呢個版本由零開始。

- 網站：`https://billlloo.github.io/CChat/`
- 前端 repo：`billlloo/CChat`（public）
- 舊 Node.js／SQLite 版保留喺 private repo `billlloo/Private-Chat` 做 fallback

## 架構

- `index.html`、`style.css`、`client.js`：聊天室
- `admin.html`、`admin.css`、`admin.js`：管理員頁（睇用戶、清走對話）
- `firebase-config.js`：Firebase web config
- `firebase-service.js`：初始化 Firebase
- `firestore.rules`：Firestore Security Rules
- `storage.rules`：Cloud Storage Security Rules（publish 前要換入兩個 UID）
- `firebase.json`、`firestore.indexes.json`：Firebase CLI 設定（可選）

功能包括即時文字訊息、離線後補回最近訊息、已讀／未讀、在線狀態、emoji、傳相、頁內全屏預覽、頭像、房名、引用、編輯、刪除同搜尋最近 1000 則訊息。推送通知同語音訊息未包括。

## 常見問題

- **顯示「未完成 Firebase 設定」**：`firebase-config.js` 仲有 `REPLACE_...`，或者 GitHub Pages 未更新完。
- **登入成功但話 members 未有 profile**：Firestore `members` 文件 ID 唔係該帳號 UID，或者欄位名／`role` 寫錯。
- **permission-denied**：Firestore Rules 未 publish、貼錯 rules，或者帳號未加入 `members`。
- **storage/unauthorized**：Storage Rules 入面 UID placeholder 未換、UID 填錯，或者 rules 未 publish。
- **傳相失敗但文字正常**：檢查 Blaze、Storage bucket、`storageBucket` config 同 Storage Rules。
- **改完 config 網站冇變**：等 GitHub Pages 部署完成，再強制重新整理；手機 Safari 可以閂 tab 再開。

## 安全注意事項

- Repo 同網站都係公開嘅，任何人都可以見到前端 code 同 Firebase web config；聊天內容靠 Authentication 同 Security Rules 保護。
- 唔好將 service account key、private key、密碼或付款資料放入 repo。
- 兩個帳號建立好之後，記得關閉公開註冊。
- 唔好用 Test mode rules 上線。
- 定期睇 Firebase **Usage and billing**；預算提示唔等於用量上限。
