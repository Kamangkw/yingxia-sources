/*!
 * @name Spotify 精選歌單
 * @description Spotify 官方精選歌單、自己的歌單（MINE）與 30 秒試聽；每首歌有自己的專輯封面。Spotify 沒有公開搜尋 API，所以只列出歌單。
 * @version 1.1.0
 * @author Kamangkw
 */

// Spotify 音樂源（Listenify / XPTV extension 格式）
//
// 資料來源：open.spotify.com 的公開嵌入頁（/embed/playlist/<id>），頁面內嵌完整 trackList：
// 歌名、歌手、時長、30 秒試聽網址（p.scdn.co/mp3-preview/…）。
//
// 歌曲封面：嵌入頁的 trackList 每項 coverArt 都是 null，所以逐首去 oEmbed
// （open.spotify.com/oembed?url=…/track/<id>）取該首歌自己的專輯封面
// （thumbnail_url，300x300）。取不到就退回歌單封面。成功結果快取 15 分鐘，失敗結果短快取 3 分鐘。
//
// ⚠️ 能力邊界（實測）：
//   - Spotify 沒有公開搜尋 API（/search 頁只有空殼、get_access_token 403、Web API 無 token 429）
//     → 只可以搜「精選歌單的名字」，不可以搜全 Spotify 的歌曲。
//   - 試聽只有 30 秒，而且是 Spotify 自己提供的 preview；完整歌曲要 Premium + OAuth，QuickJS 做唔到。
//   - 歌單 ID 之外的私人歌單讀唔到（私人歌單嵌入頁會 404／無 entity）。
//
// 只用 prelude 提供的 $fetch / $cache / JSON / Promise，所以 iPhone、iPad、Apple TV 都跑得。

const SPOTIFY_EMBED = 'https://open.spotify.com/embed/playlist/';
// 單曲的專輯封面：oEmbed 回傳的 thumbnail_url 就是該首歌的 300x300 專輯封面。
// （嵌入頁的 trackList 每項 coverArt 都是 null，所以只可以靠這個。）
const SPOTIFY_OEMBED = 'https://open.spotify.com/oembed?url=https://open.spotify.com/track/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Spotify 會按 Accept-Language 回歌名／歌手名：zh-HK 時「Keung To」變「姜濤」、
// 「Mag Lam」變「林欣彤」，西方歌手照舊英文（John Lennon 不變，Yoko Ono 變小野洋子）。
// 實測 50 張歌單只有 1 張首次載入偶爾回唔到 entity（重試即得），其餘全部正常。
const LANG = 'zh-HK,zh;q=0.9';

// ── 試聽開關 ─────────────────────────────────────────────────────────────
// Spotify 只提供 30 秒 preview（p.scdn.co/mp3-preview/…），完整歌曲要 Premium + OAuth，QuickJS 做唔到。
// 所以配到 QQ／網易／migu／kuwo 就播完整歌；配唔到，app 會退到這裡給的 preview。
//
//   true  = 保留 30 秒試聽
//   false = 不再把 preview 交出去。配唔到源的歌直接跳過，唔會用 30 秒試聽充當播放。（現時設定）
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

const SHELVES = {
    mine: MINE,
    chart: CHART,
    canto: CANTO,
    genre: GENRE,
};

const CURATED = CHART.concat(CANTO, GENRE);

// 官方精選 + 你自己的歌單。你自己的排前面。
function allPlaylists() {
    return MINE.concat(CURATED);
}

const SHELF_TTL = 15 * 60 * 1000; // 15 分鐘：歌單加減歌最多等 15 分鐘就見到
const FAIL_TTL = 3 * 60 * 1000; // 3 分鐘：取不到的封面短快取，避免同一張歌單／同一次搜尋不停重試
const PAGE_SIZE = 20; // getSongs 每頁 20 首：app 逐頁叫，所以每頁只取該頁 20 首的封面

// 一次最多 4 個請求：QuickJS 同 Spotify 都受得住，又唔會太慢。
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

// ---- 工具 ----

// 取嵌入頁的 __NEXT_DATA__ 中的 entity。失敗回 null（私人歌單、地區限制、下架都會係 null）。
// 結果（連 null）快取 15 分鐘，同一時間同一個 id 的請求合併做一個：
//   - getPlaylists() 載貨架時已經取過一次，入歌單（getSongs）就可以直接用慳咗成頁嵌入頁（實測約 460 ms）。
//   - search() 唔會再為同一張歌單取兩次。
const ENTITY_INFLIGHT = {};

