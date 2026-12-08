/*!
 * @name Spotify 精選歌單
 * @description Spotify 官方精選歌單、自己的歌單（MINE）、自己的歌手（ARTISTS）同專輯（ALBUMS）；每首歌有自己的專輯封面。Spotify 沒有公開搜尋 API，所以只搜自己列出的歌單、歌手同專輯。
 * @version 1.2.0
 * @author Kamangkw
 */

// Spotify 音樂源（Listenify / XPTV extension 格式）
//
// 資料來源分兩層，邊種嘢就用最平嘅一種：
//
//   1. 卡片（貨架、搜尋結果）：oEmbed。一個 playlist／album／artist 只回名同封面，
//      約 700 bytes；死咗或者私人嘅歌單直接 404。之前用嵌入頁要成 89 KB，
//      即係 23 張卡嘅貨架由 3.3 MB 降到 16 KB（實測，並行 4）。
//      open.spotify.com/oembed?url=https://open.spotify.com/<kind>/<id>
//
//   2. 歌曲：嵌入頁 /embed/<kind>/<id>，頁面內嵌完整 trackList：歌名、歌手、時長、
//      30 秒試聽網址。playlist、album、artist 三個 kind 都有 trackList
//      （artist 係熱門 10 首，album 係全張碟）。
//
// 歌曲封面：trackList 每項嘅 coverArt 都係 null，所以逐首去 oEmbed 取該首歌自己嘅
// 專輯封面（thumbnail_url，300x300）。取不到就退回歌單／專輯封面。
// 成功結果快取 15 分鐘，失敗結果短快取 3 分鐘。
//
// ⚠️ 能力邊界（實測）：
//   - Spotify 沒有公開搜尋 API（/search 頁只有空殼、get_access_token 403、Web API 無 token 429）
//     → 只可以搜「自己列出的歌單／歌手／專輯」，不可以搜全 Spotify 的歌曲。
//   - 試聽只有 30 秒；完整歌曲要 Premium + OAuth，QuickJS 做唔到。
//   - 嵌入頁最多 100 首：超過嘅歌（例如 830 首嘅歌單）拿不到。
//   - 私人歌單讀不到（嵌入頁無 entity、oEmbed 404）。
//
// 只用 prelude 提供的 $fetch / $cache / JSON / Promise，所以 iPhone、iPad、Apple TV 都跑得。

const SPOTIFY_EMBED = 'https://open.spotify.com/embed/';
const SPOTIFY_OEMBED = 'https://open.spotify.com/oembed?url=https://open.spotify.com/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Spotify 會按 Accept-Language 回歌名／歌手名／歌單名：zh-HK 時「Keung To」變「姜濤」、
// 「Mag Lam」變「林欣彤」，西方歌手照舊英文（John Lennon 不變，Yoko Ono 變小野洋子）。
// 實測 50 張歌單只有 1 張首次載入偶爾回唔到 entity（重試即得），其餘全部正常。
const LANG = 'zh-HK,zh;q=0.9';

// ── 試聽開關 ─────────────────────────────────────────────────────────────
// Spotify 只提供 30 秒 preview（p.scdn.co/mp3-preview/…），完整歌曲要 Premium + OAuth，QuickJS 做唔到。
// 所以配到 QQ／網易／migu／kuwo 就播完整歌；配唔到，app 會退到這裡給的 preview。
//
//   true  = 保留 30 秒試聽（歌曲嘅 ext 會帶 preview）
//   false = 不再把 preview 交出去，連 ext 都唔放（現時設定）。配唔到源的歌直接跳過。
//
// 改完直接重新載入擴展即可，不用重裝。
const ALLOW_PREVIEW = false;

// ── 你自己的歌單：喺呢個陣列加一行就得 ──────────────────────────────────
// 只要係「公開」歌單（Spotify 裡任何人開得到）。私人歌單讀唔到。
// 寫法：{ id: '歌單ID' }，名稱會自動由 Spotify 取；想強制用某個名就加 name: '…'。
// 歌單 ID ＝ open.spotify.com/playlist/【這串 22 個字元】 或分享連結 ?si= 前面那段。
//
// 例：{ id: '5ABHKGoOzxkaa28ttQV9sE' },
const MINE = [
    { id: '6kkUEvsKS5gpc34s3AV33I' }, // Signal / Noise
    { id: '53tKn4V09cT2qUSBzDVmME' }, // Liked Dec 2023
    { id: '0YUGFcwpnTZTvDaZRyZuGo' }, // Kama -Modern
    { id: '0UtTncBvT4QFrtyEs3pxXp' }, // Kama-Classic
    { id: '4C4lAq0xChr7kuFRxiCm2f' }, // Kama-Sound
    { id: '1hZAKW7nE9iqsyhhsWezKr' }, // Kama Liked
];

