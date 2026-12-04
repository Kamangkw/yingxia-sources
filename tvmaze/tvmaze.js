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
function getJSON(path) {
    const res = req(HOST + path, {
        headers: { 'User-Agent': UA, 'Accept': 'application/json' },
        timeout: 15000,
    });
    const raw = res && res.content != null ? res.content : res;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
}

// 去 HTML 標籤 + 解少少實體，用於劇集簡介
function plain(s) {
    return String(s || '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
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

// TVMaze 沒有排序 API，所以人氣／近期用固定 id 區間當作「精選」，
// 類型分類就用 /shows?page= 掃（每頁 250 個）揀出對應 genre。
const CURATED = {
    popular: [169, 82, 431, 1, 305, 526, 446, 530, 12, 14, 13, 4, 5, 6, 7, 8, 9, 10, 11, 15],
    recent: [70000, 70001, 70002, 70003, 70004, 70005, 70006, 70007, 70008, 70009],
};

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
    // 首頁推薦：用精選 id 逐個拉詳情（最多 20 個，並行）
    const ids = CURATED.popular.slice(0, 20);
    const shows = await Promise.all(ids.map(async (id) => {
        try { return getJSON('/shows/' + id); } catch (e) { return null; }
    }));
    return JSON.stringify({ list: shows.filter(Boolean).map(toVod) });
}

async function category(tid, pg, filter, extend) {
    const page = Math.max(1, Number(pg) || 1);

    if (CURATED[tid]) {
        const ids = CURATED[tid];
        const shows = await Promise.all(ids.map(async (id) => {
            try { return getJSON('/shows/' + id); } catch (e) { return null; }
        }));
        const list = shows.filter(Boolean).map(toVod);
        return JSON.stringify({ page, pagecount: 1, limit: list.length, total: list.length, list });
    }

    const genre = GENRE_BY_TID[tid];
    if (!genre) {
        return JSON.stringify({ page, pagecount: 1, limit: 0, total: 0, list: [] });
    }

    // 掃每頁 250 個，過濾出對應類型；TVMaze 有約 8 萬個 show，所以只掃有限頁數
    const scanPages = 6; // 每次掃 6 頁 = 1500 個，避免請求過多
    const hits = [];
    for (let i = 0; i < scanPages && hits.length < 60; i++) {
        const p = (page - 1) * scanPages + i;
        let batch;
        try { batch = getJSON('/shows?page=' + p); } catch (e) { break; }
        if (!Array.isArray(batch) || !batch.length) break;
        for (const show of batch) {
            if (Array.isArray(show.genres) && show.genres.includes(genre)) hits.push(show);
            if (hits.length >= 60) break;
        }
    }
    const list = hits.slice(0, 60).map(toVod);
    return JSON.stringify({
        page,
        pagecount: Math.ceil(60 / 60) + 1,
        limit: list.length,
        total: list.length,
        list,
    });
}

async function detail(id) {
    const show = getJSON('/shows/' + id);
    const episodes = getJSON('/shows/' + id + '/episodes');

    // 集數按季分組，每組一條播放線（TVBox 的 vod_play_from 用 $$$ 分隔）
    const bySeason = {};
    for (const ep of (Array.isArray(episodes) ? episodes : [])) {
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
    vod.vod_play_from = lines.length ? lines.join('$$$') : '劇集資料';
    vod.vod_play_url = urls.length ? urls.join('$$$') : ('沒有集數$' + show.id);

    return JSON.stringify({ list: [vod] });
}

async function search(wd, quick, pg) {
    const page = Math.max(1, Number(pg) || 1);
    const rows = getJSON('/search/shows?q=' + encodeURIComponent(String(wd || '')));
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