async function entity(id) {
    if (!id) return null;

    const cacheKey = 'spotify.entity.' + id;
    const cached = $cache.get(cacheKey);
    if (cached && cached.at && Date.now() - cached.at < SHELF_TTL && cached.entity !== undefined) {
        return cached.entity;
    }

    const shared = ENTITY_INFLIGHT[id];
    if (shared) return shared;

    const job = (async () => {
        let answer;
        try {
            answer = await $fetch.get(SPOTIFY_EMBED + id, {
                headers: { 'User-Agent': UA, 'Accept-Language': LANG },
            });
        } catch (e) {
            return null; // 網絡錯：唔快取，下次再試
        }
        let found = null;
        if (answer && answer.status === 200 && typeof answer.data === 'string') {
            const m = answer.data.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
            if (m) {
                let data;
                try { data = JSON.parse(m[1]); } catch (e) { data = null; }
                const candidate = data && data.props && data.props.pageProps && data.props.pageProps.state
                    && data.props.pageProps.state.data && data.props.pageProps.state.data.entity;
                if (candidate && Array.isArray(candidate.trackList)) found = compactEntity(candidate);
            }
        }
        // 只有「Spotify 答咗」先快取（200 但無 entity = 私人／下架；404 亦都係固定答案）。
        // 429／其他狀態唔快取，等佢 cool down。
        if (answer && (answer.status === 200 || answer.status === 404)) {
            $cache.set(cacheKey, { at: Date.now(), entity: found });
        }
        return found;
    })();

    ENTITY_INFLIGHT[id] = job;
    try {
        return await job;
    } finally {
        delete ENTITY_INFLIGHT[id];
    }
}

function cover(e) {
    const sources = (e && e.coverArt && e.coverArt.sources) || [];
    const pick = sources.find((s) => s && s.url);
    return pick ? pick.url : '';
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
    return { name: e.name || '', uri: e.uri || '', coverArt: e.coverArt || null, trackList: tracks };
}

// 同一個 track 可能同時出現幾次（搜尋會展開幾張歌單）：共用同一個請求。
const TRACK_COVER_INFLIGHT = {};

// 一首歌自己的專輯封面。失敗（網絡錯、非 200、無 thumbnail_url）一律回空字串，
// 由呼叫處用歌單封面補底，保證不會比現狀差。
// 成功快取 15 分鐘；失敗（包括 429）快取 3 分鐘：否則同一張歌單翻頁／搜尋會不停重試，
// 越試越慢，亦都會撞到 Spotify 的 rate limit。
// 封面快取全部放在同一個 key 內（trackID -> {url, at}），上限 COVER_LIMIT 首，滿了就丟最舊的。
// 用一個 key 而唔係每首歌一個 key：app 的 $cache 寫入係整份 preferences.json 重寫，
// key 越散越多就越慢（見 ScriptRuntime.swift 的 local 處理）。
const COVER_KEY = 'spotify.covers';
const COVER_LIMIT = 300;

// 記憶體內的封面表：一次 getSongs 只讀一次、寫一次。
// （每首歌各寫一次 = 同一份 preferences.json 重寫 20 次，正是手機發熱的主因之一。）
let coverMap = null;

function coversRead() {
    if (!coverMap) {
        const value = $cache.get(COVER_KEY);
        coverMap = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    }
    return coverMap;
}

function coversFlush() {
    if (!coverMap) return;
    const ids = Object.keys(coverMap);
    // 滿了就由最舊開始丟，保持檔案大小有上限。
    if (ids.length > COVER_LIMIT) {
        ids.sort((a, b) => (coverMap[a].at || 0) - (coverMap[b].at || 0));
        for (let i = 0; i < ids.length - COVER_LIMIT; i++) delete coverMap[ids[i]];
    }
    $cache.set(COVER_KEY, coverMap);
}

async function albumCover(trackID) {
    if (!trackID) return '';

    const cached = coversRead()[trackID];
    if (cached && cached.at && typeof cached.url === 'string') {
        const age = Date.now() - cached.at;
        if (cached.url ? age < SHELF_TTL : age < FAIL_TTL) return cached.url;
    }

    const shared = TRACK_COVER_INFLIGHT[trackID];
    if (shared) return shared;

    const job = (async () => {
        let answer;
        try {
            answer = await $fetch.get(SPOTIFY_OEMBED + String(trackID), {
                headers: { 'User-Agent': UA, 'Accept-Language': LANG },
            });
        } catch (err) {
            // 網絡錯：都短快取，避免同一輪操作（翻頁、搜尋）不停重試
            rememberCover(trackID, '');
            return '';
        }
        if (!answer || answer.status !== 200) {
            // 404 = 首歌無 oEmbed（固定答案）；429 = 限流。兩者都短快取，避免拖慢同一輪操作。
            if (answer && (answer.status === 404 || answer.status === 429)) rememberCover(trackID, '');
            return '';
        }

        let data = answer.data;
        if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch (err) { data = null; }
        }
        const url = data && typeof data.thumbnail_url === 'string' ? data.thumbnail_url : '';
        rememberCover(trackID, url);
        return url;
    })();

    TRACK_COVER_INFLIGHT[trackID] = job;
    try {
        return await job;
    } finally {
        delete TRACK_COVER_INFLIGHT[trackID];
    }
}