// ── 歌手貨架：填咗先會出（空陣列就唔出呢個貨架）─────────────────────────
// ID ＝ open.spotify.com/artist/【22 個字元】。歌單係佢嘅熱門 10 首（Spotify 嵌入頁上限）。
// 填咗之後 search 可以用歌手名搜到佢嘅歌——呢個係唯一「搜歌」嘅方法。
//
// 例（Gareth.T，2026-12 實測 ID 有效、讀到 10 首熱門）：{ id: '6R57JlNKlnNrYaji0vw8xx', name: 'Gareth.T' },
const ARTISTS = [];

// ── 專輯貨架：填咗先會出 ────────────────────────────────────────────────
// ID ＝ open.spotify.com/album/【22 個字元】。成張碟逐首歌，有齊曲目次序。
//
// 例：{ id: '1ATL5GLyefJaxhQzSPVrLX', name: 'Scorpion' },
const ALBUMS = [];

// 已逐一實測過的 Spotify 官方榜單（2026-12 驗證，每個都確認讀到 trackList）
// 分兩組：app 每個貨架最多 30 個（MusicBrowse.shelfSize），所以唔可以全部塞一組。
const CHART = [
    // 地區榜
    { id: '37i9dQZEVXbMDoHDwVN2tF', name: 'Top 50 - Global' },
    { id: '37i9dQZEVXbLRQDuF5jeBp', name: 'Top 50 - USA' },
    { id: '37i9dQZEVXbLnolsZ8PSNw', name: 'Top 50 - United Kingdom' },
    { id: '37i9dQZEVXbKXQ4mDTEBXq', name: 'Top 50 - Japan' },
    { id: '37i9dQZEVXbNG2KDcFcKOF', name: 'Top Songs - Global' },
    // 年代榜
    { id: '37i9dQZF1DWTJ7xPn4vNaz', name: 'All Out 70s' },
    { id: '37i9dQZF1DX4UtSsGT1Sbe', name: 'All Out 80s' },
    { id: '37i9dQZF1DX4o1oenSJRJd', name: 'All Out 2000s' },
    { id: '37i9dQZF1DX5Ejj0EkURtP', name: 'All Out 2010s' },
    // 熱門
    { id: '37i9dQZF1DXcBWIGoYBM5M', name: "Today's Top Hits" },
    { id: '37i9dQZF1DX4JAvHpjipBk', name: 'New Music Friday' },
    { id: '37i9dQZF1DX4dyzvuaRJ0n', name: 'mint' },
    { id: '37i9dQZF1DXbYM3nMM0oPk', name: 'Mega Hit Mix' },
    { id: '37i9dQZF1DXa2PvUpywmrr', name: 'Party Hits' },
];

// 廣東歌（全部 2026-12 逐一實測讀到 trackList；「Spotify」＝官方編輯歌單，
// 「The Sounds of Spotify」＝Spotify 自家按曲風生成的歌單）
const CANTO = [
    { id: '37i9dQZF1DX4UYQxwfbtyk', name: 'Hot Hits Hong Kong' },
    { id: '37i9dQZEVXbLwpL8TjsxOG', name: 'Top 50 - Hong Kong' },
    { id: '37i9dQZEVXbMdvweCgpBAe', name: 'Top Songs - Hong Kong' },
    { id: '6h7Jr2zbuBSNKAzajJ7BvD', name: 'The Sound of Cantopop' },
    { id: '2CTX0IxBoq69Kq4trHCzAD', name: 'The Sound of Classic Cantopop' },
    { id: '4uQKmfsrx5mLF1kcrJjASZ', name: 'The Sound of Vintage Cantonese Pop' },
];

