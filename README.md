# CChat — 私人 Chatroom v2.5.0

兩位成員用嘅私人聊天室。前端係靜態網站，部署喺 GitHub Pages；登入、訊息、圖片同推播分別用 Firebase Authentication、Cloud Firestore、Cloud Storage、Cloud Functions 同 Web Push。

## 架構

- `index.html`、`style.css`、`client.js`：聊天室
- `admin.html`、`admin.css`、`admin.js`：管理員頁（用戶一覽、清走對話、App 圖示設定）
- `firebase-config.js`：Firebase web config
- `firebase-service.js`：初始化 Firebase（連 App Check）
- `firestore.rules`：Firestore Security Rules
- `storage.rules`：Cloud Storage Security Rules（部署前填入兩位成員嘅 UID）
- `functions/`：Cloud Functions（推播通知、hyperlink 預覽）
- `sw.js`、`manifest.webmanifest`、`icon.svg`：PWA／Web Push
- `firebase.json`、`firestore.indexes.json`：Firebase CLI 設定（可選）

## 功能

- 即時文字訊息、離線快取同離線補發、碌到頂自動載入更舊訊息
- 單剔未讀／藍色雙剔已讀（訊息進入畫面先標已讀）、在線狀態
- 傳相預覽 panel（影相／相簿統一入 panel，可一次揀多張、逐張加、移除、放大預覽，確認先逐張傳送）連頁內全屏預覽、語音訊息（最長 2 分鐘）
- 引用、編輯、刪除、搜尋最近 1000 則訊息；長按訊息 WhatsApp 款選單（背景模糊、氣泡浮起、emoji 反應、複製）
- Emoji 反應：所有訊息類型（文字／圖片／語音／連結預覽）都俾得反應，顯示喺氣泡角，兩位成員反應都顯示，再撳同一個取消
- Pin 訊息（全局上限 3 條，兩邊同步）
- Side chat 雜物房；資料夾按 domain 即時篩選含該 hyperlink 嘅訊息（包括舊訊息，訊息唔搬走；一個資料夾可含多個 domain）
- Hyperlink 預覽卡（標題／簡介／縮圖，舊訊息自動補攞；攞唔到就顯示純 link）
- Web Push 通知（只推主對話；PWA 加入主畫面後開啟）
- 改名稱連系統通知、頭像、共用對話背景（雙方同步）、房名
- 後台 App 圖示設定（管理員上傳，存 Cloud Storage，唔入 repo）

## Firebase 設定步驟

開始之前準備：

- 一個 Google 帳戶
- 一張可用作 Google Cloud Billing 嘅付款卡（Cloud Storage 同 Cloud Functions 要用 Blaze；細用量通常喺免費額內，但仍要綁定 billing account）
- 兩位成員各自嘅登入 email 同密碼。密碼唔好傳俾任何人，亦唔好貼喺 chat 入面。

### 1. 建立 Firebase project

