// tvmaze-demo: 一個完整可跑的 TVBox JavaScript 源示範
//
// 數據來自 TVMaze 免費公開 API（https://api.tvmaze.com），只用 JSON，不用解析 HTML，
// 所以可以清楚示範 TVBox 源的骨架：home / category / detail / search / play。
//
// ⚠️ TVMaze 只提供劇集資料（名稱、海報、簡介、集數清單），**沒有影片串流地址**。
//    所以 find 到集數之後，play 會返回 parse=1（交給 app 的嗅探器處理），
//    而唔係假裝有 m3u8 —— 呢個係誠實做法，避免源「睇落得但實際播唔到」。
//
// 呢個源只用 Node 同 QuickJS 都有嘅東西：req()、console.log、JSON、String、Array、Number。
// 冇 require、冇 process、冇 fs、冇 Node crypto —— 所以 --device iphone 跑得。

const HOST = 'https://api.tvmaze.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// ---- 小工具 ----

// 統一一次 HTTP GET，回已解析的 JSON。req() 喺 Node 回 object、喺 QuickJS 回 string，兩種都處理。
// HTTP 狀態唔係 2xx（例如 404 = 搵唔到、429 = 限流）會 throw，由呼叫處 catch 住當「無資料」。
function getJSON(path) {
    const res = req(HOST + path, {
        headers: { 'User-Agent': UA, 'Accept': 'application/json' },
        timeout: 15000,
    });
    const status = res && typeof res === 'object' && typeof res.status === 'number' ? res.status : 200;
    const raw = res && res.content != null ? res.content : res;
    if (status < 200 || status >= 300) {
        throw new Error('HTTP ' + status + ' for ' + path);
    }
    let data;
    try {
        data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch (e) {
        throw new Error('bad JSON from ' + path);
    }
    if (data == null) throw new Error('empty JSON from ' + path);
    // QuickJS 嘅 req() 只回字串、冇 HTTP status，所以再睇埋 body：TVMaze 出錯時會回
    // { name: 'Not Found', code: 404, status: 404 }，呢啲唔係劇集資料，當失敗處理。
    if (!Array.isArray(data) && typeof data === 'object'
        && typeof data.status === 'number' && data.status >= 400) {
        throw new Error('API error ' + data.status + ' for ' + path);
    }
    return data;
}

// 去 HTML 標籤 + 解 HTML 實體，用於劇集簡介。
// 順序好重要：&amp; 要最後先解，否則 &amp;lt; 會被誤當成 < 。
function plain(s) {
    return String(s || '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, (m, code) => {
            const n = Number(code);
            // 只解基本多文種平面（BMP）嘅數字實體，其餘原封不動，避免吐出半個 surrogate pair
            return n > 0 && n <= 0xffff ? String.fromCharCode(n) : m;
        })
        .replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ')
        .trim();
}

// TVMaze show -> TVBox vod
function toVod(show) {
    const genres = Array.isArray(show.genres) ? show.genres.join('/') : '';
    return {
        vod_id: String(show.id),
        vod_name: show.name || '(untitled)',
        vod_pic: show.image ? (show.image.medium || show.image.original || '') : '',
        vod_remarks: [
            show.status || '',
            show.premiered ? String(show.premiered).slice(0, 4) : '',
        ].filter(Boolean).join(' · '),
        vod_year: show.premiered ? String(show.premiered).slice(0, 4) : '',
        vod_area: show.network ? (show.network.country && show.network.country.name) || '' : '',
        vod_lang: show.language || '',
        vod_actor: '',
        vod_director: '',
        vod_content: plain(show.summary) || genres,
    };
}

// 分類：用 TVMaze 沒有的「人氣劇」＋按年份／類型兩條靜態分類
const CATEGORIES = [
    { type_id: 'popular', type_name: '人氣' },
    { type_id: 'recent', type_name: '近期首播' },
    { type_id: 'drama', type_name: 'Drama' },
    { type_id: 'comedy', type_name: 'Comedy' },
    { type_id: 'action', type_name: 'Action' },
];

