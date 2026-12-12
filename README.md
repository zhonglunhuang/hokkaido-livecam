# 北海道雪球追景（Hokkaido Live Camera）

給冬季去北海道旅行的人用的手機網站：把各景點附近公開的 live camera 收在一起，出發前或旅途中可以看現場的雪況、天氣與人潮，並用手機定位找「我附近有哪些攝影機」。

- 手機優先、繁體中文介面，可以「加入主畫面」安裝成 PWA。
- 純靜態網站：沒有 build 步驟、沒有框架、沒有後端。攝影機資料是一份 JSON。
- 每台攝影機是一顆色鉛筆畫的雪球；點開後以完整 16:9 播放，或連到營運單位的網站。
- 本站不是官方服務。畫面一律嵌入營運單位自己的播放器或直接外連，**不轉存、不代理、不截圖存檔**。

## 在本機開啟

```sh
cd Hokkaido
python3 -m http.server 8000
# 瀏覽器開 http://127.0.0.1:8000/
```

一定要用 http 伺服器開，不能直接點兩下 `index.html`（`file://`）：YouTube 播放器需要網頁送出 Referer，否則會顯示「播放器設定錯誤（Error 153）」；service worker 與定位也需要 `http://127.0.0.1` 或 https。

## 檔案結構

```
index.html  styles.css  tokens.css  app.js     網站本體（單頁：我附近／地圖／景點／收藏）
manifest.webmanifest  sw.js                    PWA 設定與 service worker
data/
  cameras.json      攝影機清單（由 merge-data.py 產生，不要手改）
  spots.json        景點清單（同上）
  health.json       連結檢查的結果（由 check-links 產生）
  parts/            人工維護的原始資料，分區存放：<區>.json 與 <區>-spots.json
fonts/
  iansui-subset.woff2   手寫字型「芫荽」的子集（只含網站用得到的字）
  chars.txt             子集收了哪些字
  OFL-Iansui.txt        字型授權（必須與字型一起保留）
img/
  scene-*.svg       沒有縮圖時顯示的手繪示意圖，共 11 張（160×160，會被裁成圓形）
  paper-light*.png  paper-dark*.png    可重複的紙紋（80px 磚，各有 1x／2x／3x 三種密度：-1x、無後綴、-3x）
icons/              favicon 與 PWA 圖示
vendor/             Leaflet 與 Leaflet.markercluster（連同授權檔）
scripts/
  merge-data.py     合併 data/parts/ → data/cameras.json、data/spots.json
  check-links.mjs   連結檢查（Node 18+）
  check-links.py    連結檢查（Python 3，功能相同）
  subset-font.py    重新產生字型子集
  make-paper.py     重新產生紙紋 PNG
.github/workflows/check-links.yml    每天自動檢查連結
.claude/skills/     本專案的設計、使用者體驗、資料檢核規範（改站前先讀）
research/  demos/   研究紀錄與畫風示意
```

腳本只需要 Python 3（macOS 內建即可）。`check-links.mjs` 另需 Node 18 以上；沒有 Node 就用 `check-links.py`。

## 新增或修改一台攝影機

資料只改 `data/parts/` 裡的檔案，然後用腳本產生 `data/cameras.json`。完整規則在 `.claude/skills/livecam-data-audit/SKILL.md`，以下是摘要。

**底線：絕不編造網址、影片 ID、頻道 ID、座標。查不到就留空並標 `unverified`，或不收錄。**

1. 從**原始來源**取得網址（彙整站、搜尋結果只當線索），確認營運單位是誰。
2. 讀營運單位的使用條款／連結政策，決定 `embedPolicy`：
   - YouTube 且擁有者開放嵌入 → `embed`。
   - 靜態圖而條款沒有明文允許 → `link-only`（只外連，不把圖直接顯示在本站）。
   - 把依據寫在 `permissionNote`，條款網址寫在 `termsUrl`。
3. 實際檢查來源：
   - YouTube：影片 ID 要從正在播放的直播頁取得；確認是直播中而不是已結束的錄影。電視台這類同時開很多直播的頻道，每台各存自己的 `videoId`。
   - 靜態圖：網址必須是 https 而且固定不變；白天實際打開看過，不是佔位圖。
   - 外連：打開來源頁，確認不是「找不到頁面」。
