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

- **我的歌單** — `MINE` 陣列（目前 6 個：Fresh Finds、Signal / Noise、Liked Dec 2023、Kama -Modern / Classic / Sound）
- **精選歌單** — Spotify 官方 11 個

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

### 已知限制

- Spotify 沒有公開搜尋 API，所以只搜到自己列出的歌單名字，搜不到全 Spotify。
- 完整歌曲要 Premium + OAuth，QuickJS 做不到；配不到源時只播 30 秒試聽。
- 歌單快取 15 分鐘。

## TVBox 源

| 目錄 | 說明 |
|---|---|
| [`tvmaze/`](tvmaze/) | TVMaze 劇集資料示範源，證明骨架與 iPhone 相容性。沒有串流地址，play 回 parse=1。 |

訂閱網址：

```
https://raw.githubusercontent.com/Kamangkw/yingxia-sources/main/tvmaze/tvbox.json
```