const GENRE = [
    // 曲風
    { id: '37i9dQZF1DX0XUsuxWHRQd', name: 'RapCaviar' },
    { id: '37i9dQZF1DX4SBhb3fqCJd', name: 'RNB X' },
    { id: '37i9dQZF1DWXRqgorJj26U', name: 'Rock Classics' },
    { id: '37i9dQZF1DX1lVhptIYRda', name: 'Hot Country' },
    { id: '37i9dQZF1DXbITWG1ZJKYt', name: 'Jazz Classics' },
    { id: '37i9dQZF1DWV0gynK7G6pD', name: 'New Classical' },
    { id: '37i9dQZF1DX0BcQWzuB7ZO', name: 'Dance Hits' },
    { id: '37i9dQZF1DX6aTaZa0K6VA', name: 'Pop Up' },
    { id: '37i9dQZF1DX6J5NfMJS675', name: 'TECHNO BUNKER' },
    // 心情
    { id: '37i9dQZF1DXdPec7aLTmlC', name: 'Happy Hits!' },
    { id: '37i9dQZF1DX3rxVfibe1L0', name: 'Mood Booster' },
    { id: '37i9dQZF1DX4WYpdgoIcn6', name: 'Chill Hits' },
    { id: '37i9dQZF1DWSiZVO2J6WeI', name: 'Dreamy Vibes' },
    { id: '37i9dQZF1DWXe9gFZP0gtP', name: 'Stress Relief' },
    { id: '37i9dQZF1DWUa8ZRTfalHk', name: 'Pop Rising' },
    { id: '37i9dQZF1DWWQRwui0ExPn', name: 'lofi beats' },
    { id: '37i9dQZF1DWUZ5bk6qqDSy', name: 'White Noise 10 Hours' },
    // 運動／專注／睡眠
    { id: '37i9dQZF1DX76Wlfdnj7AP', name: 'Beast Mode' },
    { id: '37i9dQZF1DX70RN3TfWWJh', name: 'Workout' },
    { id: '37i9dQZF1DX32NsLKyzScr', name: 'Power Hour' },
    { id: '37i9dQZF1DWZeKCadgRdKQ', name: 'Deep Focus' },
    { id: '37i9dQZF1DWZd79rJ6a7lp', name: 'Sleep' },
    { id: '37i9dQZF1DX3Ogo9pFvBkY', name: 'Ambient Relaxation' },
];

// 每個貨架：kind 決定 app 叫邊個方法（playlist → getPlaylists、album → getAlbums、artist → getArtists），
// 亦決定打開卡片時 getSongs 要讀邊種嵌入頁。
const SHELVES = {
    mine: { kind: 'playlist', list: MINE },
    chart: { kind: 'playlist', list: CHART },
    canto: { kind: 'playlist', list: CANTO },
    genre: { kind: 'playlist', list: GENRE },
    artist: { kind: 'artist', list: ARTISTS },
    album: { kind: 'album', list: ALBUMS },
};

const SHELF_TTL = 15 * 60 * 1000; // 15 分鐘：歌單加減歌最多等 15 分鐘就見到
const FAIL_TTL = 3 * 60 * 1000; // 3 分鐘：取不到的東西短快取，避免同一張歌單／同一次搜尋不停重試
const PAGE_SIZE = 20; // getSongs 每頁 20 首（app 的 MusicCollections.pageSize）：只取該頁 20 首的封面
const COVER_LIMIT = 300; // 封面表上限：滿了就丟最舊的
const KEEP_MS = 12 * 60 * 60 * 1000; // 12 小時都無人再讀嘅頁面／entity 就刪，免得快取檔越滾越大
const BOOK_KEY = 'spotify.v2.book'; // 封面表＋「我寫過邊個 key」嘅賬簿（放在同一個 key：一次寫入）
const STORE = 'spotify.v2.'; // 所有快取 key 的前綴；改格式時改版本號就係全新一份，舊嘅自然過期