function rememberCover(trackID, url) {
    coversRead()[trackID] = { url: url, at: Date.now() };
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

// Spotify 的 trackList 一項 -> 這個 app 的歌曲格式
// cover 用該首歌自己的專輯封面；取不到才退回歌單封面（e 的 coverArt）。
async function song(track, e, playlistID) {
    const title = clean(track.title);
    if (!title) return null;
    const artists = clean(track.subtitle).split(',').map((s) => s.trim()).filter(Boolean);
    const uri = String(track.uri || '');
    const trackID = uri.split(':').pop() || String(track.uid || '');
    const preview = String(track.preview || '');
    // duration 是毫秒（app 見到 > 36000 會自動除以 1000，但這裡直接給秒更清楚）
    const ms = Number(track.duration) || 0;
    const own = await albumCover(trackID);
    return {
        id: trackID,
        name: title,
        artist: { name: artists.join(' / ') },
        album: { name: clean(e.name) },
        cover: own || cover(e),
        duration: Math.round(ms / 1000),
        ext: { gid: 'songs', pid: playlistID, tid: trackID, preview },
    };
}

// trackList -> 歌曲陣列。專輯封面逐首打 oEmbed。
// 並行 4 個：10 個雖然快（50 首約 1.2 秒），但同時開 10 條 HTTPS 連線會令手機網絡模組
// 長時間滿載而發熱；4 個的射頻負載明顯低，實測 20 首約 1.5 秒，仍然可接受。
// 嵌入頁一次過畀晒成張歌單，所以呢度只做「呢一頁」嘅歌。
async function songs(trackList, e, playlistID) {
    const list = await pool(trackList, 4, (track) => song(track, e, playlistID));
    coversFlush();
    return list.filter(Boolean);
}

// ---- Listenify 方法 ----

function getConfig() {
    return jsonify({
        name: 'Spotify 精選歌單',
        ver: 1,
        tabLibrary: {
            name: 'Spotify',
            groups: [
                { name: '我的歌單', type: 'playlist', ui: 1, ext: { gid: 'mine' } },
                { name: '排行榜', type: 'playlist', ui: 1, ext: { gid: 'chart' } },
                { name: '廣東歌', type: 'playlist', ui: 1, ext: { gid: 'canto' } },
                { name: '曲風與心情', type: 'playlist', ui: 1, ext: { gid: 'genre' } },
            ],
        },
    });
}

// 歌單貨架：每張卡片的 id 就是 Spotify 歌單 ID；名字同封面即時由嵌入頁取，並快取 15 分鐘。
async function getPlaylists(ext) {
    const { gid } = argsify(ext);
    const shelf = SHELVES[gid] || null;
    if (!shelf) return jsonify({ list: [] });

    const cacheKey = 'spotify.shelf.' + gid;
    const cached = $cache.get(cacheKey);
    if (cached && cached.at && Date.now() - cached.at < SHELF_TTL && Array.isArray(cached.list)) {
        return jsonify({ list: cached.list });
    }

    const answers = await pool(shelf, 4, async (item) => {
        const e = await entity(item.id);
        const name = clean(item.name || (e && e.name));
        const art = e ? cover(e) : '';
        // 你自己的歌單讀唔到（私人、或已刪）就跳過，唔會出現空卡片
        if (!name) return null;
        return {
            id: item.id,
            name: name,
            cover: art,
            artist: { name: 'Spotify' },
            ext: { gid: 'songs', pid: item.id },
        };
    });

    const list = answers.filter((card) => card && card.name);
    if (list.length) $cache.set(cacheKey, { at: Date.now(), list });
    return jsonify({ list });
}

// 歌單內的歌。app 逐頁叫（page 1、2、3…），每頁 20 首：
// 嵌入頁一次就畀晒成張歌單（50–100 首），但封面要逐首打 oEmbed，所以只取「呢一頁」20 首嘅封面，
// 第 1 頁唔使等晒 100 首。之後各頁唔使再取嵌入頁（entity 快取），封面亦已逐頁快取。
// 超出歌單長度回空（app 見到空頁就停）。
async function getSongs(ext) {
    const { pid, page } = argsify(ext);
    const p = Number(page) || 1;
    if (p < 1 || !pid) return jsonify({ list: [] });

    const cacheKey = 'spotify.songs.' + pid + '.' + p;
    const cached = $cache.get(cacheKey);
    if (cached && cached.at && Date.now() - cached.at < SHELF_TTL && Array.isArray(cached.list)) {
        return jsonify({ list: cached.list });
    }

    const e = await entity(pid);
    if (!e) return jsonify({ list: [] });

    const slice = e.trackList.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE);
    if (!slice.length) return jsonify({ list: [] });

    const list = await songs(slice, e, pid);
    if (list.length) $cache.set(cacheKey, { at: Date.now(), list });
    return jsonify({ list });
}