4. 確認畫面**真的是這個地方**，不是同名的別處。
5. 座標填**攝影機所在位置**（不是被拍的對象），從地圖上點選，小數至少 4 位，必須落在北海道。
6. 中文名稱用台灣慣用寫法；`nameShort` 是木牌上的短名稱，最多 6 個全形字；`scene` 是沒有縮圖時用哪張示意圖（市街、公園、運河港口、夜景、湖、溫泉、雪場、纜車、動物園、流冰、雪原）。
7. 全部通過才把 `status` 標成 `confirmed`、`verifiedAt` 填今天；有任何一步做不到就標 `unverified`，在 `notes` 寫明缺什麼。
8. 在對應的 `<區>-spots.json` 把這台的 `id` 加進所屬景點的 `cameraIds`，並把這台的 `spot` 填成那個景點的 `id`。**每台攝影機只能屬於一個景點**，兩邊必須一致（合併腳本會檢查）。放在旅客會去找它的那個景點；別的景點也看得到時，在那個景點用 `seeAlso` 指過來，不要重複列。
9. `notes` 是內部備註（檢核過程、技術細節），網站不顯示。值得讓旅客知道的一句話寫在選填的 `visitorNote`（繁體中文、不含技術用語，例如「拍的是站前道路，不是公園裡面」）。`name.zh` 不要加「（靜態圖）」「（外連）」這類括號，類型由 `type` 表達。

一筆攝影機長這樣（必填：`id`、`name.zh`、`name.ja`、`lat`、`lng`、`type`、`sourceUrl`、`operator`、`status`、`verifiedAt`、`embedPolicy`；`youtube` 類要有 `videoId` 或 `channelId`，`image` 類要有 `imageUrl` 與 `refreshSec`）：

```json
{
  "id": "區-地點-來源",
  "name": { "zh": "中文名稱", "ja": "日本語の名前" },
  "nameShort": "短名稱",
  "scene": "市街",
  "region": "道央", "area": "札幌", "spot": "景點的 id",
  "lat": 43.0000, "lng": 141.0000,
  "type": "youtube",
  "videoId": "（11 碼，從直播頁取得）",
  "channelId": "（UC 開頭共 24 碼）",
  "sourceUrl": "https://營運單位的來源頁",
  "operator": "營運單位",
  "status": "confirmed", "verifiedAt": "2026-12-12",
  "embedPolicy": "embed", "permissionNote": "判斷依據",
  "notes": "內部備註（不顯示）", "visitorNote": "給旅客看的一句話（選填）"
}
```

景點（`<區>-spots.json`）必填 `id`、`name_zh`、`name_ja`、`region`、`area`、`lat`、`lng`、`cameraIds`；選填 `aliases`、`note`、`seeAlso`。沒有攝影機的景點 `cameraIds` 留空陣列，`note` 只寫補充說明（可以看哪個替代鏡頭、何時值得回來查；網站會自己加上「目前沒有公開攝影機」），`seeAlso` 列出可以改看的景點 `id`。以地區為單位的景點（例如「岩見澤」）座標用地區中心（車站、公所或成員鏡頭的中心），不要用位置不明的攝影機座標；任何兩個景點的座標都不能完全相同。

改完之後依序執行：

```sh
python3 scripts/merge-data.py            # 驗證並合併；有任何一筆被排除會以結束碼 1 結束並列出原因
python3 scripts/subset-font.py           # 名稱用到新的字時，重新產生字型子集
python3 scripts/check-links.py --only <新攝影機的 id>     # 或 node scripts/check-links.mjs --only <id>
```

最後在本機開站看一次：雪球有出現、點得開、畫面能播或連結能開、地圖上的位置正確。然後照「部署」一節更新 service worker 的版本。

## 合併資料

```sh
python3 scripts/merge-data.py            # 寫出 data/cameras.json 與 data/spots.json
python3 scripts/merge-data.py --check    # 只驗證、印報告，不寫檔
```

- `data/parts/*-spots.json` 是景點，其餘 `data/parts/*.json` 是攝影機。
- 逐筆驗證（必填欄位、類型對應的欄位、ID 格式、圖片必須 https、座標在北海道範圍內、確認日期不在未來、`id` 不重複，以及 `nameShort`／`scene`／`aliases` 的格式）。不合格的列出原因並排除，其餘照常寫出。
- 相同 `videoId` 或 `imageUrl` 只留先出現的那筆。
- 景點的 `cameraIds` 只留真的存在的攝影機，`hasCamera` 依結果重算。
- **分組必須雙向一致**：每台攝影機恰好被一個景點的 `cameraIds` 列到，而且它的 `spot` 就是那個景點的 `id`。以下都算「分組錯誤」，會逐條列出並以結束碼 1 結束（檔案仍會寫出方便對照，但有分組錯誤的資料不可上線）：
  - 一台攝影機被多個景點列到；
  - 一台攝影機沒被任何景點列到；
  - `spot` 沒填、指向不存在的景點，或與列到它的景點不同；
  - 兩個景點的座標完全相同（地圖標記會永遠重疊）；
  - `seeAlso` 指向不存在的景點。
