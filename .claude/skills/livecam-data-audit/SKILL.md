---
name: livecam-data-audit
description: 北海道 live camera 追景網站的攝影機資料檢核規則——資料格式、YouTube／靜態圖／外連的實測檢查方法、座標驗證、能否嵌入的判斷、狀態模型、連結檢查腳本規則（研究與實測結論）。只要在這個專案裡新增、修改、刪除或審查 data/cameras.json 的任何一筆攝影機，處理研究來的攝影機清單，寫或改 scripts/check-links.mjs，或有人回報「攝影機壞了／看不到」，都要先讀這份 skill——即使只是「加一台攝影機」也一樣。
---

# livecam-data-audit：攝影機資料檢核

## 為什麼要這麼嚴

這個網站唯一的價值是「點下去真的看得到那個地方現在的樣子」。一筆壞資料（死連結、錯座標、其實是別的地方的畫面）
比沒有資料更糟——她會在零下的戶外浪費漫遊流量等一個不會出現的畫面，或依錯的距離做決定。

三條底線：
1. **絕不編造**網址、影片 ID、頻道 ID、座標。查不到就留空並標 `unverified`，或不收錄。
2. **研究來的清單只是線索**。每一筆都要自己實際檢核通過才能標 `confirmed`。
3. **查不出來不等於壞了**。被擋（機器人牆、地區封鎖）的結果是 `unknown`，不是失敗。

標記說明：「實測」＝2026-12-12 以實際請求觀察到；「推論」＝由實測延伸的判斷；「未驗證」＝沒測到。
YouTube 的頁面標記是未公開的內部格式，隨時可能變；每種只在一個例子上觀察過。

## 1. 資料格式

人工維護的資料放 `data/cameras.json`；檢查腳本寫的結果放**另一個檔** `data/health.json`（讓資料變更的差異保持乾淨）。

### 每筆必填
| 欄位 | 說明 |
|---|---|
| `id` | 穩定的英數短名，唯一 |
| `name.zh`、`name.ja` | 都不可空 |
| `lat`、`lng` | **攝影機所在位置**（不是被拍的對象），至少 4 位小數 |
| `type` | `youtube`／`image`／`link` |
| `sourceUrl` | 來源頁，https |
| `operator` | 營運單位 |
| `status` | 人工設定，見第 6 節 |
| `verifiedAt` | 人工確認日期，不可是未來 |
| `embedPolicy` | `embed`／`link-only`，並附 `permissionNote` 說明依據 |

### 依類型
- `youtube`：`videoId`（`^[\w-]{11}$`）與／或 `channelId`（`^UC[\w-]{22}$`），至少一個。用頻道模式嵌入時加 `channelSingleStream: true`。
- `image`：`imageUrl`（必須 https）、`refreshSec`。

### 建議
`region`、`area`、`spot`（分組用）、`muniCd`（市町村代碼）、`seasonal`＋`seasonMonths`（如 `[12,1,2,3]`）、
`viewTarget`（遠景攝影機拍的對象）、`subjectLat`／`subjectLng`、`locationPrecision`（`exact`／`approx`）、
`focus`（雪球圓形裁切的焦點，見 `livecam-design`）、`termsUrl`、`tags`、`notes`。

## 2. YouTube（不用 API 金鑰）

### 重點結論
- **不要抓 `/watch?v=`**：實測約 4 次請求後就全部被導到 `google.com/sorry`（429），換 UA、加 cookie 都沒用。
- **oEmbed、`/embed/ID`、`/channel/ID/live`、`i.ytimg.com` 在同一期間都持續可用。**
- **抓 `/embed/ID` 一定要帶 Referer**，否則一律得到 `PLAYABILITY_ERROR_CODE_EMBEDDER_IDENTITY_MISSING_REFERRER`。
  同理：**網站不能設 `referrerpolicy="no-referrer"`、不能用 `file://` 測試**，否則使用者會看到播放器設定錯誤。
- 加 `Accept-Language: en`；只比對 JSON 鍵名，不比對會隨地區變的文字。

### 第一步：oEmbed（最便宜、最穩）
`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=ID&format=json`

| 回應（實測） | 意義 |
|---|---|
| 200，有 `title` | 影片存在且可嵌入（**但分不出直播中或已結束**） |
| 200，沒有 `title`／`author_name` | 已排程、尚未開始 |
| 401 | 擁有者關閉嵌入 → 改 `link-only` |
| 404／400 | 不存在／ID 格式錯 |

