# CChat — 私人 Chatroom v2.4.5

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
- `storage.rules`：Cloud Storage Security Rules（已填入 Bill 同 Annb 嘅 UID）
- `firebase.json`、`firestore.indexes.json`：Firebase CLI 設定（可選）

功能包括即時文字訊息、離線後補回最近訊息、單剔未讀／藍色雙剔已讀、在線狀態、emoji、傳相、頁內全屏預覽、頭像、房名、設定選單、改自己或對方名稱連系統通知、共用對話背景圖（雙方同步）、引用、編輯、刪除同搜尋最近 1000 則訊息，撳結果會自動載入到嗰則附近。碌到頂自動載入更舊訊息；訊息進入畫面先標已讀，碌上去時有未讀提示；Firestore 離線快取已開啟，冇網重新整理都睇到舊訊息，離線訊息返網自動補發；訊息列表用增量更新，唔再全量重建。資訊欄顯示對方頭像，對方訊息旁唔再重覆顯示頭像。推送通知同語音訊息未包括。

## Firebase 詳細設定步驟

開始之前準備：

- 一個 Google 帳戶
- 一張可用作 Google Cloud Billing 嘅付款卡（Cloud Storage 要用 Blaze；細用量通常喺免費額內，但仍要綁定 billing account）
- 你同女朋友各自嘅登入 email 同密碼。密碼唔好傳俾任何人，包括唔好貼喺 chat 入面。

### 1. 建立 Firebase project