// TVMaze 沒有排序 API。人氣用 /shows?page=0（最早登記嗰批，id 最細 = 最多人睇過），
// 近期首播用 /schedule（今日播出嘅劇集，按 show 去重）。兩者都係一個請求搞掂。
// ⚠️ req() 係同步阻塞嘅：以前用 Promise.all 包住 20 個 getJSON，其實係 20 個逐個排隊，
//    畫面要等 20 個 HTTP 先出到；改用下面嘅單一請求就快好多。
const HOME_SHOWS = 20;
const SCHEDULE_SHOWS = 20;
const PAGE_SIZE = 60; // 分類每頁 60 個
const SCAN_PAGES = 6; // 每次掃 6 頁（每頁 240–250 個 show），避免請求過多

const GENRE_BY_TID = {
    drama: 'Drama',
    comedy: 'Comedy',
    action: 'Action',
};

// ---- TVBox 必要方法 ----

async function init(ext) { }

async function home(filter) {
    return JSON.stringify({
        class: CATEGORIES,
        filters: {},
    });
}

async function homeVod() {
    // 首頁推薦：一個請求拎晒 /shows?page=0（240 個），取頭 20 個。
    let shows = [];
    try {
        const batch = getJSON('/shows?page=0');
        if (Array.isArray(batch)) shows = batch.slice(0, HOME_SHOWS);
    } catch (e) {
        shows = [];
    }
    return JSON.stringify({ list: shows.map(toVod) });
}

// 今日播出嘅劇集（/schedule），按 show 去重，取頭 20 個。
async function recentShows() {
    let rows;
    try {
        rows = getJSON('/schedule');
    } catch (e) {
        return [];
    }
    if (!Array.isArray(rows)) return [];
    const seen = {};
    const list = [];
    for (const row of rows) {
        const show = row && row.show;
        if (!show || seen[show.id]) continue;
        seen[show.id] = true;
        list.push(show);
        if (list.length >= SCHEDULE_SHOWS) break;
    }
    return list;
}

async function category(tid, pg, filter, extend) {
    const page = Math.max(1, Number(pg) || 1);
    const empty = JSON.stringify({ page, pagecount: 1, limit: 0, total: 0, list: [] });

    if (tid === 'popular') {
        // 人氣：/shows?page=0 頭 20 個，只有 1 頁
        let shows = [];
        try {
            const batch = getJSON('/shows?page=0');
            if (Array.isArray(batch)) shows = batch.slice(0, HOME_SHOWS);
        } catch (e) {
            shows = [];
        }
        const list = shows.map(toVod);
        return JSON.stringify({ page, pagecount: 1, limit: list.length, total: list.length, list });
    }

    if (tid === 'recent') {
        // 近期首播：今日播出嘅劇，只有 1 頁
        const list = (await recentShows()).map(toVod);
        return JSON.stringify({ page, pagecount: 1, limit: list.length, total: list.length, list });
    }

    const genre = GENRE_BY_TID[tid];
    if (!genre) return empty;

    // 掃每頁 240–250 個，過濾出對應類型；TVMaze 有約 8 萬個 show，所以只掃有限頁數。
    // pagecount 由實際結果決定（以前寫死 Math.ceil(60 / 60) + 1 = 永遠 2）。
    const start = (page - 1) * SCAN_PAGES;
    const hits = [];
    let scanned = 0;
    let hasMore = false;
    for (let i = 0; i < SCAN_PAGES; i++) {
        let batch;
        try {
            batch = getJSON('/shows?page=' + (start + i));
        } catch (e) {
            break; // 404 = 超過最後一頁；429／網絡錯 = 當冇下一頁
        }
        if (!Array.isArray(batch) || !batch.length) break;
        scanned++;
        for (const show of batch) {
            if (Array.isArray(show.genres) && show.genres.includes(genre)) hits.push(show);
            if (hits.length >= PAGE_SIZE) break;
        }
        // 呢一頁仲未到最後一頁（正常一頁 240–250 個），即係仲有下一頁可以掃
        hasMore = batch.length >= 200;
        // 已經湊夠一頁就唔再掃（慳請求）；到咗最後一頁就停。
        if (hits.length >= PAGE_SIZE || !hasMore) break;
    }

    const list = hits.slice(0, PAGE_SIZE).map(toVod);
    // 掃完都唔夠一頁，或者已經到咗最後一頁 → 得一頁；否則仲有下一頁。
    // 掃唔到嘢（404 超過最後一頁、限流、網絡錯）就停喺呢一頁，唔好報一個 app 永遠去唔到嘅下一頁。
    const pagecount = scanned === 0 ? page : (list.length < PAGE_SIZE && !hasMore ? page : page + 1);
    return JSON.stringify({
        page,
        pagecount,
        limit: list.length,
        total: list.length,
        list,
    });
}