- 「座標小數不到 3 位」只對 `locationPrecision` 標為 `exact`（或沒標）的攝影機提醒；概略位置與景點座標本來就是估計值，不提醒。
- 規格沒列的欄位原樣保留（包含 `visitorNote`、`seeAlso`）。輸出依 區域 → 地區 → id 排序、2 格縮排，重跑不會產生多餘的差異。
- 結束碼：0 全部合格、沒有分組錯誤；1 有排除、去重、移除或分組錯誤；2 輸入檔不是合法 JSON。上線前應該是結束碼 0、零提醒。

## 重新產生字型子集

標題、木牌、景點名用的是開源手寫字型「芫荽（Iansui）」。整套字型 9.4 MB，所以只取網站用得到的字做成子集（上限 260 KB）。**介面文字或攝影機名稱改過之後要重跑**，否則同一塊木牌上會混兩種字。

```sh
python3 -m pip install --user fonttools brotli     # 只需一次
python3 scripts/subset-font.py                     # 原始字型不在的話會自動下載到 fonts/src/（不進版控）
python3 scripts/subset-font.py --check             # 只檢查現有子集有沒有缺字
python3 scripts/subset-font.py --no-research       # 不用 research/ 的漢字補字（正式資料齊全後可用）
```

字集來源：`index.html` 與 `app.js` 的介面字、`data/` 裡每筆的中文名稱／短名稱／景點名／地區名，剩下的空間再補假名與 `research/` 出現過的地名用字。超過 260 KB 時會自動縮成只收短名稱與景點名，並以結束碼 1 提醒。

## 檢查連結

攝影機會壞：YouTube 直播重開後影片 ID 會變、直播下線、靜態圖停止更新。檢查腳本逐台確認來源還活著，把結果寫到 `data/health.json`（網站會讀它，把失效的攝影機標成離線）。

```sh
node scripts/check-links.mjs                 # 或 python3 scripts/check-links.py，兩支功能相同
node scripts/check-links.mjs --only id1,id2  # 只查幾台
node scripts/check-links.mjs --offline       # 只做不連網的格式檢查
node scripts/check-links.mjs --strict        # 有警告也算失敗
node scripts/check-links.mjs --report data/check-report.json    # 另存完整的 JSON 報告
```

部署後請把兩支腳本開頭的 `DEFAULT_SITE` 改成正式網址（或每次加 `--site https://…/`、設環境變數 `LIVECAM_SITE`）。它會當成 Referer 送給 YouTube；沒送 Referer 的話 YouTube 一律回錯誤，所以腳本啟動時會先自我測試，測到這個錯誤就直接中止（結束碼 2）。

結果分四種：

| 結果 | 意思 |
|---|---|
| 通過 | 直播中／圖片正常／來源頁正常 |
| 警告 | 還能用但要注意：直播已結束（前兩次）、圖片很久沒更新、來源頁轉址、頻道名稱變了 |
| 失敗 | 確定有問題：影片不存在、擁有者關閉嵌入、圖片 404、來源頁 404 |
| 被擋 | **檢查本身被擋**（機器人驗證、429、防火牆拒絕頁）。查不出來不等於壞了，不算失效 |

- `health.json` 每台記錄 `health`（`ok`／`degraded`／`offline`／`dead`／`unknown`）、最後檢查與最後正常的時間、連續失敗次數、最後一次的結果。連續 3 次（或超過 14 天）失敗才判 `dead`；同一台 6 小時內重跑不會重複累加。
- 標了 `id-rotates` 的直播結束時會報「需更新 ID」，並附上頻道的直播清單網址；頻道目前另有直播時會在報告裡**建議**新的影片 ID。腳本不會自己改資料，請人工確認是同一台後再更新 `data/parts/`。
- 外連到 YouTube 的攝影機（`type` 是 `link`、來源頁是 `youtube.com/channel/UC…/live` 或 `watch?v=…`，多半是擁有者關閉嵌入的直播）也會檢查：查頻道目前有沒有直播；來源網址寫死的影片若不是頻道目前的直播，會報「已輪替」並建議新的 ID。`viewerUrl` 目前不檢查。
- 超過 30% 的 YouTube 攝影機「被擋」時，整次標為被擋，這些結果不寫入 `health.json`。
- 結束碼：0 沒有失敗；1 有失敗；2 腳本或資料檔本身有問題。
- 腳本對每個主機一次只發一個請求、間隔 1.5 秒以上（YouTube 網頁 3 秒），不抓 YouTube 的 `/watch` 頁。請不要調快。