私人影片與曾存在後刪除的影片未驗證（預期 403／404）；任何 401／403 都當作「不能嵌入或不公開」。

### 第二步：`/embed/ID`（帶 Referer）判斷是否正在直播
HTTP 一律 200；把 `\"` 還原後讀 `previewPlayabilityStatus`：

| 狀態（實測） | 標記 |
|---|---|
| **直播中** | `status: OK`、`playableInEmbed: true`、有 `liveStreamabilityRenderer`、`videoDurationSeconds: "0"`、沒有 `displayEndscreen` |
| 直播已結束 | `status: OK`，但有 `displayEndscreen: true`、`videoDurationSeconds` 大於 0 |
| 已排程 | `status: LIVE_STREAM_OFFLINE` |
| 關閉嵌入 | `status: UNPLAYABLE` |
| 不存在 | `status: ERROR` |

### 頻道模式：只適用「同時只開一個直播」的頻道
`https://www.youtube.com/embed/live_stream?channel=CID` 實測：
- 頻道只有 1 個直播 → 正常，可取得當前影片 ID。
- 頻道**同時有多個直播**（例如電視台官方頻道同時開好幾台情報攝影機）→ **錯誤，無法播放**。
- 頻道沒有直播 → 錯誤。

`https://www.youtube.com/channel/CID/live`（實測，未被擋）：
- 有直播時 `<link rel="canonical">` 指向 `watch?v=當前ID`，且有 `"isLive":true` → 可用來**找回輪替後的新影片 ID**。
- 有多個直播時它會自己挑一個，**挑哪個不受控**。
- 沒有直播時 canonical 是頻道網址。

**規則**：
- 多攝影機的營運者（電視台）→ 每台攝影機各自存 `videoId`，壞了再重新找，不用頻道模式。
- 單一直播的頻道 → 存 `channelId`（可同時存 `videoId`），設 `channelSingleStream: true`，檢查腳本要驗證它真的只有一個。

### 縮圖當省流量預覽
`https://i.ytimg.com/vi/ID/hqdefault_live.jpg`（實測：約 10–32 KB、不需 Referer、可跨站顯示、快取 5 分鐘）。
- 自動產生的縮圖約每幾分鐘更新；**頻道自訂縮圖不會更新**。
- 直播結束後縮圖仍回 200 → **縮圖不能用來判斷是否在線**，也不保證是最新畫面。
- 用法：當作點擊前的預覽，加 `?t=<以 5 分鐘取整的時間>`；介面上不要把它說成「即時畫面」。

### 找新攝影機
`/channel/CID/streams` 會列出「N 人正在觀看」；`/results?search_query=…&sp=EgJAAQ%253D%253D`（直播篩選）可搜到北海道的直播攝影機，
附影片 ID 與頻道 ID。找到後仍要逐筆走完上面的檢核。

## 3. 靜態圖攝影機

### 檢查回應本身
- 必須是 200、`content-type: image/*`、檔頭是 JPEG／PNG／GIF、大小 ≥ 約 2 KB（擋掉用 200 回傳的 HTML 錯誤頁或佔位圖）。
- **比對最終網址與請求網址**：被導到首頁、`/err404/`、`notfound` 一律算失敗。實測就遇到兩個「回 200 的假 404」。
- 內文或標題出現「見つかりません／ページが存在しません／公開を終了／配信を終了／サービス終了」→ 失敗；
  出現「アクセス拒否」或 403／503 → 多半是擋機器人，標 `unknown`，人工確認。

### 新鮮度
- 有 `Last-Modified`：與 `Date` 相比，超過 `max(3 × refreshSec, 30 分鐘)` 警告，超過 24 小時視為凍結。
- 沒有：對內容算 SHA-256，與上次存的比較（或隔一個更新間隔抓兩次）。
- 夜間畫面可能完全相同 → 雜湊沒變只是**警告**。不要依賴 EXIF（實測兩個例子都沒有）。
- **瀏覽器端讀不到跨站圖片的 `Last-Modified`**（沒有 CORS 標頭），所以新鮮度只能在檢查腳本裡做；
  前端顯示的時間是「載入於」，不是「拍攝於」（見 `livecam-ux`）。