async function detail(id) {
    // 一個請求同時拎劇集資料、集數同演員（以前係 show + episodes 兩個請求，演員無拎）。
    let show;
    try {
        show = getJSON('/shows/' + id + '?embed[]=episodes&embed[]=cast');
    } catch (e) {
        return JSON.stringify({ list: [] });
    }
    if (!show || show.id == null) return JSON.stringify({ list: [] });

    const embedded = show._embedded || {};
    const episodes = Array.isArray(embedded.episodes) ? embedded.episodes : [];
    const cast = Array.isArray(embedded.cast) ? embedded.cast : [];

    // 集數按季分組，每組一條播放線（TVBox 的 vod_play_from 用 $$$ 分隔）
    const bySeason = {};
    for (const ep of episodes) {
        const s = Number(ep.season) || 0;
        (bySeason[s] = bySeason[s] || []).push(ep);
    }
    const seasons = Object.keys(bySeason).map(Number).sort((a, b) => a - b);

    const lines = [];
    const urls = [];
    for (const s of seasons) {
        const eps = bySeason[s].sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0));
        lines.push(s === 0 ? '特別篇' : '第 ' + s + ' 季');
        urls.push(eps.map((ep) => {
            const label = 'S' + String(ep.season).padStart(2, '0') + 'E' + String(ep.number).padStart(2, '0')
                + (ep.name ? ' ' + ep.name : '');
            return label + '$' + ep.id;
        }).join('#'));
    }

    const vod = toVod(show);
    vod.vod_id = String(show.id);
    // 演員：「角色（演員）」，最多 10 個
    vod.vod_actor = cast.slice(0, 10).map((c) => {
        const person = c && c.person && c.person.name ? String(c.person.name) : '';
        const character = c && c.character && c.character.name ? String(c.character.name) : '';
        if (person && character) return character + '（' + person + '）';
        return person || character;
    }).filter(Boolean).join(', ');
    vod.vod_play_from = lines.length ? lines.join('$$$') : '劇集資料';
    vod.vod_play_url = urls.length ? urls.join('$$$') : ('沒有集數$' + show.id);

    return JSON.stringify({ list: [vod] });
}

async function search(wd, quick, pg) {
    const page = Math.max(1, Number(pg) || 1);
    const empty = JSON.stringify({ page, pagecount: 1, limit: 0, total: 0, list: [] });
    const keyword = String(wd || '').trim();
    if (!keyword) return empty;

    let rows;
    try {
        rows = getJSON('/search/shows?q=' + encodeURIComponent(keyword));
    } catch (e) {
        return empty;
    }
    const list = (Array.isArray(rows) ? rows : [])
        .map((r) => r && r.show)
        .filter(Boolean)
        .map(toVod);
    return JSON.stringify({ page, pagecount: 1, limit: list.length, total: list.length, list });
}

async function play(flag, id, flags) {
    // TVMaze 沒有串流地址，所以唔捏造 m3u8。
    // parse=1 表示交返 app 用嗅探／解析線處理；集數 id 可以喺詳情查出所屬頁面。
    let url = '';
    try {
        const ep = getJSON('/episodes/' + id);
        url = (ep && ep.url) || '';
    } catch (e) { url = ''; }
    return JSON.stringify({ parse: 1, url, header: {} });
}

export default { init, home, homeVod, category, detail, search, play };