### 每天自動檢查（GitHub Actions）

`.github/workflows/check-links.yml` 每天日本時間 06:17 執行一次，把 `data/health.json` 提交回 repo；也可以在 Actions 頁面手動觸發。請在 repo 的 Settings → Secrets and variables → Actions → Variables 加一個 `LIVECAM_SITE`（正式站網址）。

**風險：GitHub 的機器是共用的機房 IP，很可能被 YouTube 與日本地方政府網站擋**（這個流程還沒有實際在 GitHub 上跑過）。所以：

- 在 Actions 上只有「硬訊號」（影片不存在、關閉嵌入、圖片或來源頁 404、資料格式錯誤）會讓工作失敗；被擋與其他較軟的訊號只寫進摘要。
- 摘要出現「本次檢查被擋」時，那次的結果不可信，請改在自己的電腦上跑 `node scripts/check-links.mjs --local`（或 Python 版），再把 `data/health.json` 提交上去。
- 出發前的幾次關鍵檢查建議都在自己的電腦上跑。
- 公開 repo 連續 60 天沒有活動時，GitHub 會停用排程；每天的 health 提交通常足以保持啟用。

## 部署到 GitHub Pages

1. 把整個資料夾推到 GitHub 的公開 repo。
2. repo 的 Settings → Pages：Source 選「Deploy from a branch」，Branch 選 `main`、資料夾選 `/ (root)`。
3. 一兩分鐘後網址是 `https://<帳號>.github.io/<repo>/`。全站都用相對路徑，放在子路徑下可以正常運作。定位與 PWA 都需要 https，GitHub Pages 已內建。
4. 用實機開一次：定位、地圖、播放、加入主畫面。

**每次改版（包含只改資料）都要更新 service worker 的快取版本**：打開 `sw.js`，把開頭的 `const VERSION = 'v1.0.0';` 改成新的字串。不改的話，已經安裝的手機會繼續用舊的快取。新增了圖片、字型等靜態檔時，也要確認它列在 `sw.js` 的預先快取清單裡。

## 資料來源與授權聲明

- **攝影機畫面**：映像・画像の著作権は各配信元に帰属します。所有影像與圖片的著作權屬於各營運單位。本站只以營運單位提供的標準播放器嵌入（YouTube，且擁有者開放嵌入時），其餘一律連到來源網站；不轉存、不代理、不截圖存檔。每台攝影機都標示營運單位與來源連結。營運單位若希望移除，請透過 repo 的 Issues 聯絡，會盡快處理。
- **地圖**：國土地理院「地理院タイル（淡色地図）」，出處 <https://maps.gsi.go.jp/development/ichiran.html>。地圖上須保留出處標示。只在使用當下讀取圖磚，不預抓、不製作離線地圖包。
- **地圖程式庫**：[Leaflet](https://leafletjs.com/)（BSD 2-Clause，授權檔在 `vendor/leaflet/LICENSE`）；[Leaflet.markercluster](https://github.com/Leaflet/Leaflet.markercluster)（MIT，授權檔在 `vendor/markercluster/MIT-LICENCE.txt`）。
- **字型**：[芫荽 Iansui](https://github.com/ButTaiwan/iansui)，Copyright 2025 The Iansui Project Authors，以 SIL Open Font License 1.1 授權（沒有保留字型名稱條款）。本站使用的是子集化後的檔案，授權全文在 `fonts/OFL-Iansui.txt`，必須與字型檔一起散布。
- **插畫與圖示**：`img/`、`icons/` 的雪球、場景示意圖與紙紋都是為本站原創繪製。場景圖是通用的示意，不代表任何一台攝影機的實際畫面。
- 本站程式碼的授權尚未決定（repo 內目前沒有 `LICENSE` 檔）。