async function getAlbums(ext) { return jsonify({ list: [] }); }
async function getArtists(ext) { return jsonify({ list: [] }); }

// 只搜「歌單名字」——Spotify 沒有公開歌曲搜尋 API。
// 歌單搜尋（type=playlist）只得一頁；歌曲搜尋（type=song）每頁 20 首，逐頁叫唔會重覆。
async function search(ext) {
    const { text, type, page } = argsify(ext);
    const query = clean(text).toLowerCase();
    const p = Number(page) || 1;
    if (!query) return jsonify({ list: [] });
    // app 翻頁時會重複叫 search：歌單只有一頁，所以第 2 頁起直接回空（否則會回同一批結果）。
    if (type !== 'song' && p > 1) return jsonify({ list: [] });

    // 名稱未定的歌單（你自己的）要先向 Spotify 取一次名才搜得到。
    // 用 pool(4)（同 getPlaylists 一樣），唔好 unbounded Promise.all 一次過打晒 6 個。
    // 已經有快取嘅（之前開過貨架／入過歌單）就唔使再打請求。
    const resolved = await pool(allPlaylists(), 4, async (item) => {
        if (item.name) return item;
        const e = await entity(item.id);
        return { id: item.id, name: clean(e && e.name) };
    });
    const hits = resolved.filter((item) => String(item.name || '').toLowerCase().includes(query));
    if (!hits.length) return jsonify({ list: [] });

    if (type === 'playlist') {
        // entity() 有快取同 in-flight 合併：上面解析名嗰陣已經拎咗（MINE），呢度唔會再取多一次。
        const list = await pool(hits, 4, async (item) => {
            const e = await entity(item.id);
            return {
                id: item.id, name: item.name || clean(e && e.name), cover: e ? cover(e) : '',
                artist: { name: 'Spotify' },
                ext: { gid: 'songs', pid: item.id },
            };
        });
        return jsonify({ list: list.filter((card) => card.name) });
    }

    // 專輯搜尋：Spotify 精選只有歌單，沒有專輯。
    if (type !== 'song') return jsonify({ list: [] });

    // 搜歌曲：把符合的歌單展開，回真正的歌（這是唯一能搜到歌的方式）。
    // 以前一次過展開最多 3 張歌單（成 300 首）逐首打 oEmbed；現在逐頁 20 首，
    // 而且已經快取咗嘅歌單（MINE／開過嘅貨架）唔使再取嵌入頁。
    const groups = await pool(hits.slice(0, 3), 4, (item) => entity(item.id));
    // 幾張歌單的歌排成一條，封面一次過用同一個 pool（總共仍然最多 10 個請求在飛）
    const jobs = [];
    groups.forEach((e) => {
        if (!e) return;
        const pid = String(e.uri || '').split(':').pop();
        e.trackList.forEach((track) => {
            // 歌名／歌手名有齊關鍵字就排前面（真正「搜到歌」），唔使為咗 100 首嘅封面逐首打 oEmbed。
            const hay = (clean(track.title) + ' ' + clean(track.subtitle)).toLowerCase();
            jobs.push({ track, e, pid, matched: hay.includes(query) });
        });
    });
    // 有命中就只回命中嗰啲；一首都唔中就照舊回歌單入面嘅歌（逐頁 20 首）。
    const matchedJobs = jobs.filter((job) => job.matched);
    const usable = matchedJobs.length ? matchedJobs : jobs;
    const slice = usable.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE);
    if (!slice.length) return jsonify({ list: [] });
    const list = (await pool(slice, 10, (job) => song(job.track, job.e, job.pid))).filter(Boolean);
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
