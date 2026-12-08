/*!
 * @name Spotify 精選歌單
 * @description Spotify 官方精選歌單與 30 秒試聽。Spotify 沒有公開搜尋 API，所以只列出官方精選歌單。
 * @version 1.0.2
 * @author Kamangkw
 */

// Spotify 音樂源（Listenify / XPTV extension 格式）
//
// 資料來源：open.spotify.com 的公開嵌入頁（/embed/playlist/<id>），頁面內嵌完整 trackList：
// 歌名、歌手、時長、30 秒試聽網址（p.scdn.co/mp3-preview/…）。
//
// 歌曲封面：嵌入頁的 trackList 每項 coverArt 都是 null，所以逐首去 oEmbed
// （open.spotify.com/oembed?url=…/track/<id>）取該首歌自己的專輯封面
// （thumbnail_url，300x300）。取不到就退回歌單封面。結果快取 15 分鐘。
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

// ── 你自己的歌單：喺呢個陣列加一行就得 ──────────────────────────────────
// 只要係「公開」歌單（Spotify 裡任何人開得到）。私人歌單讀唔到。
// 寫法：{ id: '歌單ID' }，名稱會自動由 Spotify 取；想強制用某個名就加 name: '…'。
// 歌單 ID ＝ open.spotify.com/playlist/【這串 22 個字元】 或分享連結 ?si= 前面那段。
//
// 例：{ id: '5ABHKGoOzxkaa28ttQV9sE' },
const MINE = [
    { id: '37i9dQZF1DWWjGdmeTyeJ6' }, // Fresh Finds — Spotify 官方，各類型全新推薦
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
    genre: GENRE,
};

const CURATED = CHART.concat(GENRE);

// 官方精選 + 你自己的歌單。你自己的排前面。
function allPlaylists() {
    return MINE.concat(CURATED);
}

const SHELF_TTL = 15 * 60 * 1000; // 15 分鐘：歌單加減歌最多等 15 分鐘就見到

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
async function entity(id) {
    let answer;
    try {
        answer = await $fetch.get(SPOTIFY_EMBED + id, {
            headers: { 'User-Agent': UA, 'Accept-Language': 'en' },
        });
    } catch (e) {
        return null;
    }
    if (!answer || answer.status !== 200 || typeof answer.data !== 'string') return null;
    const m = answer.data.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
    if (!m) return null;
    let data;
    try { data = JSON.parse(m[1]); } catch (e) { return null; }
    const found = data && data.props && data.props.pageProps && data.props.pageProps.state
        && data.props.pageProps.state.data && data.props.pageProps.state.data.entity;
    return found && Array.isArray(found.trackList) ? found : null;
}

function cover(e) {
    const sources = (e && e.coverArt && e.coverArt.sources) || [];
    const pick = sources.find((s) => s && s.url);
    return pick ? pick.url : '';
}

// 同一個 track 可能同時出現幾次（搜尋會展開幾張歌單）：共用同一個請求。
const TRACK_COVER_INFLIGHT = {};

// 一首歌自己的專輯封面。失敗（網絡錯、非 200、無 thumbnail_url）一律回空字串，
// 由呼叫處用歌單封面補底，保證不會比現狀差。成功的結果快取 15 分鐘。
async function albumCover(trackID) {
    if (!trackID) return '';

    const cacheKey = 'spotify.trackcover.' + trackID;
    const cached = $cache.get(cacheKey);
    if (cached && cached.at && Date.now() - cached.at < SHELF_TTL && typeof cached.url === 'string') {
        return cached.url;
    }

    const shared = TRACK_COVER_INFLIGHT[trackID];
    if (shared) return shared;

    const job = (async () => {
        let answer;
        try {
            answer = await $fetch.get(SPOTIFY_OEMBED + String(trackID), {
                headers: { 'User-Agent': UA, 'Accept-Language': 'en' },
            });
        } catch (err) {
            return '';
        }
        if (!answer || answer.status !== 200) return '';

        let data = answer.data;
        if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch (err) { return ''; }
        }
        const url = data && typeof data.thumbnail_url === 'string' ? data.thumbnail_url : '';
        if (!url) return '';

        $cache.set(cacheKey, { at: Date.now(), url });
        return url;
    })();

    TRACK_COVER_INFLIGHT[trackID] = job;
    try {
        return await job;
    } finally {
        delete TRACK_COVER_INFLIGHT[trackID];
    }
}

