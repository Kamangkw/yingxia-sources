# yingxia-sources

我的映匣（Yingxia）源，自用。

## 音樂擴展

| 檔案 | 說明 |
|---|---|
| [`spotify.js`](spotify.js) | Spotify 精選歌單＋自己的歌單。歌曲資料由 Spotify 公開嵌入頁取得，播放交映匣自己配對（QQ／網易／migu／kuwo），配唔到才播 30 秒試聽。 |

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
| **曲風與心情** | 23 個：RapCaviar、RNB X、Rock Classics、Hot Country、Jazz Classics、New Classical、Dance Hits、Pop Up、TECHNO BUNKER、Happy Hits!、Mood Booster、Chill Hits、Dreamy Vibes、Stress Relief、Pop Rising、lofi beats、White Noise、Beast Mode、Workout、Power Hour、Deep Focus、Sleep、Ambient Relaxation |

> 每個貨架最多 30 個（app 的 `MusicBrowse.shelfSize`），所以分開兩組。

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

### 試聽開關

`spotify.js` 頂部有：

```js
const ALLOW_PREVIEW = false;
```

- `true`：配不到 QQ／網易／migu／kuwo 時，用 Spotify 的 30 秒試聽。
- `false`（現時設定）：不再交試聽出去，配不到源的歌直接當作沒有音源（播放器會跳過）。

改完重新載入擴展即生效，不用重裝。

### 已知限制

- Spotify 沒有公開搜尋 API，所以只搜到自己列出的歌單名字，搜不到全 Spotify。
- 完整歌曲要 Premium + OAuth，QuickJS 做不到；現時 `ALLOW_PREVIEW = false`，配不到源的歌直接跳過。
- 歌單快取 15 分鐘；取不到的專輯封面短快取 3 分鐘。
- Spotify 嵌入頁只給約 100 首，超過的歌（例如 830 首的歌單）拿不到。
- 歌單內的歌每頁 20 首，逐頁載入。
- 專輯封面並行 4 個請求（以前 10 個）：慢少少，但手機網絡模組不會長時間滿載發熱。
- 封面快取集中在一個 key、上限 300 首；每頁只寫一次快取（以前每首歌寫一次）。
- 向 Spotify 要資料時用 `Accept-Language: zh-HK`，所以中文歌手顯示中文名（姜濤、林欣彤）；西方歌手仍是英文名（Spotify 本身如此）。