### 能不能用 `<img>` 顯示
- 純 `<img>` 不需要 CORS 標頭。但 `Cross-Origin-Resource-Policy: same-origin`／`same-site` 會擋掉 → 失敗。
- `http://` 圖片在 https 網站上不可靠 → 只接受 https；https 不通就改 `link-only`，**不要架代理**。
- 防盜連偵測：不帶 Referer、帶本站 Referer、帶來源站 Referer 各試一次；只有帶來源站才成功 → 有防盜連 → `link-only`。
  （實測的兩個例子都沒有防盜連，所以這個偵測本身未在受保護的站上驗證；有些站會回 200 的佔位圖而不是 403。）
- 防快取：加 `?t=<依更新間隔取整的時間>`（網址已有查詢字串就用 `&t=`）；更新頻率不要快於來源間隔，下限 60 秒。
  檢查腳本要確認加了參數後仍回傳圖片（簽章網址可能拒絕多餘參數）。

## 4. 網頁能不能放進 iframe

**預設：不把第三方網頁放進 iframe。**`link` 類型一律開新分頁。

檢查最終回應（跟隨轉址後、用 GET）的 `X-Frame-Options`（`DENY`／`SAMEORIGIN`）與**每一個** `Content-Security-Policy` 的 `frame-ancestors`。
有任一限制 → 不能嵌。兩者都沒有只代表「技術上沒被擋」，不代表對方同意，也不代表嵌了能正常運作。結果記為 `frameable` 供參考。

## 5. 座標

### 範圍
北海道範圍框：**緯度 41.30–45.60、經度 139.30–145.90**（含利尻、禮文、奧尻、納沙布岬；端點數值來自研究者記憶，未實地量測）。
框內也包含青森北端與北方四島的一部分，所以只是基本檢查。前端判斷「使用者是否在北海道」也用這個框。

### 用國土地理院反查確認真的在北海道（實測可用、免金鑰）
`https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress?lat=..&lon=..`
- 回傳的 `muniCd` 必須是 **5 位數且以 `01` 開頭**（北海道）。實測：青森大間回 `02423`、國後島回 4 位數。
- 回傳空的 `{}`（海岸、碼頭、海上）→ 警告，不是失敗。
- `muniCd` 可順便核對這筆資料寫的市町村。

### 對照景點位置
- Nominatim 能查到景點（實測：札幌市時計台 → 43.06255, 141.35364）；國土地理院的地址搜尋只給到市級，查景點名稱不好用。
- 用 Haversine 算攝影機與景點的距離：市區／街景攝影機超過 2 公里警告；山景、遠景超過 30 公里警告。
  遠景攝影機要填 `viewTarget`，並略過此檢查。（門檻為推論值。）
- 地理編碼**只在新增或座標變更時做**，結果存檔；不要放進每日檢查。每秒最多 1 次、單執行緒、帶可識別的 User-Agent
  （Nominatim 政策要求；細節採用前重讀其使用政策）。

### 常見錯誤（都要檢查）
- 經緯度對調：北海道緯度一定是 41–46、經度 139–146，`lat > lng` 直接失敗。
- 座標為 0 或空值；小數不到 3 位（警告）。
- 填了**被拍對象**的座標（羊蹄山山頂）而不是**攝影機**的位置（俱知安町公所）。
- 填了營運者總部（札幌的電視台）而不是攝影機位置。
- 兩筆座標完全相同（複製貼上）。
- 影片標題只寫城市名，攝影機其實在某棟特定建築。
- 舊日本測地系座標（偏移約 400 公尺）；度分秒被當成十進位貼上。

## 6. 能嵌入，還是只能外連

（實務做法，不是法律意見。）

**可以嵌入**
- YouTube：擁有者保持嵌入開啟時，用標準播放器嵌入——那是擁有者自己的設定。
  遵守 YouTube 規定（實測自其文件）：播放器至少 200×200px、不可有東西蓋在播放器上、
  播放器露出超過一半才可自動播放且同頁最多一個、嵌入頁必須送出 Referer。
- 縮圖預覽只用 ytimg 上的 YouTube 縮圖，或自己的通用佔位圖。

**以下任一成立就只能外連（`link-only`）**
1. 營運者條款禁止轉載、直連、嵌框、深層連結，或要求你沒有取得的許可。
2. oEmbed 回 401／403，或嵌入頁狀態不是 `OK`。
3. 圖片有防盜連、只有 http、帶簽章或綁定工作階段。
4. 頁面送出 `X-Frame-Options`／`frame-ancestors`，或需要 JS／cookie 才看得到畫面。
5. **條款沒寫、而且是靜態圖** → 預設外連，取得許可後才改，並把結果記在 `permissionNote`。
   直接用 `<img>` 顯示別站的圖在日本可能被視為轉載，也佔用對方頻寬。
