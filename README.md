# yingxia-sources

我的映匣（Yingxia）源，自用。

## 音樂擴展

| 檔案 | 說明 |
|---|---|
| [`spotify.js`](spotify.js) | Spotify 精選歌單＋自己的歌單＋歌手／專輯。貨架卡片同搜尋結果由 Spotify 公開 oEmbed 取（名＋封面），歌曲由嵌入頁取（歌名、歌手、時長、試聽）。播放交映匣自己配對（QQ／網易／migu／kuwo），配唔到就跳過。 |

### 加入映匣

映匣 › 設定 › 音樂 › 音樂擴展 › 新增，貼：

```
https://raw.githubusercontent.com/Kamangkw/yingxia-sources/main/spotify.js
```

### 貨架

| 貨架 | 內容 |
|---|---|
| **我的歌單** | `MINE` 陣列（目前 6 個：Signal / Noise、Liked Dec 2023、Kama -Modern、Kama-Classic、Kama-Sound、Kama Liked） |
| **排行榜** | 14 個：Top 50 Global / USA / UK / Japan、Top Songs Global、All Out 70s / 80s / 2000s / 2010s、Today's Top Hits、New Music Friday、mint、Mega Hit Mix、Party Hits |
| **廣東歌** | 6 個（全部 Spotify 官方／Spotify 自家曲風歌單）：Hot Hits Hong Kong、Top 50 - Hong Kong、Top Songs - Hong Kong、The Sound of Cantopop、The Sound of Classic Cantopop、The Sound of Vintage Cantonese Pop |
| **曲風與心情** | 23 個：RapCaviar、RNB X、Rock Classics、Hot Country、Jazz Classics、New Classical、Dance Hits、Pop Up、TECHNO BUNKER、Happy Hits!、Mood Booster、Chill Hits、Dreamy Vibes、Stress Relief、Pop Rising、lofi beats、White Noise 10 Hours、Beast Mode、Workout、Power Hour、Deep Focus、Sleep、Ambient Relaxation |
| **歌手** | `ARTISTS` 陣列，**預設空**（空貨架 app 唔會顯示）。填咗就有每位歌手嘅熱門 10 首 |
| **專輯** | `ALBUMS` 陣列，**預設空**。填咗就有整張碟，逐首歌連真實專輯名 |

> 每個貨架最多 30 個（app 的 `MusicBrowse.shelfSize`），所以分開幾組。

### 加自己的歌單

改 `spotify.js` 的 `MINE` 陣列：

```js
const MINE = [
    { id: '5ABHKGoOzxkaa28ttQV9sE' },
];
```

歌單 ID ＝ 分享連結 `open.spotify.com/playlist/` 後面那 22 個字元。要設公開。

找歌單 ID：你的 User 頁面網址是 `/user/<用戶ID>`，那串用戶 ID 不是歌單 ID。
請逐個打開歌單再複製網址。

### 加歌手／專輯

同一個檔，填 `ARTISTS` 或 `ALBUMS`：

```js
const ARTISTS = [
    { id: '6R57JlNKlnNrYaji0vw8xx', name: 'Gareth.T' },  // open.spotify.com/artist/【22 個字元】
];
const ALBUMS = [
    { id: '1ATL5GLyefJaxhQzSPVrLX', name: 'Scorpion' }, // open.spotify.com/album/【22 個字元】
];
```

- 歌手 = 佢嘅熱門 10 首（Spotify 嵌入頁就係得咁多）。
- 專輯 = 全張碟，有真實專輯名同曲目次序。
- 填咗歌手之後，**搜尋打歌手名就搜到佢啲歌**——呢個係唯一「搜歌」嘅方法（Spotify 冇公開搜尋 API）。
- `name` 可以唔填，會由 Spotify 取（歌單名會跟語言設定變中文，例如「前 50 名 - 全球」）。

### 搜尋點運作

Spotify 沒有公開搜尋 API，所以只搜你列出的東西：

- 打歌單／專輯名 → 回該張卡片；再打開就有歌。
- 打歌手名 → 直接回佢嘅熱門歌（歌手排先）。
- 打歌名／歌手名而有歌命中 → 只回命中嗰啲歌；一首都唔中就回匹配歌單入面嘅歌。
- 同一首歌喺幾張歌單出現只會出一次。

### 試聽開關

`spotify.js` 頂部有：

```js
const ALLOW_PREVIEW = false;
```

- `true`：配不到 QQ／網易／migu／kuwo 時，用 Spotify 的 30 秒試聽。
- `false`（現時設定）：不再交試聽出去，配不到源的歌直接當作沒有音源（播放器會跳過）。
  連歌曲資料裡面都唔會放 preview。

改完重新載入擴展即生效，不用重裝。

### 效能／快取

- **貨架卡片用 oEmbed**：一張卡約 700 bytes，唔使下載 89 KB 嵌入頁。
  23 張卡嘅貨架實測 3.3 MB → 16 KB、1875 ms → 1194 ms。死咗嘅歌單直接 404，唔使抓成頁先知。
- **歌曲用嵌入頁**：一張歌單一次（之後 15 分鐘內靠快取），但每首歌嘅封面要另外打一次 oEmbed，
  所以打開一張歌單 = 1 個嵌入頁 + 每頁 20 個封面請求（實測約 1.4 秒）。
- 並行請求一律 4 個（以前搜尋用 10 個）：慢少少，但手機網絡模組不會長時間滿載發熱。
- 歌單快取 15 分鐘；取不到的短快取 3 分鐘（包括斷網）。
- 200 但無 entity（Spotify 偶爾回空殼）會重試一次先當真，唔會即刻當張歌單無咗。
- 快取 key 全部有 `spotify.v2.` 版本前綴；封面表上限 300 首；
  12 小時都無人再讀嘅頁面／entity 會喺下次寫入時清走（app 的 `local` 冇得列 key，所以自己記一本賬）。

### 已知限制

- Spotify 沒有公開搜尋 API，所以只搜到自己列出的歌單、歌手、專輯。
- 完整歌曲要 Premium + OAuth，QuickJS 做不到；現時 `ALLOW_PREVIEW = false`，配不到源的歌直接跳過。
- 嵌入頁最多 100 首（實測 49 張歌單：26 張剛好 100、13 張剛好 50），超過的歌拿不到。
  所以「Liked Dec 2023」只見到前 100 首。
- 歌手貨架只有熱門 10 首；專輯貨架要你自己填 ID。
- 歌單內的歌每頁 20 首，逐頁載入（app 見到短頁或空頁就當完）。
- 歌單唔會有專輯名（以前每首歌嘅專輯都顯示歌單名）；真專輯先有。
- 歌手中間唔會再切開（以前 "Tyler, The Creator" 會變兩個歌手）。
- 向 Spotify 要資料時用 `Accept-Language: zh-HK`，所以中文歌手顯示中文名（姜濤、林欣彤）、
  但**歌單名亦會跟住變**（例如 Top 50 - Global 會變「前 50 名 - 全球」）；
  排行榜／廣東歌／曲風三個貨架用寫死嘅英文名，所以搜尋打英文名先中。