1. 開 [Firebase Console](https://console.firebase.google.com/) 登入。
2. 撳 **Add project**／**Create a project**，入 project name，撳 **Continue**。
3. Google Analytics 可揀唔啟用，撳 **Create project**。

### 2. 升級 Blaze 同設定預算提示

1. 喺 Firebase Console 撳 **Upgrade**，揀 **Blaze**（pay as you go），連結 Cloud Billing account。
2. 去 **Usage and billing → Details & settings → Budgets & Alerts** 建立每月預算提示（例如 US$5，開啟 50%、90%、100% email alerts）。

預算提示只會寄 email 警告，唔係自動停機嘅硬上限。

### 3. 註冊 Web app，攞 web config

1. 去 **Project overview**，撳 Web 圖示 `</>`（**Add app → Web**），入 app nickname。
2. 唔需要 Firebase Hosting（網站放 GitHub Pages），撳 **Register app**。
3. 將顯示嘅 `firebaseConfig` 填入 repo 嘅 `firebase-config.js`，取代所有 `REPLACE_...` 值。

Web config 係公開 app 識別資料，唔係密碼；但唔好傳 service account key、private key 或任何帳戶密碼。

### 4. 啟用 Email/Password 登入

1. 去 **Security → Authentication**，撳 **Get started**。
2. **Sign-in method** 分頁開啟 **Email/Password**（唔需要 Email link），撳 **Save**。
3. **Settings → Authorized domains** 加入部署網站嘅 domain（例如 `<username>.github.io`）。

### 5. 建立兩個登入帳號

1. 去 **Authentication → Users**，撳 **Add user**，分別建立兩位成員嘅帳號。
2. 抄低每個人嘅 **User UID**（之後 Firestore 同 Storage 設定要用），分清楚邊個係管理員、邊個係普通成員。
3. 帳號建立好之後，去 **Authentication → Settings → User actions** 關閉公開註冊同用戶刪除（如果畫面有呢兩個選項）。

### 6. 建立 Cloud Firestore

1. 去 **Databases & Storage → Firestore**，撳 **Create database**。
2. Edition 揀 **Standard**，Database ID 保留 `(default)`。
3. Location 揀就近地區（建立後唔可以改）。
4. Security Rules 起始模式揀 **Production mode**，唔好揀 Test mode。

### 7. 建立 members profile

Firestore 要有兩個 `members` 文件，文件 ID 必須同 Authentication UID 完全一樣。

1. 去 **Firestore → Data**，撳 **Start collection**，Collection ID 入 `members`。
2. Document ID 入管理員 UID，加入欄位：

   | Field | Type | Value |
   |---|---|---|
   | `username` | string | 顯示名稱 |
   | `role` | string | `admin` |
   | `avatarUrl` | null | null |
   | `avatarPath` | null | null |
   | `lastSeenAt` | null | null |
   | `createdAt` | timestamp | 而家時間 |

3. 再加一個文件，Document ID 入另一位成員 UID，欄位同上，`role` 入 `user`。

欄位名同大小寫要完全跟足；`role` 只可以係 `admin` 或 `user`。

### 8. 建立房名文件（建議）

喺 Firestore 建立 `settings/room` 文件，欄位：`roomName`（string）、`updatedAt`（timestamp）、`updatedBy`（管理員 UID）。唔建立都得，第一次改房名時網站會自動建立。

### 9. Publish Firestore Rules

將 repo 入面 `firestore.rules` 嘅內容貼入 **Firestore → Rules**，撳 **Publish**。Rules 只容許 `members` 入面嘅人讀寫訊息，寄件者唔可以扮人，普通成員唔可以改自己角色；房名文件係唯一公開可讀嘅資料，方便登入頁顯示房名。

### 10. 建立 Cloud Storage bucket

1. 去 **Databases & Storage → Storage**，撳 **Get started**（未升級 Blaze 會先提示升級）。
2. Location 建議揀有免費額嘅地區；Security Rules 揀 production／限制模式，唔好公開存取。
3. 記低 bucket 名，確認同 `firebase-config.js` 入面 `storageBucket` 一致。

### 11. Publish Storage Rules

1. 開 repo 入面嘅 `storage.rules`，將 UID placeholder 換成兩位成員嘅真 UID。
2. 貼入 **Storage → Rules**，撳 **Publish**。

唔好保留 placeholder，否則傳相、換頭像同上傳圖示會被拒絕。

### 12. 部署 Cloud Functions 同 App Check（可選）

- 推播通知同 hyperlink 預覽需要部署 `functions/`（VAPID 私鑰只放 functions 環境變數，唔入 repo）。
- 建議啟用 Firebase App Check（reCAPTCHA Enterprise）保護 Auth／Firestore／Storage，先用監察模式確認登入正常，再開強制執行。

### 13. 確認 GitHub Pages

1. 開 GitHub repo **Settings → Pages**，Source 揀 **Deploy from a branch**，Branch 揀 `main`、Folder 揀 `/(root)`，撳 **Save**。
2. 等幾分鐘後開網站確認載入到登入頁。

### 14. 完成後測試

1. 用管理員帳號登入，確認入到聊天室，設定選單見到「後台」。
2. 用另一位成員帳號登入，確認見唔到「後台」。
3. 兩邊互傳文字、圖片、語音，確認即時收到同已讀狀態正確。
4. 換頭像、改房名、改背景，確認另一邊即時更新。
5. 登出後確認入唔到聊天室；未加入 `members` 嘅帳號應該被拒絕。

## 常見問題

- **顯示「未完成 Firebase 設定」**：`firebase-config.js` 仲有 `REPLACE_...`，或者 GitHub Pages 未更新完。
- **登入成功但話 members 未有 profile**：Firestore `members` 文件 ID 唔係該帳號 UID，或者欄位名／`role` 寫錯。
- **permission-denied**：Firestore Rules 未 publish、貼錯 rules，或者帳號未加入 `members`。
- **storage/unauthorized**：Storage Rules 入面 UID placeholder 未換、UID 填錯，或者 rules 未 publish。
- **傳相失敗但文字正常**：檢查 Blaze、Storage bucket、`storageBucket` config 同 Storage Rules。
- **改完網站冇變**：等 GitHub Pages 部署完成再重新整理；手機可以閂 tab／app 再開。

## 安全注意事項

- Repo 同網站都係公開嘅，任何人都可以見到前端 code 同 Firebase web config；聊天內容靠 Authentication 同 Security Rules 保護。
- 唔好將 service account key、private key、密碼或付款資料放入 repo；個人圖片（例如 App 圖示）經後台上傳去 Cloud Storage，唔入 repo。
- 兩個帳號建立好之後，記得關閉公開註冊。
- 唔好用 Test mode rules 上線。
- 定期睇 Firebase **Usage and billing**；預算提示唔等於用量上限。

## 版本記錄

### v2.5.0

- 修長按訊息無反應（v2.4.9 真機 bug）：功能列表圖示表 `SHEET_ICONS` 喺改 WhatsApp 款長按嗰陣漏咗定義，開選單去到砌列表嗰步 throw error，overlay 未顯示就死，長按得氣泡變暗冇選單。補返圖示定義；開選單加防禦——浮起款任何一步出錯自動退回簡單列表（回覆／複製／置頂／編輯／刪除），唔再靜默無反應；舊 cache HTML 冇 overlay 元素嗰陣即場建立，防 HTML／JS 版本不一致；長按移動取消門檻由 10px 放寬到 14px，手指微震唔取消長按。

### v2.4.9

- 長按選單改 WhatsApp 款：背景模糊變暗、訊息氣泡浮起（跟原本左右方向，長內容／圖片唔超出畫面）、上面一排 emoji 反應（👍❤️😂😮😢🙏👌＋開完整 emoji 選擇）、下面功能列表卡（回覆／複製／置頂或取消置頂／編輯／刪除，權限照舊）；撳背景或 Esc 收起，取代底部 sheet，右滑回覆保留。
- Emoji 反應功能：所有訊息類型都支援，反應存訊息 `reactions` map（每人一格，再撳同一個取消、撳另一個換），氣泡角小圓徽顯示兩個人反應；Firestore Rules 只准改自己嗰格、驗證 emoji 長度，舊訊息冇欄位兼容。反應唔觸發推播通知（通知只喺新訊息建立時推）。
- 長按選單加「複製」：文字／連結訊息複製文字內容，圖片複製圖片到剪貼簿（唔支援後備複製圖片連結），語音唔顯示複製；成功有提示，iOS Safari clipboard 限制有 textarea 後備。

### v2.4.8

- 長按訊息功能選單改彈起式列表（bottom sheet）：半透明背景、底部圓角卡由下而上滑入，頂部顯示訊息摘要（邊個＋內容頭段），列表逐行圖示＋文字（回覆／置頂或取消置頂／編輯／刪除，刪除紅色，權限照舊）；撳背景、向下滑、取消或 Esc 收起，揀完即收。跟 Visual Viewport 定位，鍵盤開住唔俾遮，底部留 home indicator 安全區。移除舊氣泡下方小掣選單，右滑回覆保留。

- 相片預覽 panel：影相／媒體櫃揀相統一入輸入框上面嘅預覽 panel，唔即刻傳送；縮圖橫向捲、每張可移除／放大預覽、「＋ 再加相」、取消全部、「傳送（N 張）」逐張上傳逐張出訊息，有百分比同整體進度，失敗嗰張顯示原因可重試／移除。沿用 JPG／PNG／GIF／WebP、每張最多 5MB 驗證，HEIC／HEIF 明確提示唔支援。
- 移除表情符號掣同 emoji panel（用 iPhone 原生鍵盤 emoji），＋選單剩傳相／語音，相關死 code 一併清走。
- 修自己語音訊息播放進度條唔變色：自己氣泡嘅聲波底色規則權重高過已播規則，補返已播狀態專屬規則，播放進度跟時間變綠。
- 修開 app splash 閃舊圖：splash logo 唔再預載 default icon，有快取嘅自訂 icon 即刻用，未確定之前透明留位，讀到設定先淡入；確認未上傳過 icon 先顯示 default。

### v2.4.7

- 訊息手勢：向右滑訊息直接引用回覆（氣泡跟隨、回覆圖示提示、滑過門檻放手觸發，唔夠彈返）；長按訊息出完整功能選單（回覆／置頂／編輯／刪除），同一時間只開一個、撳其他地方收起，移除舊「點一下展開」。
- 鎖死縮放：雙指拉大縮細唔再郁到成個對話（touch-action + gesture 攔截，唔靠 user-scalable=no）；圖片全屏預覽保留放大。
- 語音訊息播放器現代化：圓形播放／暫停掣、聲波條進度（可撳跳播）、目前時間／總時長，同一時間只播一條。
- 修房間列表「開新雜物房」掣飛出抽屜；彈窗同設定面板跟 Visual Viewport 可見高度定位，鍵盤彈出時輸入框同按鈕唔再俾鍵盤遮住（改房名、改名、資料夾設定等一併適用）。
- 修後台「App 圖示」上傳冇反應：上傳改 REST 優先（避開 SDK channel 卡住無限等），SDK 後備，全部步驟有逾時；揀檔即顯示檔名/預覽，上傳有進行中/成功/失敗明確提示連 error code。
- 後台 file input 唔再飛出螢幕；用戶一覽表格欄寬固定，角色唔再直排。
- 修後台返回聊天室後對話 load 唔返（停喺預設房名、「?」頭像、冇訊息）：主頁初始載入加看門狗，SDK listener 4 秒未到改用 Firestore REST 攞初始數據（成員、訊息、房名、雜物房、資料夾、pin、背景、圖示）渲染，listener 繼續等即時更新；載入中／後備模式／失敗都有狀態列提示連重新載入掣，唔再靜默空白。bfcache 恢復會重新訂閱。

### v2.4.6

- 修後台／登入讀取逾時：後台讀取改用 Firestore REST 優先（避開 persistent cache lock），SDK 分層做後備，錯誤訊息顯示各層 error code；主頁登入讀 profile 加逾時同後備，暫時性錯誤唔再自動登出。
- 連結帶版本 query 防快取錯配；後台頁底顯示版本號。
- App icon 經後台「App 圖示」上傳（存 Cloud Storage，唔入 public repo）；未上傳前用 `icon.svg` fallback。

### v2.4.5

- 後台讀取改分層（cache 優先 → server retry → onSnapshot 後備），錯誤訊息顯示各層 error code。

### v2.4.4

- 「後台」改返真連結（style 同設定選單其他項目統一），唔靠 JS 跳轉；CSS／JS 資源加版本 query，避免新 HTML 配舊 JS 嘅快取錯配。

### v2.4.3

- 「後台」改用同設定選單其他項目完全相同嘅格式，冇專屬細字 style。

### v2.4.2

- 後台加載入中狀態、看門狗同錯誤顯示，唔再空白頁。
- 「後台」由頂欄搬入設定選單最底，登出上面相鄰。
- 提早提示開啟通知（已加主畫面未開通知／未加主畫面／權限被拒各有提示；「稍後」後 7 日唔再彈）。
- 對話背景改共用設定，雙方即時同步，首次載入自動遷移舊個人背景。

### v2.4.1

- 虛擬房改「資料夾」概念：一個資料夾多個 domain，篩選只 match 真 hyperlink。
- 修 60 秒通知盲區（離開畫面即刻更新在線狀態）。
- Hyperlink 預覽卡連舊訊息補攞，防 SSRF。
- 輸入列圖示合併做 ＋ 掣彈出，修 Send 掣出界。
- 通知只推主對話；後台加「App 圖示」設定。

### v2.4.0

- Pin 訊息、side chat 雜物房、domain 虛擬房、語音訊息、PWA Web Push 通知。