// Spotify 的排版夾雜 U+00A0（不斷行空格）同 U+2018/2019（彎引號）；統一成普通字元。
function clean(text) {
    return String(text == null ? '' : text)
        .replace(/ /g, ' ')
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
    const preview = track.audioPreview && track.audioPreview.url ? String(track.audioPreview.url) : '';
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

// trackList -> 歌曲陣列。專輯封面逐首打 oEmbed，並行 10 個（實測 50 首歌約 1.2 秒；
// 4 個要 4.4 秒。12 個仍然 0 失敗，16 個開始有 429，所以 10 留安全邊際）。
async function songs(trackList, e, playlistID) {
    const list = await pool(trackList, 10, (track) => song(track, e, playlistID));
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

// 歌單內的歌。app 會逐頁叫（page 1、2、3…），但嵌入頁一次就給晒 50–100 首，
// 所以第 1 頁回全部，第 2 頁起回空（app 見到空頁就停）。
async function getSongs(ext) {
    const { pid, page } = argsify(ext);
    const p = Number(page) || 1;
    if (p > 1 || !pid) return jsonify({ list: [] });

    const cacheKey = 'spotify.songs.' + pid;
    const cached = $cache.get(cacheKey);
    if (cached && cached.at && Date.now() - cached.at < SHELF_TTL && Array.isArray(cached.list)) {
        return jsonify({ list: cached.list });
    }

    const e = await entity(pid);
    if (!e) return jsonify({ list: [] });

    const list = await songs(e.trackList, e, pid);
    if (list.length) $cache.set(cacheKey, { at: Date.now(), list });
    return jsonify({ list });
}

async function getAlbums(ext) { return jsonify({ list: [] }); }
async function getArtists(ext) { return jsonify({ list: [] }); }

// 只搜「歌單名字」——Spotify 沒有公開歌曲搜尋 API。
async function search(ext) {
    const { text, type } = argsify(ext);
    const query = clean(text).toLowerCase();
    if (!query) return jsonify({ list: [] });

    // 名稱未定的歌單（你自己的）要先向 Spotify 取一次名才搜得到。
    const resolved = await Promise.all(allPlaylists().map(async (item) => {
        if (item.name) return item;
        const e = await entity(item.id);
        return { id: item.id, name: clean(e && e.name) };
    }));
    const hits = resolved.filter((item) => String(item.name || '').toLowerCase().includes(query));
    if (!hits.length) return jsonify({ list: [] });

    if (type === 'playlist') {
        const list = await Promise.all(hits.map(async (item) => {
            const e = await entity(item.id);
            return {
                id: item.id, name: item.name || clean(e && e.name), cover: e ? cover(e) : '',
                artist: { name: 'Spotify' },
                ext: { gid: 'songs', pid: item.id },
            };
        }));
        return jsonify({ list: list.filter((card) => card.name) });
    }

    // 專輯搜尋：Spotify 精選只有歌單，沒有專輯。
    if (type !== 'song') return jsonify({ list: [] });

    // 搜歌曲：把符合的歌單展開，回真正的歌（這是唯一能搜到歌的方式）
    const groups = await Promise.all(hits.slice(0, 3).map((item) => entity(item.id)));
    // 幾張歌單的歌排成一條，封面一次過用同一個 pool（總共仍然最多 10 個請求在飛）
    const jobs = [];
    groups.forEach((e) => {
        if (!e) return;
        const pid = String(e.uri || '').split(':').pop();
        e.trackList.forEach((track) => jobs.push({ track, e, pid }));
    });
    const list = (await pool(jobs, 10, (job) => song(job.track, job.e, job.pid))).filter(Boolean);
    return jsonify({ list });
}

// 只有 30 秒試聽。沒有 preview 的歌（少數）回空，app 會跳過。
async function getSongInfo(ext) {
    const { preview } = argsify(ext);
    if (!preview) return jsonify({ urls: [] });
    return jsonify({
        urls: [preview],
        headers: [{ 'User-Agent': UA, 'Referer': 'https://open.spotify.com/' }],
    });
}