// 一次最多 4 個請求：QuickJS 同 Spotify 都受得住，又唔會太慢。
// （10 個雖然快，但同時開 10 條 HTTPS 連線會令手機網絡模組長時間滿載而發熱。）
async function pool(items, limit, work) {
    const out = new Array(items.length);
    let next = 0;
    const runners = [];
    for (let i = 0; i < Math.min(limit, items.length); i++) {
        runners.push((async () => {
            while (true) {
                const index = next++;
                if (index >= items.length) return;
                out[index] = await work(items[index], index);
            }
        })());
    }
    await Promise.all(runners);
    return out;
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---- 快取賬簿 ----

// app 的 $cache 寫入係整份 preferences.json 重寫（ScriptRuntime.swift），所以：
//   - 封面集中一個 key，一頁只寫一次；
//   - 「我寫過邊個 key」都記在同一個 key 裡面，一次寫入順便清走舊嘅；
//   - app 的 local 冇得列 key，所以唔記住就永遠清唔到過期嘅頁面。
let book = null;

function bookRead() {
    if (!book) {
        const value = $cache.get(BOOK_KEY);
        const usable = value && typeof value === 'object' && !Array.isArray(value);
        book = usable ? value : {};
        if (!book.covers || typeof book.covers !== 'object' || Array.isArray(book.covers)) book.covers = {};
        if (!book.keys || typeof book.keys !== 'object' || Array.isArray(book.keys)) book.keys = {};
    }
    return book;
}

function coversRead() {
    return bookRead().covers;
}

function rememberCover(trackID, url) {
    coversRead()[trackID] = { url: url, at: Date.now() };
}

// 寫快取，順手登記喺賬簿（真正寫入賬簿要等 flush，因為寫一次就重寫成個檔）。
function remember(key, value) {
    $cache.set(key, value);
    bookRead().keys[key] = Date.now();
}

// 一頁／一次搜尋完，寫一次賬簿：先清走 12 小時無再讀嘅 key，再將封面表裁剪到上限。
function flush() {
    const ledger = bookRead();
    const now = Date.now();

    const written = Object.keys(ledger.keys);
    for (let i = 0; i < written.length; i++) {
        const key = written[i];
        if (now - (ledger.keys[key] || 0) > KEEP_MS) {
            $cache.del(key);
            delete ledger.keys[key];
        }
    }

    const covers = Object.keys(ledger.covers);
    if (covers.length > COVER_LIMIT) {
        covers.sort((a, b) => (ledger.covers[a].at || 0) - (ledger.covers[b].at || 0));
        for (let i = 0; i < covers.length - COVER_LIMIT; i++) delete ledger.covers[covers[i]];
    }

    $cache.set(BOOK_KEY, ledger);
}

// ---- 工具 ----

// 一次請求，status 0（斷網）／429／5xx 重試一次先放棄。
// 注意：app 的 $fetch 永遠唔會 throw——失敗都係回 { status: 0 }，所以唔可以靠 try/catch。
async function fetchText(url, retries) {
    const headers = { 'User-Agent': UA, 'Accept-Language': LANG };
    const tries = retries == null ? 1 : retries;
    let answer = null;
    for (let attempt = 0; attempt <= tries; attempt++) {
        answer = await $fetch.get(url, { headers: headers });
        const status = answer ? Number(answer.status) || 0 : 0;
        if (status !== 0 && status !== 429 && status < 500) return answer;
        if (attempt < tries) await sleep(300);
    }
    return answer && { status: Number(answer.status) || 0, data: answer.data };
}

// Spotify 的排版夾雜 U+00A0（不斷行空格）同 U+2018/2019（彎引號）；統一成普通字元。
// （U+00A0 用 \u00a0 寫，唔好直接打個字元入去：編輯器會當普通空格改咗佢。）
function clean(text) {
    return String(text == null ? '' : text)
        .replace(/\u00a0/g, ' ')
        .replace(/[‘’]/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
}

function trackID(track) {
    const uri = String(track && track.uri ? track.uri : '');
    return uri.split(':').pop() || String((track && track.uid) || '');
}

// 嵌入頁的 entity -> 封面網址。歌單有 coverArt；專輯同歌手冇，最大張圖喺 visualIdentity.image。
function cover(e) {
    const sources = (e && e.coverArt && e.coverArt.sources) || [];
    const pick = sources.find((s) => s && s.url);
    if (pick) return pick.url;

    const images = (e && e.visualIdentity && e.visualIdentity.image) || [];
    let url = '';
    let width = -1;
    for (let i = 0; i < images.length; i++) {
        const image = images[i];
        if (!image || !image.url) continue;
        const size = Number(image.maxWidth) || 0;
        if (size > width) {
            url = image.url;
            width = size;
        }
    }
    return url;
}

// 嵌入頁的 entity 連每首 track 的十幾個欄位一齊快取，一張 100 首的歌單就 40+ KB，
// 而 app 每次寫快取都會重新序列化整個 preferences.json（ScriptRuntime.swift）。這裡只留
// 我們實際會用的欄位，一首約 120 bytes，寫入同讀取都輕很多。
function compactEntity(e) {
    const tracks = [];
    for (let i = 0; i < e.trackList.length; i++) {
        const t = e.trackList[i];
        if (!t || !t.title) continue;
        const preview = t.audioPreview && t.audioPreview.url ? String(t.audioPreview.url) : '';
        tracks.push({
            title: t.title,
            subtitle: t.subtitle || '',
            uri: t.uri || '',
            uid: t.uid || '',
            duration: t.duration || 0,
            preview: preview,
        });
    }
    // 專輯／歌手嘅封面喺 visualIdentity，壓縮時就順手變成一般嘅 coverArt，後面全部當一樣處理。
    const art = cover(e);
    return { name: e.name || '', uri: e.uri || '', coverArt: art ? { sources: [{ url: art }] } : null, trackList: tracks };
}

function parseEntity(text) {
    if (typeof text !== 'string') return null;
    const m = text.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
    if (!m) return null;
    let data;
    try { data = JSON.parse(m[1]); } catch (e) { return null; }
    const entity = data && data.props && data.props.pageProps && data.props.pageProps.state
        && data.props.pageProps.state.data && data.props.pageProps.state.data.entity;
    if (!entity || !Array.isArray(entity.trackList)) return null;
    return compactEntity(entity);
}

const ENTITY_INFLIGHT = {};

// 取嵌入頁的 entity（歌單／專輯／歌手的 trackList）。
// 結果（連 null）快取 15 分鐘，同一時間同一個 id 的請求合併做一個。
// 200 但無 entity = Spotify 偶爾回空殼（實測 50 張得 1 張）：重試一次先當真，
// 唔好即刻記住「呢張歌單無咗」15 分鐘。
async function entity(id, kind) {
    if (!id) return null;
    const k = kind === 'album' || kind === 'artist' ? kind : 'playlist';
    const cacheKey = STORE + 'entity.' + k + '.' + id;

    const cached = $cache.get(cacheKey);
    const ttl = cached && cached.short ? FAIL_TTL : SHELF_TTL;
    if (cached && cached.at && Date.now() - cached.at < ttl && cached.entity !== undefined) {
        return cached.entity;
    }

    const flight = k + ':' + id;
    const shared = ENTITY_INFLIGHT[flight];
    if (shared) return shared;

    const job = (async () => {
        const url = SPOTIFY_EMBED + k + '/' + id;
        let answer = await fetchText(url, 1);
        let status = answer ? Number(answer.status) || 0 : 0;
        let found = status === 200 ? parseEntity(answer.data) : null;

        if (!found && status === 200) {
            await sleep(250);
            answer = await fetchText(url, 0);
            status = answer ? Number(answer.status) || 0 : 0;
            found = status === 200 ? parseEntity(answer.data) : null;
        }

        // 只有「Spotify 答咗」先快取：404（私人／下架）係固定答案，可以記 15 分鐘；
        // 200 但無 entity 係空殼，短快取 3 分鐘等佢自己好返；429／斷網唔快取。
        if (status === 404) remember(cacheKey, { at: Date.now(), entity: null });
        else if (found) remember(cacheKey, { at: Date.now(), entity: found });
        else if (status === 200) remember(cacheKey, { at: Date.now(), entity: null, short: true });
        return found;
    })();

    ENTITY_INFLIGHT[flight] = job;
    try {
        return await job;
    } finally {
        delete ENTITY_INFLIGHT[flight];
    }
}

// 同一個 track 可能同時出現幾次（搜尋會展開幾張歌單）：共用同一個請求。
const TRACK_COVER_INFLIGHT = {};

// 一首歌自己的專輯封面。失敗（斷網、非 200、無 thumbnail_url）一律回空字串，
// 由呼叫處用歌單／專輯封面補底，保證不會比現狀差。
// 成功快取 15 分鐘；失敗（包括 429 同斷網）快取 3 分鐘：否則同一張歌單翻頁／搜尋會不停重試，
// 越試越慢，亦都會撞到 Spotify 的 rate limit。
async function albumCover(trackIDValue) {
    if (!trackIDValue) return '';

    const cached = coversRead()[trackIDValue];
    if (cached && cached.at && typeof cached.url === 'string') {
        const age = Date.now() - cached.at;
        if (cached.url ? age < SHELF_TTL : age < FAIL_TTL) return cached.url;
    }

    const shared = TRACK_COVER_INFLIGHT[trackIDValue];
    if (shared) return shared;

    const job = (async () => {
        const answer = await fetchText(SPOTIFY_OEMBED + 'track/' + String(trackIDValue), 1);
        const status = answer ? Number(answer.status) || 0 : 0;
        if (status !== 200) {
            rememberCover(trackIDValue, '');
            return '';
        }
        let data = answer.data;
        if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch (err) { data = null; }
        }
        const url = data && typeof data.thumbnail_url === 'string' ? data.thumbnail_url : '';
        rememberCover(trackIDValue, url);
        return url;
    })();

    TRACK_COVER_INFLIGHT[trackIDValue] = job;
    try {
        return await job;
    } finally {
        delete TRACK_COVER_INFLIGHT[trackIDValue];
    }
}

// 卡片：oEmbed 只回名同封面（約 700 bytes），唔使為咗一個名下載 89 KB 嵌入頁。
// 死咗／私人嘅歌單回 404，亦都係平價兼固定嘅答案（快取 15 分鐘）。
const CARD_INFLIGHT = {};

async function card(id, kind) {
    if (!id) return null;
    const k = kind === 'album' || kind === 'artist' ? kind : 'playlist';
    const cacheKey = STORE + 'card.' + k + '.' + id;

    const cached = $cache.get(cacheKey);
    const ttl = cached && cached.short ? FAIL_TTL : SHELF_TTL;
    if (cached && cached.at && Date.now() - cached.at < ttl && cached.card !== undefined) {
        return cached.card;
    }

    const shared = CARD_INFLIGHT[k + ':' + id];
    if (shared) return shared;

    const job = (async () => {
        const answer = await fetchText(SPOTIFY_OEMBED + k + '/' + id, 1);
        const status = answer ? Number(answer.status) || 0 : 0;
        let found = null;
        if (status === 200) {
            let data = answer.data;
            if (typeof data === 'string') {
                try { data = JSON.parse(data); } catch (err) { data = null; }
            }
            const name = clean(data && data.title);
            if (name) {
                found = {
                    name: name,
                    cover: data && typeof data.thumbnail_url === 'string' ? data.thumbnail_url : '',
                };
            }
        }
        // 同 entity 一樣：404 係固定答案記 15 分鐘；200 但無名就短快取，唔好一張卡都記死 15 分鐘。
        if (status === 404) remember(cacheKey, { at: Date.now(), card: null });
        else if (found) remember(cacheKey, { at: Date.now(), card: found });
        else if (status === 200) remember(cacheKey, { at: Date.now(), card: null, short: true });
        return found;
    })();

    CARD_INFLIGHT[k + ':' + id] = job;
    try {
        return await job;
    } finally {
        delete CARD_INFLIGHT[k + ':' + id];
    }
}

function cardItem(id, kind, name, c) {
    return {
        id: String(id),
        name: clean(name || (c && c.name)),
        cover: (c && c.cover) || '',
        ext: { gid: 'songs', pid: String(id), kind: kind },
    };
}

// Spotify 的 trackList 一項 -> 這個 app 的歌曲格式
// cover 用該首歌自己的專輯封面；取不到才退回歌單／專輯封面（e 的 coverArt）。
// artist 唔再按逗號切開再駁 ' / '：app 自己會用 '/' 分歌手（MusicExtensions.swift），
// 切開反而會搞爛 "Tyler, The Creator"、"AC/DC" 呢類名。
async function song(track, e, id, kind) {
    const title = clean(track.title);
    if (!title) return null;
    const tid = trackID(track);
    const own = await albumCover(tid);
    // duration 是毫秒（app 見到 > 36000 會自動除以 1000，但這裡直接給秒更清楚）
    const ms = Number(track.duration) || 0;
    const item = {
        id: tid,
        name: title,
        artist: { name: clean(track.subtitle) },
        cover: own || cover(e),
        duration: Math.round(ms / 1000),
        ext: { gid: 'songs', pid: String(id), kind: kind, tid: tid },
    };
    // 專輯名只有真專輯先有意思；歌單名唔可以當專輯名（每首歌嘅專輯都變咗歌單名）。
    if (kind === 'album') item.album = { name: clean(e.name) };
    if (ALLOW_PREVIEW) item.ext.preview = String(track.preview || '');
    return item;
}

// trackList -> 歌曲陣列。專輯封面逐首打 oEmbed，並行 4 個。
// 嵌入頁一次過畀晒成張歌單，所以呢度只做「呢一頁」嘅歌。
async function songs(trackList, e, id, kind) {
    const list = await pool(trackList, 4, (track) => song(track, e, id, kind));
    return list.filter(Boolean);
}

// 名稱比對的排序：完全一樣 > 開頭一樣 > 包含 > 唔中。
function rankName(name, query) {
    const text = clean(name).toLowerCase();
    if (!text || !query) return 3;
    if (text === query) return 0;
    if (text.indexOf(query) === 0) return 1;
    if (text.indexOf(query) >= 0) return 2;
    return 3;
}

// ---- Listenify 方法 ----

function getConfig() {
    return jsonify({
        name: 'Spotify 精選歌單',
        ver: 2,
        tabLibrary: {
            name: 'Spotify',
            groups: [
                { name: '我的歌單', type: 'playlist', ui: 1, ext: { gid: 'mine' } },
                { name: '排行榜', type: 'playlist', ui: 1, ext: { gid: 'chart' } },
                { name: '廣東歌', type: 'playlist', ui: 1, ext: { gid: 'canto' } },
                { name: '曲風與心情', type: 'playlist', ui: 1, ext: { gid: 'genre' } },
                // 下面兩個貨架要喺 ARTISTS／ALBUMS 填咗先會出現（app 會跳過空貨架）
                { name: '歌手', type: 'artist', ui: 1, ext: { gid: 'artist' } },
                { name: '專輯', type: 'album', ui: 1, ext: { gid: 'album' } },
            ],
        },
    });
}

// 貨架：每張卡片的 id 就是 Spotify 的歌單／專輯／歌手 ID；
// 名字同封面即時由 oEmbed 取（約 700 bytes 一張），並快取 15 分鐘。
async function shelf(ext, kind) {
    const { gid } = argsify(ext);
    const definition = SHELVES[gid] || null;
    if (!definition || definition.kind !== kind || !definition.list.length) return jsonify({ list: [] });

    const cacheKey = STORE + 'shelf.' + gid;
    const cached = $cache.get(cacheKey);
    if (cached && cached.at && Date.now() - cached.at < SHELF_TTL && Array.isArray(cached.list)) {
        return jsonify({ list: cached.list });
    }

    const answers = await pool(definition.list, 4, async (item) => {
        const c = await card(item.id, kind);
        const name = clean(item.name || (c && c.name));
        // 連名都無（私人、已刪、連唔到）就跳過，唔會出現空卡片
        if (!name) return null;
        return cardItem(item.id, kind, name, c);
    });

    const list = answers.filter((card) => card && card.name);
    if (list.length) remember(cacheKey, { at: Date.now(), list });
    flush();
    return jsonify({ list });
}

async function getPlaylists(ext) { return shelf(ext, 'playlist'); }
async function getArtists(ext) { return shelf(ext, 'artist'); }
async function getAlbums(ext) { return shelf(ext, 'album'); }

// 歌單／專輯／歌手內的歌。app 逐頁叫（page 1、2、3…），每頁 20 首：
// 嵌入頁一次就畀晒成張歌單（50–100 首），但封面要逐首打 oEmbed，所以只取「呢一頁」20 首嘅封面，
// 第 1 頁唔使等晒 100 首。之後各頁唔使再取嵌入頁（entity 快取），封面亦已逐頁快取。
// 超出長度回空（app 見到空頁就停）。
async function getSongs(ext) {
    const { pid, page, kind } = argsify(ext);
    const k = kind === 'album' || kind === 'artist' ? kind : 'playlist';
    const p = Number(page) || 1;
    if (p < 1 || !pid) return jsonify({ list: [] });

    const cacheKey = STORE + 'list.' + k + '.' + pid + '.' + p;
    const cached = $cache.get(cacheKey);
    if (cached && cached.at && Date.now() - cached.at < SHELF_TTL && Array.isArray(cached.list)) {
        return jsonify({ list: cached.list });
    }

    const e = await entity(pid, k);
    if (!e) return jsonify({ list: [] });

    const slice = e.trackList.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE);
    if (!slice.length) return jsonify({ list: [] });

    const list = await songs(slice, e, pid, k);
    if (list.length) remember(cacheKey, { at: Date.now(), list });
    flush();
    return jsonify({ list });
}