1. 開 [Firebase Console](https://console.firebase.google.com/)，用你嘅 Google 帳戶登入。
2. 撳 **Add project**／**Create a project**。
3. Project name 入 `private-chatroom-bill`，撳 **Continue**。
4. 如果問 Google Analytics，揀唔啟用／關閉，撳 **Create project**。
5. 等建立完成，撳 **Continue** 入 project。

Project ID 會由 Firebase 自動加後綴，唔需要同 project name 完全一樣。

### 2. 升級 Blaze 同設定預算提示

Cloud Storage 必須用 Blaze plan。

1. 喺 Firebase Console 左下角撳 **Upgrade**，或者去 **Usage and billing**。
2. 揀 **Blaze**（pay as you go）。
3. 跟畫面建立或者連結 Cloud Billing account，加入付款方法，確認升級。
4. 升級後去 **Usage and billing → Details & settings → Budgets & Alerts**。
5. 撳 **Create first budget**，去 Google Cloud Billing 建立每月預算；建議先 set 一個細金額，例如每月 US$5 或等值港幣，並開啟 50%、90%、100% email alerts。

預算提示只會寄 email 警告，唔係自動停機嘅硬上限，所以之後仍要留意 Usage and billing。

### 3. 註冊 Web app，攞 web config

1. 返去 Firebase project 嘅 **Project overview**。
2. 撳 Web 圖示 `</>`，即係 **Add app → Web**。
3. App nickname 入 `Private Chatroom Web`。
4. 唔需要揀 Firebase Hosting，因為網站放 GitHub Pages。
5. 撳 **Register app**。
6. 畫面會顯示一段 `firebaseConfig`，包括 `apiKey`、`authDomain`、`projectId`、`storageBucket`、`messagingSenderId`、`appId`。
7. 將成段 `firebaseConfig` 傳俾 Chaos，或者自己填入 repo 嘅 `firebase-config.js`，取代所有 `REPLACE_...` 值。

Web config 係公開 app 識別資料，唔係密碼；但千祈唔好傳 service account key、private key、Google 帳戶密碼或聊天室密碼。

如果之後要再搵 config：Firebase Console → 齒輪 **Project settings** → **General** → **Your apps** → Web app → **SDK setup and configuration**。

### 4. 啟用 Email/Password 登入

1. 左邊去 **Security → Authentication**。
2. 第一次用撳 **Get started**。
3. 去 **Sign-in method** 分頁。
4. 撳 **Email/Password**，開啟 **Enable**，唔需要開啟 Email link，撳 **Save**。
5. 去 **Settings** 分頁：
   - **Authorized domains** 加 `billlloo.github.io`。
   - **User actions** 入面，如果見到 **Enable create (sign-up)** 同 **Enable delete**，先唔好即刻關；等下一步建立晒兩個帳號之後先關閉，避免自己都開唔到帳號。

### 5. 建立兩個登入帳號

1. 去 **Authentication → Users**。
2. 撳 **Add user**，入你嘅 email 同密碼，撳 **Add user**。
3. 再撳 **Add user**，入女朋友嘅 email 同密碼。
4. 喺 Users 清單抄低每個人嘅 **User UID**。之後 Firestore 同 Storage 設定都要用。
5. 兩個帳號建立好之後，返去 **Authentication → Settings → User actions**，關閉 **Enable create (sign-up)** 同 **Enable delete**（如果畫面有呢兩個選項），再儲存。

唔好將兩個 UID 搞亂：你嗰個係管理員，女朋友嗰個係普通用戶。

### 6. 建立 Cloud Firestore

1. 左邊去 **Databases & Storage → Firestore**。
2. 撳 **Create database**。
3. 如果問 edition，揀 **Standard edition**。
4. Database ID 保留 `(default)`。
5. Location 優先揀 `asia-east2`（Hong Kong）；如果冇，揀 `asia-northeast1`（Tokyo）或 `asia-southeast1`（Singapore）。Location 之後唔可以改。
6. Security Rules 起始模式揀 **Production mode**，唔好揀 Test mode。
7. 撳 **Create**，等資料庫建立完成。

### 7. 建立 members profile

Firestore 入面要有兩個 `members` 文件，聊天室先會認得邊個係邊個。文件 ID 必須同 Authentication UID 完全一樣。

1. 去 **Firestore → Data**。
2. 撳 **Start collection**，Collection ID 入 `members`，撳 **Next**。
3. Document ID 入你嘅 UID，加入以下欄位：

   | Field | Type | Value |
   |---|---|---|
   | `username` | string | `Bill` |
   | `role` | string | `admin` |
   | `avatarUrl` | null | null |
   | `avatarPath` | null | null |
   | `lastSeenAt` | null | null |
   | `createdAt` | timestamp | 而家時間 |

4. 撳 **Save**。
5. 喺 `members` collection 撳 **Add document**，Document ID 入女朋友嘅 UID，欄位同上，但：
   - `username` 入佢想顯示嘅名，例如 `annto`
   - `role` 入 `user`

欄位名同大小寫要完全跟足；`role` 只可以係 `admin` 或 `user`。

### 8. 建立房名文件（建議）

1. 喺 Firestore **Data** 撳 **Start collection**，Collection ID 入 `settings`。
2. Document ID 入 `room`。
3. 加入欄位：

   | Field | Type | Value |
   |---|---|---|
   | `roomName` | string | `私人 Chatroom` |
   | `updatedAt` | timestamp | 而家時間 |
   | `updatedBy` | string | 你嘅 UID |

4. 撳 **Save**。

如果唔建立，登入後第一次改房名時網站會自動建立；未建立之前登入頁會用預設名。

### 9. Publish Firestore Rules

1. 開 repo 入面嘅 `firestore.rules`，複製成份內容。
2. 去 **Firestore → Rules**。
3. 刪走編輯器入面原有內容，貼上 `firestore.rules`。
4. 撳 **Publish**。

呢份 rules 只容許 `members` 入面嘅人讀寫訊息；寄件者唔可以扮人；普通用戶唔可以改自己角色；只有管理員可以刪其他人訊息。房名文件係唯一公開可讀嘅資料，方便未登入時登入頁顯示房名。

### 10. 建立 Cloud Storage bucket

1. 左邊去 **Databases & Storage → Storage**。
2. 撳 **Get started**。如果提示升級，先完成上面 Blaze 步驟。
3. Location 建議揀 `us-central1`，因為呢類 bucket 先有 Cloud Storage 免費額；代價係香港上傳／下載圖片會慢少少。
4. Security Rules 起始模式揀 production／預設限制模式，唔好揀公開存取。
5. 撳 **Done**，等 bucket 建立完成。
6. 記低 bucket 名，通常係 `PROJECT_ID.firebasestorage.app`。如果 web config 入面 `storageBucket` 唔同，以 Firebase Console 顯示嗰個為準，並更新 `firebase-config.js`。

### 11. Publish Storage Rules

1. 開 repo 入面嘅 `storage.rules`。
2. 將所有 `REPLACE_BILL_UID` 換成你嘅 UID。
3. 將 `REPLACE_GIRLFRIEND_UID` 換成女朋友嘅 UID。
4. 去 **Storage → Rules**，刪走原有內容，貼上改好嘅 rules。
5. 撳 **Publish**。

唔好保留 placeholder，否則傳相同換頭像會被拒絕。Storage rules 只容許你哋兩個 UID 讀取圖片；每人只可以上傳去自己嘅路徑；管理員可以刪聊天圖片，方便清走對話。

### 12. 確認 GitHub Pages

1. 開 GitHub repo `billlloo/CChat`。
2. 去 **Settings → Pages**。
3. Source 揀 **Deploy from a branch**。
4. Branch 揀 `main`，Folder 揀 `/(root)`，撳 **Save**。
5. 等幾分鐘，開 `https://billlloo.github.io/CChat/`。

如果 `firebase-config.js` 仲係 `REPLACE_...`，網站會顯示「未完成 Firebase 設定」，呢個係正常。填入真 config 並 push 之後，GitHub Pages 會自動更新。

### 13. 完成後測試

1. 用你嘅 email 登入，確認入到聊天室，頂欄見到「後台」。
2. 用女朋友帳號喺另一部機或無痕視窗登入，確認見唔到「後台」。
3. 兩邊互傳文字，確認即時收到同已讀狀態正確。
4. 傳一張 JPG／PNG，確認對方見到，撳圖可以全屏預覽，左上角 ✕ 可以退出。
5. 換頭像、改房名，確認另一邊即時更新。
6. 登出後確認入唔到聊天室；用未加入 `members` 嘅帳號登入，應該會被拒絕。
7. 管理員入 `https://billlloo.github.io/CChat/admin.html`，確認見到兩個用戶。唔好喺有重要對話之後先試「清走所有對話」。

## v2.4.4 功能

- **後台掣修復**：「後台」改返真連結（style 同設定選單其他項目統一），撳落即刻入後台，唔靠 JS 跳轉；CSS／JS 資源加版本 query，避免新 HTML 配舊 JS 嘅快取錯配。

## v2.4.3 功能

- **後台掣統一 style**：「後台」改用同設定選單其他項目完全相同嘅掣格式（字體大小、padding、對齊、顏色），冇專屬細字 style。

## v2.4.2 功能

- **後台唔再空白**：後台頁加載入中狀態、12 秒看門狗同錯誤顯示，module 載入失敗／auth 冇回應／讀取逾時都會出錯誤訊息同返聊天室連結，唔會留低空白頁。
- **後台掣搬位**：「後台」由頂欄搬入設定選單最底，喺「登出」上面相鄰（admin 先見到，權限不變）。
- **提早提示開啟通知**：登入入到對話後自動偵測：已加主畫面但未開通知會彈提示一撳開啟；未加主畫面會提示加入步驟；權限被拒會提示去系統設定。撳「稍後」後 7 日唔再彈；已開啟通知唔出提示。
- **對話背景雙方同步**：背景改存共用設定 `settings/background`，任何一方更改或者回復預設，另一方即時同步。首次載入自動遷移：優先用 admin 嘅舊個人背景做起點，冇就用另一位成員嘅，都冇就預設；舊個人背景欄位保留唔刪。

## v2.4.1 功能

- **Pin**：訊息可置頂（全局上限 3 條，兩邊同步），頂欄下 pin bar 切換／跳去原訊息。
- **Side chat**：左上角 ☰ 開房間列表，可自由開主題房；資料夾按設定（default Instagram／Threads，Threads 含 `threads.com` + `threads.net`，每個資料夾可含多個 domain）即時篩選含該 link 嘅訊息，包括舊訊息，訊息唔搬走。喺資料夾傳送嘅訊息入主房。
- **語音訊息**：🎤 錄音傳送（最長 2 分鐘，可取消），對方撳播放。
- **通知**：PWA + Web Push。iPhone 要先「加入主畫面」，再由主畫面圖示開，喺設定撳「開啟通知」並允許。Cloud Function（`functions/`）喺新訊息時推去對方裝置；VAPID 私鑰只放 functions 環境變數，唔入 repo。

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

## v2.4.5

- 修後台「讀取用戶資料逾時」：admin 讀取改分層（cache 優先 → server retry → onSnapshot 後備），避開導航後 persistent cache multi-tab lock 令 getDoc 等 server 確認 hang；錯誤訊息顯示各層 error code。