6. 營運者要求只連首頁 → 連首頁，不連攝影機頁。

實測讀到的兩個例子：俱知安町——可自由連結但希望連首頁並告知、內容不得擅自複製轉用；
NEXCO 東日本——內容不得轉載到其他網站。兩者都沒提到直接連圖 → 依第 5 條，預設外連。

**一律要做**
- 每張卡片標示營運單位、來源頁連結，以及「映像・画像の著作権は各配信元に帰属」。
- 不轉存、不代理、不截圖存檔任何畫面。
- 網站上留下架／聯絡管道，收到要求就盡快處理。
- 拍得到可辨識的人或私人產業的攝影機有隱私疑慮，優先收錄官方營運者。

## 7. 狀態模型

人工判斷與機器檢查**分開**。

`status`（人工，寫在 `cameras.json`）
- `confirmed`：親眼看過能播，位置核對過
- `unverified`：已加入、尚未審核——網站上要如實標示「未確認」，或不顯示
- `seasonal`：季節性，搭配 `seasonMonths`
- `retired`：保留紀錄、網站不顯示

`health`（檢查腳本，寫在 `health.json`）
- `ok`／`degraded`（有警告）／`offline`（失敗但還沒判死）／`dead`（連續 3 次失敗或超過 14 天）／`unknown`（檢查本身被擋）
- 非當季的季節性攝影機離線 → 顯示為「非當季」，不算失敗。
- `unknown` 不累加失敗次數。

檢查腳本寫入：`lastCheckedAt`、`lastOkAt`、`failCount`、`health`、`lastResult`、`resolvedVideoId`、`imageLastModified`、`imageHash`。

## 8. 新增一台攝影機的檢核清單

1. 從**原始來源**取得網址（彙整站只當線索），確認營運者是誰。
2. 讀營運者的使用條款／連結政策 → 決定 `embedPolicy`，寫下 `permissionNote` 與 `termsUrl`。
3. 依類型實際檢查（第 2–4 節）：YouTube 走 oEmbed＋`/embed`；圖片檢查內容、新鮮度、防盜連；外連檢查不是假 404。
4. 確認畫面**真的是這個地方**（看標題、畫面、來源頁說明），不是同名的別處。
5. 定位攝影機位置 → 範圍框 → 國土地理院反查 `muniCd` 以 `01` 開頭 → 與景點距離合理。
6. 填季節性；中文名用台灣慣用寫法。
7. 全部通過才標 `confirmed` 並填今天為 `verifiedAt`；有任何一步做不到就標 `unverified` 並在 `notes` 寫明缺什麼。
8. 跑 `node scripts/check-links.mjs` 確認沒有 FAIL。

## 9. `scripts/check-links.mjs` 規則（Node 18+，內建 `fetch`，無相依套件）

### 全域
- UA：`Mozilla/5.0 (compatible; <站名>-linkcheck/1.0; +<網站網址>)`；`Accept-Language: en`。
- 逾時 15 秒（圖片 20 秒），用 `AbortSignal.timeout()`。
- 重試 2 次（間隔 2 秒、6 秒），只在網路錯誤、逾時、5xx、429 時重試；400／401／403／404 不重試。
- 併發：全域 4、每個主機 1、同主機間隔 ≥ 1.5 秒（YouTube 網頁 3 秒）。
- `redirect: 'follow'` 並比對 `res.url`；用 GET，讀到需要的位元組後取消。
- 只有 FAIL 才以非零結束；`--strict` 讓 WARN 也失敗；`--local` 供家用網路執行。輸出 JSON 報告＋Markdown 摘要。

### 機器人牆
任何 YouTube 網頁請求被導到 `www.google.com/sorry`、`consent.youtube.com`，或回 429 → `unknown`（WARN），
**本次不再送 YouTube 網頁請求**，只繼續 oEmbed 與 ytimg。若超過 30% 的 YouTube 資料是 `unknown`，整次標為「被擋」，不寫入它們的 health。