// 所有可以搜嘅來源（歌單、專輯、歌手），連 kind。
function sources() {
    const out = [];
    const gids = Object.keys(SHELVES);
    for (let i = 0; i < gids.length; i++) {
        const definition = SHELVES[gids[i]];
        for (let j = 0; j < definition.list.length; j++) {
            const item = definition.list[j];
            out.push({ id: item.id, name: clean(item.name), kind: definition.kind });
        }
    }
    return out;
}

// 未寫名嘅（例如你自己嘅歌單）先用 oEmbed 問一次名，之後靠卡片快取。
async function namedSources() {
    return pool(sources(), 4, async (item) => {
        if (item.name) return item;
        const c = await card(item.id, item.kind);
        return { id: item.id, name: c ? c.name : '', kind: item.kind };
    });
}

// Spotify 沒有公開搜尋 API，所以只搜自己列出的歌單／專輯／歌手名：
//   - 歌手名命中，回佢嘅熱門歌（呢個係唯一「搜歌」嘅方法，所以歌手排先）；
//   - 歌單／專輯名命中，回入面嘅歌；有歌名命中就只回命中嗰啲；
//   - 同一首歌喺幾張歌單出現，只出一次。
async function search(ext) {
    const { text, type, page } = argsify(ext);
    const query = clean(text).toLowerCase();
    const p = Number(page) || 1;
    if (!query) return jsonify({ list: [] });
    // app 翻頁時會重複叫 search：卡片只有一頁，所以第 2 頁起直接回空（否則會回同一批結果）。
    if (type !== 'song' && p > 1) return jsonify({ list: [] });

    const hits = (await namedSources())
        .map((item) => ({ id: item.id, name: item.name, kind: item.kind, rank: rankName(item.name, query) }))
        .filter((item) => item.rank < 3)
        .sort((a, b) => a.rank - b.rank);
    if (!hits.length) return jsonify({ list: [] });

    // 卡片搜尋（playlist／album）：回命中嘅歌單／專輯卡。
    if (type !== 'song') {
        const wanted = hits.filter((item) => item.kind === type).slice(0, 30);
        const cards = await pool(wanted, 4, async (item) => {
            const c = await card(item.id, item.kind);
            return c ? cardItem(item.id, item.kind, item.name || c.name, c) : null;
        });
        flush();
        return jsonify({ list: cards.filter(Boolean) });
    }

    // 歌曲搜尋：展開命中嘅來源，歌手排先（歌手名命中，佢嘅熱門歌先係用家想要嘅）。
    const ordered = hits.slice().sort((a, b) =>
        (a.kind === 'artist' ? 0 : 1) - (b.kind === 'artist' ? 0 : 1) || a.rank - b.rank);
    const chosen = ordered.slice(0, 3);
    const entities = await pool(chosen, 4, (item) => entity(item.id, item.kind));

    const jobs = [];
    const seen = {};
    for (let i = 0; i < chosen.length; i++) {
        const e = entities[i];
        if (!e) continue;
        const item = chosen[i];
        for (let j = 0; j < e.trackList.length; j++) {
            const track = e.trackList[j];
            const tid = trackID(track);
            if (tid && seen[tid]) continue; // 同一首歌喺幾張歌單：只出一次
            if (tid) seen[tid] = true;
            const hay = (clean(track.title) + ' ' + clean(track.subtitle)).toLowerCase();
            jobs.push({ track: track, e: e, pid: item.id, kind: item.kind, matched: hay.indexOf(query) >= 0 });
        }
    }

    // 有歌名／歌手命中就只回命中嗰啲；一首都唔中就回匹配歌單入面嘅歌（搜歌單名都應該有歌）。
    const matched = jobs.filter((job) => job.matched);
    const usable = matched.length ? matched : jobs;
    const slice = usable.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE);
    if (!slice.length) return jsonify({ list: [] });

    const list = (await pool(slice, 4, (job) => song(job.track, job.e, job.pid, job.kind))).filter(Boolean);
    flush(); // 搜尋攞到嘅封面同樣寫返快取，唔好下次再問一次
    return jsonify({ list });
}

// 只有 30 秒試聽。沒有 preview 的歌（少數）回空，app 會跳過。
// ALLOW_PREVIEW = false 時一律回空：配不到 QQ／網易／migu／kuwo 的歌就當作沒有音源。
async function getSongInfo(ext) {
    if (!ALLOW_PREVIEW) return jsonify({ urls: [] });
    const { preview } = argsify(ext);
    if (!preview) return jsonify({ urls: [] });
    return jsonify({
        urls: [preview],
        headers: [{ 'User-Agent': UA, 'Referer': 'https://open.spotify.com/' }],
    });
}