### 靜態檢查（不連網）
格式與正規表示式、各類型必填欄位、`id` 唯一；範圍框外 → FAIL；`lat > lng` → FAIL；座標重複 → WARN；
`verifiedAt` 超過 180 天 → WARN；`imageUrl` 為 http → FAIL、`sourceUrl` 為 http → WARN。

### `youtube` 有 `videoId`
1. oEmbed：200 有 `title` → 繼續（頻道名與資料不符 → WARN）；200 無 `title` → WARN；401／403 → FAIL「改 link-only」；
   404／400 → FAIL；5xx／429 → WARN `unknown`。
2. `/embed/ID`（帶 `Referer: <本站>/`）：直播中 → PASS；已結束 → 前兩次 WARN、第三次起 FAIL（有 `channelId` 就嘗試找新 ID）；
   `LIVE_STREAM_OFFLINE` → WARN（非當季則 PASS）；`UNPLAYABLE`／`ERROR` → FAIL（若是 `MISSING_REFERRER` 則是腳本的錯）；
   找不到標記 → WARN `unknown`。
3. 縮圖 `hqdefault_live.jpg`：404 → WARN。

### `youtube` 有 `channelId`
1. `/channel/CID/live` 讀 canonical：指向 `watch?v=X` 且 `isLive` → 存 `resolvedVideoId`；指向頻道 → WARN（3 次或 14 天後 FAIL；非當季 PASS）；404 → FAIL。
2. 若以頻道模式嵌入：`embed/live_stream?channel=`（帶 Referer）必須 `OK` 且 `video_id` 不是 `live_stream`；
   步驟 1 說有直播但這裡 ERROR → FAIL「頻道同時有多個直播，改存 videoId」。
3. `videoId` 已結束而頻道解析到另一個直播 ID → WARN「videoId 已輪替：舊 → 新」，在報告中提議修正；多直播頻道不自動套用。

### `image`
依第 3 節：內容檢查 → 新鮮度 → `Cross-Origin-Resource-Policy`、https、防快取參數 → 再檢查 `sourceUrl`。
逾時／5xx：WARN，連續 3 次 FAIL。401／403：帶 `Referer: sourceUrl` 再試一次，成功 → FAIL「有防盜連，改 link-only」。

### `link` 與所有 `sourceUrl`
最多讀 64 KB。200 且路徑未變 → PASS；同站永久轉址 → WARN「更新網址」；導到首頁或錯誤路徑、錯誤字樣、404／410 → FAIL；
403／503 → 換瀏覽器 UA 再試，仍被擋 → WARN `unknown`；TLS 錯誤 → FAIL。記錄 `frameable`。

### 彙總
每筆取最差結果；`dead` ＝連續 3 次 FAIL。

## 10. 複查頻率與排程

- 自動連結檢查：每天。直播狀態會抖動，所以連續 3 天失敗才判 `dead`。
- 人工抽查：`confirmed` 每 90 天；季節性攝影機在季初與季末。
- 營運者條款：每 6–12 個月重讀。

GitHub Actions 免費排程（推論，**尚未實際從 Actions 跑過**）：
- `schedule: cron: '17 21 * * *'`（UTC，避開整點）＋ `workflow_dispatch`；寫回結果需要 `permissions: contents: write`。
- 排程可能延遲或被略過；公開 repo 60 天沒活動會停用排程（每日提交 health 檔可保持活躍）。
- **資料中心 IP 很可能被 YouTube 與日本地方政府網站擋**（實測：連這台非資料中心的機器抓幾次 `/watch` 就被擋；
  利尻町回 503、利尻富士町回「アクセス拒否」）。所以：以 oEmbed 與 ytimg 為主要訊號、被擋一律 `unknown`、
  只在硬訊號（oEmbed 401／404、圖片 404）時讓工作失敗、CI 出現大量 `unknown` 時改用 `--local` 從家用網路跑。
- 若爬取在 CI 不穩，正規替代方案是 YouTube Data API v3（金鑰放 Actions secrets）：`videos.list` 一次可查 50 個 ID，
  可靠取得是否直播、是否可嵌入。配額數字未查證，採用前先確認。

## 未驗證事項

私人與已刪除影片的 oEmbed 狀態；年齡限制與網域限制的嵌入；有防盜連或只有 http 的靜態圖；
從 GitHub Actions 對 YouTube 的實際行為；範圍框端點、Nominatim／國土地理院／Data API 的政策與配額數字（來自記憶）。
遇到這些情況時先實測再下結論，並把結果補回這份 skill。
