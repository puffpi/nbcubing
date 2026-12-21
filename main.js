let allCubersData = [];
let localPlayersPromise;

function ensureLocalPlayers() {
    if (!localPlayersPromise) {
        localPlayersPromise = NbDatasets.load('wca_data.json')
            .then(players => { allCubersData = players; })
            .catch(error => {
                localPlayersPromise = null;
                throw error;
            });
    }
    return localPlayersPromise;
}
let historyStack = [];
let competitionCountdownTimer = null;
let competitionAvailabilityTimer = null;
let activeCompetitionDetail = null;
let activeCompetitionWcaData = null;
let activeCompetitionWcif = null;
let pkHistoryList = [];
let searchHistoryList = [];
let inlinePkState = 0;
let inlinePkPlayerA = null;
let pendingPkPlayerB = null;
let isDataReady = false;
let playerDataLoadFailed = false;
let allHistoryData = {};
let historyDataPromise = null;
let isHistoryDataReady = false;
const optionalScripts = new Map();

function loadOptionalScript(url, ready, timeout = 15000) {
    if (ready()) return Promise.resolve();
    if (optionalScripts.has(url)) return optionalScripts.get(url);
    const promise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        const timer = setTimeout(() => { script.remove(); reject(new Error(`脚本加载超时：${url}`)); }, timeout);
        script.src = url;
        script.onload = () => { clearTimeout(timer); ready() ? resolve() : reject(new Error(`脚本未初始化：${url}`)); };
        script.onerror = () => { clearTimeout(timer); script.remove(); reject(new Error(`脚本加载失败：${url}`)); };
        document.head.appendChild(script);
    }).catch(error => {
        optionalScripts.delete(url);
        throw error;
    });
    optionalScripts.set(url, promise);
    return promise;
}

const ensureChartJs = () => loadOptionalScript('vendor/chart-4.5.1.umd.min.js?v=4.5.1', () => !!window.Chart);
async function ensureThreeCore() {
    if (window.THREE) return;
    try {
        await loadOptionalScript('vendor/three.min.js?v=r128', () => !!window.THREE);
    } catch (error) {
        try {
            await loadOptionalScript('https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js', () => !!window.THREE);
        } catch (fallbackError) {
            await loadOptionalScript('https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js', () => !!window.THREE);
        }
    }
}
let twistyPlayerPromise = null;
let twistyPlayerRetry = 0;
function ensureTwistyPlayer() {
    if (customElements.get('twisty-player')) return Promise.resolve();
    if (twistyPlayerPromise) return twistyPlayerPromise;
    twistyPlayerPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.type = 'module';
        script.src = 'https://cdn.cubing.net/v0/js/cubing/twisty' + (twistyPlayerRetry ? '?retry=' + twistyPlayerRetry : '');
        const fail = message => {
            clearTimeout(timeout);
            script.remove();
            reject(new Error(message));
        };
        const timeout = setTimeout(() => fail('打乱图组件加载超时'), 7000);
        script.onload = () => {
            clearTimeout(timeout);
            if (customElements.get('twisty-player')) resolve();
            else fail('打乱图组件未初始化');
        };
        script.onerror = () => fail('打乱图组件加载失败');
        document.head.append(script);
    }).catch(error => {
        twistyPlayerRetry++;
        twistyPlayerPromise = null;
        throw error;
    });
    return twistyPlayerPromise;
}

// 首屏完成后再预热打乱图组件，进入计时器时通常已可直接绘制。
function preloadTimerDiagram() {
    const start = () => ensureTwistyPlayer().catch(error => console.warn('打乱图预载失败', error));
    if ('requestIdleCallback' in window) {
        requestIdleCallback(start, { timeout: 4000 });
    } else {
        setTimeout(start, 2000);
    }
}

async function ensureHistoryData() {
    if (historyDataPromise) return historyDataPromise;
    historyDataPromise = NbDatasets.load('history_data.json')
        .then(data => {
            allHistoryData = data;
            isHistoryDataReady = true;
            return data;
        })
        .catch(error => {
            historyDataPromise = null;
            throw error;
        });
    return historyDataPromise;
}
// 非本地名单选手仅在打开个人主页后按 WCA ID 获取，当前会话复用结果。
const remotePersonHistory = new Map();
const remoteHistoryInflight = new Map();
let remoteHistoryRequest = 0;

async function fetchRemotePersonHistory(wcaId) {
    if (remoteHistoryInflight.has(wcaId)) return remoteHistoryInflight.get(wcaId);
    const url = `https://raw.githubusercontent.com/robiningelbrecht/wca-rest-api/refs/heads/v1/persons/${encodeURIComponent(wcaId)}.json`;
    const request = fetch(url).then(async response => {
        if (!response.ok) throw new Error(`历史成绩请求失败：HTTP ${response.status}`);
        return readProfileData(response, chineseCompsById);
    }).finally(() => remoteHistoryInflight.delete(wcaId));
    remoteHistoryInflight.set(wcaId, request);
    return request;
}
let chineseCompsById = new Map();
let chineseCompsByName = new Map();
let chineseCompetitionsPromise = null;

function ensureChineseCompetitions() {
    if (chineseCompetitionsPromise) return chineseCompetitionsPromise;
    chineseCompetitionsPromise = NbDatasets.load('competitions_zh.json').then(competitions => {
        chineseCompsById = new Map(competitions.map(comp => [comp.id, comp]));
        chineseCompsByName = new Map(competitions.map(comp => [comp.name, comp]));
    }).catch(error => {
        console.warn('中文赛事缓存读取失败，改用在线赛事数据。', error);
        chineseCompetitionsPromise = null;
    });
    return chineseCompetitionsPromise;
}

// Refresh only views already built. A first visit still uses the normal loader.
let newsRefreshTimer;
window.addEventListener('nb-public-update', ({detail:{name,data}}) => {
    if (name === 'wca_data.json') {
        allCubersData = data;
        if (document.getElementById('table-body').childElementCount) updateRanking(false);
        renderHomeRecords();
    } else if (name === 'history_data.json') {
        allHistoryData = data;
        historyDataPromise = Promise.resolve(data);
    } else if (name === 'competitions_zh.json') {
        chineseCompsById = new Map(data.map(c => [c.id,c]));
        chineseCompsByName = new Map(data.map(c => [c.name,c]));
        const year = document.getElementById('comps-year'), selected = year.value;
        year.options.length = 1;
        const years = [...new Set(data.map(c => c.startDate.slice(0,4)))].sort().reverse();
        years.forEach(y => year.add(new Option(y,y)));
        if (years.includes(selected)) year.value = selected;
        void fetchCompetitions();
    }
    if (document.getElementById('records-tbody').childElementCount &&
        (name !== 'history_data.json' || recordsMode !== 'current')) generateRecords(false);
    clearTimeout(newsRefreshTimer);
    newsRefreshTimer = setTimeout(() => {
        if (!isDataReady || !isHistoryDataReady || !newsTimelinePromise) return;
        buildNewsTimeline();
        if (document.querySelector('#all-news-list .news-card-item')) {
            window.currentNewsPage = Math.min(window.currentNewsPage, Math.max(1,Math.ceil(window.allNewsData.length/window.NEWS_PER_PAGE)));
            renderNewsPage();
        }
    }, 120);
});

function getChineseCompetitionName(name, id) {
    const entry = (id && chineseCompsById.get(id)) || chineseCompsById.get(name) || chineseCompsByName.get(name);
    return entry?.nameZh || name || '-';
}

function getChineseCompetitionLocation(entry) {
    return [entry?.province, entry?.city].filter(Boolean).join(' · ') || '中国';
}
let currentPersonHistory = null;
let progressChartInstance = null;
let currentChartEventId = '333'; // 默认优先三阶
let currentChartType = 'average'; // 记录当前选中的是平均还是单次
let currentRankingType = 'single';
let currentRankingGender = 'all';
let hasHomeAnimated = false; // 记录首页是否已经完成过初始入场旋转

// ================= 新增：Supabase 数据库配置 =================
const SUPABASE_URL = 'https://aizchgrmejdqwpvpxxui.supabase.co'; // 这是你截图里的 URL
const SUPABASE_KEY = 'sb_publishable_VnqJY_Yz9PyqFhKxBPsasA_cgBb9JfU'; // 记得替换这串文字
let supabaseClient = null;
async function ensureSupabaseClient() {
    if (supabaseClient) return supabaseClient;
    await loadOptionalScript('vendor/supabase-2.49.8.js', () => !!window.supabase?.createClient);
    return supabaseClient ||= window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { detectSessionInUrl: false }, global: { fetch: accountServiceFetch } });
}

// Bound network waits; retry safe reads only, never replay account or score writes.
async function accountServiceFetch(input, options = {}) {
    const method = String(options.method || input?.method || 'GET').toUpperCase();
    const signal = options.signal || input?.signal;
    const attempts = ['GET', 'HEAD'].includes(method) ? 3 : 1;
    for (let attempt = 0; attempt < attempts; attempt++) {
        if (signal?.aborted) throw signal.reason || new DOMException('Aborted', 'AbortError');
        const controller = new AbortController();
        let timedOut = false;
        const abort = () => controller.abort();
        signal?.addEventListener('abort', abort, { once: true });
        const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 30000);
        try {
            // A safe read can fall back to WebView fetch if the native transport fails.
            const nativeFetch = typeof window !== 'undefined' && window.nbAppAccountFetch;
            const transport = nativeFetch && attempt !== 1 ? nativeFetch : fetch;
            const response = await transport(input, { ...options, signal: controller.signal });
            if (attempt + 1 < attempts && [502,503,504,544].includes(response.status)) {
                if(response.body)await response.body.cancel().catch(()=>{});
            } else return response;
        } catch (error) {
            if (signal?.aborted) throw error;
            if (timedOut) error = new DOMException('连接账号服务超时', 'TimeoutError');
            if (attempt + 1 === attempts || (!timedOut && !['TypeError','NetworkError','TimeoutError'].includes(error?.name))) throw error;
        } finally {
            clearTimeout(timer);
            signal?.removeEventListener('abort', abort);
        }
        await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
    }
}

// ================= 新增：界面设置全局变量 =================
let timerBackgroundImage='';
try{timerBackgroundImage=localStorage.getItem('nbTimerBackgroundImage')||'';}catch{}
let uiSettings = {
    font: 'default',
    fontSize: 100,
    scrambleSize: 100,
    smartCubeSize: 100,
    smartCubeAppearance: 'black',
    smartCubeLogo: 'puffpi',
    virtualCubeAppearance: 'black',
    optionalEmail: '',
    promptAction: true,
    showPb: false,
    inspection: false,
    inspectionVoice: false,
    nbDisplayMode: 'realtime',
    nbPrecision: 2,
    nbStartDelayMs: 350,
    colorSingle: '#f59e0b',
    colorAvg: '#f59e0b',
    username: '', // 新增用户名储存
    wcaId: '' // 新增 WCA ID 储存

};

const fontOptions = [
    { id: 'default', name: '默认等宽', family: "'SFMono-Regular', Consolas, monospace" },
    { id: 'sevenSegment', name: '数码管', family: "'NB Seven Segment', 'SFMono-Regular', Consolas, monospace" },
    { id: 'arial', name: 'Arial', family: "Arial, Helvetica, sans-serif" },
    { id: 'impact', name: 'Impact', family: "Impact, sans-serif-condensed, sans-serif" },
    { id: 'georgia', name: 'Georgia', family: "Georgia, serif" },
    { id: 'comic', name: 'Comic Sans', family: "'Comic Sans MS', 'Chalkboard SE', casual, cursive" }
];

const cubeAppearanceOptions = [
    { id: 'black', name: '黑底', body: '#1d2734', outline: '#111827' },
    { id: 'white', name: '白底', body: '#edf2f5', outline: '#bacbd5' },
    { id: 'stickerless', name: '一体式', body: '#f5d935', outline: '#d2ba2a' }
];
const smartCubeAppearanceOptions = cubeAppearanceOptions.filter(option => option.id !== 'white');
let cubeAppearanceTarget = 'smart';
function openCubeAppearanceModal(target, fromTimer = false) {
    cubeAppearanceTarget = target === 'virtual' ? 'virtual' : 'smart';
    document.getElementById('cube-appearance-modal').classList.toggle('timer-settings-context', fromTimer);
    document.getElementById('cube-appearance-title').textContent = cubeAppearanceTarget === 'smart' ? '智能魔方外观' : '虚拟魔方外观';
    const list = document.getElementById('cube-appearance-options');
    list.replaceChildren();
    for (const option of cubeAppearanceTarget === 'smart' ? smartCubeAppearanceOptions : cubeAppearanceOptions) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'cube-appearance-option' + (uiSettings[`${cubeAppearanceTarget}CubeAppearance`] === option.id ? ' active' : '');
        button.dataset.appearance = option.id;
        const swatch = document.createElement('span');
        swatch.className = 'cube-appearance-swatch';
        swatch.style.setProperty('--swatch-body', option.body);
        swatch.style.setProperty('--swatch-outline', option.outline);
        for (let i = 0; i < 9; i++) swatch.appendChild(document.createElement('i'));
        const name = document.createElement('span');
        name.textContent = option.name;
        button.append(swatch, name);
        button.onclick = () => {
            uiSettings[`${cubeAppearanceTarget}CubeAppearance`] = option.id;
            queueTimerOptionSave();
            applyUiSettings();
            closeCubeAppearanceModal();
        };
        list.appendChild(button);
    }
    document.getElementById('cube-appearance-modal').hidden = false;
}
function openSmartCubeLogoModal() {
    document.getElementById('cube-appearance-title').textContent = '智能魔方显示LOGO';
    const list = document.getElementById('cube-appearance-options');
    list.replaceChildren();
    for (const option of [{ id: 'none', name: '不显示' }, { id: 'puffpi', name: 'PuffPi' }]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'cube-appearance-option' + (uiSettings.smartCubeLogo === option.id ? ' active' : '');
        const preview = document.createElement('span');
        preview.className = 'cube-logo-swatch';
        if (option.id === 'puffpi') {
            const logo = document.createElement('img');
            logo.src = 'image/PuffPi_black.png';
            logo.alt = '';
            preview.appendChild(logo);
        } else preview.textContent = '—';
        const name = document.createElement('span');
        name.textContent = option.name;
        button.append(preview, name);
        button.onclick = () => {
            uiSettings.smartCubeLogo = option.id;
            queueTimerOptionSave();
            applyUiSettings();
            closeCubeAppearanceModal();
        };
        list.appendChild(button);
    }
    document.getElementById('cube-appearance-modal').hidden = false;
}
function closeCubeAppearanceModal(event) {
    if (event && event.target.id !== 'cube-appearance-modal') return;
    document.getElementById('cube-appearance-modal').hidden = true;
    document.getElementById('cube-appearance-modal').classList.remove('timer-settings-context');
}

const countryDict = {
    'CN': '中国', 'HK': '中国香港', 'MO': '中国澳门', 'TW': '中国台湾',
    'AU': '澳大利亚', 'US': '美国', 'CA': '加拿大', 'JP': '日本', 'KR': '韩国',
    'GB': '英国', 'DE': '德国', 'FR': '法国', 'IT': '意大利', 'ES': '西班牙',
    'PL': '波兰', 'NL': '荷兰', 'SE': '瑞典', 'NO': '挪威', 'FI': '芬兰',
    'DK': '丹麦', 'RU': '俄罗斯', 'UA': '乌克兰', 'CH': '瑞士', 'IN': '印度',
    'ID': '印度尼西亚', 'PH': '菲律宾', 'MY': '马来西亚', 'SG': '新加坡',
    'VN': '越南', 'TH': '泰国', 'KZ': '哈萨克斯坦', 'UZ': '乌兹别克斯坦',
    'BR': '巴西', 'AR': '阿根廷', 'CL': '智利', 'CO': '哥伦比亚', 'PE': '秘鲁',
    'NZ': '新西兰', 'ZA': '南非', 'EG': '埃及', 'MA': '摩洛哥', 'NG': '尼日利亚',
    'MX': '墨西哥', 'IE': '爱尔兰', 'AT': '奥地利', 'BE': '比利时', 'CZ': '捷克',
    'HU': '匈牙利', 'PT': '葡萄牙', 'GR': '希腊', 'TR': '土耳其', 'IL': '以色列',
    'MN': '蒙古'
};

function getCountryName(iso2) {
    if (!iso2) return '未知地区';
    return countryDict[iso2.toUpperCase()] || iso2;
}

function debounce(func, delay) {
    let timer;
    return function(...args) {
        clearTimeout(timer);
        timer = setTimeout(() => func.apply(this, args), delay);
    }
}

async function fetchAutocomplete(query) {
    let results = [];
    allCubersData.forEach(c => {
        if (c && c.person) {
            if (c.person.name.toLowerCase().includes(query.toLowerCase()) ||
                c.person.wca_id.toUpperCase().includes(query.toUpperCase())) {
                results.push({ name: c.person.name, wca_id: c.person.wca_id });
            }
        }
    });

    if (query.length >= 2 || /[\u4e00-\u9fa5]/.test(query)) {
        try {
            let res = await fetch(`https://www.worldcubeassociation.org/api/v0/persons?q=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(7000) });
            if (res.ok) {
                let data = await res.json();
                let items = Array.isArray(data) ? data : (data.persons || data.items || data.results || []);
                items.forEach(item => {
                    let p = item.person ? item.person : item;
                    if (p && p.wca_id && !results.find(r => r.wca_id === p.wca_id)) {
                        results.push({ name: p.name, wca_id: p.wca_id });
                    }
                });
            }
        } catch(e) {}
    }
    return results;
}

function setupAutocomplete(inputId, dropdownId, onSelectCallback, enabled = () => true) {
    const input = document.getElementById(inputId);
    const dropdown = document.getElementById(dropdownId);

    let revision = 0;
    const handleInput = debounce(async (e) => {
        const request = revision;
        if (!enabled()) return;
        const val = e.target.value.trim();
        if (!val) {
            dropdown.style.display = 'none';
            return;
        }
        dropdown.innerHTML = '<div class="autocomplete-item autocomplete-status" role="status">正在全球搜索...</div>';
        dropdown.style.display = 'block';

        const results = await fetchAutocomplete(val);
        if (request !== revision || !enabled() || input.value.trim() !== val) return;
        if (results.length === 0) {
            dropdown.innerHTML = '<div class="autocomplete-item autocomplete-status" role="status">未找到匹配的选手</div>';
            return;
        }

        dropdown.innerHTML = '';
        results.forEach(r => {
            let div = document.createElement('div');
            div.className = 'autocomplete-item';
            div.innerHTML = `<span style="font-weight: 600;">${formatName(r.name)}</span> <span style="color:var(--text-muted); font-size:14px; font-weight:500;">${r.wca_id}</span>`;
            div.onclick = () => {
                input.value = `${formatName(r.name)}（${r.wca_id}）`;
                dropdown.style.display = 'none';

                // 核心修复：如果传了回调函数（比如直达主页的指令），就立刻执行
                if (onSelectCallback) {
                    onSelectCallback(r.wca_id);
                }
            };
            dropdown.appendChild(div);
        });
    }, 400);

    input.addEventListener('input', e => {
        revision++;
        dropdown.style.display = 'none';
        if (enabled()) handleInput(e);
    });
    document.addEventListener('click', (e) => {
        if (!input.contains(e.target) && !dropdown.contains(e.target)) dropdown.style.display = 'none';
    });
    input.addEventListener('focus', () => {
        if (enabled() && dropdown.innerHTML && input.value.trim() && !input.value.includes('（')) dropdown.style.display = 'block';
    });
}

document.addEventListener("DOMContentLoaded", () => {
    setupAutocomplete('search-input', 'autocomplete-search', (wcaId) => {
        showPerson(wcaId);
    });

    const nameInput = document.getElementById('monthly-input-name');
    if (nameInput) {
        nameInput.addEventListener('focus', function() {
            if (this.dataset.error === 'true') {
                this.value = '';
                this.style.color = '';
                this.dataset.error = 'false';
            }
        });
    }

    // ================= 全局导航栏下拉菜单逻辑 =================
    // 每次展开和收起都逆时针转半圈，旋转中心固定在箭头自身。
    function rotateNavArrow(item) {
        const arrow = item.querySelector(':scope > svg');
        if (!arrow) return;
        const turns = Number(arrow.dataset.halfTurns || 0) + 1;
        arrow.dataset.halfTurns = String(turns);
        arrow.style.transform = `rotate(${-180 * turns}deg)`;
    }

    // 统一关闭所有全局导航下拉窗；不使用 hide-dropdown 等“伪隐藏”状态。
    window.closeNavDropdowns = function() {
        document.querySelectorAll('.nav-menu-item.has-dropdown').forEach(item => {
            if (item.classList.contains('dropdown-open')) {
                item.classList.remove('dropdown-open');
                rotateNavArrow(item);
            }
        });
    };

    const dropdownItems = document.querySelectorAll('.nav-menu-item.has-dropdown');

    dropdownItems.forEach(item => {
        item.addEventListener('click', function(e) {
            // 下拉项目由它自己的点击处理；这里不重复切换父菜单。
            if (e.target.closest('.dropdown-content a')) return;

            e.stopPropagation();
            const shouldOpen = !this.classList.contains('dropdown-open');
            window.closeNavDropdowns();
            if (shouldOpen) {
                this.classList.add('dropdown-open');
                fitNavDropdown(this);
                rotateNavArrow(this);
            }
        });
    });

    document.querySelectorAll('.dropdown-content a').forEach(link => {
        link.addEventListener('click', function(e) {
            // 先彻底清理状态，再让 HTML 上的 onclick 执行跳转/打开页面。
            window.closeNavDropdowns();
            e.stopPropagation();
        });
    });

    // 点击菜单外部的任意位置关闭下拉窗。
    document.addEventListener('click', function(e) {
        if (!e.target.closest('.nav-menu-item.has-dropdown')) {
            window.closeNavDropdowns();
        }
    });

    void finishStartup();
    void initData();
});

function formatName(rawName) {
    if (!rawName) return '';
    const match = rawName.match(/^(.*?)\s*[（\(](.*?)[）\)]$/);
    if (match) return `${match[2]}（${match[1]}）`;
    return rawName;
}

let cfopDataPromise = null;
let collDataPromise = null;
let zbllDataPromise = null;
let formulaViewerPromise = null;
function preloadCfopData() {
    if (window.CFOP_ALGORITHMS) return Promise.resolve(window.CFOP_ALGORITHMS);
    if (cfopDataPromise) return cfopDataPromise;
    cfopDataPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'formulas/cfop_data.js?v=5';
        script.onload = () => window.CFOP_ALGORITHMS ? resolve(window.CFOP_ALGORITHMS) : reject(new Error('CFOP 数据缺失'));
        script.onerror = () => reject(new Error('CFOP 数据加载失败'));
        document.body.appendChild(script);
    }).catch(error => {
        cfopDataPromise = null;
        throw error;
    });
    return cfopDataPromise;
}
function preloadCollData() {
    if (window.COLL_ALGORITHMS) return Promise.resolve(window.COLL_ALGORITHMS);
    if (collDataPromise) return collDataPromise;
    collDataPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'formulas/coll_data.js?v=2';
        script.onload = () => window.COLL_ALGORITHMS ? resolve(window.COLL_ALGORITHMS) : reject(new Error('COLL 数据缺失'));
        script.onerror = () => reject(new Error('COLL 数据加载失败'));
        document.body.appendChild(script);
    }).catch(error => { collDataPromise = null; throw error; });
    return collDataPromise;
}
function preloadZbllData() {
    zbllDataPromise ??= loadOptionalScript('formulas/zbll_data.js?v=2.2.0', () => !!window.ZBLL_ALGORITHMS)
        .then(() => window.ZBLL_ALGORITHMS)
        .catch(error => { zbllDataPromise = null; throw error; });
    return zbllDataPromise;
}
function preloadFormulaViewer() {
    if (window.FormulaViewer) return Promise.resolve(window.FormulaViewer);
    if (formulaViewerPromise) return formulaViewerPromise;
    formulaViewerPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'formulas/formula_viewer.js?v=1.49.14';
        script.onload = () => window.FormulaViewer ? resolve(window.FormulaViewer) : reject(new Error('公式图示组件缺失'));
        script.onerror = () => reject(new Error('公式图示组件加载失败'));
        document.body.appendChild(script);
    }).catch(error => { formulaViewerPromise = null; throw error; });
    return formulaViewerPromise;
}

function openFormulaLibrary() {
    navigateTo('formula-page', true);
    window.FormulaFavorites?.refresh();
}
function openCfopMethod() {
    navigateTo('formula-method-page', true);
    Promise.all([preloadCfopData(), preloadFormulaViewer()]).catch(error => console.warn('CFOP 预加载失败', error));
}
function openCollMethod() {
    navigateTo('formula-coll-page', true);
    Promise.all([preloadCollData(), preloadFormulaViewer()]).catch(error => console.warn('COLL 预加载失败', error));
}

const collCategoryTitles = {
    coll_pi: 'Pi Case', coll_sune: 'Sune Case', coll_antisune: 'Anti-Sune Case',
    coll_l: 'L Case', coll_t: 'T Case', coll_u: 'U Case', coll_h: 'H Case'
};
const zbllCategoryTitles = {
    zbll_t: 'T Case', zbll_u: 'U Case', zbll_l: 'L Case', zbll_h: 'H Case',
    zbll_pi: 'Pi Case', zbll_sune: 'Sune Case', zbll_antisune: 'Anti-Sune Case'
};
const isZbllCategory = type => Object.hasOwn(zbllCategoryTitles, type);
const isCollCategory = type => Object.hasOwn(collCategoryTitles, type);
function formatFormulaCaseName(type, name) {
    const label = (zbllCategoryTitles[type] || collCategoryTitles[type])?.replace(/ Case$/, '') ?? type.toUpperCase();
    return `${label} ${name}`;
}
const formulaDiagramType = type => isCollCategory(type) || isZbllCategory(type) ? 'coll' : type;
const formulaDiagramCache = new Map();
function formulaCaseDiagram(type, item) {
    const key = type + ':' + item.alg;
    if (!formulaDiagramCache.has(key)) formulaDiagramCache.set(key, window.FormulaViewer.diagram(item.alg, formulaDiagramType(type)));
    return formulaDiagramCache.get(key);
}
function formulaDataFor(type) {
    if (isZbllCategory(type)) return preloadZbllData();
    return isCollCategory(type) ? preloadCollData() : preloadCfopData();
}

async function openFormulaCategory(type) {
    const titles = { cross: 'Cross', f2l: 'F2L', oll: 'OLL', pll: 'PLL', ...collCategoryTitles, ...zbllCategoryTitles };
    if (!titles[type]) return;
    const request = ++formulaCategoryRequest;
    resumeFormulaCategory = null;
    const list = document.getElementById('formula-case-list');
    const page = document.getElementById('formula-category-page');
    const status = document.getElementById('formula-case-status');
    const message = status.querySelector('.formula-loading-message');
    const spinner = status.querySelector('.spinner');
    list.setAttribute('aria-label', titles[type]);
    list.setAttribute('aria-busy', 'true');
    list.replaceChildren();
    message.textContent = '载入中...';
    spinner.hidden = false;
    status.hidden = false;
    navigateTo('formula-category-page', true);
    const finish = () => {
        resumeFormulaCategory = null;
        list.removeAttribute('aria-busy');
        status.hidden = true;
    };
    const showError = error => {
        if (request !== formulaCategoryRequest) return;
        console.warn('公式加载失败', error);
        finish();
        spinner.hidden = true;
        message.textContent = '公式加载失败，请稍后重试';
        status.hidden = false;
    };
    let frame = 0;
    let waitingForEntry;
    const startRendering = render => {
        const resume = () => {
            if (request !== formulaCategoryRequest || !page.classList.contains('active') || frame) return;
            frame = requestAnimationFrame(() => {
                frame = 0;
                if (request !== formulaCategoryRequest || !page.classList.contains('active')) return;
                const entrance = page.getAnimations().find(animation =>
                    animation.animationName === 'glassPageEnter' && animation.playState !== 'finished');
                if (!entrance) {
                    render();
                    return;
                }
                if (waitingForEntry === entrance) return;
                waitingForEntry = entrance;
                const afterEntry = () => {
                    if (waitingForEntry !== entrance) return;
                    waitingForEntry = null;
                    resume();
                };
                entrance.finished.then(afterEntry, afterEntry);
            });
        };
        resumeFormulaCategory = resume;
        resume();
    };
    if (type === 'cross') {
        startRendering(() => {
            list.innerHTML = `<article class="formula-method-intro card">
                <h3>底层十字怎么练</h3>
                <p>Cross 是根据每次打乱观察四个底层棱块的位置，规划移动顺序，而不是背一套固定公式。先练习在观察阶段找齐四个白色棱块，再尝试完整规划并在底面完成十字；每个棱块的侧面颜色还要与相邻中心块对齐。</p>
                <p>可以从一次只规划两个棱块开始，逐渐增加到四个。完成十字前就寻找第一组 F2L 配对，有助于衔接下一步。</p>
                <a href="https://cubecoach.app/learn/cfop/cross" target="_blank" rel="noopener noreferrer">查看开源 Cross 教程 ↗</a>
            </article>`;
            finish();
        });
        return;
    }
    try {
        const [data] = await Promise.all([formulaDataFor(type), preloadFormulaViewer()]);
        if (request !== formulaCategoryRequest) return;
        const items = data[type];
        const cards = [];
        const makeCard = item => {
            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'formula-case-card';
            card.onclick = () => openFormulaCase(type, item.name);
            const label = document.createElement('div');
            label.className = 'formula-case-label';
            label.textContent = formatFormulaCaseName(type, item.name);
            const diagram = document.createElement('div');
            diagram.className = 'formula-case-diagram';
            diagram.innerHTML = formulaCaseDiagram(type, item);
            const alg = document.createElement('div');
            alg.className = 'formula-case-alg';
            alg.textContent = item.alg;
            card.append(label, diagram, alg);
            return card;
        };
        const renderBatch = () => {
            const deadline = performance.now() + 6;
            const limit = Math.min(cards.length + 5, items.length);
            try {
                while (cards.length < limit) {
                    cards.push(makeCard(items[cards.length]));
                    if (performance.now() >= deadline) break;
                }
                if (cards.length < items.length) {
                    resumeFormulaCategory();
                    return;
                }
                // Expose the full list at once so scrolling never reaches a moving bottom edge.
                const favorites = window.FormulaFavorites;
                list.replaceChildren(...(favorites ? cards.map((card, index) => favorites.decorate(card, type, items[index].name)) : cards));
                finish();
                favorites?.refresh();
            } catch (error) {
                showError(error);
            }
        };
        startRendering(renderBatch);
    } catch (error) {
        showError(error);
    }
}

async function openFormulaCase(type, name) {
    const request = ++formulaCaseRequest;
    const [data, viewer] = await Promise.all([formulaDataFor(type), preloadFormulaViewer()]);
    const item = data[type]?.find(entry => String(entry.name) === String(name));
    if (!item) return;
    document.getElementById('formula-detail-title').textContent = formatFormulaCaseName(type, item.name);
    document.getElementById('formula-detail-image').innerHTML = viewer.diagram(item.alg, formulaDiagramType(type));
    const variants = document.getElementById('formula-variants');
    variants.replaceChildren();
    const algorithms = item.algs?.length ? item.algs : [item.alg];
    const speeds = [1, 1.25, 1.5, 2, 0.5, 0.75];
    const speedLabels = ['1.0×', '1.25×', '1.5×', '2.0×', '0.5×', '0.75×'];
    let savedSpeed = 1;
    try { savedSpeed = Number(localStorage.getItem('formulaPlaybackSpeed')) || 1; } catch {}
    let speedIndex = Math.max(0, speeds.indexOf(savedSpeed));
    let currentAlgorithm = algorithms[0];
    const speedButton = document.getElementById('formula-speed');
    speedButton.textContent = speedLabels[speedIndex];
    document.getElementById('formula-replay').onclick = () => formulaDetailCube?.play(currentAlgorithm, speeds[speedIndex]);
    speedButton.onclick = () => {
        speedIndex = (speedIndex + 1) % speeds.length;
        try { localStorage.setItem('formulaPlaybackSpeed', String(speeds[speedIndex])); } catch {}
        speedButton.textContent = speedLabels[speedIndex];
        formulaDetailCube?.play(currentAlgorithm, speeds[speedIndex]);
    };
    algorithms.forEach((algorithm, index) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'formula-variant';
        const label = document.createElement('strong');
        label.textContent = String.fromCodePoint(0x2460 + index);
        label.setAttribute('aria-label', `公式 ${index + 1}`);
        const moves = document.createElement('span');
        moves.textContent = algorithm;
        row.append(label, moves);
        row.onclick = () => {
            variants.querySelectorAll('.formula-variant').forEach(button => button.classList.remove('active'));
            row.classList.add('active');
            currentAlgorithm = algorithm;
            document.getElementById('formula-detail-image').innerHTML = viewer.diagram(algorithm, formulaDiagramType(type));
            formulaDetailCube?.play(algorithm, speeds[speedIndex]);
        };
        if (window.FormulaFavorites) {
            variants.appendChild(FormulaFavorites.variant(row, type, name, index));
        } else {
            const shell = document.createElement('div');
            shell.className = 'formula-variant-shell';
            shell.appendChild(row);
            variants.appendChild(shell);
        }
    });
    navigateTo('formula-detail-page', true);
    const cubeContainer = document.getElementById('formula-detail-cube');
    formulaDetailCube?.dispose();
    formulaDetailCube = null;
    showLoadingStatus(cubeContainer, '正在加载魔方模型…');
    variants.querySelector('.formula-variant')?.click();
    window.FormulaFavorites?.refresh();
    try {
        await ensureThreeCore();
        if (request !== formulaCaseRequest || !document.getElementById('formula-detail-page').classList.contains('active')) return;
        formulaDetailCube = viewer.mountCube(cubeContainer, uiSettings.virtualCubeAppearance);
        variants.querySelector('.formula-variant.active')?.click();
    } catch (error) {
        console.warn('公式魔方模型加载失败', error);
        if (request === formulaCaseRequest) cubeContainer.textContent = '魔方模型加载失败，请检查网络后重试';
    }
}
let formulaDetailCube = null;
let formulaCaseRequest = 0;
let formulaCategoryRequest = 0;
let resumeFormulaCategory = null;

const tablePageBodies = {
    'ranking-page': 'table-body',
    'records-page': 'records-tbody',
    'comps-page': 'all-comps-grid'
};
const tableScrollContainer = body => body.closest('.table-responsive, .competition-table-scroll');

function navigateTo(pageId, isForward = false) {
    if (pageId !== 'monthly-timer-page' && requestMonthlyExit(() => navigateTo(pageId, isForward))) return;
    const currentPage = document.querySelector('.page-container.active');
    const mobileNavigation = window.MobileNavigation;
    if (mobileNavigation?.transitionPracticeDock(pageId, () => navigateTo(pageId, isForward))) return;
    const replacingSectionPage = mobileNavigation?.replacesPage(currentPage?.id, pageId);
    if (!replacingSectionPage && currentPage && (isForward || mobileNavigation?.preservesParent(currentPage.id, pageId))) {
        const entry = { id: currentPage.id, scrollY: window.scrollY };
        const returningToList = currentPage.id === 'comps-page'
            ? pageId === 'competition-detail-page'
            : pageId === 'person-page' && tablePageBodies[currentPage.id];
        if (returningToList) {
            const body = document.getElementById(tablePageBodies[currentPage.id]);
            if (body.firstElementChild && !body.firstElementChild.classList.contains('table-status-row')) {
                entry.tableView = {
                    firstRow: body.firstElementChild,
                    scrollLeft: tableScrollContainer(body).scrollLeft
                };
            }
        }
        historyStack.push(entry);
    } else if (!replacingSectionPage && !isForward) {
        historyStack = [];
    }

    showPage(pageId);

    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });

}

// 统跳主页的路由函数
function goHome() {
    navigateTo('home-page');
}

function goBack() {
    if (requestMonthlyExit(goBack)) return;

    // 强制关闭完赛撒花弹窗
    const finishModal = document.getElementById('monthly-finish-modal');
    if (finishModal && finishModal.style.display !== 'none') {
        closeMonthlyFinishAlert();
    }

    if (document.querySelector('#challenge-page.active') && chalState === 'RUNNING') return;

    if (window.MobileNavigation?.transitionPracticeDock(historyStack.at(-1)?.id || 'home-page', goBack)) return;
    if (inlinePkState !== 0) cancelInlinePK();

    if (historyStack.length > 0) {
        const prevState = historyStack.pop();
        const tableView = prevState.tableView;
        const body = tableView && document.getElementById(tablePageBodies[prevState.id]);
        const restoreTable = !!body && (body.firstElementChild === tableView.firstRow ||
            (prevState.id === 'comps-page' && body.firstElementChild && !body.firstElementChild.classList.contains('table-status-row')));
        const tableReady = showPage(prevState.id, restoreTable);
        if (restoreTable) {
            tableScrollContainer(body).scrollLeft = tableView.scrollLeft;
        }
        window.scrollTo({ top: prevState.scrollY, left: 0, behavior: 'instant' });
        const restoredY = window.scrollY;
        if (tableReady && restoredY < prevState.scrollY) {
            tableReady.then(rendered => {
                if (rendered && window.scrollY === restoredY) {
                    window.scrollTo({ top: prevState.scrollY, left: 0, behavior: 'instant' });
                }
            });
        }
    } else {
        goHome();
    }
}

function goBackFromTimer() {
    if (timerState !== 'IDLE') return;
    if (currentTimerMode === 'smart' && ['INSPECTION', 'SOLVING'].includes(timerSmartAttempt.phase)) return;
    goBack();
}

const enteringTables = new Map();

function showTableStatus(body, message = '载入中...', loading = true) {
    const row = document.createElement('tr');
    row.className = 'table-status-row';
    const cell = row.insertCell();
    cell.colSpan = Array.from(body.closest('table').tHead.rows[0].cells)
        .filter(header => header.style.display !== 'none').length;
    const status = document.createElement('span');
    status.className = 'table-status';
    status.setAttribute('role', 'status');
    if (loading) {
        const spinner = document.createElement('span');
        spinner.className = 'spinner';
        spinner.setAttribute('aria-hidden', 'true');
        status.append(spinner);
    }
    status.append(message);
    cell.append(status);
    body.classList.remove('ranking-transition-in');
    body.replaceChildren(row);
    return row;
}

function renderTableAfterEntry(page, tbodyId, render, { completeWhenHidden = false } = {}) {
    const loadingRow = showTableStatus(document.getElementById(tbodyId));
    enteringTables.set(page.id, loadingRow);
    const finish = () => {
        if (enteringTables.get(page.id) !== loadingRow) return false;
        enteringTables.delete(page.id);
        if (!completeWhenHidden && !page.classList.contains('active')) return false;
        render();
        return true;
    };
    if (document.hidden || completeWhenHidden) return Promise.resolve().then(finish);
    // Paint the selected navigation item and page shell before building the table.
    return new Promise(resolve => requestAnimationFrame(() => {
        requestAnimationFrame(() => resolve(finish()));
    }));
}

function showPage(pageId, restoreTable = false) {
    if (pageId !== 'monthly-timer-page' && requestMonthlyExit(() => showPage(pageId, restoreTable))) return;
    const previousPage = document.querySelector('.page-container.active');
    const enteringPage = previousPage?.id !== pageId;
    if (enteringPage && previousPage?.id === 'person-page') previousPage.querySelector('.chat-profile-loading')?.remove();
    if (enteringPage && previousPage?.id === 'monthly-timer-page') timerDiagramJobs.get('monthly-scramble-display')?.controller.abort();
    if (enteringPage && previousPage?.id === 'timer-page') {
        closeTimerEventPopup(undefined, true);
        document.getElementById('timer-group-stats-popup').style.display = 'none';
        window.TimerMusic?.stop();
        timerDiagramJobs.get('timer-scramble-display')?.controller.abort();
    }
    if (enteringPage && previousPage?.id === 'comps-page' && pageId !== 'competition-detail-page') ++competitionListSequence;
    if (previousPage?.classList.contains('discovery-page') && previousPage.id !== pageId) window.Discovery?.leave();
    if (previousPage && previousPage.id !== pageId && (inlinePkState || pendingPkPlayerB)) cancelInlinePK();
    if (previousPage?.id === 'cube-explorer-page' && pageId !== previousPage.id) window.CubeExplorer?.leave();
    if (previousPage?.id === 'challenge-page' && pageId !== previousPage.id) {
        closeChalSettings();
        ChallengeSmart.leave();
        challengeTouches.clear();
        cancelChallengePreparation();
    }
    if (typeof forumPageChanged === 'function') forumPageChanged(pageId, previousPage?.id);
    if (pageId !== 'competition-detail-page') {
        if (competitionCountdownTimer) clearInterval(competitionCountdownTimer);
        if (competitionAvailabilityTimer) clearInterval(competitionAvailabilityTimer);
        competitionCountdownTimer = null;
        competitionAvailabilityTimer = null;
    }
    if (enteringPage && previousPage?.id === 'timer-page') resetInspection();
    const page = document.getElementById(pageId);
    const tableBodyId = tablePageBodies[pageId];
    if (tableBodyId) {
        page.classList.add('nav-warm');
        page.classList.toggle('table-view-restored', restoreTable);
        if (restoreTable) document.getElementById(tableBodyId).classList.remove('ranking-transition-in');
    }
    const hasDeferredTable = Boolean(tableBodyId);
    const firstRow = tableBodyId && document.getElementById(tableBodyId).firstElementChild;
    // Reuse live rows, including their listeners and current filter selection.
    const reuseRows = enteringPage && !restoreTable && firstRow && !firstRow.classList.contains('table-status-row');
    if (reuseRows) firstRow.parentNode.classList.remove('ranking-transition-in');
    if (enteringPage || !hasDeferredTable) {
        document.querySelectorAll('.page-container.active').forEach(activePage => activePage.classList.remove('active'));
        page.classList.add('active');
        window.MobileNavigation?.pageChanged(pageId);
    }
    if (pageId === 'formula-category-page') resumeFormulaCategory?.();
    if (enteringPage && pageId === 'monthly-page' && previousPage?.id === 'monthly-ranking-page') {
        void renderMonthlyList();
    }
    if (reuseRows) {
        if (pageId === 'comps-page' && competitionNeedsRefresh) {
            requestAnimationFrame(() => setTimeout(() => {
                if (competitionNeedsRefresh && page.classList.contains('active')) renderCompsPage(true);
            }, 0));
        }
        return;
    }
    if (enteringPage && tableBodyId && pageId !== 'comps-page' && !restoreTable) {
        const render = pageId === 'ranking-page' ? updateRanking : generateRecords;
        return renderTableAfterEntry(page, tableBodyId, () => render(false));
    }
    if (enteringPage && pageId === 'comps-page' && !restoreTable) {
        document.getElementById('comps-list-status').textContent = '';
        page.querySelector('.pagination-controls').replaceChildren();
        return renderTableAfterEntry(page, 'all-comps-grid', renderCompsPage);
    }
    if (enteringPage && pageId === 'settings-page' && typeof recoverAccountDeveloperAccess === 'function') {
        void recoverAccountDeveloperAccess();
    }
    if (pageId === 'timer-page') syncTimerFontSizeControls();
    if (pageId === 'challenge-page' && previousPage?.id !== pageId && chalCategory === 'smart') ChallengeSmart.enter();
    if (pageId === 'cube-explorer-page') window.CubeExplorer?.enter();
    if (page.classList.contains('discovery-page')) window.Discovery?.enter(pageId);
    if(pageId==='person-page'&&!page.querySelector('.chat-profile-loading')&&typeof restorePublicProfile==='function')restorePublicProfile();
    if (pageId === 'competition-detail-page' && (activeCompetitionWcaData || activeCompetitionWcif)) startCompetitionCountdown();
    if (pageId === 'competition-detail-page' && activeCompetitionDetail) startCompetitionAvailabilityRefresh(activeCompetitionDetail);
}

function syncInlinePkButton(button) {
    const isOpponent = inlinePkState !== 0 && inlinePkPlayerA.id !== button.dataset.inlinePkId;
    button.classList.toggle('btn-outline', !isOpponent);
    button.classList.toggle('pk-start-btn', inlinePkState === 0);
    button.classList.toggle('pk-cancel-btn', inlinePkState !== 0 && !isOpponent);
    button.classList.toggle('pk-opponent-btn', isOpponent);
    button.firstElementChild.textContent = inlinePkState === 0 ? '我要 PK' : isOpponent ? '选择对手' : '取消 PK';
}

function createInlinePkButton(wcaId, name) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'action-btn btn pk-action-btn';
    button.dataset.inlinePkId = wcaId;
    button.append(document.createElement('span'));
    button.onclick = () => {
        if (inlinePkState === 0) startInlinePK(wcaId, name);
        else if (inlinePkPlayerA.id === wcaId) cancelInlinePK();
        else selectOpponent(wcaId, name);
    };
    syncInlinePkButton(button);
    return button;
}

function startInlinePK(wcaId, name) {
    inlinePkState = 1;
    inlinePkPlayerA = { id: wcaId, name: name };
    document.body.classList.add('pk-mode');
    document.getElementById('pk-float-name').innerText = name;
    document.getElementById('pk-floating-bar').style.display = 'flex';
    document.querySelectorAll('[data-inline-pk-id]').forEach(syncInlinePkButton);
}

function cancelInlinePK() {
    inlinePkState = 0;
    inlinePkPlayerA = null;
    pendingPkPlayerB = null;
    document.body.classList.remove('pk-mode');
    document.getElementById('pk-floating-bar').style.display = 'none';
    document.getElementById('pk-float-name').textContent = '';
    document.getElementById('pk-confirm-modal').style.display = 'none';
    document.querySelectorAll('[data-inline-pk-id]').forEach(syncInlinePkButton);
}

async function openDiscovery(kind, options = {}) {
    if (kind !== 'insight') return;
    closeNavDropdowns();
    try {
        await loadOptionalScript('analysis.js?v=2.0.9', () => !!window.Discovery);
        window.Discovery.open(kind, options);
    } catch (error) { alert('新页面暂时无法加载，请稍后重试。'); }
}

function openTimerAnalysis(){
    const historyKey=getTimerHistoryKey();
    document.getElementById('timer-more-dropdown').style.display='none';
    void openDiscovery('insight',{historyKey});
}

async function openCubeExplorer() {
    navigateTo('cube-explorer-page', true);
    try {
        await loadOptionalScript('cube_explorer.js?v=shared-loading', () => !!window.CubeExplorer);
        if (document.getElementById('cube-explorer-page').classList.contains('active')) window.CubeExplorer.enter();
    } catch (error) {
        const message = '工具暂时无法加载，请重新打开后重试。';
        document.getElementById('ce-status').textContent = message;
        const model = document.getElementById('ce-model');
        if (model.querySelector('.loading-text')) model.textContent = message;
    }
}

function selectOpponent(wcaId, name) {
    pendingPkPlayerB = { id: wcaId, name: name };
    document.getElementById('pk-confirm-a').innerText = inlinePkPlayerA.name;
    document.getElementById('pk-confirm-b').innerText = name;
    document.getElementById('pk-confirm-modal').style.display = 'flex';
}

function abortInlinePK() {
    pendingPkPlayerB = null;
    document.getElementById('pk-confirm-modal').style.display = 'none';
}

async function executeInlinePK() {
    document.getElementById('pk-confirm-modal').style.display = 'none';
    let pA_id = inlinePkPlayerA.id;
    let pB_id = pendingPkPlayerB.id;
    cancelInlinePK();

    const players = await withPlayerLoading(() => Promise.all([resolvePlayerAsync(pA_id, '选手A'), resolvePlayerAsync(pB_id, '选手B')]));

    if(players[0] && players[1]) {
        addPkHistory(players[0], players[1]);
        navigateTo('pk-result-page', true);
        return renderPK(players[0], players[1]);
    }
}

function addPkHistory(pA, pB) {
    const existsIndex = pkHistoryList.findIndex(e =>
        (e.a.person.wca_id === pA.person.wca_id && e.b.person.wca_id === pB.person.wca_id) ||
        (e.a.person.wca_id === pB.person.wca_id && e.b.person.wca_id === pA.person.wca_id)
    );
    if (existsIndex > -1) pkHistoryList.splice(existsIndex, 1);
    pkHistoryList.unshift({a: pA, b: pB});
}

function renderPkHistory() {
    const container = document.getElementById('pk-history-container');
    const list = document.getElementById('pk-history-list');
    if (pkHistoryList.length === 0) {
        container.style.display = 'none';
        return;
    }
    container.style.display = 'block';
    list.innerHTML = '';
    pkHistoryList.forEach(entry => {
        let btn = document.createElement('button');
        btn.className = 'history-tag';
        btn.innerHTML = `${formatName(entry.a.person.name)} <span class="history-vs">VS</span> ${formatName(entry.b.person.name)}`;
        btn.onclick = () => {
            navigateTo('pk-result-page', true);
            renderPK(entry.a, entry.b);
        };
        list.appendChild(btn);
    });
}

// 确保简约版首页的 PK 按钮也能正常唤醒新页面
function openPkPage() {
    openSearchPage();
}

async function compareDirectoryPlayers(idA, idB) {

    let playerA, playerB;
    try {
        await showPkLookupLoading();
        playerA = await resolvePlayerAsync(idA, '左边选手A');
        if (!playerA) return;
        if (document.getElementById('pk-lookup-loading').hidden) await showPkLookupLoading();
        playerB = await resolvePlayerAsync(idB, '右边选手B');
        if (!playerB) return;
    } finally {
        hidePkLookupLoading();
    }

    addPkHistory(playerA, playerB);
    navigateTo('pk-result-page', true);
    return renderPK(playerA, playerB);
}

function addSearchHistory(cuber) {
    const existsIndex = searchHistoryList.findIndex(c => c.person.wca_id === cuber.person.wca_id);
    if (existsIndex > -1) searchHistoryList.splice(existsIndex, 1);
    searchHistoryList.unshift(cuber);
    if (searchHistoryList.length > 10) searchHistoryList.pop();
}

function renderSearchHistory() {
    const container = document.getElementById('search-history-container');
    const list = document.getElementById('search-history-list');
    if (searchHistoryList.length === 0) {
        container.style.display = 'none';
        return;
    }
    container.style.display = 'block';
    list.innerHTML = '';
    searchHistoryList.forEach(cuber => {
        let btn = document.createElement('button');
        btn.className = 'history-tag';
        btn.innerHTML = `👤 ${formatName(cuber.person.name)}`;
        btn.onclick = () => {
            renderPersonPage(cuber);
        };
        list.appendChild(btn);
    });
}

// 统跳合并后的页面
function openSearchPage() {
    document.getElementById('search-input').value = '';
    navigateTo('search-page');
    if (!directoryReady) void loadPlayerDirectory();
}

async function performSearch() {
    const val = document.getElementById('search-input').value.trim();
    if (!val) return alert('请输入想要查询的选手姓名或 WCA ID！');

    const player = await withPlayerLoading(() => resolvePlayerAsync(val, '成绩查询'));

    if (player) {
        addSearchHistory(player);
        renderPersonPage(player);
    }
}

// 修复：点击名字跳转个人主页的函数
async function showPerson(wcaId) {
    const player = await withPlayerLoading(() => resolvePlayerAsync(wcaId, '个人主页'));

    if (player) {
        // 可选：将点击查看的选手也加入搜索历史记录
        addSearchHistory(player);
        renderPersonPage(player);
    }
}

async function fetchWcaPerson(path) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 18000);
    try {
        const response = await fetch(`https://www.worldcubeassociation.org/api/v0/persons${path}`, {signal: controller.signal, cache: 'no-store'});
        if (response.status === 404) return null;
        if (!response.ok) throw new Error(`WCA HTTP ${response.status}`);
        return await response.json();
    } finally {
        clearTimeout(timeout);
    }
}

async function loadCurrentWcaPlayer(id, fallback) {
    try {
        return await fetchWcaPerson('/' + encodeURIComponent(id)) || fallback || null;
    } catch (error) {
        if (fallback) return fallback;
        throw error;
    }
}

function showWcaLookupMessage(message) {

    hidePkLookupLoading();
    alert(message);
}

async function resolvePlayerAsync(input, sideLabel) {
    const idMatch = input.match(/[（\(]([A-Z0-9]+)[）\)]$/i);
    if (idMatch) {
        input = idMatch[1];
    }

    let exact = allCubersData.find(c => c && c.person && c.person.wca_id.toUpperCase() === input.toUpperCase());
    if (exact) return loadCurrentWcaPlayer(exact.person.wca_id, exact);

    let matches = allCubersData.filter(c => c && c.person &&
        (c.person.name.toLowerCase().includes(input.toLowerCase()) ||
         c.person.wca_id.toUpperCase().includes(input.toUpperCase()))
    );

    if (matches.length === 1) return loadCurrentWcaPlayer(matches[0].person.wca_id, matches[0]);
    if (matches.length > 1) {

        return await showSelectionModal(matches, sideLabel);
    }

    if (/^\d{4}[A-Z]{4}\d{2}$/i.test(input)) {
        try {
            const player = await fetchWcaPerson('/' + input.toUpperCase());
            if (player) return player;
            showWcaLookupMessage(`在 WCA 官方数据库中未找到 ID 为 [${input}] 的选手！`);
        } catch(err) {
            showWcaLookupMessage('暂时无法连接 WCA 成绩服务，请稍后重试。');
        }
        return null;
    }

    try {
        const data = await fetchWcaPerson('?q=' + encodeURIComponent(input));
        if (data) {
            let items = Array.isArray(data) ? data : (data.persons || data.items || data.results || []);
            if (items && items.length > 0) {
                if (items.length === 1) {
                    let wcaId = items[0].person ? items[0].person.wca_id : items[0].wca_id;
                    if (wcaId) {
                        const player = await fetchWcaPerson('/' + encodeURIComponent(wcaId));
                        if (player) return player;
                    }
                } else {
                    let combinedMatches = [];
                    items.forEach(item => {
                        let p = item.person ? item.person : item;
                        if (p && p.wca_id) combinedMatches.push({ person: p });
                    });
                    if (combinedMatches.length > 0) return await showSelectionModal(combinedMatches, sideLabel);
                }
            }
        }
    } catch(e) {
        showWcaLookupMessage('暂时无法连接 WCA 成绩服务，请稍后重试。');
        return null;
    }

    showWcaLookupMessage(`在库中未找到符合 [${input}] 的选手！\n请检查姓名拼写，或直接输入完整的 WCA ID。`);
    return null;
}

async function withPlayerLoading(lookup) {
    try {
        await showPkLookupLoading();
        return await lookup();
    } finally {
        hidePkLookupLoading();
    }
}

function showPkLookupLoading() {
    document.getElementById('pk-lookup-loading').hidden = false;
    if (document.hidden) return Promise.resolve();
    // Give the browser a chance to paint before an in-memory lookup or a network request starts.
    return Promise.race([
        new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0))),
        new Promise(resolve => setTimeout(resolve, 48))
    ]);
}

function hidePkLookupLoading() {
    document.getElementById('pk-lookup-loading').hidden = true;
}

function showSelectionModal(matches, sideLabel, selectOnly = false) {
    return new Promise((resolve) => {
        const modal = document.getElementById('pk-modal');
        const previousFocus = document.activeElement;
        const events = new AbortController();
        const close = () => {
            modal.hidden = true;
            events.abort();
            previousFocus?.focus({ preventScroll: true });
        };
        hidePkLookupLoading();

        document.getElementById('pk-modal-side').innerText = sideLabel;
        const list = document.getElementById('pk-modal-list');
        list.innerHTML = '';
        matches.forEach(m => {
            let btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn btn-outline';
            btn.innerText = `${formatName(m.person.name)}（${m.person.wca_id}）`;
            btn.onclick = async () => {
                close();
                if (!selectOnly) {
                    try {
                        await showPkLookupLoading();
                        const player = await loadCurrentWcaPlayer(m.person.wca_id, m.personal_records ? m : null);
                        if (!player) showWcaLookupMessage(`在 WCA 官方数据库中未找到 ID 为 [${m.person.wca_id}] 的选手！`);
                        resolve(player);
                    } catch (error) {
                        showWcaLookupMessage('暂时无法连接 WCA 成绩服务，请稍后重试。');
                        resolve(null);
                    } finally {
                        hidePkLookupLoading();
                    }
                } else {
                    resolve(m);
                }
            };
            list.appendChild(btn);
        });
        const cancel = () => { close(); resolve(null); };
        document.getElementById('pk-modal-cancel').onclick = cancel;
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape') cancel();
        }, { signal: events.signal });
        document.addEventListener('click', event => {
            if (modal.contains(event.target)) return;
            event.preventDefault();
            event.stopPropagation();
        }, { capture: true, signal: events.signal });
        modal.hidden = false;
        modal.querySelector('[role="dialog"]').focus({ preventScroll: true });
    });
}

function renderPK(pA, pB) {
    // 专属姓名处理工具：智能过滤，去繁就简
    function getPkDisplayName(rawName) {
        const match = rawName.match(/^(.*?)\s*[（\(](.*?)[）\)]$/);
        if (match) {
            return match[2]; // 如果有括号，只返回括号里的母语名（中文）
        }
        return rawName; // 如果没括号（如纯外国选手），保留原名
    }

    // 1. 渲染上方卡片
    let nameAHtml = `
        <div class="pk-player-card" onclick="showPerson('${pA.person.wca_id}')">
            <div class="pk-score-name" style="line-height: 1.4;">${getPkDisplayName(pA.person.name)}</div>
            <div class="pk-score-id">${pA.person.wca_id}</div>
            <div class="pk-score-value" id="pk-board-score-a">0</div>
        </div>
    `;
    let nameBHtml = `
        <div class="pk-player-card" onclick="showPerson('${pB.person.wca_id}')">
            <div class="pk-score-name" style="line-height: 1.4;">${getPkDisplayName(pB.person.name)}</div>
            <div class="pk-score-id">${pB.person.wca_id}</div>
            <div class="pk-score-value" id="pk-board-score-b">0</div>
        </div>
    `;

    const boardA = document.querySelector('#pk-result-card .pk-score-item:first-child');
    const boardB = document.querySelector('#pk-result-card .pk-score-item:last-child');
    boardA.innerHTML = nameAHtml;
    boardB.innerHTML = nameBHtml;

    // 2. 渲染下方表格头部（姓名另起一行写 WCA ID）
    document.getElementById('pk-table-name-a').innerHTML = `${getPkDisplayName(pA.person.name)}<br><span class="pk-table-id" style="font-weight:normal; color:var(--text-muted); margin-top:4px; display:inline-block;">${pA.person.wca_id}</span>`;
    document.getElementById('pk-table-name-b').innerHTML = `${getPkDisplayName(pB.person.name)}<br><span class="pk-table-id" style="font-weight:normal; color:var(--text-muted); margin-top:4px; display:inline-block;">${pB.person.wca_id}</span>`;

    const page = document.getElementById('pk-result-page');
    return renderTableAfterEntry(page, 'pk-tbody', () => renderPkScoreRows(pA, pB), { completeWhenHidden: true });
}

function renderPkScoreRows(pA, pB) {
    let scoreA = 0; let scoreB = 0;
    const tbody = document.getElementById('pk-tbody');
    tbody.innerHTML = '';
    const types = [{id: 'single', label: '单次'}, {id: 'average', label: '平均'}];

    eventDict.forEach(ev => {
        types.forEach(type => {
            let recA = pA.personal_records[ev.id] ? pA.personal_records[ev.id][type.id] : null;
            let recB = pB.personal_records[ev.id] ? pB.personal_records[ev.id][type.id] : null;
            if (recA || recB) {
                let valA = recA ? recA.best : Infinity;
                let valB = recB ? recB.best : Infinity;
                let timeA = valA !== Infinity ? formatWcaResult(valA, ev.id, type.id) : '-';
                let timeB = valB !== Infinity ? formatWcaResult(valB, ev.id, type.id) : '-';
                let classA = ''; let classB = '';

                if (valA < valB) { scoreA++; classA = 'pk-cell-win'; classB = 'pk-cell-lose'; }
                else if (valB < valA) { scoreB++; classB = 'pk-cell-win'; classA = 'pk-cell-lose'; }
                else if (valA === valB && valA !== Infinity) { classA = 'pk-cell-tie'; classB = 'pk-cell-tie'; }

                // 3. 生成表格行数据
                let tr = document.createElement('tr');
                tr.innerHTML = `
                    <td class="${classA}" style="font-size: 16px; font-weight: 600;">${timeA}</td>
                    <td>
                        <div style="font-weight:bold; color:var(--text-main); font-size:1.05em; display:flex; justify-content:center; align-items:center; gap:5px;">
                            <span class="cubing-icon event-${ev.id}" style="color:var(--text-main); font-size:16px; margin-top:-2px;"></span>
                            <span>${ev.name}</span>
                        </div>
                        <div style="font-size:0.85em; color:var(--text-muted); margin-top:2px;">${type.label}</div>
                    </td>
                    <td class="${classB}" style="font-size: 16px; font-weight: 600;">${timeB}</td>
                `;
                tbody.appendChild(tr);
            }
        });
    });

    // 4. 结算计分板总分
    const scoreElA = document.getElementById('pk-board-score-a');
    const scoreElB = document.getElementById('pk-board-score-b');
    scoreElA.innerText = scoreA; scoreElB.innerText = scoreB;
    scoreElA.className = 'pk-score-value'; scoreElB.className = 'pk-score-value';

    if (scoreA > scoreB) { scoreElA.classList.add('win'); scoreElB.classList.add('lose'); }
    else if (scoreB > scoreA) { scoreElA.classList.add('lose'); scoreElB.classList.add('win'); }
    else { scoreElA.classList.add('tie'); scoreElB.classList.add('tie'); }
}

function renderPersonPage(cuber, preserveScroll = false) {
    if(typeof renderUnifiedPersonPage==='function')return renderUnifiedPersonPage(cuber,preserveScroll);
    const previousScrollY = preserveScroll ? window.scrollY : 0;
    ++remoteHistoryRequest;
    document.getElementById('person-title-name').innerText = formatName(cuber.person.name);
    document.getElementById('person-title-wcaid').innerText = `（${cuber.person.wca_id}）`;

    const wcaLinkContainer = document.getElementById('person-wca-link');
    if (wcaLinkContainer) {
        wcaLinkContainer.innerHTML = `
            <a href="https://www.worldcubeassociation.org/persons/${cuber.person.wca_id}" target="_blank" class="btn btn-outline" style="padding: 6px 14px; font-size: 13px; border-radius: 20px; display: inline-flex; align-items: center; gap: 6px;">🔗 WCA 主页</a>
            <a href="https://cubing.com/results/person/${cuber.person.wca_id}" target="_blank" class="btn btn-outline btn-cubing" style="padding: 6px 14px; font-size: 13px; border-radius: 20px; display: inline-flex; align-items: center; gap: 6px; border-color: #f59e0b; color: #f59e0b; margin-left: 8px;">🔗 粗饼主页</a>
        `;
    }

    const metaContainer = document.getElementById('person-title-meta');
    metaContainer.innerHTML = '';

    let genderStr = cuber.person.gender === 'm' ? '👦 男' : (cuber.person.gender === 'f' ? '👧 女' : '🧑 其他');
    let countryChinese = getCountryName(cuber.person.country_iso2);
    let countryStr = `🌍 ${countryChinese}`;
    let compCount = cuber.competition_count || (cuber.competition_ids ? cuber.competition_ids.length : 0);
    let compStr = `🏅 参赛 ${compCount} 次`;

    metaContainer.innerHTML = `
        <span class="meta-tag">${genderStr}</span>
        <span class="meta-tag">${countryStr}</span>
        <span class="meta-tag">${compStr}</span>
    `;

    const tbody = document.getElementById('person-tbody');
    tbody.innerHTML = '';
    const records = cuber.personal_records || {};
    const personHistory = allHistoryData[cuber.person.wca_id] || remotePersonHistory.get(cuber.person.wca_id) || null;
    const bestCompetition = (eventId, type, record) => {
        const rounds = personHistory?.[eventId] || [];
        const best = Number(record?.best);
        const match = rounds.find(round => Number(round[type]) === best && best > 0);
        const name = record?.comp_name || match?.comp;
        return name ? { name, date: record?.comp_date || match?.date || '' } : null;
    };
    const iso2 = cuber.person.country_iso2;
    const crPrefix = getContinentRankPrefix(iso2);

    eventDict.forEach(ev => {
        if (records[ev.id]) {
            const single = records[ev.id].single;
            const average = records[ev.id].average;
            if (single || average) {
                let isFirstRow = true;
                if (single) {
                    let singleTime = formatWcaResult(single.best, ev.id, 'single');
                    const singleCompetition = bestCompetition(ev.id, 'single', single);
                    let eventHtml = isFirstRow ? `<div style="display:flex; justify-content:center; align-items:center; gap:5px;"><span class="cubing-icon event-${ev.id}" style="color:var(--text-main); font-size:16px; margin-top:-2px;"></span><span>${ev.name}</span></div>` : '';
                    let trSingle = document.createElement('tr');
                    trSingle.innerHTML = `
                        <td>${eventHtml}</td>
                        <td><span class="type-badge">单次</span></td>
                        <td class="highlight-score">${singleTime}</td>
                        <td>${formatRank(single.country_rank, 'NR')}</td>
                        <td>${formatRank(single.continent_rank, crPrefix)}</td>
                        <td>${formatRank(single.world_rank, 'WR')}</td>
                        <td class="result-competition">
                            <div style="font-size: 13px; font-weight: bold; color: var(--text-main); white-space: nowrap;">${singleCompetition ? getChineseCompetitionName(singleCompetition.name) : '-'}</div>
                            <div style="font-size: 12px; color: var(--text-muted); margin-top: 3px; white-space: nowrap;">${singleCompetition?.date || '-'}</div>
                        </td>
                    `;
                    tbody.appendChild(trSingle);
                    isFirstRow = false;
                }
                if (average) {
                    let avgTime = formatWcaResult(average.best, ev.id, 'average');
                    const averageCompetition = bestCompetition(ev.id, 'average', average);
                    let eventHtml = isFirstRow ? `<div style="display:flex; justify-content:center; align-items:center; gap:5px;"><span class="cubing-icon event-${ev.id}" style="color:var(--text-main); font-size:16px; margin-top:-2px;"></span><span>${ev.name}</span></div>` : '';
                    let trAvg = document.createElement('tr');
                    trAvg.innerHTML = `
                        <td>${eventHtml}</td>
                        <td><span class="type-badge">平均</span></td>
                        <td class="highlight-score">${avgTime}</td>
                        <td>${formatRank(average.country_rank, 'NR')}</td>
                        <td>${formatRank(average.continent_rank, crPrefix)}</td>
                        <td>${formatRank(average.world_rank, 'WR')}</td>
                        <td class="result-competition">
                            <div style="font-size: 13px; font-weight: bold; color: var(--text-main); white-space: nowrap;">${averageCompetition ? getChineseCompetitionName(averageCompetition.name) : '-'}</div>
                            <div style="font-size: 12px; color: var(--text-muted); margin-top: 3px; white-space: nowrap;">${averageCompetition?.date || '-'}</div>
                        </td>
                    `;
                    tbody.appendChild(trAvg);
                    isFirstRow = false;
                }
            }
        }
    });

    // ============================================
    // 计算并渲染高阶健康指数
    // ============================================
    const bigCubeCard = document.getElementById('big-cube-index-card');
    const bigCubeTbody = document.getElementById('big-cube-tbody');
    bigCubeTbody.innerHTML = '';

    const r4 = records['444'];
    const r5 = records['555'];
    const r6 = records['666'];
    const r7 = records['777'];

    // 只有当选手至少有一项相邻高阶的成绩时，才展示面板
    if ((r4 && r5) || (r5 && r6) || (r6 && r7)) {
        bigCubeCard.style.display = 'block';

        // 颜色判断逻辑
        const getHealthColor = (ratio, type) => {
            const val = parseFloat(ratio);
            if (type === '54' || type === '65') {
                if (val >= 2.10 || val < 1.60) return 'color: #e63946;'; // 红灯
                if (val >= 2.00 || val < 1.70) return 'color: #f59e0b;'; // 黄灯
                return 'color: #10b981;'; // 绿灯健康
            } else if (type === '76') {
                if (val >= 1.65 || val < 1.40) return 'color: #e63946;'; // 红灯
                if (val >= 1.60 || val < 1.45) return 'color: #f59e0b;'; // 黄灯
                return 'color: #10b981;'; // 绿灯健康
            }
            return '';
        };

        // 核心计算逻辑：带有阈值颜色渲染
        const calcRatio = (high, low, type) => {
            if (high && low) {
                const ratio = (high.best / low.best).toFixed(2);
                return `<span style="${getHealthColor(ratio, type)}">${ratio}</span>`;
            }
            return '-';
        };

        const trSingle = document.createElement('tr');
        trSingle.innerHTML = `
            <td><span class="type-badge">单次</span></td>
            <td style="font-weight: 600;">${calcRatio(r5?.single, r4?.single, '54')}</td>
            <td style="font-weight: 600;">${calcRatio(r6?.single, r5?.single, '65')}</td>
            <td style="font-weight: 600;">${calcRatio(r7?.single, r6?.single, '76')}</td>
        `;

        const trAvg = document.createElement('tr');
        trAvg.innerHTML = `
            <td><span class="type-badge">平均</span></td>
            <td style="font-weight: 600;">${calcRatio(r5?.average, r4?.average, '54')}</td>
            <td style="font-weight: 600;">${calcRatio(r6?.average, r5?.average, '65')}</td>
            <td style="font-weight: 600;">${calcRatio(r7?.average, r6?.average, '76')}</td>
        `;

        bigCubeTbody.appendChild(trSingle);
        bigCubeTbody.appendChild(trAvg);
    } else {
        bigCubeCard.style.display = 'none';
    }

    // 注入并渲染历史曲线图与表格
    currentPersonHistory = personHistory;
    const chartCard = document.getElementById('history-chart-card');
    const eventTabs = document.getElementById('history-event-tabs');

    if (currentPersonHistory && Object.keys(currentPersonHistory).length > 0) {
        chartCard.style.display = 'block';
        eventTabs.innerHTML = '';

        // 每次进入个人主页时，强制将项目重置为三阶 (333)
        currentChartEventId = '333';

        let isFirst = true;
        eventTabs.innerHTML = '';

        // 按照 eventDict 中的官方顺序对选手参加过的项目进行排序（被取消的项目会自动排在最后）
        let availableEvents = Object.keys(currentPersonHistory);
        availableEvents.sort((a, b) => {
            let idxA = eventDict.findIndex(e => e.id === a);
            let idxB = eventDict.findIndex(e => e.id === b);
            return (idxA !== -1 ? idxA : 999) - (idxB !== -1 ? idxB : 999);
        });

        // let isFirst = true;
        availableEvents.forEach(evId => {
            let isSelected = (currentChartEventId === evId) || (isFirst && !currentPersonHistory[currentChartEventId]);
            if (isSelected) {
                currentChartEventId = evId;
                isFirst = false;
            }

            let tab = document.createElement('div');
            tab.className = `history-event-tab ${isSelected ? 'active' : ''}`;
            tab.innerHTML = `<span class="cubing-icon event-${evId}"></span>`;

            tab.onclick = () => {
                currentChartEventId = evId;
                eventTabs.querySelectorAll('.history-event-tab').forEach(el => el.classList.remove('active'));
                tab.classList.add('active');
                updateChartAndTable();
            };
            eventTabs.appendChild(tab);
        });
        updateChartAndTable();
    } else {
        chartCard.style.display = 'none';
    }

    if (!preserveScroll) navigateTo('person-page', true);
    if (preserveScroll) requestAnimationFrame(() => window.scrollTo(0, previousScrollY));

    // 名单内选手等待共享历史文件；名单外选手才单独请求其 WCA 历史。
    if (rosterIds.includes(cuber.person.wca_id) && !isHistoryDataReady) {
        chartCard.style.display = 'block';
        showLoadingStatus(eventTabs, '正在读取历史成绩…');
        ensureHistoryData().then(() => {
            if (document.getElementById('person-page').classList.contains('active')) renderPersonPage(cuber, true);
        }).catch(error => {
            console.warn('历史成绩读取失败', error);
            eventTabs.textContent = '历史成绩暂时无法读取，请稍后重试';
        });
    } else if (!allHistoryData[cuber.person.wca_id] && !remotePersonHistory.has(cuber.person.wca_id)) {
        const request = ++remoteHistoryRequest;
        chartCard.style.display = 'block';
        showLoadingStatus(eventTabs, '正在读取历史成绩…');
        document.getElementById('history-detail-tbody').innerHTML = '';
        if (progressChartInstance) { progressChartInstance.destroy(); progressChartInstance = null; }
        fetchRemotePersonHistory(cuber.person.wca_id).then(history => {
            remotePersonHistory.set(cuber.person.wca_id, history);
            if (request === remoteHistoryRequest && document.getElementById('person-page').classList.contains('active')) {
                renderPersonPage(cuber, true);
            }
        }).catch(error => {
            console.warn('个人历史成绩读取失败', error);
            if (request === remoteHistoryRequest) eventTabs.textContent = '历史成绩暂时无法读取，请稍后重试';
        });
    }
}

async function updateChartAndTable() {
    if (!currentPersonHistory) return;
    const type = currentChartType;
    const eventId = currentChartEventId;
    let results = currentPersonHistory[eventId];
    if (!results) return;

    // 记录当前的滚动条位置，防止表格刷新时页面上下跳动
    const currentScrollY = window.scrollY;

    let rollingPrSingle = Infinity;
    let rollingPrAverage = Infinity;

    results.forEach(r => {
        r.isPrSingle = false;
        r.isPrAverage = false;
        // 这里的 r.single > 0 和 r.average > 0 严格保障了 DNF/DNS 绝不可能被标为 PR
        if (r.single && r.single > 0 && r.single < rollingPrSingle) {
            rollingPrSingle = r.single;
            r.isPrSingle = true;
        }
        if (r.average && r.average > 0 && r.average < rollingPrAverage) {
            rollingPrAverage = r.average;
            r.isPrAverage = true;
        }
    });

    let plotData = [];
    results.forEach((r) => {
        let val = r[type];
        if (val && val > 0) {
            let isPr = (type === 'average') ? r.isPrAverage : r.isPrSingle;
            plotData.push({ x: r.date, compName: getChineseCompetitionName(r.comp), y: val, displayTime: formatWcaResult(val, eventId, type), isPr: isPr });
        }
    });

    if (plotData.length > 0 && !window.Chart) {
        try { await ensureChartJs(); }
        catch (error) { console.warn('图表组件加载失败', error); }
    }
    if (plotData.length > 0 && window.Chart) {
        let chartValues = plotData.map(p => eventId === '333fm' && type === 'single' ? p.y : p.y / 100);
        let labels = plotData.map(p => p.x);

        let pointColors = plotData.map(p => p.isPr ? '#f59e0b' : '#9ca3af');
        let pointBorderColors = plotData.map(p => p.isPr ? '#ffffff' : '#ffffff');
        let pointRadii = plotData.map(p => p.isPr ? 5 : 3);
        let pointBorderWidths = plotData.map(p => p.isPr ? 2 : 1);

        const ctx = document.getElementById('progressChart').getContext('2d');

        if (progressChartInstance) {
            progressChartInstance.data.labels = labels;
            progressChartInstance.data.datasets[0].data = chartValues;
            progressChartInstance.data.datasets[0].pointBackgroundColor = pointColors;
            progressChartInstance.data.datasets[0].pointBorderColor = pointBorderColors;
            progressChartInstance.data.datasets[0].pointRadius = pointRadii;
            progressChartInstance.data.datasets[0].pointBorderWidth = pointBorderWidths;

            if (progressChartInstance.options.animations && progressChartInstance.options.animations.y) {
                delete progressChartInstance.options.animations.y;
            }

            progressChartInstance._plotData = plotData;
            progressChartInstance.update();
        } else {
            progressChartInstance = new Chart(ctx, {
                type: 'line',
                data: {
                    labels: labels,
                    datasets: [{
                        label: '成绩',
                        data: chartValues,
                        borderColor: '#d1d5db',
                        backgroundColor: 'rgba(209, 213, 219, 0.2)',
                        borderWidth: 2,
                        pointBackgroundColor: pointColors,
                        pointBorderColor: pointBorderColors,
                        pointBorderWidth: pointBorderWidths,
                        pointRadius: pointRadii,
                        pointHoverRadius: 7,
                        fill: true,
                        tension: 0.3
                    }]
                },
                options: {
                    responsive: true, maintainAspectRatio: false,
                    animations: {
                        y: { duration: 1000, easing: 'easeOutQuart', from: (ctx) => ctx.chart.scales.y ? ctx.chart.scales.y.bottom : 300 }
                    },
                    interaction: { mode: 'index', intersect: false, axis: 'x' },
                    plugins: {
                        legend: { display: false },
                        tooltip: {
                            displayColors: false,
                            backgroundColor: 'rgba(51, 65, 85, 0.95)',
                            padding: 12,
                            titleFont: { size: 0 },
                            bodyFont: { size: 14, lineHeight: 1.5 },
                            callbacks: {
                                title: () => null,
                                label: function(tooltipItem) {
                                    let currentPlotData = tooltipItem.chart._plotData;
                                    let dataIndex = tooltipItem.dataIndex;
                                    if (!currentPlotData || !currentPlotData[dataIndex]) return '';

                                    let compName = currentPlotData[dataIndex].compName;
                                    let prefix = currentPlotData[dataIndex].isPr ? 'PR: ' : '成绩: ';
                                    let scoreStr = prefix + currentPlotData[dataIndex].displayTime;
                                    return [compName, scoreStr];
                                }
                            }
                        }
                    },
                    scales: {
                        y: {
                            title: { display: true, text: '成绩', font: { size: 13 } },
                            afterFit: function(scaleInstance) { scaleInstance.width = 65; },
                            ticks: {
                                callback: function(value) {
                                    if (eventId === '333fm' || eventId === '333mbf') return value;
                                    let cleanVal = Number(value.toFixed(2));
                                    if (cleanVal >= 60) {
                                        let m = Math.floor(cleanVal / 60);
                                        let s = Math.floor(cleanVal % 60).toString().padStart(2, '0');
                                        return `${m}:${s}`;
                                    }
                                    return cleanVal.toString();
                                }
                            }
                        },
                        x: { ticks: { maxRotation: 45, minRotation: 45, font: { size: 10 }, autoSkip: true, maxTicksLimit: 12 } }
                    }
                }
            });
            progressChartInstance._plotData = plotData;
        }
    } else {
        if (progressChartInstance) { progressChartInstance.destroy(); progressChartInstance = null; }
    }

    const tbody = document.getElementById('history-detail-tbody');
    tbody.innerHTML = '';
    const reversedResults = [...results].reverse();

    const prStyle = 'color: #f59e0b; font-weight: bold;';
    const roundMap = { '1': '初赛', '2': '复赛', '3': '半决赛', 'f': '决赛', 'c': '联合初/复赛', 'd': '第一轮', 'e': '第二轮', 'b': 'B组决赛', 'h': '资格赛' };

    let lastComp = '';
    reversedResults.forEach(r => {
        let displayComp = '';
        if (r.comp !== lastComp) {
            displayComp = `<div style="font-size: 14px; font-weight: bold; color: var(--text-main); line-height: 1.4;">${getChineseCompetitionName(r.comp)}</div>
                           <div style="font-size: 13px; color: var(--text-muted); margin-top: 4px;">${r.date}</div>`;
            lastComp = r.comp;
        }

        let displayRound = roundMap[r.round] || r.round;
        let displayPos = r.pos ? r.pos : '-';

        // 将没有成绩的记录直接替换为 DNF (或 DNS)
        let singleHtml = 'DNF';
        if (r.single && r.single > 0) singleHtml = formatWcaResult(r.single, eventId, 'single');
        else if (r.single === -2) singleHtml = 'DNS';

        if (r.isPrSingle) singleHtml = `<span style="${prStyle}">${singleHtml}</span>`;

        let avgHtml = 'DNF';
        if (r.average && r.average > 0) avgHtml = formatWcaResult(r.average, eventId, 'average');
        else if (r.average === -2) avgHtml = 'DNS';

        if (r.isPrAverage) avgHtml = `<span style="${prStyle}">${avgHtml}</span>`;

        let rawVals = [r.v1 || 0, r.v2 || 0, r.v3 || 0, r.v4 || 0, r.v5 || 0];
        let validVals = [];
        let dnfCount = 0;
        rawVals.forEach(v => {
            if (v === -1 || v === -2) dnfCount++;
            else if (v > 0) validVals.push(v);
        });

        let best = validVals.length > 0 ? Math.min(...validVals) : -1;
        let worst = validVals.length > 0 ? Math.max(...validVals) : -1;

        let bestWrapped = false;
        let worstWrapped = false;
        let isAo5 = (rawVals.filter(v => v !== 0 && v !== null).length === 5);

        let detailsHtmlArr = rawVals.map(v => {
            if (v === 0 || v === null || isNaN(v)) return '';
            let str = (v === -1) ? 'DNF' : (v === -2) ? 'DNS' : formatWcaResult(v, eventId, 'single');

            // 纯粹地添加括号，不再注入控制灰色的 HTML 标签
            if (isAo5) {
                if ((v === -1 || v === -2) && !worstWrapped) {
                    str = `(${str})`; worstWrapped = true;
                } else if (v === worst && !worstWrapped && dnfCount === 0) {
                    str = `(${str})`; worstWrapped = true;
                } else if (v === best && !bestWrapped) {
                    str = `(${str})`; bestWrapped = true;
                }
            }
            return str;
        });

        let finalDetails = detailsHtmlArr.filter(s => s !== '').join(' &nbsp; ');
        if (!finalDetails) finalDetails = '-';

        let tr = document.createElement('tr');
        tr.innerHTML = `
            <td class="result-competition">${displayComp}</td>
            <td style="font-size: 14px; color: var(--text-main);">${displayRound}</td>
            <td style="font-size: 14px; color: var(--text-main);">${displayPos}</td>
            <td style="font-size: 15px; color: var(--text-main);">${singleHtml}</td>
            <td style="font-size: 15px; color: var(--text-main);">${avgHtml}</td>
            <td style="font-family: SFMono-Regular, Consolas, monospace; font-size: 15px; color: var(--text-main);">${finalDetails}</td>
        `;
        tbody.appendChild(tr);
    });

    window.scrollTo(0, currentScrollY);
}

function getContinentRankPrefix(iso2) {
    if (!iso2) return 'CR';
    const asianCountries = ['CN', 'JP', 'KR', 'TW', 'HK', 'MO', 'IN', 'ID', 'PH', 'MY', 'SG', 'VN', 'TH', 'KZ', 'UZ'];
    const europeanCountries = ['GB', 'FR', 'DE', 'IT', 'ES', 'PL', 'NL', 'SE', 'NO', 'FI', 'DK', 'RU', 'UA', 'CH'];
    const northAmericanCountries = ['US', 'CA', 'MX'];
    const southAmericanCountries = ['BR', 'AR', 'CL', 'CO', 'PE'];
    const oceaniaCountries = ['AU', 'NZ'];
    const africanCountries = ['ZA', 'EG', 'MA', 'NG'];
    if (asianCountries.includes(iso2)) return 'AsR';
    if (europeanCountries.includes(iso2)) return 'ER';
    if (northAmericanCountries.includes(iso2)) return 'NAR';
    if (southAmericanCountries.includes(iso2)) return 'SAR';
    if (oceaniaCountries.includes(iso2)) return 'OcR';
    if (africanCountries.includes(iso2)) return 'AfR';
    return 'CR';
}

function formatRank(rankValue, prefix) {
    if (!rankValue) return '-';
    if (rankValue == 1 || rankValue === '1') {
        if (prefix === 'NR') return `<span class="badge-nr">NR</span>`;
        if (prefix === 'WR') return `<span class="badge-wr">WR</span>`;
        return `<span class="badge-cr">${prefix}</span>`;
    }
    const displayStr = `${prefix} ${rankValue}`;
    if (rankValue <= 100) return `<span class="rank-top100">${displayStr}</span>`;
    return displayStr;
}

function formatWcaResult(rawScore, eventId, type) {
    if (eventId === '333fm') {
        if (type === 'single') return rawScore + ' 步';
        if (type === 'average') return (rawScore / 100).toFixed(2) + ' 步';
    }
    if (eventId === '333mbf') {
        const missed = rawScore % 100;
        const timeSeconds = Math.floor((rawScore % 10000000) / 100);
        const difference = 99 - Math.floor(rawScore / 10000000);
        const solved = difference + missed;
        const attempted = solved + missed;
        const hours = Math.floor(timeSeconds / 3600);
        const mins = Math.floor((timeSeconds % 3600) / 60);
        const secs = timeSeconds % 60;
        const padMins = mins.toString().padStart(2, '0');
        const padSecs = secs.toString().padStart(2, '0');
        let timeStr = hours > 0 ? `${hours}:${padMins}:${padSecs}` : `${mins}:${padSecs}`;
        return `${solved}/${attempted} （${timeStr}）`;
    }
    const totalSeconds = Math.floor(rawScore / 100);
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    const cents = rawScore % 100;
    const padSecs = secs.toString().padStart(2, '0');
    const padCents = cents.toString().padStart(2, '0');

    if (mins > 0) return `${mins}:${padSecs}.${padCents}`;
    return `${totalSeconds}.${padCents}`;
}

function updateRanking(animateRows = true) {
    if (enteringTables.has('ranking-page')) return;
    const tbody = document.getElementById('table-body');
    if (!isDataReady) {
        if (playerDataLoadFailed) showTableStatus(tbody, '成绩暂时无法读取，请稍后刷新', false);
        return;
    }

    const currentEvent = document.getElementById('event-select').value;
    const currentType = currentRankingType;
    const currentGender = currentRankingGender;
    tbody.classList.toggle('ranking-transition-in', animateRows);
    tbody.innerHTML = '';

    let validResults = [];

    allCubersData.forEach(cuber => {
        if (!cuber || !cuber.personal_records || !cuber.person) return;
        if (currentGender !== 'all' && cuber.person.gender !== currentGender) return;

        const records = cuber.personal_records;

        if (records[currentEvent] && records[currentEvent][currentType]) {
            validResults.push({
                name: cuber.person.name,
                wcaId: cuber.person.wca_id,
                iso2: cuber.person.country_iso2,
                bestRaw: records[currentEvent][currentType].best,
                nr: records[currentEvent][currentType].country_rank,
                cr: records[currentEvent][currentType].continent_rank,
                wr: records[currentEvent][currentType].world_rank,
                compName: getChineseCompetitionName(records[currentEvent][currentType].comp_name),
                compDate: records[currentEvent][currentType].comp_date || '-'
            });
        }
    });

    if (validResults.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8">暂无符合条件的成绩数据</td></tr>';

        return;
    }

    validResults.sort((a, b) => a.bestRaw - b.bestRaw);

    validResults.forEach((result, index) => {
        let displayTime = formatWcaResult(
            result.bestRaw,
            currentEvent,
            currentType
        );

        let rankDisplay = index + 1;

        if (rankDisplay === 1) rankDisplay = '🥇 1';
        if (rankDisplay === 2) rankDisplay = '🥈 2';
        if (rankDisplay === 3) rankDisplay = '🥉 3';

        let crPrefix = getContinentRankPrefix(result.iso2);
        const formattedName = formatName(result.name);

        const tr = document.createElement('tr');

        // 给每一行设置一个非常小的错峰延迟
        tr.style.setProperty(
            '--row-delay',
            `${Math.min(index * 0.012, 0.15)}s`
        );

        tr.innerHTML = `
            <td>${rankDisplay}</td>

            <td class="clickable-name-cell">
                <span class="clickable-name"
                      onclick="showPerson('${result.wcaId}')">
                    ${formattedName}
                </span>
            </td>

            <td class="highlight-score">${displayTime}</td>

            <td>${formatRank(result.nr, 'NR')}</td>

            <td>${formatRank(result.cr, crPrefix)}</td>

            <td>${formatRank(result.wr, 'WR')}</td>

            <td class="result-competition">
                <div style="font-size: 13px; font-weight: bold; color: var(--text-main); white-space: nowrap;">
                    ${result.compName}
                </div>
                <div style="font-size: 12px; color: var(--text-muted); margin-top: 3px; white-space: nowrap;">
                    ${result.compDate}
                </div>
            </td>

            <td style="width: 80px;"></td>
        `;

        tr.lastElementChild.append(createInlinePkButton(result.wcaId, formattedName));
        tbody.appendChild(tr);
    });

}

// =========================================
// 宁波纪录核心逻辑 (当前汇总 + 历史更迭史)
// =========================================

// 初始化顶部项目图标
// 初始化顶部项目图标
function initRecordsTabs() {
    const container = document.getElementById('records-event-tabs');
    if (!container) return;
    container.innerHTML = '';

    // 核心修改：剔除了 mbf (旧版多盲)
    const excludedEvents = ['magic', 'mmagic', '333ft', 'mbf'];

    eventDict.forEach(ev => {
        if (!excludedEvents.includes(ev.id)) {
            let tab = document.createElement('div');
            tab.className = `records-event-tab disabled`;
            tab.dataset.ev = ev.id;
            tab.innerHTML = `<span class="cubing-icon event-${ev.id}"></span>`;
            tab.onclick = () => {
                if (recordsMode === 'current') return;
                recordsHistoryEvent = ev.id;
                updateRecordsTabsUI();
                generateRecords();
            };
            container.appendChild(tab);
        }
    });
    updateRecordsTabsUI();
}

// 更新图标界面的高亮与置灰状态
function updateRecordsTabsUI() {
    const tabs = document.querySelectorAll('.records-event-tab');
    tabs.forEach(tab => {
        if (recordsMode === 'current') {
            tab.classList.add('disabled');
            tab.classList.remove('active');
        } else {
            tab.classList.remove('disabled');
            if (tab.dataset.ev === recordsHistoryEvent) {
                tab.classList.add('active');
            } else {
                tab.classList.remove('active');
            }
        }
    });
}

// 控制主开关 (当前/历史) 与横向推拉动画
function toggleRecordPicker(trigger, kind) {
    if (kind === 'mode') {
        toggleInlineOptions(trigger, [['current', '当前纪录'], ['history', '历史纪录']], recordsMode, setRecordMode);
    } else {
        toggleInlineOptions(trigger, rankingTypeOptions, recordsHistoryType, setRecordHistoryType);
    }
}

function setRecordMode(mode) {
    if (recordsMode === mode) return; // 防止重复点击重复刷新
    recordsMode = mode;
    document.querySelector('#record-mode-picker > span').textContent = mode === 'history' ? '历史纪录' : '当前纪录';

    const typeCtrl = document.getElementById('records-history-type-ctrl');
    const tableEl = document.getElementById('records-table');

    if (mode === 'history') {
        recordsHistoryEvent = '333'; // 强制跳回三阶
        typeCtrl.hidden = false;
        tableEl.classList.add('table-historical');
    } else {
        setInlinePickerOpen(document.getElementById('record-type-picker'), false);
        typeCtrl.hidden = true;
        tableEl.classList.remove('table-historical');
    }

    document.querySelectorAll('.record-rank-col').forEach(th => {
        th.style.display = (mode === 'current') ? 'table-cell' : 'none';
    });

    updateRecordsTabsUI();
    generateRecords();
}

// 控制副开关 (单次/平均)
function setRecordHistoryType(type) {
    if (recordsHistoryType === type) return;
    recordsHistoryType = type;
    document.querySelector('#record-type-picker > span').textContent = type === 'average' ? '平均' : '单次';
    generateRecords();
}

const ningboOverallAverage = {
    rankSum: 5402,
    nationalRank: 66,
    continentalRank: 300,
    worldRank: 1515,
    competition: '2026WCA丽水魔方公开赛',
    date: '2026-12-06'
};

function generateRecords(animateRows = true) {
    if (enteringTables.has('records-page')) return;
    const tbody = document.getElementById('records-tbody');
    if (!isDataReady) {
        if (playerDataLoadFailed) showTableStatus(tbody, '纪录暂时无法读取，请稍后刷新', false);
        return;
    }
    if (recordsMode !== 'current' && !isHistoryDataReady) {
        const loadingRow = showTableStatus(tbody);
        ensureHistoryData().then(() => {
            if (document.getElementById('records-page').classList.contains('active') && tbody.firstElementChild === loadingRow) {
                generateRecords(animateRows);
            }
        }).catch(error => {
            console.warn('历史纪录加载失败', error);
            if (tbody.firstElementChild === loadingRow) {
                showTableStatus(tbody, '历史纪录暂时无法读取，请稍后重试', false);
            }
        });
        return;
    }

    tbody.classList.toggle('ranking-transition-in', animateRows);
    tbody.innerHTML = '';

    if (recordsMode === 'current') {
        generateCurrentRecords(tbody);
    } else {
        generateHistoricalRecords(tbody);
    }

}

// 渲染传统页面 (谁持有了当前最佳)
function generateCurrentRecords(tbody) {
    const types = [{id: 'single', label: '单次'}, {id: 'average', label: '平均'}];
    const excludedEvents = ['magic', 'mmagic', '333ft', 'mbf'];

    // 1. 遍历生成 WCA 官方正常项目
    eventDict.forEach(ev => {
        if (excludedEvents.includes(ev.id)) return;

        types.forEach(type => {
            let bestRecord = null;
            allCubersData.forEach(cuber => {
                if (!cuber || !cuber.personal_records) return;
                const records = cuber.personal_records;
                if (records[ev.id] && records[ev.id][type.id]) {
                    const score = records[ev.id][type.id].best;
                    if (!bestRecord || score < bestRecord.rawScore) {
                        bestRecord = {
                            name: cuber.person.name, wcaId: cuber.person.wca_id, iso2: cuber.person.country_iso2,
                            rawScore: score, nr: records[ev.id][type.id].country_rank,
                            cr: records[ev.id][type.id].continent_rank, wr: records[ev.id][type.id].world_rank,
                            compName: getChineseCompetitionName(records[ev.id][type.id].comp_name),
                            compDate: records[ev.id][type.id].comp_date || '-'
                        };
                    }
                }
            });

            if (bestRecord) {
                let displayTime = formatWcaResult(bestRecord.rawScore, ev.id, type.id);
                let crPrefix = getContinentRankPrefix(bestRecord.iso2);
                let displayEventName = (type.id === 'single') ? `<div style="display:flex; justify-content:center; align-items:center; gap:5px;"><span class="cubing-icon event-${ev.id}" style="color:var(--text-main); font-size:16px; margin-top:-2px;"></span><span>${ev.name}</span></div>` : '';
                const formattedName = formatName(bestRecord.name);

                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td>${displayEventName}</td>
                    <td><span class="type-badge">${type.label}</span></td>
                    <td class="clickable-name-cell">
                        <span class="clickable-name" onclick="showPerson('${bestRecord.wcaId}')">${formattedName}</span>
                    </td>
                    <td class="highlight-score">${displayTime}</td>
                    <td>${formatRank(bestRecord.nr, 'NR')}</td>
                    <td>${formatRank(bestRecord.cr, crPrefix)}</td>
                    <td>${formatRank(bestRecord.wr, 'WR')}</td>
                    <td class="result-competition">
                        <div style="font-size: 13px; font-weight: bold; color: var(--text-main); white-space: nowrap;">${bestRecord.compName}</div>
                        <div style="font-size: 12px; color: var(--text-muted); margin-top: 3px; white-space: nowrap;">${bestRecord.compDate}</div>
                    </td>
                `;
                tbody.appendChild(tr);
            }
        });
    });

    // 2. 👇 核心追加：全项目综合排名专属彩蛋 (补充了比赛名称与时间，去除了“全项”二字) 👇
    const customTrSingle = document.createElement('tr');
    customTrSingle.innerHTML = `
        <td>
            <div style="display:flex; justify-content:center; align-items:center; gap:5px;">
                <span>全项目综合排名</span>
            </div>
        </td>
        <td><span class="type-badge">单次</span></td>
        <td class="clickable-name-cell">
            <span class="clickable-name" onclick="showPerson('2018SUNK01')">孙凯霖（Kailin Sun）</span>
        </td>
        <td class="highlight-score">5278</td>
        <td><span class="rank-top100">NR 67</span></td>
        <td>AsR 267</td>
        <td>WR 1531</td>
        <td class="result-competition">
            <div style="font-size: 13px; font-weight: bold; color: var(--text-main); white-space: nowrap;">${getChineseCompetitionName('Vietnam Championship 2023')}</div>
            <div style="font-size: 12px; color: var(--text-muted); margin-top: 3px; white-space: nowrap;">2023-07-16</div>
        </td>
    `;
    tbody.appendChild(customTrSingle);

    const customTrAvg = document.createElement('tr');
    customTrAvg.innerHTML = `
        <td></td>
        <td><span class="type-badge">平均</span></td>
        <td class="clickable-name-cell">
            <span class="clickable-name" onclick="showPerson('2024GUOC01')">郭畅（Chang Guo）</span>
        </td>
        <td class="highlight-score">${ningboOverallAverage.rankSum}</td>
        <td><span class="rank-top100">NR ${ningboOverallAverage.nationalRank}</span></td>
        <td>AsR ${ningboOverallAverage.continentalRank}</td>
        <td>WR ${ningboOverallAverage.worldRank}</td>
        <td class="result-competition">
            <div style="font-size: 13px; font-weight: bold; color: var(--text-main); white-space: nowrap;">${ningboOverallAverage.competition}</div>
            <div style="font-size: 12px; color: var(--text-muted); margin-top: 3px; white-space: nowrap;">${ningboOverallAverage.date}</div>
        </td>
    `;
    tbody.appendChild(customTrAvg);
}

// 渲染时间轴破纪录历史
function generateHistoricalRecords(tbody) {
    let allAttempts = [];
    const evId = recordsHistoryEvent;
    const type = recordsHistoryType;

    for (let wcaId in allHistoryData) {
        let userHistory = allHistoryData[wcaId][evId];
        if (!userHistory) continue;

        let cuber = allCubersData.find(c => c && c.person && c.person.wca_id === wcaId);
        if (!cuber) continue;

        let name = cuber.person.name;
        let iso2 = cuber.person.country_iso2;

        userHistory.forEach(attempt => {
            let score = attempt[type];
            if (score && score > 0) {
                allAttempts.push({
                    wcaId: wcaId, name: name, iso2: iso2, score: score,
                    date: attempt.date, comp: attempt.comp
                });
            }
        });
    }

    allAttempts.sort((a, b) => {
        let dA = new Date(a.date).getTime();
        let dB = new Date(b.date).getTime();
        if (dA !== dB) return dA - dB;
        return a.score - b.score;
    });

    let progression = [];
    let currentBest = Infinity;

    allAttempts.forEach(attempt => {
        if (attempt.score < currentBest) {
            currentBest = attempt.score;
            progression.push(attempt);
        }
    });

    if (progression.length === 0) {
        // 核心修复：空数据时动态使用 colspan="5"，彻底解决列名缩成一团的 Bug
        tbody.innerHTML = '<tr><td colspan="5" style="padding: 50px 0; color: var(--text-muted); font-size: 15px;">该项目暂无历史纪录数据</td></tr>';
        return;
    }

    // 已经倒序排列：最新的纪录在顶部，越古老的在底部
    progression.reverse();

    let evObj = eventDict.find(e => e.id === evId);
    let evName = evObj ? evObj.name : evId;
    let typeLabel = type === 'single' ? '单次' : '平均';

    progression.forEach((record, index) => {
        let displayTime = formatWcaResult(record.score, evId, type);
        let formattedName = formatName(record.name);

        let isCurrentRecord = index === 0;

        const tr = document.createElement('tr');
        tr.classList.toggle('record-current-row', isCurrentRecord);

        tr.style.setProperty('--row-delay', `${Math.min(index * 0.02, 0.2)}s`);

        let displayEventName = (index === 0) ? `<div style="display:flex; justify-content:center; align-items:center; gap:5px;"><span class="cubing-icon event-${evId}" style="color:var(--text-main); font-size:16px; margin-top:-2px;"></span><span>${evName}</span></div>` : '';

        tr.innerHTML = `
            <td>${displayEventName}</td>
            <td><span class="type-badge">${typeLabel}</span></td>
            <td class="clickable-name-cell">
                <span class="clickable-name" onclick="showPerson('${record.wcaId}')">${formattedName}</span>
            </td>
            <td class="highlight-score">${displayTime}</td>
            <td class="result-competition">
                <div style="font-size: 13px; font-weight: bold; color: var(--text-main); white-space: nowrap;">${getChineseCompetitionName(record.comp)}</div>
                <div style="font-size: 12px; color: var(--text-muted); margin-top: 3px; white-space: nowrap;">${record.date}</div>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

// 👇 新增：历史纪录专属全局控制变量 👇
let recordsMode = 'current'; // 当前模式
let recordsHistoryType = 'single'; // 单次/平均
let recordsHistoryEvent = '333'; // 默认三阶

async function finishStartup() {
    const loader = document.getElementById('global-loading');
    if (!loader) return;
    // Use the running tiles' timeline so loading never restarts the mosaic.
    const tiles = loader.querySelectorAll('.startup-mosaic i');
    const animations = Array.from(tiles, tile => tile.getAnimations?.()[0]).filter(Boolean);
    try {
        if (animations.length) {
            await Promise.allSettled(animations.map(tile => tile.finished));
        }
    } finally {
        loader.style.display = 'none';
        document.documentElement.classList.remove('site-starting');
    }
}

async function initData() {
    // 核心修复：必须在决定路由前，优先读取本地排版设置
    loadTimerData();

    try {
        if(!document.querySelector('.page-container.active'))goHome();
        await ensureLocalPlayers();
        isDataReady = true;
        // Diagram resources load on entering the timer.

        // 👇 核心新增：初始化纪录页面的项目图标 👇
        initRecordsTabs();

        const activePage = document.querySelector('.page-container.active');
        if (!activePage) {
            // 核心修改：仅在首次打开网页时进入主页，并触发一次动画
            goHome();
        } else {
            if (activePage.id === 'ranking-page') updateRanking(false);
            if (activePage.id === 'records-page') generateRecords(false);
        }
    } catch (err) {
        console.warn('宁波选手数据加载失败', err);
        playerDataLoadFailed = true;
        const activePage = document.querySelector('.page-container.active');
        if (activePage?.id === 'ranking-page') updateRanking(false);
        if (activePage?.id === 'records-page') generateRecords(false);
        if (activePage?.id === 'comps-page') renderCompsPage();
    }
}

function setChartType(type) {
    if (!['single','average'].includes(type)) return;
    currentChartType = type;

    document.querySelectorAll('#btn-type-average, #btn-type-single')
        .forEach(btn => btn.classList.remove('active'));

    document.getElementById(`btn-type-${type}`).classList.add('active');
    document.getElementById('person-chart-switch').style.setProperty('--profile-index',type==='average'?1:0);
    for(const name of ['single','average'])document.getElementById('btn-type-'+name).setAttribute('aria-pressed',String(name===type));

    updateChartAndTable();
}

const rankingTypeOptions = [['single', '单次'], ['average', '平均']];
const rankingGenderOptions = [['all', '全部'], ['m', '男'], ['f', '女']];

function setRankingType(type) {
    currentRankingType = type;
    document.querySelector('.ranking-picker-type .ranking-picker-value').textContent =
        rankingTypeOptions.find(([value]) => value === type)[1];
    updateRanking();
}

function setRankingGender(gender) {
    currentRankingGender = gender;
    document.querySelector('.ranking-picker-gender .ranking-picker-value').textContent =
        rankingGenderOptions.find(([value]) => value === gender)[1];
    updateRanking();
}

function toggleRankingPicker(trigger, kind) {
    if (kind === 'type') return toggleInlineOptions(trigger, rankingTypeOptions, currentRankingType, setRankingType);
    if (kind === 'gender') return toggleInlineOptions(trigger, rankingGenderOptions, currentRankingGender, setRankingGender);
    const select = document.getElementById('event-select');
    const options = Array.from(select.options, option => [option.value, option.text, option.hasAttribute('data-retired')]);
    toggleInlineOptions(trigger, options, select.value, (value, label) => {
        select.value = value;
        trigger.querySelector('.ranking-picker-value').textContent = label;
        trigger.querySelector('.cubing-icon').className = 'cubing-icon event-' + value;
        trigger.classList.toggle('ranking-retired-event', select.selectedOptions[0].hasAttribute('data-retired'));
        updateRanking();
    }, true);
}

function getRankingColumnPositions() {
    const table = document.getElementById('ranking-table');
    if (!table) return null;

    const tableLeft = table.getBoundingClientRect().left;
    return Array.from(table.querySelectorAll('thead th')).map(th => {
        return th.getBoundingClientRect().left - tableLeft;
    });
}

function animateRankingColumns(oldPositions) {
    const table = document.getElementById('ranking-table');
    if (!table || !oldPositions) return;

    requestAnimationFrame(() => {
        const tableLeft = table.getBoundingClientRect().left;
        const newHeaders = Array.from(table.querySelectorAll('thead th'));

        const newPositions = newHeaders.map(th => {
            return th.getBoundingClientRect().left - tableLeft;
        });

        const shifts = newPositions.map((newX, index) => {
            if (oldPositions[index] === undefined) return 0;
            return oldPositions[index] - newX;
        });

        const cells = table.querySelectorAll('th, td');

        cells.forEach(cell => {
            const index = Array.from(cell.parentElement.children).indexOf(cell);
            const shift = shifts[index] || 0;

            cell.style.transition = 'none';
            cell.style.setProperty('--column-shift-x', `${shift}px`);
        });

        // 强制浏览器应用初始位置
        void table.offsetWidth;

        requestAnimationFrame(() => {
            cells.forEach(cell => {
                cell.style.transition =
                    'transform 0.32s cubic-bezier(0.25, 0.8, 0.25, 1)';
                cell.style.setProperty('--column-shift-x', '0px');
            });
        });

        setTimeout(() => {
            cells.forEach(cell => {
                cell.style.transition = '';
                cell.style.removeProperty('--column-shift-x');
            });
        }, 360);
    });
}

// =========================================
// NB Timer 核心逻辑 (完整重构引擎：支持惩罚、Mo/Ao及动态修改)
// =========================================
let timerState = 'IDLE';
let timerHoldTimeout = null;
let solveStartTime = 0;
let requestAnimFrameId = null;
let inspectionStartTime = 0;
let inspectionFrameId = null;
let inspectionPenalty = '';
let activeSolvePenalty = '';
let pendingInspectionKey = null;
let touchWasIdle = false;
let inspectionVoiceTimers = [];
let inspectionFromBluetooth = false;
let timerHoldReadyAt = null;

// Input can wait behind rendering or other tasks. Use its creation timestamp,
// on the same monotonic clock as performance.now(), rather than handler latency.
function nbTimerInputStamp(input, now = performance.now()) {
    let stamp = typeof input === 'number' ? input : input?.timeStamp;
    if (!Number.isFinite(stamp)) return now;
    if (stamp > 1e12) stamp -= performance.timeOrigin; // Older WebKit epoch timestamps.
    return stamp >= 0 && stamp <= now ? stamp : now;
}

function getNbStartDelayMs() {
    const value = uiSettings.nbStartDelayMs;
    return Number.isInteger(value) && value >= 0 && value <= 1000 && value % 50 === 0 ? value : 350;
}

function beginNbTimerHold(event, inspection = false) {
    timerHoldReadyAt = nbTimerInputStamp(event) + getNbStartDelayMs();
    timerState = inspection ? 'WAITING_INSPECTION' : 'WAITING';
    const display = document.getElementById('timer-display');
    if (inspection) setInspectionColor('inspection-holding');
    else display.classList.add('waiting');
    clearTimeout(timerHoldTimeout);
    const markReady = () => {
        if (timerState !== (inspection ? 'WAITING_INSPECTION' : 'WAITING')) return;
        timerState = inspection ? 'READY_INSPECTION' : 'READY';
        if (inspection) setInspectionColor('inspection-ready');
        else { display.classList.remove('waiting'); display.classList.add('ready'); }
    };
    const remaining = timerHoldReadyAt - performance.now();
    if (remaining <= 0) markReady();
    else timerHoldTimeout = setTimeout(markReady, remaining);
}

function resolveNbTimerHold(event) {
    if (timerHoldReadyAt === null) return;
    const inspection = ['WAITING_INSPECTION', 'READY_INSPECTION'].includes(timerState);
    if (!inspection && !['WAITING', 'READY'].includes(timerState)) return;
    const ready = nbTimerInputStamp(event) >= timerHoldReadyAt;
    clearTimeout(timerHoldTimeout);
    timerState = inspection ? (ready ? 'READY_INSPECTION' : 'WAITING_INSPECTION') : (ready ? 'READY' : 'WAITING');
    timerHoldReadyAt = null;
}

function setInspectionColor(state) {
    const display = document.getElementById('timer-display');
    display.classList.remove('inspection-arming', 'inspecting', 'inspection-holding', 'inspection-ready');
    if (state) display.classList.add(state);
}

function formatNbTimerOutput(ms) {
    if (!Number.isFinite(ms)) return 'DNF';
    const digits = uiSettings.nbPrecision === 3 ? 3 : 2;
    const unit = digits === 3 ? 1 : 10;
    const fraction = Math.floor(Math.max(0, ms) / unit) % (digits === 3 ? 1000 : 100);
    const seconds = Math.floor(Math.max(0, ms) / 1000);
    const sec = seconds >= 60 ? String(seconds % 60).padStart(2, '0') : String(seconds);
    return `${seconds >= 60 ? Math.floor(seconds / 60) + ':' : ''}${sec}.${String(fraction).padStart(digits, '0')}`;
}

function formatNbRunningTime(ms) {
    if (uiSettings.nbDisplayMode === 'onlyInspection' || uiSettings.nbDisplayMode === 'hidden') return '还原中';
    if (uiSettings.nbDisplayMode === 'noDecimals') {
        const seconds = Math.floor(ms / 1000);
        return seconds >= 60 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : String(seconds);
    }
    return formatNbTimerOutput(ms);
}

function renderInspection() {
    if (!['OBSERVING', 'WAITING_INSPECTION', 'READY_INSPECTION'].includes(timerState)) return;
    const seconds = Math.floor((performance.now() - inspectionStartTime) / 1000);
    const display = document.getElementById('timer-display');
    display.classList.toggle('nb-status-text', uiSettings.nbDisplayMode === 'hidden');
    display.innerText = uiSettings.nbDisplayMode === 'hidden' ? '观察中' : seconds >= 17 ? 'DNF' : seconds >= 15 ? '+2' : String(seconds);
    inspectionFrameId = requestAnimationFrame(renderInspection);
}

const inspectionCuePlayers=new Map(),inspectionCueSources=new Set();
function prepareInspectionCue(){
 if(!uiSettings.inspectionVoice)return;
 for(const seconds of [8,12]){
 let player=inspectionCuePlayers.get(seconds);
 if(!player){player=new Audio('audio/inspection-'+seconds+'.wav?v=1.52.10');player.preload='auto';player.preservesPitch=true;player.webkitPreservesPitch=true;player.addEventListener('ended',()=>inspectionCueSources.delete(player));inspectionCuePlayers.set(seconds,player);player.load();}
 }
}
function unlockInspectionCue(event){
 if(event?.target?.closest?.('#avg-details-popup'))return;
 prepareInspectionCue();if(!event.isTrusted||!uiSettings.inspectionVoice)return;
 for(const player of inspectionCuePlayers.values())if(!player.dataset.unlocked&&!inspectionCueSources.has(player)){
 player.dataset.unlocked='pending';player.muted=true;
 const played=player.play();if(played)played.then(()=>{player.dataset.unlocked='yes';if(!inspectionCueSources.has(player)){player.pause();player.currentTime=0;}player.muted=false;}).catch(()=>{delete player.dataset.unlocked;player.muted=false;});
 }
}
function stopInspectionCue(){for(const player of inspectionCuePlayers.values()){player.pause();player.currentTime=0;}inspectionCueSources.clear();}
document.addEventListener('pointerdown',unlockInspectionCue,{capture:true,passive:true});
document.addEventListener('keydown',unlockInspectionCue,{capture:true});
let inspectionUtterance=null;
function inspectionSystemVoice(){return window.speechSynthesis?.getVoices().find(voice=>voice.lang.toLowerCase().startsWith('en'))||null;}
function prepareInspectionVoice(event){
 if(event?.target?.closest?.('#avg-details-popup'))return;
 if(!uiSettings.inspectionVoice||!window.speechSynthesis||!window.SpeechSynthesisUtterance)return;
 const synth=window.speechSynthesis;synth.getVoices();if(synth.paused)synth.resume();
 if(event?.isTrusted&&event.pointerType==='touch'&&!synth.speaking){const warmup=new SpeechSynthesisUtterance('');warmup.lang='en-US';warmup.voice=inspectionSystemVoice();synth.speak(warmup);}
}
document.addEventListener('pointerdown',prepareInspectionVoice,{capture:true,passive:true});
document.addEventListener('keydown',prepareInspectionVoice,{capture:true});
window.speechSynthesis?.addEventListener('voiceschanged',()=>window.speechSynthesis.getVoices());
async function speakInspection(message){
 const started=inspectionStartTime;
 if(!uiSettings.inspectionVoice||!['OBSERVING','WAITING_INSPECTION','READY_INSPECTION'].includes(timerState))return;
 prepareInspectionCue();const player=inspectionCuePlayers.get(message==='eight seconds'?8:12);
 if(player){try{player.currentTime=0;player.muted=false;player.playbackRate=getInspectionVoiceRate();player.preservesPitch=true;player.webkitPreservesPitch=true;inspectionCueSources.add(player);await player.play();return;}catch(e){inspectionCueSources.delete(player);}}
 if(!uiSettings.inspectionVoice||started!==inspectionStartTime||!['OBSERVING','WAITING_INSPECTION','READY_INSPECTION'].includes(timerState)||!window.speechSynthesis||!window.SpeechSynthesisUtterance)return;
 const synth=window.speechSynthesis;if(synth.paused)synth.resume();
 const utterance=new SpeechSynthesisUtterance(message);utterance.lang='en-US';utterance.rate=getInspectionVoiceRate();utterance.voice=inspectionSystemVoice();inspectionUtterance=utterance;
 utterance.onend=utterance.onerror=()=>{if(inspectionUtterance===utterance)inspectionUtterance=null;};synth.speak(utterance);
}
function scheduleInspectionVoice(){
 if(!uiSettings.inspectionVoice)return;
 prepareInspectionVoice();prepareInspectionCue();
    for (const [seconds, message] of [[8, 'eight seconds'], [12, 'twelve seconds']]) {
        const lead = !inspectionFromBluetooth && seconds === 12 ? 180 : 0;
        const delay = inspectionStartTime + seconds * 1000 - performance.now() - lead;
        if (delay < 0) continue;
        inspectionVoiceTimers.push(setTimeout(() => {
            if (['OBSERVING', 'WAITING_INSPECTION', 'READY_INSPECTION'].includes(timerState)) speakInspection(message);
        }, delay));
    }
}

function beginInspection(stamp = performance.now(), fromBluetooth = false) {
    if (!timerScrambleReady) return;
    timerState = 'OBSERVING';
    inspectionStartTime = nbTimerInputStamp(stamp);
    inspectionFromBluetooth = fromBluetooth;
    inspectionPenalty = '';
    setInspectionColor('inspecting');
    scheduleInspectionVoice();
    renderInspection();
}

function finishInspection(stamp = performance.now()) {
    const elapsed = Math.max(0, nbTimerInputStamp(stamp) - inspectionStartTime);
    inspectionPenalty = elapsed >= 17000 ? 'DNF' : elapsed >= 15000 ? '+2' : '';
    cancelAnimationFrame(inspectionFrameId);
    inspectionFromBluetooth = false;
    inspectionVoiceTimers.forEach(clearTimeout);
    inspectionVoiceTimers = [];
    stopInspectionCue();if (window.speechSynthesis) window.speechSynthesis.cancel();
    return inspectionPenalty;
}

function resetInspection() {
    clearTimeout(timerHoldTimeout);
    timerHoldReadyAt = null;
    cancelAnimationFrame(inspectionFrameId);
    inspectionFromBluetooth = false;
    inspectionVoiceTimers.forEach(clearTimeout);
    inspectionVoiceTimers = [];
    stopInspectionCue();if (window.speechSynthesis) window.speechSynthesis.cancel();
    pendingInspectionKey = null;
    touchWasIdle = false;
    inspectionPenalty = '';
    setInspectionColor('');
    if (['OBSERVING', 'WAITING_INSPECTION', 'READY_INSPECTION'].includes(timerState)) {
        timerState = 'IDLE';
        const display = document.getElementById('timer-display');
        display.classList.remove('waiting', 'ready', 'nb-status-text');
        display.innerText = formatNbTimerOutput(0);
    }
}

let timerHistoryData = {};
let currentTimerEvent = '333';
const ftoPracticeLabels = { top: '顶层练习', tcp: 'TCP' };
let ftoPractice = 'standard';
const defaultFtoOrientations = { standard: 'standard', top: 'yellow-blue', tcp: 'yellow-blue' };
let ftoOrientations = { ...defaultFtoOrientations };
let timerDraftPractice = 'standard';
let timerDraftOrientations = { ...defaultFtoOrientations };

function getTimerFtoOrientation() {
    return currentTimerMode !== 'smart' && currentTimerEvent === 'fto' ? ftoOrientations[ftoPractice] : 'standard';
}

// The player uses the standard grip. Translate grip-relative turns to that frame.
const ftoFlippedFaces = { U: 'D', D: 'U', F: 'B', B: 'F', R: 'BR', BR: 'R', L: 'BL', BL: 'L' };
function getFtoDiagramScramble(scramble, orientation) {
    return orientation === 'yellow-blue' ? scramble.replace(/\b(BL|BR|[UDFBLR])(?=['2\s]|$)/g, face => ftoFlippedFaces[face]) : scramble;
}

function getFtoPracticeProject(key) {
    const mode = key.startsWith('fto-') ? key.slice(4) : '';
    return Object.hasOwn(ftoPracticeLabels, mode) ? { id: 'fto', key, name: 'FTO - ' + ftoPracticeLabels[mode] } : null;
}

function getTimerHistoryKey() {
    if (currentTimerMode === 'smart') return 'smart-' + timerSmartEvent;
    return currentTimerEvent === 'fto' && ftoPractice !== 'standard' ? 'fto-' + ftoPractice : currentTimerEvent;
}

function addNbTimerSolve(record, key = getTimerHistoryKey()) {
    if (timerDataLoaded) {
        window.MyHomeFeed?.record(timerHistoryData, key, record)
            ?.catch(error => console.warn('饲料入账失败', error));
    }
    (timerHistoryData[key] ??= []).unshift(record);
    window.NbTimerGoal?.record(key);
}

function syncTimerPracticeControls() {
    const isFto = currentTimerMode !== 'smart' && currentTimerEvent === 'fto';
    const project = isFto ? getFtoPracticeProject(getTimerHistoryKey()) : null;
    const caption = document.getElementById('timer-practice-caption');
    caption.hidden = !project;
    caption.textContent = project?.name || '';
    if (isFto) {
        const name = project?.name || 'FTO';
        document.getElementById('timer-event-name').textContent = name;
        document.getElementById('timer-event-title').textContent = 'WCA - ' + name;
    }
}

function isDraftFto() {
    return timerTempMode === 'wca' && timerTempEvent === 'fto';
}

function renderTimerPracticePicker() {
    const mode = isDraftFto() ? timerDraftPractice : 'standard';
    document.getElementById('timer-practice-value').textContent = ftoPracticeLabels[mode] || '标准练习';
    if (document.getElementById('timer-practice-panel').hidden) return;
    const training = [['standard', '标准练习']];
    const orientations = [['standard', '标准朝向']];
    if (isDraftFto()) {
        training.push(...Object.entries(ftoPracticeLabels));
        orientations.push(['yellow-blue', '黄顶蓝前']);
    }
    function renderOptions(id, options, selected, select) {
        const group = document.getElementById(id);
        group.replaceChildren(...options.map(([value, label]) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'chal-event-item' + (selected === value ? ' active' : '');
            button.textContent = label;
            button.setAttribute('aria-pressed', String(selected === value));
            button.onclick = () => {
                select(value);
                renderTimerPracticePicker();
                group.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
            };
            return button;
        }));
    }
    renderOptions('timer-practice-modes', training, mode, value => { timerDraftPractice = value; });
    renderOptions('timer-practice-orientations', orientations, isDraftFto() ? timerDraftOrientations[mode] : 'standard',
        value => { if (isDraftFto()) timerDraftOrientations[mode] = value; });
}

const timerPracticeFlight = { duration: 340, easing: 'cubic-bezier(.42, 0, .18, 1)' };

function practiceTileOffset(from, to) {
    return 'translate(' + (from.left - to.left) + 'px,' + (from.top - to.top) + 'px)';
}

function openTimerPracticePanel() {
    const grid = document.getElementById('timer-event-grid');
    const chosen = grid.querySelector('.chal-event-item.active');
    if (!chosen) return;
    const origin = chosen.getBoundingClientRect();
    const panel = document.getElementById('timer-practice-panel');
    const preview = document.getElementById('timer-practice-project');
    panel.hidden = false;
    grid.inert = true;
    grid.classList.add('timer-practice-grid-away');
    setTimerPracticeFooter(true);
    renderTimerPracticePicker();
    const target = preview.getBoundingClientRect();
    const offset = practiceTileOffset({ left: target.left + (target.width - origin.width) / 2, top: target.top }, origin);
    chosen.classList.add('timer-practice-flying');
    chosen.style.transform = offset;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches && origin.bottom > grid.getBoundingClientRect().top && origin.top < grid.getBoundingClientRect().bottom) {
        chosen.animate([{ transform: 'none' }, { transform: offset }], timerPracticeFlight);
    }
    document.getElementById('timer-practice-back').focus({ preventScroll: true });
}

async function closeTimerPracticePanel() {
    const panel = document.getElementById('timer-practice-panel');
    if (panel.hidden || panel.inert) return;
    const grid = document.getElementById('timer-event-grid');
    const tile = grid.querySelector('.timer-practice-flying');
    if (tile && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const origin = getComputedStyle(tile).transform;
        tile.getAnimations().forEach(animation => animation.cancel());
        tile.style.removeProperty('transform');
        panel.inert = true;
        panel.classList.add('timer-practice-returning');
        grid.classList.add('timer-practice-grid-returning');
        grid.classList.remove('timer-practice-grid-away');
        setTimerPracticeFooter(false);
        const flight = tile.animate([
            { transform: origin },
            { transform: 'none' }
        ], timerPracticeFlight);
        try { await flight.finished; } catch { return; }
        if (panel.hidden) return;
    }
    resetTimerPracticePanel();
    document.getElementById('timer-practice-trigger').focus({ preventScroll: true });
}

function resetTimerPracticePanel() {
    const grid = document.getElementById('timer-event-grid');
    const panel = document.getElementById('timer-practice-panel');
    panel.hidden = true;
    panel.inert = false;
    panel.classList.remove('timer-practice-returning');
    const tile = grid.querySelector('.timer-practice-flying');
    if (tile) {
        tile.getAnimations().forEach(animation => animation.cancel());
        tile.style.removeProperty('transform');
        tile.classList.remove('timer-practice-flying');
    }
    grid.inert = false;
    grid.classList.remove('timer-practice-grid-away', 'timer-practice-grid-returning');
    setTimerPracticeFooter(false);
}

function setTimerPracticeFooter(showBack) {
    const trigger = document.getElementById('timer-practice-trigger');
    const footer = trigger.closest('.timer-event-actions');
    const category = document.getElementById('timer-category-select');
    if (footer.classList.contains('timer-practice-footer-open') !== showBack) {
        footer.classList.toggle('timer-practice-footer-open', showBack);
        trigger.inert = showBack;
        category.inert = true;
        document.getElementById('timer-practice-back').inert = !showBack;
    }
    if (showBack || !category.inert) return;
    const panel = document.getElementById('timer-practice-panel');

    // Flush the new styles before getting the arrows' fade-in transitions.
    const arrows = [...category.querySelectorAll('button svg')];
    const transitions = arrows.flatMap(arrow => {
        getComputedStyle(arrow).opacity;
        return arrow.getAnimations();
    });
    Promise.allSettled(transitions.map(animation => animation.finished)).then(() => {
        if (panel.hidden && !footer.classList.contains('timer-practice-footer-open') &&
            arrows.every(arrow => Number(getComputedStyle(arrow).opacity) === 1)) {
            category.inert = false;
        }
    });
}
let currentSessionBestMs = Infinity;

let stat1 = { type: 'ao', count: 5 };
let stat2 = { type: 'ao', count: 12 };
let currentSessionBestStat1Ms = Infinity;
let currentSessionBestStat2Ms = Infinity;

let editScoreIndex = -1;
let currentEditPenalty = '';
let editScoreDeleteRecord = null;

function getNowFormatted(d = new Date()) {
    const pad = n => n.toString().padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function toggleTimerMoreMenu(e) {
    e.stopPropagation();
    const menu = document.getElementById('timer-more-dropdown');
    menu.style.display = menu.style.display === 'block' ? 'none' : 'block';
}

document.addEventListener('click', (e) => {
    const menu = document.getElementById('timer-more-dropdown');
    if (menu && menu.style.display === 'block' && !e.target.closest('.sidebar-header-row')) {
        menu.style.display = 'none';
    }
});

// 清空成绩
function setTimerDeleteArmed(id, armed) {
    const button = document.getElementById(id);
    button.toggleAttribute('data-delete-armed', armed);
    button.textContent = armed ? '确定删除' : '删除';
}

function confirmTimerDeletePress(id) {
    if (document.getElementById(id).hasAttribute('data-delete-armed')) return true;
    setTimerDeleteArmed(id, true);
    return false;
}

let timerClearSelection=new Set(),timerClearCurrent='',timerClearMultiple=false;
function timerClearProjects(){const excluded=new Set(['magic','mmagic','333ft','mbf','333mbf','333fm']);return [...eventDict.filter(e=>!excluded.has(e.id)).map(e=>({...e,key:e.id})),...timerOtherEvents.map(e=>({...e,key:e.id})),...Object.keys(ftoPracticeLabels).map(mode=>getFtoPracticeProject('fto-'+mode)),...['333','222'].map(id=>({id,key:'smart-'+id,name:'智能'+eventDict.find(e=>e.id===id).name}))];}
function updateTimerClearControls() {
    const list = document.getElementById('timer-clear-projects');
    for (const check of list.querySelectorAll('input[type="checkbox"]')) {
        check.checked = timerClearSelection.has(check.value);
    }
    document.getElementById('timer-clear-confirm').disabled = !timerClearSelection.size;
    setTimerDeleteArmed('timer-clear-confirm', false);
}

function renderTimerClearProjects() {
    const list = document.getElementById('timer-clear-projects');
    const projects = timerClearProjects();
    projects.sort((a, b) => a.key === timerClearCurrent ? -1 : b.key === timerClearCurrent ? 1 : 0);
    const rows = document.createDocumentFragment();
    for (const project of projects) {
        const row = document.createElement('div');
        row.className = 'timer-clear-project';
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.value = project.key;
        check.setAttribute('aria-label', project.name);
        check.onchange = () => {
            if (!timerClearMultiple) timerClearSelection.clear();
            if (check.checked) timerClearSelection.add(project.key);
            else timerClearSelection.delete(project.key);
            updateTimerClearControls();
        };
        const hit = document.createElement('label');
        hit.className = 'timer-clear-check-area';
        hit.append(check);

        const icon = document.createElement('span');
        icon.className = project.iconClass ? 'cubing-icon ' + project.iconClass
            : project.icon ? 'timer-clear-symbol' : 'cubing-icon event-' + project.id;
        if (project.icon) icon.textContent = project.icon;
        icon.setAttribute('aria-hidden', 'true');
        const name = document.createElement('span');
        name.className = 'timer-clear-name';
        name.textContent = project.name;
        const count = document.createElement('small');
        count.textContent = (timerHistoryData[project.key]?.length || 0) + ' 次';

        if (project.fullName) {
            row.classList.add('timer-clear-fullname');
            row.append(hit, name, count);
        } else {
            row.append(hit, icon, name, count);
        }
        rows.append(row);
    }
    list.replaceChildren(rows);
}

function toggleTimerClearMultiple(enabled) {
    timerClearMultiple = enabled;
    document.getElementById('timer-clear-mode').dataset.multiple = String(enabled);
    if (!enabled) timerClearSelection = new Set([timerClearCurrent]);
    updateTimerClearControls();
}

function openTimerClearModal() {
    document.getElementById('timer-more-dropdown').style.display = 'none';
    timerClearCurrent = getTimerHistoryKey();
    document.getElementById('timer-clear-multiple').checked = false;
    renderTimerClearProjects();
    toggleTimerClearMultiple(false);
    document.getElementById('timer-clear-modal').style.display = 'flex';
    document.getElementById('timer-clear-projects').scrollTop = 0;
}
function closeTimerClearModal(){document.getElementById('timer-clear-modal').style.display='none';timerClearSelection.clear();setTimerDeleteArmed('timer-clear-confirm',false);}
function confirmTimerClear() {
    if (document.getElementById('timer-clear-modal').style.display !== 'flex' || !timerClearSelection.size ||
        !confirmTimerDeletePress('timer-clear-confirm')) return;
    const supported = new Set(timerClearProjects().map(project => project.key));
    for (const key of timerClearSelection) if (supported.has(key)) timerHistoryData[key] = [];
    recalculateSessionStats();
    saveTimerData();
    closeTimerClearModal();
}

// ================= 导入导出引擎 =================
let timerExportHistoryKey = '';

function openTimerExportModal() {
    document.getElementById('timer-more-dropdown').style.display = 'none';
    resetTimerExportForm();
    document.getElementById('timer-export-modal').style.display = 'flex';
}
function resetTimerExportForm() {
    timerExportHistoryKey = getTimerHistoryKey();
    const count = timerHistoryData[timerExportHistoryKey]?.length || 0;
    document.getElementById('timer-export-form').reset();
    const start = document.getElementById('timer-export-start');
    const end = document.getElementById('timer-export-end');
    start.max = end.max = count || 1;
    start.value = count ? 1 : '';
    end.value = count || '';
    updateTimerExportRange();
}
function updateTimerExportRange() {
    document.getElementById('timer-export-range').disabled = document.getElementById('timer-export-all').checked;
    document.getElementById('timer-export-status').hidden = true;
}
function closeTimerExportModal() {
    document.getElementById('timer-export-modal').style.display = 'none';
    resetTimerExportForm();
}
function confirmTimerExport(event) {
    event?.preventDefault();
    const all = document.getElementById('timer-export-all').checked;
    const status = document.getElementById('timer-export-status');
    let history;
    try {
        if (all) {
            history = Object.fromEntries(Object.entries(timerHistoryData).filter(([, rows]) => rows.length));
        } else {
            const rows = timerHistoryData[timerExportHistoryKey] || [];
            const start = document.getElementById('timer-export-start').valueAsNumber;
            const end = document.getElementById('timer-export-end').valueAsNumber;
            if (!rows.length) throw new Error('当前分组没有成绩，可开启「导出全部分组」。');
            if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > rows.length) {
                throw new Error(`请输入 1 到 ${rows.length} 之间的有效序号，结束序号不得小于起始序号。`);
            }
            history = { [timerExportHistoryKey]: rows.slice(rows.length - end, rows.length - start + 1) };
        }
        if (!Object.keys(history).length) throw new Error('没有可导出的成绩。');
        const backup = { format: 'nb-timer-results', version: 1, scope: all ? 'all' : 'group',
            groups: timerConfigForStorage(history, false).history };
        const contents = JSON.stringify(backup);
        const filename = `nb-timer-${all ? 'all' : timerExportHistoryKey}-${getNowFormatted().replace(/[: ]/g, '-')}.json`;
        if (window.saveAndroidTimerBackup) {
            window.saveAndroidTimerBackup(filename, contents);
            closeTimerExportModal();
            return;
        }
        const blob = new Blob([contents], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const download = document.createElement('a');
        download.href = url;
        download.download = filename;
        document.body.append(download);
        download.click();
        download.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        closeTimerExportModal();
    } catch (error) {
        status.textContent = error.message || '导出失败，请重试。';
        status.hidden = false;
    }
}

let timerImportMode = 'native', timerImportFile = null, timerImportTask = null;
let timerImportHistoryKey = '', timerImportComplete = false;
function setTimerImportStatus(message, kind = '') {
    const status = document.getElementById('timer-import-status');
    status.hidden = !message;
    status.dataset.kind = kind;
    document.getElementById('timer-import-status-text').textContent = message;
    status.querySelector('.timer-import-spinner').hidden = kind !== 'loading';
}
function renderTimerImportMode() {
    const dc = timerImportMode === 'dc';
    const input = document.getElementById('timer-import-file-input');
    input.value = '';
    input.accept = dc ? '.txt,.db,text/plain,application/vnd.sqlite3,application/x-sqlite3' : '.json,application/json';
    document.getElementById('timer-import-file-name').textContent = dc ? '将 DC Timer 文件拖到这里' : '将 NB Timer 文件拖到这里';
    document.getElementById('timer-import-file-hint').textContent = dc ? '选择 .txt/.db 文件' : '选择 .json 文件';
    document.getElementById('timer-import-native-help').hidden = dc;
    document.getElementById('timer-import-dc-help').hidden = !dc;
    const toggle = document.getElementById('timer-import-mode-toggle');
    toggle.checked = dc;
    document.getElementById('timer-import-external-row').dataset.external = String(dc);
}
function setTimerImportBusy(busy) {
    document.getElementById('timer-import-modal').setAttribute('aria-busy', String(busy));
    for (const id of ['timer-import-dropzone', 'timer-import-file-input', 'timer-import-mode-toggle']) {
        document.getElementById(id).disabled = busy || timerImportComplete;
    }
    const confirm = document.getElementById('timer-import-confirm');
    confirm.disabled = busy;
    confirm.textContent = busy ? '载入中...' : timerImportComplete ? '完成' : '确定导入';
    document.getElementById('timer-import-cancel').hidden = timerImportComplete;
}
function openTimerImportModal() {
    if (timerImportTask) timerImportTask.cancelled = true;
    timerImportTask = null;
    timerImportMode = 'native'; timerImportFile = null; timerImportComplete = false;
    timerImportHistoryKey = getTimerHistoryKey();
    document.getElementById('timer-more-dropdown').style.display = 'none';
    document.getElementById('timer-import-dropzone').classList.remove('is-dragging');
    setTimerImportStatus(''); renderTimerImportMode(); setTimerImportBusy(false);
    document.getElementById('timer-import-modal').style.display = 'flex';
}
function closeTimerImportModal() {
    if (timerImportTask) timerImportTask.cancelled = true;
    timerImportTask = null;
    document.getElementById('timer-import-modal').style.display = 'none';
}
function toggleTimerImportMode(enabled) {
    if (timerImportTask || timerImportComplete) return;
    timerImportMode = (typeof enabled === 'boolean' ? enabled : timerImportMode === 'native') ? 'dc' : 'native';
    timerImportFile = null;
    setTimerImportStatus(''); renderTimerImportMode();
}
function chooseTimerImportFile() {
    if (timerImportTask || timerImportComplete) return;
    document.getElementById('timer-import-file-input').value = '';
    document.getElementById('timer-import-file-input').click();
}
function selectTimerImportFiles(files) {
    if (timerImportTask || timerImportComplete || !files?.length) return;
    if (files.length !== 1) { setTimerImportStatus('请一次选择一个成绩文件。', 'error'); return; }
    timerImportFile = files[0];
    document.getElementById('timer-import-file-name').textContent = timerImportFile.name;
    document.getElementById('timer-import-file-hint').textContent = '已选择文件，点击“确定导入”开始识别；点击此处可更换';
    setTimerImportStatus('');
}
function dragOverTimerImport(event) {
    event.preventDefault(); event.stopPropagation();
    if (timerImportTask || timerImportComplete) return;
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    event.currentTarget.classList.add('is-dragging');
}
function leaveTimerImportDropzone(event) {
    if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.classList.remove('is-dragging');
}
function dropTimerImportFile(event) {
    event.preventDefault(); event.stopPropagation();
    event.currentTarget.classList.remove('is-dragging');
    selectTimerImportFiles(event.dataTransfer?.files);
}
async function confirmTimerImport() {
    if (timerImportTask) return;
    if (timerImportComplete) { closeTimerImportModal(); return; }
    const dc = timerImportMode === 'dc';
    if (!timerImportFile) {
        setTimerImportStatus(dc ? '请先拖入或选择一个 DC Timer .txt 或 .db 文件。' : '请先拖入或选择一个 NB Timer .json 文件。', 'error'); return;
    }
    const task = { cancelled: false, key: timerImportHistoryKey };
    timerImportTask = task; setTimerImportBusy(true); setTimerImportStatus('载入中...', 'loading');
    try {
        // Let the busy state paint before reading or parsing. The DC parser also yields between batches.
        await new Promise(resolve => setTimeout(resolve, 32));
        if (task.cancelled) return;
        let groups;
        if (dc) {
            if (!window.DcTimerImport) throw new Error('导入组件尚未加载，请刷新页面后重试。');
            if (await DcTimerImport.isDatabase(timerImportFile)) {
                const excluded = new Set(['magic','mmagic','333ft','mbf','333mbf','333fm']);
                const allowedEvents = [...eventDict, ...timerOtherEvents].map(e=>e.id).filter(id=>!excluded.has(id));
                setTimerImportStatus('正在后台读取数据库并识别项目…', 'loading');
                const result = await DcTimerImport.readDatabase(timerImportFile,{allowedEvents,isCancelled:()=>task.cancelled});
                if(task.cancelled)return;
                const history={...timerHistoryData};
                for(const [key,rows] of Object.entries(result.groups)) {
                    history[key]=[...(history[key]||[]),...rows];
                    history[key].sort((a,b)=>(b.timestamp||'').localeCompare(a.timestamp||''));
                }
                if(result.imported) {
                    setTimerImportStatus('正在保存导入的成绩…','loading');
                    const encoded=await DcTimerImport.encodeConfig(timerConfigForStorage(history,false),{isCancelled:()=>task.cancelled});
                    if(task.cancelled)return;
                    try{localStorage.setItem('nbTimerConfig',encoded);localStorage.removeItem('nbTimerOptions');}catch{throw new Error('本机存储空间不足，成绩未导入。请先导出备份并释放空间后重试。');}
                    timerHistoryData=history;
                    if(document.getElementById('timer-page').classList.contains('active'))recalculateSessionStats();
                }
                closeTimerImportModal();
                showTimerDatabaseImportResult(result);
                return;
            }
            const imported = await DcTimerImport.readDcTimerFile(timerImportFile, { isCancelled: () => task.cancelled });
            // DC numbers run oldest to newest; NB Timer stores newest first.
            groups = { [task.key]: imported.reverse() };
        } else {
            const text = await timerImportFile.text();
            if (task.cancelled) return;
            groups = parseTimerResultsFile(text, task.key);
        }
        if (task.cancelled) return;
        const history = { ...timerHistoryData };
        let imported = 0;
        for (const [key, rows] of Object.entries(groups)) {
            history[key] = [...(history[key] || []), ...rows];
            imported += rows.length;
        }
        if (!imported) throw new Error('文件中没有可导入的成绩。');
        // Write successfully before replacing the live list, so a full disk cannot report a false success.
        try { localStorage.setItem('nbTimerConfig', JSON.stringify(timerConfigForStorage(history)));localStorage.removeItem('nbTimerOptions'); }
        catch { throw new Error('本机存储空间不足，成绩未导入。请先导出备份并释放空间后重试。'); }
        ++timerStorageRevision;
        timerStoragePending = false;
        timerHistoryData = history;
        recalculateSessionStats();
        closeTimerImportModal();
        showTimerDatabaseImportResult({imported,groups,skipped:[]});
    } catch (error) {
        if (!task.cancelled) setTimerImportStatus(error.message || '导入失败，请检查数据后重试。', 'error');
    } finally {
        if (timerImportTask === task) { timerImportTask = null; setTimerImportBusy(false); }
    }
}

function parseTimerResultsFile(text, targetKey) {
    let parsed;
    try { parsed = JSON.parse(text); }
    catch { throw new Error('无法读取成绩文件，请检查 .json 文件是否完整。'); }
    const legacy = Array.isArray(parsed);
    if (!legacy && (parsed?.format !== 'nb-timer-results' || parsed.version !== 1 ||
        !['group', 'all'].includes(parsed.scope) || !parsed.groups ||
        typeof parsed.groups !== 'object' || Array.isArray(parsed.groups))) {
        throw new Error('无法识别此文件，请选择 NB Timer 导出的成绩文件。');
    }
    const entries = legacy ? [[targetKey, parsed]] : Object.entries(parsed.groups);
    const projects = new Map(timerClearProjects().map(project => [project.key, project.name]));
    if (!legacy && entries.some(([key]) => !projects.has(key))) throw new Error('文件包含无法识别的成绩分组。');
    if (!legacy && parsed.scope === 'group') {
        if (entries.length !== 1) throw new Error('单组成绩文件的分组信息无效。');
        const [key] = entries[0];
        if (key !== targetKey) throw new Error(`此文件属于「${projects.get(key)}」，请切换到对应分组后导入。`);
    }
    return Object.fromEntries(entries.map(([key, rows]) => {
        if (!Array.isArray(rows)) throw new Error('成绩文件中的记录格式无效。');
        const valid = rows.filter(record => Number.isFinite(record?.rawMs) && record.rawMs >= 0);
        if (!legacy && valid.length !== rows.length) throw new Error('成绩文件中包含无效记录，请重新导出。');
        return [key, valid.map(record => ({
            ...record,
            penalty: ['+2', 'DNF'].includes(record.penalty) ? record.penalty : '',
            scramble: typeof record.scramble === 'string' ? record.scramble : '',
            timestamp: typeof record.timestamp === 'string' ? record.timestamp : ''
        }))];
    }));
}

function showTimerDatabaseImportResult(result) {
    let modal=document.getElementById('timer-db-result-modal');
    if(!modal){
        modal=document.createElement('div');modal.id='timer-db-result-modal';modal.className='edit-score-popup';modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-labelledby','timer-db-result-title');
        modal.innerHTML='<div class="card pk-confirm-card"><h3 id="timer-db-result-title"></h3><p id="timer-db-result-summary"></p><div id="timer-db-skipped"></div><div class="edit-popup-actions"><button type="button" class="edit-btn-confirm">完成</button></div></div>';
        modal.querySelector('button').onclick=()=>{modal.style.display='none';document.getElementById('timer-display')?.focus({preventScroll:true});};document.body.append(modal);
    }
    const title=result.skipped.length?(result.imported?'部分数据导入成功':'未导入任何成绩'):'导入成功';
    document.getElementById('timer-db-result-title').textContent=title;
    document.getElementById('timer-db-result-summary').textContent='已导入 '+result.imported+' 条成绩，自动归入 '+Object.keys(result.groups).length+' 个项目。';
    const list=document.getElementById('timer-db-skipped');list.replaceChildren();
    if(result.skipped.length){const label=document.createElement('p');label.textContent='以下分组未导入：';list.append(label);for(const group of result.skipped){const item=document.createElement('p');item.textContent=group.name+' · '+group.count+' 条（'+group.reason+'）';list.append(item);}}
    modal.style.display='flex';modal.querySelector('button').focus({preventScroll:true});
}

function timerRecordDateLabel(record, includeHardwareSource = true) {
    const timestamp = record.timestamp || '';
    let source = '';
    if (record.monthlyRoundId) source = '巅峰月赛';
    else if (record.challengeSource) source = 'Challenge';
    else if (record.importSource === 'dc-timer') source = 'DC Timer 导入';
    else if (includeHardwareSource && record.hardwareTimerSource === 'gan') source = 'GAN 星环计时器 · 拍表';
    else if (includeHardwareSource && record.hardwareTimerSource === 'adapter') source = '蓝牙连接 · 拍表';
    return source ? [source, timestamp].filter(Boolean).join(' | ') : timestamp;
}

// ================= 智能成绩分布引擎 (带动态区间防溢出) =================
function openTimerDistModal() {
    document.getElementById('timer-more-dropdown').style.display = 'none';

    const records = timerHistoryData[getTimerHistoryKey()] || [];
    // 过滤掉 DNF 和无效数据
    const validMs = records.map(r => {
        if (r.penalty === 'DNF') return Infinity;
        return r.penalty === '+2' ? r.rawMs + 2000 : r.rawMs;
    }).filter(ms => ms !== Infinity && !isNaN(ms) && ms > 0);

    const container = document.getElementById('timer-dist-chart');
    if (validMs.length === 0) {
        container.innerHTML = '<div style="text-align: center; color: var(--text-muted); padding: 20px;">暂无有效成绩数据</div>';
        document.getElementById('timer-dist-modal').style.display = 'flex';
        return;
    }

    const maxMs = Math.max(...validMs);
    const minMs = Math.min(...validMs);
    const range = maxMs - minMs;

    // 👇 核心修复：动态计算合理的步长，强制保证区间数量最多在 12~14 个左右 👇
    const niceSteps = [100, 200, 500, 1000, 2000, 5000, 10000, 15000, 20000, 30000, 60000];
    let stepMs = 60000; // 默认最大跨度
    for (let step of niceSteps) {
        if (range / step <= 12) { // 找到第一个能让分段数控制在12段以内的完美步长
            stepMs = step;
            break;
        }
    }
    // 如果所有的成绩都一模一样（range === 0），给一个默认兜底区间
    if (range === 0) stepMs = 500;

    // 强制锁定最快和最慢所在的绝对区间
    let startBin = Math.floor(minMs / stepMs) * stepMs;
    let endBin = Math.floor(maxMs / stepMs) * stepMs;

    let bins = {};
    let maxCount = 0;

    // 强制补齐从最快到最慢中间的所有区间，维持连续性
    for (let b = startBin; b <= endBin; b += stepMs) {
        bins[b] = 0;
    }

    validMs.forEach(ms => {
        let binStart = Math.floor(ms / stepMs) * stepMs;
        if (bins[binStart] !== undefined) {
            bins[binStart]++;
            if (bins[binStart] > maxCount) maxCount = bins[binStart];
        }
    });

    const sortedBinKeys = Object.keys(bins).map(Number).sort((a, b) => a - b);
    container.innerHTML = '';
    // Reserve a count-sized gutter even on narrow screens; labels sit outside bars.
    container.style.setProperty('--dist-label-space', `${String(maxCount).length * 7 + 16}px`);

    // 👇 刻度字符智能格式化：自动隐藏多余小数点，超长则按分:秒格式化 👇
    const getTickStr = (val) => {
        if (val >= 60000) {
            let m = Math.floor(val / 60000);
            let s = (val % 60000) / 1000;
            let sStr = s % 1 === 0 ? s.toString().padStart(2, '0') : s.toFixed(1).padStart(4, '0');
            return `${m}:${sStr}`;
        }
        let sec = val / 1000;
        return sec % 1 === 0 ? sec.toString() : sec.toFixed(1);
    };

    sortedBinKeys.forEach((start, index) => {
        let count = bins[start];
        let end = start + stepMs;
        let percentage = maxCount === 0 ? 0 : (count / maxCount) * 94;

        let startStr = getTickStr(start);
        let endStr = getTickStr(end);

        let endLabelHtml = '';
        // 只有最后一个柱子，才在底部画一个封底的下刻度
        if (index === sortedBinKeys.length - 1) {
            endLabelHtml = `<div class="dist-y-tick-bottom">${endStr}</div>`;
        }

        container.innerHTML += `
            <div class="dist-row">
                <div class="dist-y-tick-top">${startStr}</div>
                ${endLabelHtml}
                <div class="dist-bar-track">
                    <div class="dist-bar-fill" style="width: 0%; ${count === 0 ? 'background: transparent; min-width: 0;' : ''}" data-width="${percentage}%">
                        ${count > 0 ? `<span class="dist-bar-label">${count}</span>` : ''}
                    </div>
                </div>
            </div>
        `;
    });

    document.getElementById('timer-dist-modal').style.display = 'flex';

    // 触发横向生长动画
    setTimeout(() => {
        container.querySelectorAll('.dist-bar-fill').forEach(bar => {
            bar.style.width = bar.getAttribute('data-width');
        });
    }, 50);
}

function closeTimerDistModal() {
    document.getElementById('timer-dist-modal').style.display = 'none';
}


// ================= NB Timer trend chart: prepared data and cached paths =================
let timerTrendChartInstance = null, timerTrendSequence = 0, timerTrendAnimationFrame = 0;
function setTimerTrendStatus(message, state = 'loading') {
    const status = document.getElementById('timer-trend-status');
    status.hidden = !message;
    status.dataset.state = state;
    status.querySelector('.timer-trend-message').textContent = message;
}
function animateTimerTrend(chart) {
    const start = performance.now(), duration = 340;
    const frame = now => {
        if (timerTrendChartInstance !== chart) return;
        const progress = Math.min(1, (now - start) / duration);
        chart.$timerReveal = 1 - Math.pow(1 - progress, 3);
        // Draw the cached paths; never rebuild thousands of points per frame.
        chart.draw();
        timerTrendAnimationFrame = progress < 1 ? requestAnimationFrame(frame) : 0;
    };
    timerTrendAnimationFrame = requestAnimationFrame(frame);
}
const timerTrendRevealPlugin = {
    id: 'timerTrendReveal',
    beforeInit(chart) { chart.$timerReveal = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0; },
    beforeEvent(chart) { if (chart.$timerReveal < 1) return false; },
    beforeDatasetsDraw(chart) {
        if (chart.$timerReveal >= 1 || !chart.chartArea) return;
        const { left, top, right, bottom } = chart.chartArea;
        chart.ctx.save();
        chart.$timerRevealSaved = true;
        // Reveal cached lines left to right without moving points or rescaling axes.
        chart.ctx.beginPath();
        chart.ctx.rect(left - 4, top - 4, (right - left + 8) * chart.$timerReveal, bottom - top + 8);
        chart.ctx.clip();
    },
    afterDatasetsDraw(chart) { if (chart.$timerRevealSaved) { chart.ctx.restore(); chart.$timerRevealSaved = false; } }
};
async function openTimerTrendModal() {
    document.getElementById('timer-more-dropdown').style.display = 'none';
    const records = timerHistoryData[getTimerHistoryKey()] || [];
    if (!records.length) { alert('暂无成绩数据可生成图表'); return; }
    closeTimerTrendModal();
    const sequence = ++timerTrendSequence;
    const modal = document.getElementById('timer-trend-modal');
    modal.style.display = 'flex';
    modal.setAttribute('aria-busy', 'true');
    setTimerTrendStatus('载入中...');
    try {
        // Paint the loading state and measure a visible canvas before construction.
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        if (sequence !== timerTrendSequence) return;
        await ensureChartJs();
        if (sequence !== timerTrendSequence) return;
        const data = [[], [], []], quantum = uiSettings.nbPrecision === 3 ? 1 : 10;
        let minimum = Infinity, maximum = -Infinity;
        const seconds = ms => {
            if (!Number.isFinite(ms) || ms < 0) return null;
            const value = Math.floor(ms / quantum) * quantum / 1000;
            minimum = Math.min(minimum, value); maximum = Math.max(maximum, value);
            return value;
        };
        // Keep every solve, including gaps. Hover uses the original record index.
        for (let index = records.length - 1; index >= 0; index--) {
            const record = records[index], x = records.length - index;
            const single = record.penalty === 'DNF' || record.smartAborted ? Infinity : Number(record.rawMs) + (record.penalty === '+2' ? 2000 : 0);
            data[0].push({ x, y: seconds(single) });
            data[1].push({ x, y: seconds(record.stat1Ms) });
            data[2].push({ x, y: seconds(record.stat2Ms) });
        }
        const pointLimit = Math.min(120, Math.max(30, Math.floor(document.getElementById('timer-trend-canvas').clientWidth / 6)));
        const dense = records.length > pointLimit;
        const hasTimes = Number.isFinite(minimum);
        const padding = hasTimes ? Math.max(1, maximum - minimum) * .08 : 0;
        const lower = hasTimes ? Math.max(0, minimum - padding) : 0;
        const upper = hasTimes ? maximum + padding : 1;
        const targetStep = Math.max((upper - lower) / 7, Number.EPSILON * upper);
        const minutes = upper >= 60;
        const unit = minutes && targetStep >= 30 ? 60 : 1;
        const scale = 10 ** Math.floor(Math.log10(targetStep / unit));
        const step = minutes && targetStep <= 30
            ? [1, 2, 5, 10, 15, 20, 30].find(candidate => candidate >= targetStep)
            : [1, 2, 5, 10].find(candidate => candidate * scale * unit >= targetStep) * scale * unit;
        const timeAxis = {
            type: 'linear',
            min: Math.floor(lower / step) * step,
            max: Math.ceil(upper / step) * step,
            grid: { tickLength: 4 },
            ticks: {
                stepSize: step, maxTicksLimit: 8, sampleSize: 8,
                callback: value => formatNbTimerOutput(Math.round(value * 1000)).replace(/\.?0+$/, '')
            },
            afterFit(axis) {
                const { ctx, options } = axis;
                ctx.save();
                ctx.font = Chart.helpers.toFont(options.ticks.font, Chart.defaults.font).string;
                const markerWidth = ctx.measureText('10:00').width;
                ctx.restore();
                axis.width = Math.max(axis.width, Math.ceil(markerWidth) + options.ticks.padding + options.grid.tickLength);
            }
        };
        const chart = new Chart(document.getElementById('timer-trend-canvas').getContext('2d'), {
            type: 'line',
            plugins: [timerTrendRevealPlugin],
            data: { datasets: [
                { label: '单次', data: data[0], borderColor: '#f59e0b', order: 3, pointRadius: dense ? 0 : 2 },
                { label: stat1.type + stat1.count, data: data[1], borderColor: '#3b82f6', order: 2, pointRadius: 0 },
                { label: stat2.type + stat2.count, data: data[2], borderColor: '#10b981', order: 1, pointRadius: 0 }
            ].map(dataset => ({ ...dataset, backgroundColor: 'transparent', borderWidth: 2, pointHoverRadius: 4, pointHitRadius: 10, tension: 0, spanGaps: true })) },
            options: {
                responsive: true, maintainAspectRatio: false, resizeDelay: 80,
                parsing: false, normalized: true, animation: false,
                devicePixelRatio: Math.min(2, window.devicePixelRatio || 1),
                interaction: { mode: 'index', axis: 'x', intersect: false },
                plugins: {
                    legend: { position: 'top', labels: { sort: (a, b) => a.datasetIndex - b.datasetIndex, boxWidth: 18, boxHeight: 2, padding: 8, font: { size: 12, family: 'sans-serif' } } },
                    tooltip: { itemSort: (a, b) => a.datasetIndex - b.datasetIndex, animation: false, backgroundColor: 'rgba(51, 65, 85, 0.95)', callbacks: {
                        title: items => items.length ? '#' + items[0].parsed.x : '',
                        label: item => item.dataset.label + ' ' + (Number.isFinite(item.parsed.y)
                            ? formatNbTimerOutput(Math.round(item.parsed.y * 1000)) : '—')
                    } }
                },
                scales: {
                    y: { ...timeAxis, position: 'left' },
                    // Mirror the label width so the plot itself stays centered.
                    yGutter: {
                        ...timeAxis, position: 'right',
                        ticks: { ...timeAxis.ticks, color: 'transparent' },
                        grid: { ...timeAxis.grid, drawOnChartArea: false, tickColor: 'transparent' },
                        border: { display: false }
                    },
                    x: { type: 'linear', min: 1, max: Math.max(2, records.length),
                         ticks: { autoSkip: true, maxTicksLimit: window.innerWidth < 500 ? 5 : 10, minRotation: 0, maxRotation: 0,
                                  callback: value => '#' + Math.round(value) } }
                }
            }
        });
        timerTrendChartInstance = chart;
        setTimerTrendStatus('');
        if (chart.$timerReveal < 1) animateTimerTrend(chart);
    } catch (error) {
        if (sequence !== timerTrendSequence) return;
        const incomplete = timerTrendChartInstance || window.Chart?.getChart?.(document.getElementById('timer-trend-canvas'));
        if (incomplete) incomplete.destroy();
        timerTrendChartInstance = null;
        console.warn('成绩折线图加载失败', error);
        setTimerTrendStatus('图表暂时无法加载，请关闭后重试。', 'error');
    } finally {
        if (sequence === timerTrendSequence) modal.setAttribute('aria-busy', 'false');
    }
}
function closeTimerTrendModal() {
    timerTrendSequence++;
    cancelAnimationFrame(timerTrendAnimationFrame); timerTrendAnimationFrame = 0;
    if (timerTrendChartInstance) { timerTrendChartInstance.destroy(); timerTrendChartInstance = null; }
    const modal = document.getElementById('timer-trend-modal');
    modal.style.display = 'none';
    modal.setAttribute('aria-busy', 'false');
}

function switchSidebarTab(tab) {
    if (tab === 'music' && (timerState !== 'IDLE' ||
        (currentTimerMode === 'smart' && ['INSPECTION', 'SOLVING'].includes(timerSmartAttempt.phase)))) return false;
    document.querySelectorAll('.sidebar-view').forEach(el => el.classList.remove('active'));
    document.getElementById(`sidebar-view-${tab}`).classList.add('active');
    for (const button of document.querySelectorAll('.desktop-sidebar-btn[aria-pressed]')) {
        const selected = button.id === 'btn-sidebar-' + tab;
        button.classList.toggle('active', selected);
        button.setAttribute('aria-pressed', String(selected));
    }
    if (tab === 'history') timerHistoryList.refresh();
    window.TimerMusic?.setActive(tab === 'music');
    return true;
}

let timerStatRefreshTask=0;
function setStatType(statNum, type) {
    if (statNum === 1) stat1.type = type;
    if (statNum === 2) stat2.type = type;
    document.getElementById(`btn-stat${statNum}-ao`).classList.remove('active');
    document.getElementById(`btn-stat${statNum}-mo`).classList.remove('active');
    document.getElementById(`btn-stat${statNum}-${type}`).classList.add('active');
    clearTimeout(timerStatRefreshTask);
    timerStatRefreshTask=setTimeout(()=>{timerStatRefreshTask=0;recalculateSessionStats();queueTimerOptionSave();},220);
}

function setStatCount(statNum, count) {
    let val = parseInt(count);
    if (isNaN(val) || val < 1) val = 1;
    if (statNum === 1) stat1.count = val;
    if (statNum === 2) stat2.count = val;
    recalculateSessionStats();
    queueTimerOptionSave();
}

function calculateStat(slice, type, count) {
    if (slice.length < count) return { str: '-', ms: Infinity };
    let vals = slice.map(r => r.effectiveMs);

    if (type === 'mo') {
        if (vals.includes(Infinity)) return { str: 'DNF', ms: Infinity };
        let sum = vals.reduce((a,b) => a+b, 0);
        let avgMs = Math.floor(sum / count);
        return { str: formatNbTimerOutput(avgMs), ms: avgMs };
    } else {
        if (count < 3) {
            if (vals.includes(Infinity)) return { str: 'DNF', ms: Infinity };
            let sum = vals.reduce((a,b) => a+b, 0);
            let avgMs = Math.floor(sum / count);
            return { str: formatNbTimerOutput(avgMs), ms: avgMs };
        }
        vals.sort((a, b) => a - b);
        let sum = 0;
        let hasDNF = false;
        for (let i = 1; i < count - 1; i++) {
            if (vals[i] === Infinity) hasDNF = true;
            sum += vals[i];
        }
        if (hasDNF) return { str: 'DNF', ms: Infinity };
        let avgMs = Math.floor(sum / (count - 2));
        return { str: formatNbTimerOutput(avgMs), ms: avgMs };
    }
}

const timerSessionStatsCache = new WeakMap();
function prepareTimerRecord(record, historyKey) {
    if (historyKey.startsWith('smart-') && record.smartAborted) record.penalty = 'DNF';
    record.effectiveMs = record.penalty === 'DNF' ? Infinity : record.rawMs + (record.penalty === '+2' ? 2000 : 0);
    record.displayTime = record.penalty === 'DNF' ? 'DNF' : formatNbTimerOutput(record.effectiveMs) + (record.penalty === '+2' ? '+' : '');
}
function calculateTimerRecordStats(records, index, best) {
    const record = records[index];
    record.isPb = record.effectiveMs !== Infinity && record.effectiveMs < best.single;
    if (record.isPb) {
        best.single = record.effectiveMs;
        best.singleDisplay = record.displayTime;
        best.singleRecord = record;
    }
    for (const [number, config] of [[1, stat1], [2, stat2]]) {
        const value = calculateStat(records.slice(index, index + config.count), config.type, config.count);
        record[`stat${number}Str`] = value.str;
        record[`stat${number}Ms`] = value.ms;
        record[`isStat${number}Pb`] = value.ms !== Infinity && value.ms <= best[`stat${number}`];
        if (record[`isStat${number}Pb`]) {
            best[`stat${number}`] = value.ms;
            best[`stat${number}Record`] = record;
        }
    }
}
function recalculateSessionStats(reuse=false) {
    window.NbTimerGoal?.render();
    const key = getTimerHistoryKey(), records = timerHistoryData[key] || [];
    const settings = `${key}/${stat1.type}/${stat1.count}/${stat2.type}/${stat2.count}/${uiSettings.nbPrecision}`;
    const previous = timerSessionStatsCache.get(records);
    if(reuse&&previous&&previous.settings===settings&&previous.length===records.length&&previous.head===records[0]){
        currentSessionBestMs=previous.best.single;currentSessionBestStat1Ms=previous.best.stat1;currentSessionBestStat2Ms=previous.best.stat2;
        document.getElementById('header-stat1').textContent=stat1.type+stat1.count;
        document.getElementById('header-stat2').textContent=stat2.type+stat2.count;
        renderTimerHistory();return;
    }
    // A newly completed solve changes only the newest average windows. Older
    // windows and historical PB flags keep the same values after a prepend.
    const prepended = previous && previous.settings === settings && records.length === previous.length + 1 && records[1] === previous.head;
    const best = prepended ? { ...previous.best } : { single: Infinity, stat1: Infinity, stat2: Infinity };
    let validCount = prepended ? previous.validCount : 0;
    if (prepended) {
        prepareTimerRecord(records[0], key);
        if (Number.isFinite(records[0].effectiveMs)) validCount++;
        calculateTimerRecordStats(records, 0, best);
    } else {
        for (const record of records) {
            prepareTimerRecord(record, key);
            if (Number.isFinite(record.effectiveMs)) validCount++;
        }
        for (let index = records.length - 1; index >= 0; index--) calculateTimerRecordStats(records, index, best);
    }
    timerSessionStatsCache.set(records, { settings, length: records.length, head: records[0], best, validCount });
    currentSessionBestMs = best.single;
    currentSessionBestStat1Ms = best.stat1;
    currentSessionBestStat2Ms = best.stat2;
    document.getElementById('header-stat1').textContent = `${stat1.type}${stat1.count}`;
    document.getElementById('header-stat2').textContent = `${stat2.type}${stat2.count}`;
    renderTimerHistory(prepended ? previous : null);
}

// ================= 新增：完赛结算专属全局变量 =================
let pendingSolveMs = 0;
let pendingSolvePenalty = '';
let pendingHardwareTimerSource = null;

function stopTimer(stamp = performance.now(), hardwareMs = null, hardwareTimerSource = null) {
    timerState = 'IDLE';
    cancelAnimationFrame(requestAnimFrameId);

    let elapsed = hardwareMs ?? Math.max(0, Math.floor(nbTimerInputStamp(stamp) - solveStartTime));
    document.getElementById('post-solve-resume').hidden = hardwareMs !== null;
    let finalTimeStr = activeSolvePenalty === 'DNF' ? 'DNF' : formatNbTimerOutput(elapsed + (activeSolvePenalty === '+2' ? 2000 : 0)) + (activeSolvePenalty === '+2' ? '+' : '');
    document.getElementById('timer-display').innerText = finalTimeStr;
    document.getElementById('timer-display').classList.remove('nb-status-text');

    // 核心拦截：如果开启了每次提示，则拦截保存动作，弹出卡片
    if (uiSettings.promptAction) {
        pendingSolveMs = elapsed;
        pendingHardwareTimerSource = hardwareTimerSource;
        setPostPenalty(activeSolvePenalty, false);
        document.getElementById('post-solve-time').innerText = finalTimeStr;
        document.getElementById('post-solve-modal').style.display = 'flex';
    } else {
        // 如果没开启，维持以前的无缝丝滑记录方式
        addNbTimerSolve({
            rawMs: elapsed,
            ...(hardwareTimerSource && { hardwareTimerSource }),
            penalty: activeSolvePenalty,
            timestamp: getNowFormatted(),
            ftoOrientation: getTimerFtoOrientation() === 'yellow-blue' ? 'yellow-blue' : undefined,
            scramble: getTimerAttemptScramble()
        });
        recalculateSessionStats();
        saveTimerData();
        generateScramble();
    }
}

// 专属卡片惩罚切换
function setPostPenalty(pen, updateDisplay = true) {
    pendingSolvePenalty = pen;
    ['none', 'plus2', 'dnf'].forEach(id => document.getElementById(`post-pen-${id}`).classList.remove('active'));
    if (pen === '') document.getElementById('post-pen-none').classList.add('active');
    else if (pen === '+2') document.getElementById('post-pen-plus2').classList.add('active');
    else if (pen === 'DNF') document.getElementById('post-pen-dnf').classList.add('active');

    if (updateDisplay) {
        let simDisp = "";
        if (pen === '+2') simDisp = formatNbTimerOutput(pendingSolveMs + 2000) + '+';
        else if (pen === 'DNF') simDisp = 'DNF';
        else simDisp = formatNbTimerOutput(pendingSolveMs);
        document.getElementById('post-solve-time').innerText = simDisp;
    }
}

// 核心黑科技：瞬间倒推时光，恢复之前计时的无缝连接
function resumePostSolve() {
    document.getElementById('post-solve-modal').style.display = 'none';

    // 巧妙利用时间差：当前时间减去刚才积攒的毫秒数，算出虚拟的“起步时间”
    solveStartTime = performance.now() - pendingSolveMs;
    timerState = 'RUNNING';

    const display = document.getElementById('timer-display');
    display.classList.remove('waiting', 'ready');

    function update() {
        if (timerState !== 'RUNNING') return;
        let elapsed = Math.floor(performance.now() - solveStartTime);
        display.innerText = formatNbRunningTime(elapsed);
        display.classList.toggle('nb-status-text', ['onlyInspection', 'hidden'].includes(uiSettings.nbDisplayMode));
        requestAnimFrameId = requestAnimationFrame(update);
    }
    requestAnimationFrame(update);
}

// 丢弃成绩 (点击取消)：直接重置并给新打乱
function cancelPostSolve() {
    pendingHardwareTimerSource = null;
    document.getElementById('post-solve-modal').style.display = 'none';
    document.getElementById('timer-display').innerText = formatNbTimerOutput(0);
    generateScramble();
}

// 确认记录 (点击确认或点击外部空白)：真正写入数据库
function confirmPostSolve() {
    const modal = document.getElementById('post-solve-modal');
    if (modal.style.display === 'none') return; // 防连击保护
    modal.style.display = 'none';

    addNbTimerSolve({
        rawMs: pendingSolveMs,
        ...(pendingHardwareTimerSource && { hardwareTimerSource: pendingHardwareTimerSource }),
        penalty: pendingSolvePenalty,
        timestamp: getNowFormatted(),
        ftoOrientation: getTimerFtoOrientation() === 'yellow-blue' ? 'yellow-blue' : undefined,
        scramble: getTimerAttemptScramble()
    });

    pendingHardwareTimerSource = null;
    recalculateSessionStats();
    saveTimerData();
    generateScramble();
}

const timerHistoryList = window.createTimerHistoryList(
    document.getElementById('timer-history-list'),
    document.getElementById('timer-history-scrollbar'),
    openTimerHistoryRecord
);

function openTimerHistoryRecord(index, stat) {
    const record = timerHistoryData[getTimerHistoryKey()]?.[index];
    if (!record) return;
    if (stat === 0) {
        openEditPopup(index);
    } else {
        const config = stat === 1 ? stat1 : stat2;
        openAvgPopup(index, config.count, config.type + config.count, record[`stat${stat}Str`]);
    }
}

function openTimerPbRecord(key) {
    const records = timerHistoryData[getTimerHistoryKey()];
    const record = timerSessionStatsCache.get(records)?.best[`${key}Record`];
    if (record) openTimerHistoryRecord(records.indexOf(record), key === 'single' ? 0 : Number(key.slice(4)));
}

function renderTimerHistory(previousRevision) {
    const key = getTimerHistoryKey();
    const records = timerHistoryData[key] || [];
    const revision = timerSessionStatsCache.get(records);
    const best = revision?.best;
    for (const [id, value, highlight] of [
        ['single', best?.singleDisplay, 'timer-pb-single'],
        ['stat1', formatTimerGroupTime(best?.stat1), 'timer-pb-avg'],
        ['stat2', formatTimerGroupTime(best?.stat2), 'timer-pb-avg']
    ]) {
        const cell = document.getElementById(`timer-pb-${id}`);
        cell.textContent = value || '—';
        cell.disabled = !best?.[`${id}Record`];
        cell.classList.toggle(highlight, !cell.disabled);
    }
    timerHistoryList.setRecords(key, records, revision, previousRevision);
    if (records.length > 0) {
        // 👇 核心新增：实时计算有效成绩次数并更新显示 👇
        let validCount = timerSessionStatsCache.get(records)?.validCount ?? records.filter(r => r.penalty !== 'DNF').length;
        let countEl = document.getElementById('timer-stat-count');
        if (countEl) countEl.innerText = `${validCount}/${records.length}`;

        document.getElementById('timer-stat-best').innerText = `best: ` + (currentSessionBestMs !== Infinity ? formatNbTimerOutput(currentSessionBestMs) : 'DNF');
        document.getElementById('timer-stat-stat1').innerText = `${stat1.type}${stat1.count}: ` + (currentSessionBestStat1Ms !== Infinity ? (records[0]?.stat1Str || '-') : '-');
        document.getElementById('timer-stat-stat2').innerText = `${stat2.type}${stat2.count}: ` + (currentSessionBestStat2Ms !== Infinity ? (records[0]?.stat2Str || '-') : '-');
    } else {
        let countEl = document.getElementById('timer-stat-count');
        if (countEl) countEl.innerText = `0/0`;

        document.getElementById('timer-stat-best').innerText = `best: -`;
        document.getElementById('timer-stat-stat1').innerText = `${stat1.type}${stat1.count}: -`;
        document.getElementById('timer-stat-stat2').innerText = `${stat2.type}${stat2.count}: -`;
    }
}

function formatTimerGroupTime(ms) {
    return Number.isFinite(ms) ? formatNbTimerOutput(Math.floor(ms)) : '—';
}

let timerChinaRanksRequest;
function loadTimerChinaRanks() {
    timerChinaRanksRequest ??= NbDatasets.load('timer_china_ranks.json').catch(() => {
            timerChinaRanksRequest = null;
            return null;
        });
    return timerChinaRanksRequest;
}

const timerWcaAverageFormats = {
    '222': 'ao5', '333': 'ao5', '444': 'ao5', '555': 'ao5', '666': 'mo3', '777': 'mo3',
    '333bf': 'ao5', '333oh': 'ao5', 'clock': 'ao5', 'minx': 'ao5', 'pyram': 'ao5',
    'skewb': 'ao5', 'sq1': 'ao5', '444bf': 'mo3', '555bf': 'mo3'
};

function findTimerChinaRank(times, ms, kind) {
    const unit = ms >= 600000 ? 1000 : 10;
    const rounded = kind === 'single' ? Math.floor(ms / unit) : Math.round(ms / unit);
    const time = rounded * unit / 10;
    let start = 0, end = times.length;
    while (start < end) {
        const middle = Math.floor((start + end) / 2);
        if (times[middle] < time) start = middle + 1;
        else end = middle;
    }
    return start + 1;
}

const timerRankSampleSize = 10;
function keepTimerRankSample(times, ms) {
    if (!Number.isFinite(ms) || ms <= 0 || (times.length === timerRankSampleSize && ms >= times.at(-1))) return;
    times.push(ms);
    times.sort((a, b) => a - b);
    if (times.length > timerRankSampleSize) times.pop();
}

function openTimerGroupStats() {
    const key = getTimerHistoryKey();
    const records = timerHistoryData[key] || [];
    const best = timerSessionStatsCache.get(records)?.best;
    const isWcaProject = Object.hasOwn(timerWcaAverageFormats, key);
    const averageFormat = isWcaProject ? timerWcaAverageFormats[key] : 'ao5';
    const averageCount = Number(averageFormat.slice(2));
    const averageType = averageFormat.slice(0, 2);
    const stat1Label = stat1.type + stat1.count, stat2Label = stat2.type + stat2.count;
    const matchingStat = averageFormat === stat1Label ? 'stat1' : averageFormat === stat2Label ? 'stat2' : null;
    let averageBest = matchingStat ? best?.[matchingStat] ?? Infinity : Infinity;
    const topSingles = [], topAverages = [];
    let count = 0, sum = 0, plusTwo = 0;
    for (const [index, record] of records.entries()) {
        if (Number.isFinite(record.effectiveMs)) {
            count++;
            sum += record.effectiveMs;
        }
        if (record.penalty === '+2') plusTwo++;
        keepTimerRankSample(topSingles, record.effectiveMs);
        if (index + averageCount <= records.length) {
            const ms = matchingStat ? record[`${matchingStat}Ms`] :
                calculateStat(records.slice(index, index + averageCount), averageType, averageCount).ms;
            if (!matchingStat) averageBest = Math.min(averageBest, ms);
            keepTimerRankSample(topAverages, ms);
        }
    }
    const icon = document.getElementById('timer-event-icon').cloneNode(true);
    icon.removeAttribute('id');
    icon.setAttribute('aria-hidden', 'true');
    const project = document.createElement('span');
    project.textContent = getFtoPracticeProject(key)?.name || timerOtherEvents.find(event => event.id === key)?.name ||
        document.getElementById('timer-event-name').textContent;
    document.getElementById('timer-group-stats-project').replaceChildren(icon, project);
    const overview = [
        ['总次数/有效次数', `${records.length} / ${count}`], ['+2 次数', plusTwo],
        ['最快单次', best?.singleDisplay || '—'], ['有效成绩均值', formatTimerGroupTime(sum / count)],
        [`${stat1Label} 历史最佳`, formatTimerGroupTime(best?.stat1)],
        [`${stat2Label} 历史最佳`, formatTimerGroupTime(best?.stat2)]
    ];
    document.getElementById('timer-group-stats-overview').replaceChildren(...overview.map(([label, value]) => {
        const item = document.createElement('div');
        const term = document.createElement('dt'), detail = document.createElement('dd');
        term.textContent = label;
        detail.textContent = value;
        item.append(term, detail);
        return item;
    }));
    const rows = [
        ['单次', best?.singleDisplay, 'single', topSingles],
        ['平均', formatTimerGroupTime(averageBest), 'average', topAverages]
    ];
    const rankings = [];
    document.getElementById('timer-group-stats-bests').replaceChildren(...rows.map(([label, pb, kind, samples]) => {
        const row = document.createElement('tr'), heading = document.createElement('th');
        heading.scope = 'row';
        heading.textContent = label;
        row.append(heading);
        row.insertCell().textContent = pb || '—';
        const middle = timerRankSampleSize / 2;
        const median = samples.length === timerRankSampleSize ? (samples[middle - 1] + samples[middle]) / 2 : NaN;
        row.insertCell().textContent = formatTimerGroupTime(median);
        const rank = row.insertCell();
        rank.textContent = '—';
        if (isWcaProject && Number.isFinite(median)) rankings.push({ rank, kind, ms: median });
        return row;
    }));
    const popup = document.getElementById('timer-group-stats-popup');
    popup.style.display = 'flex';
    popup.querySelector('button').focus({ preventScroll: true });
    if (rankings.length) void loadTimerChinaRanks().then(data => {
        for (const { rank, kind, ms } of rankings) {
            const times = data?.[kind]?.[key];
            if (!times?.length) continue;
            rank.textContent = `NR ${findTimerChinaRank(times, ms, kind)}`;
        }
    });
}

function closeTimerGroupStats() {
    document.getElementById('timer-group-stats-popup').style.display = 'none';
    document.getElementById(timerTouchLayout.matches ? 'btn-tab-list' : 'btn-sidebar-history').focus({ preventScroll: true });
}

// ================= 编辑成绩弹窗交互逻辑 =================
let editScramblePreviewTask = null;
function cancelEditScramblePreview(preview) {
    const task = editScramblePreviewTask;
    if (preview && task?.preview !== preview) return;
    editScramblePreviewTask = null;
    if (!task) return;
    task.controller.abort();
    task.puzzle?.disconnect?.();
    task.scene?.currentTwisty2DPuzzleWrapper?.()?.disconnect?.();
    task.scene?.disconnect?.();
    for (const vantage of task.vantages || []) vantage.disconnect?.();
    task.player?.pause?.();
    task.player?.remove();
}
function waitForEditPreviewValue(task, root, read) {
    return new Promise((resolve, reject) => {
        const abort = () => { observer.disconnect(); reject(new DOMException('预览已关闭', 'AbortError')); };
        const check = () => {
            if (task.controller.signal.aborted) return abort();
            const value = read();
            if (value) { observer.disconnect(); resolve(value); }
        };
        const observer = new MutationObserver(check);
        observer.observe(root, { childList: true, subtree: true });
        task.controller.signal.addEventListener('abort', abort, { once: true });
        task.cleanups.push(() => { observer.disconnect(); task.controller.signal.removeEventListener('abort', abort); });
        check();
    });
}
async function loadEditScramblePreview(record, puzzleEvent, unsupported, preview = document.getElementById('edit-scramble-preview')) {
    cancelEditScramblePreview();
    if (!preview) return;
    preview.querySelector('twisty-player')?.remove();
    const status = preview.querySelector('[role=status]');
    const message = status.querySelector('.edit-preview-message');
    const spinner = status.querySelector('.edit-preview-spinner');
    preview.dataset.state = unsupported ? 'unavailable' : 'loading';
    preview.setAttribute('aria-busy', String(!unsupported));
    status.hidden = unsupported;
    spinner.hidden = false;
    message.textContent = '载入中...';
    if (unsupported) return;
    const task = { controller: new AbortController(), cleanups: [], preview };
    editScramblePreviewTask = task;
    const checkCurrent = () => {
        if (editScramblePreviewTask !== task || task.controller.signal.aborted) throw new DOMException('预览已关闭', 'AbortError');
    };
    let timer, abort;
    const cancelledOrTimedOut = new Promise((_, reject) => {
        abort = () => reject(new DOMException('预览已关闭', 'AbortError'));
        task.controller.signal.addEventListener('abort', abort, { once: true });
        // A failure boundary, never a substitute for the renderer's readiness.
        timer = setTimeout(() => reject(new Error('预览加载超时')), 15000);
    });
    try {
        await Promise.race([cancelledOrTimedOut, (async () => {
            // Let the result and loading indicator paint before initializing the preview.
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            checkCurrent();
            await ensureTwistyPlayer();
            checkCurrent();
            await customElements.whenDefined('twisty-player');
            checkCurrent();
            const player = document.createElement('twisty-player');
            task.player = player;
            if (preview.id === 'edit-scramble-preview') player.id = 'edit-scramble-display';
            player.setAttribute('control-panel', 'none');
            player.setAttribute('background', 'none');
            player.setAttribute('puzzle', getCubingJsPuzzle(puzzleEvent));
            player.setAttribute('visualization', '2D');
            const scramble = puzzleEvent === 'fto' ? getFtoDiagramScramble(record.scramble || '', record.ftoOrientation) : record.scramble;
            player.setAttribute('alg', String(scramble || '').replace(/<br\s*\/?>/gi, ' '));
            player.setAttribute('aria-hidden', 'true');
            player.style.transform = `scale(${getScrambleZoom(puzzleEvent)})`;
            player.timestamp = 'end';
            preview.appendChild(player);
            const model = player.experimentalModel;
            checkCurrent();
            const parsed = await model.puzzleAlg.get();
            if (parsed.issues.errors.length) throw new Error('打乱内容无法绘图');
            const position = await model.legacyPosition.get();
            checkCurrent();
            // These are the same SVG-construction and position promises
            // used by cubing.js's 2D renderer, not a guessed paint delay.
            const scene = await waitForEditPreviewValue(task, player.contentWrapper, () => player.contentWrapper.querySelector('twisty-2d-scene-wrapper'));
            task.scene = scene;
            const wrapper = await waitForEditPreviewValue(task, scene.contentWrapper, () => scene.currentTwisty2DPuzzleWrapper());
            const puzzle = await wrapper.twisty2DPuzzle();
            checkCurrent();
            task.puzzle = puzzle;
            puzzle.svgWrapper.draw(position.pattern);
            checkCurrent();
            player.removeAttribute('aria-hidden');
            preview.dataset.state = 'ready';
            status.hidden = true;
        })()]);
    } catch (error) {
        if (editScramblePreviewTask === task && error.name !== 'AbortError') {
            preview.dataset.state = 'error';
            spinner.hidden = true;
            message.textContent = '打乱图暂时无法加载，请重新打开后重试。';
            status.hidden = false;
            task.controller.abort();
        }
    } finally {
        clearTimeout(timer);
        task.controller.signal.removeEventListener('abort', abort);
        task.cleanups.forEach(cleanup => cleanup());
        if (editScramblePreviewTask === task) preview.setAttribute('aria-busy', 'false');
    }
}
function renderTimerScoreHeading(id, historyKey, record, number) {
    const smart = historyKey.startsWith('smart-');
    const practice = getFtoPracticeProject(historyKey);
    const eventId = smart ? historyKey.slice('smart-'.length) : practice?.id || historyKey;
    const other = timerOtherEvents.find(event => event.id === eventId);
    const event = other || eventDict.find(item => item.id === eventId);
    const name = smart ? timerSmartBrandName(record?.smartCubeBrand) : practice?.name || event?.name || eventId;
    const icon = document.createElement('span');
    icon.setAttribute('aria-hidden', 'true');
    icon.className = other && !other.iconClass ? 'timer-other-event-icon'
        : `cubing-icon ${other?.iconClass || 'event-' + eventId}`;
    if (other) icon.textContent = other.fullName ? (eventId === 'guildford' ? 'GC' : 'Mini GC') : other.icon;
    const label = document.createElement('span');
    label.textContent = `${name} ${number}`;
    document.getElementById(id).replaceChildren(icon, label);
}

function openEditPopup(index) {
    editScoreIndex = index;
    const historyKey = getTimerHistoryKey();
    const records = timerHistoryData[historyKey];
    const r = records[index];
    editScoreDeleteRecord = r;
    setTimerDeleteArmed('timer-edit-delete', false);
    const locked=getTimerHistoryKey().startsWith('smart-')&&Boolean(r.smartAborted);if(locked)r.penalty='DNF';currentEditPenalty = r.penalty;
    const penaltyChoice=document.querySelector('.edit-penalty-choice');penaltyChoice.classList.toggle('smart-penalty-locked',locked);penaltyChoice.setAttribute('aria-disabled',String(locked));penaltyChoice.title=locked?'终止还原的 DNF 成绩无法改判':'';
    for(const option of penaltyChoice.querySelectorAll('.ios-segment-btn'))option.setAttribute('aria-disabled',String(locked));
    penaltyChoice.querySelector('.smart-penalty-chain')?.remove();
    const smartAnalysisEntry=document.getElementById('edit-smart-analysis');if(smartAnalysisEntry){smartAnalysisEntry.hidden=!getTimerHistoryKey().startsWith('smart-') || Boolean(r.challengeSource && !r.smartTrace);if(typeof configureTimerSmartAnalysisEntry==='function')configureTimerSmartAnalysisEntry(smartAnalysisEntry,timerHistoryData[getTimerHistoryKey()]?.[editScoreIndex]);}

    renderTimerSingleScore(r, historyKey, records.length - index);
    window.TimerScoreFavorites.setActive(r, historyKey, records.length - index, stat1.type + stat1.count, stat2.type + stat2.count);

    setEditPenalty(currentEditPenalty, false);
    document.getElementById('edit-score-popup').style.display = 'flex';
}

// Saved attempts can contain HTML breaks, real newlines or a single flat string.
function timerScrambleLines(value, event) {
    const moves = String(value || '').replace(/<br\s*\/?\s*>/gi, ' ').replace(/\s+/g, ' ').trim();
    if (event !== 'minx' && event !== 'smart-minx') return moves;
    return moves.replace(/(^| )(U['’′]?)(?: +|(?=[RD][+-]{2}))/g, '$1$2\n');
}

function renderTimerSingleScore(record, historyKey, number) {
    renderTimerScoreHeading('edit-index', historyKey, record, `# ${number}`);
    document.getElementById('edit-time').textContent = record.displayTime;
    document.getElementById('edit-timestamp').textContent = timerRecordDateLabel(record);
    document.getElementById('edit-scramble').textContent = timerScrambleLines(record.scramble, historyKey);
    const puzzleEvent = getFtoPracticeProject(historyKey)?.id || historyKey.replace(/^smart-/, '');
    void loadEditScramblePreview(record, puzzleEvent, timerOtherEvents.some(event => event.id === puzzleEvent));
}

// ================= 平均成绩点击弹窗逻辑 =================
let currentAvgData = null; // 缓存当前打开的平均成绩数据

// 参数: index(最新单次在数组中的索引), count(如5/12), typeLabel(如"ao5"), avgValue(成绩文本)
function openAvgPopup(index, count, typeLabel, avgValue) {
    const historyKey = getTimerHistoryKey();
    const records = timerHistoryData[historyKey];
    if (index + count > records.length) return; // 容错拦截

    // 截取该组平均包含的所有单次成绩 (按最新到最旧的顺序)
    const solves = records.slice(index, index + count);

    // 计算历史真实序号
    const total = records.length;
    const endNum = total - index;
    const startNum = total - (index + count - 1);
    const rangeStr = `# ${startNum} ~ ${endNum}`;

    let isAo = typeLabel.toLowerCase().startsWith('ao');

    let bestRaw = Infinity;
    let worstRaw = -1;

    let mappedSolves = solves.map(r => {
        let actualMs = r.penalty === '+2' ? r.rawMs + 2000 : r.rawMs;
        let isDNF = r.penalty === 'DNF';
        let sortMs = isDNF ? Infinity : actualMs;

        let baseStr = formatNbTimerOutput(actualMs);
        if (r.penalty === '+2') baseStr += '+';

        // 核心修改：DNF 强制拼接入原成绩
        let dispStr = isDNF ? `DNF(${formatNbTimerOutput(r.rawMs)})` : baseStr;

        if (sortMs < bestRaw) bestRaw = sortMs;
        if (sortMs > worstRaw) worstRaw = sortMs;

        return {
            ...r,
            sortMs: sortMs,
            baseDisp: dispStr
        };
    });

    // 倒序：按时间正向顺序 (老 -> 新) 排列，完美符合 WCA 读谱习惯
    let chronologicalSolves = [...mappedSolves].reverse();

    let bestMarked = false;
    let worstMarked = false;

    // 提取带括号的成绩列表字符串
    let timeListStrs = chronologicalSolves.map(s => {
        let finalStr = s.baseDisp;
        if (isAo) {
            // 给最快和最慢成绩加括号，即使它是带成绩的 DNF
            if (s.sortMs === bestRaw && !bestMarked) {
                finalStr = `(${finalStr})`;
                bestMarked = true;
            } else if (s.sortMs === worstRaw && !worstMarked) {
                finalStr = `(${finalStr})`;
                worstMarked = true;
            }
        }
        s.finalDisp = finalStr; // 保存最终呈现文本到原对象
        return finalStr;
    });

    // 核心计算：中位数 (Median)
    let allSortMs = mappedSolves.map(s => s.sortMs).sort((a,b) => a - b);
    let medianMs;
    let mid = Math.floor(allSortMs.length / 2);
    if (allSortMs.length % 2 === 0) {
        let m1 = allSortMs[mid - 1];
        let m2 = allSortMs[mid];
        if (m1 === Infinity || m2 === Infinity) medianMs = Infinity;
        else medianMs = Math.floor((m1 + m2) / 2);
    } else {
        medianMs = allSortMs[mid];
    }
    let medianStr = medianMs === Infinity ? "DNF" : formatNbTimerOutput(medianMs);

    let bestStr = bestRaw === Infinity ? "DNF" : formatNbTimerOutput(bestRaw);
    let worstSolveObj = mappedSolves.find(s => s.sortMs === worstRaw);
    let worstStr = worstSolveObj ? worstSolveObj.baseDisp : "DNF";

    // 格式化“五次去尾平均”之类的前缀翻译词
    let cnCountMap = { 3: '三', 5: '五', 12: '十二', 50: '五十', 100: '一百' };
    let cnCount = cnCountMap[count] || count.toString();
    let avgTypeDesc = isAo ? `${cnCount}次去尾平均` : `${cnCount}次算术平均`;
    let copyTitle = `${rangeStr}  ${avgTypeDesc} ${typeLabel} = ${avgValue}`;

    currentAvgData = {
        historyKey,
        range: rangeStr,
        title: `${typeLabel} = ${avgValue}`,
        copyTitle: copyTitle,
        timestamp: timerRecordDateLabel(solves[0], solves.every(solve =>
            solve.hardwareTimerSource === 'gan' || solve.hardwareTimerSource === 'adapter')),
        best: bestStr,
        worst: worstStr,
        median: medianStr,
        timeListStr: timeListStrs.join(', '),
        chronologicalSolves: chronologicalSolves,
        startNum: startNum
    };

    // 渲染文字
    renderTimerScoreHeading('avg-index-range', historyKey, solves[0], currentAvgData.range);
    document.getElementById('avg-main-value').innerText = currentAvgData.title;
    document.getElementById('avg-timestamp').innerText = currentAvgData.timestamp;
    document.getElementById('avg-best-single').innerText = `最快单次：${currentAvgData.best}`;
    document.getElementById('avg-worst-single').innerText = `最慢单次：${currentAvgData.worst}`;
    document.getElementById('avg-median-single').innerText = `中位数：${currentAvgData.median}`;
    document.getElementById('avg-time-list').innerText = `成绩列表：${currentAvgData.timeListStr}`;

    // 显示摘要弹窗
    document.getElementById('avg-score-popup').style.display = 'flex';
}

function closeAvgPopup() {
    document.getElementById('avg-score-popup').style.display = 'none';
}

function copyAvgInfo() {
    if (!currentAvgData) return;
    const text = `该统计信息由NB Timer自动生成于${currentAvgData.timestamp}\n${currentAvgData.copyTitle}\n最快单次：${currentAvgData.best}\n最慢单次：${currentAvgData.worst}\n中位数：${currentAvgData.median}\n成绩列表：${currentAvgData.timeListStr}`;
    if (navigator.clipboard) navigator.clipboard.writeText(text);

    // 获取到“复制”按钮并修改文字交互反馈
    const btn = document.querySelectorAll('#avg-score-popup .edit-btn-cancel')[1];
    if (btn) {
        const oldText = btn.innerText;
        btn.innerText = '已复制';
        setTimeout(() => btn.innerText = oldText, 1500);
    }
}

// 展开详细列表
function openAvgDetails() {
    if (!currentAvgData) return;
    closeAvgPopup();
    const items = document.createDocumentFragment();

    currentAvgData.chronologicalSolves.forEach((s, i) => {
        // 使用正向推进的历史编号
        const num = currentAvgData.startNum + i;

        const item = document.createElement('div');
        item.className = 'avg-detail-item';
        item.innerHTML = `
            <div class="avg-detail-row1">
                <span class="avg-detail-time">#${num} &nbsp; ${s.finalDisp}</span>
                <span class="avg-detail-date"></span>
            </div>
            <div class="avg-detail-scramble"></div>
        `;
        item.querySelector('.avg-detail-date').textContent = timerRecordDateLabel(s);
        item.querySelector('.avg-detail-scramble').textContent = timerScrambleLines(s.scramble, currentAvgData.historyKey);
        items.appendChild(item);
    });

    document.getElementById('avg-details-items').replaceChildren(items);
    document.getElementById('avg-details-popup').style.display = 'flex';
    const list = document.getElementById('avg-details-list');
    list.scrollTop = 0;
    list.focus({ preventScroll: true });
}

function closeAvgDetails() {
    document.getElementById('avg-details-popup').style.display = 'none';
}

function closeEditPopup() {
    cancelEditScramblePreview();
    editScoreDeleteRecord = null;
    window.TimerScoreFavorites.setActive(null);
    setTimerDeleteArmed('timer-edit-delete', false);
    document.getElementById('edit-score-popup').style.display = 'none';
}

function setEditPenalty(pen, updateDisplay = true) {
    const key = getTimerHistoryKey();
    const record = timerHistoryData[key]?.[editScoreIndex];
    if (key.startsWith('smart-') && record?.smartAborted) pen = 'DNF';
    if (updateDisplay && pen === currentEditPenalty) return;
    currentEditPenalty = pen;
    paintEditPenalty(pen);

    if (updateDisplay && record) {
        let simDisp = "";
        if (pen === '+2') simDisp = formatNbTimerOutput(record.rawMs + 2000) + '+';
        else if (pen === 'DNF') simDisp = 'DNF';
        else simDisp = formatNbTimerOutput(record.rawMs);
        document.getElementById('edit-time').textContent = simDisp;
    }
}

function paintEditPenalty(penalty) {
    for (const [id, value] of [['none', ''], ['plus2', '+2'], ['dnf', 'DNF']]) {
        document.getElementById(`edit-pen-${id}`).classList.toggle('active', penalty === value);
    }
}

function confirmEditScore() {
    const record=timerHistoryData[getTimerHistoryKey()][editScoreIndex];record.penalty=getTimerHistoryKey().startsWith('smart-')&&record.smartAborted?'DNF':currentEditPenalty;
    closeEditPopup();
    recalculateSessionStats();
    window.TimerScoreFavorites.update(record, stat1.type + stat1.count, stat2.type + stat2.count);
    saveTimerData(); // 核心新增：改判后存档
}

function deleteEditScore() {
    if (document.getElementById('edit-score-popup').style.display !== 'flex' || !editScoreDeleteRecord ||
        !confirmTimerDeletePress('timer-edit-delete')) return;
    const records = timerHistoryData[getTimerHistoryKey()];
    const index = records?.indexOf(editScoreDeleteRecord) ?? -1;
    if (index < 0) {
        closeEditPopup();
        return;
    }
    records.splice(index, 1);
    closeEditPopup();
    recalculateSessionStats();
    saveTimerData(); // 核心新增：删除后存档
}

function editActionFeedback(button, success) {
    if (!button) return;
    clearTimeout(button.feedbackTimer);
    button.dataset.feedback = success ? 'success' : 'error';
    button.feedbackTimer = setTimeout(() => delete button.dataset.feedback, 1400);
}

async function copyEditText(text, button) {
    try {
        await navigator.clipboard.writeText(text);
        editActionFeedback(button, true);
    } catch (error) {
        editActionFeedback(button, false);
    }
}

function copyEditScramble() {
    return copyEditText(document.getElementById('edit-scramble').innerText,
        document.getElementById('edit-copy-scramble'));
}

// 移动端切换 (新增设置选项卡与子视图双重丝滑联动)
function switchTimerTab(tabName) {
    // 核心新增：只要不是空闲状态（正在长按或计时中），一律禁止切换栏目
    if (timerState !== 'IDLE') return;
    if (document.getElementById('timer-event-popup')?.style.display === 'flex') return;

    if (!matchMedia('(max-width:768px), (pointer:coarse) and (max-width:1400px)').matches) return;

    if (!['main', 'list', 'settings', 'music'].includes(tabName)) return;
    if (tabName === 'music' && !switchSidebarTab('music')) return;

    const showMain = tabName === 'main';
    document.getElementById('timer-tab-main').classList.toggle('active-tab', showMain);
    // History and settings share one toolbar. Keep the panel active when only its content changes.
    document.getElementById('timer-tab-list').classList.toggle('active-tab', !showMain);
    for (const tab of ['main', 'list', 'settings', 'music']) {
        const button = document.getElementById('btn-tab-' + tab);
        const selected = tab === tabName;
        button.classList.toggle('active', selected);
        button.setAttribute('aria-pressed', String(selected));
    }
    if (tabName === 'list') switchSidebarTab('history');
    else if (tabName === 'settings') switchSidebarTab('settings');
    else if (showMain) window.TimerMusic?.setActive(false);
}

// ================= 计时器项目选择悬浮窗逻辑 =================
const timerOtherEvents=[
 ...[8,9,10,11,12,13].map(n=>({id:String(n).repeat(3),name:['八','九','十','十一','十二','十三'][n-8]+'阶',group:'超高阶',icon:n+'×'+n})),
 ...[
    ['maple','枫叶','ivy'], ['mirror','镜面','333_mirror_blocks'], ['gear','齿轮','gear'],
    ['redi','Redi','redi'], ['baby_fto','二阶 FTO','baby_fto'], ['fisher','移棱','fisher']
 ].map(([id,name,icon])=>({id,name,group:'异形',icon:'',iconClass:'unofficial-'+icon})),
 ...['234','2345','23456','234567'].map(orders=>{
    const lastOrder=orders.at(-1), name='2-'+lastOrder+' 阶';
    return {id:'relay2-'+lastOrder,name,selectorName:name+'连拧',group:'连拧',icon:'',iconClass:'unofficial-'+orders+'relay'};
 }),
 {id:'guildford',name:'Guildford Challenge',group:'连拧',icon:'',fullName:true},{id:'mini-guildford',name:'Mini Guildford Challenge',group:'连拧',icon:'',fullName:true}];
let timerRelayScrambles=[],timerRelayIndex=0;
function getTimerRelayEvents(id){
 if(/^relay2-[4-7]$/.test(id))return Array.from({length:Number(id.at(-1))-1},(_,i)=>String(i+2).repeat(3));
 const speed=['222','333','444','555','666','777','333oh','clock','minx','pyram','skewb','sq1'];
 return id==='guildford'?speed:id==='mini-guildford'?speed.filter(e=>!['666','777'].includes(e)):null;
}
function renderOtherTimerEventGrid() {
    const grid = document.getElementById('timer-event-grid');
    grid.replaceChildren();
    for (const group of ['超高阶', '异形', '连拧']) {
        const title = document.createElement('div');
        title.className = 'timer-smart-group-title';
        title.textContent = group;
        grid.append(title);
        for (const item of timerOtherEvents.filter(event => event.group === group)) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'chal-event-item';
            button.classList.toggle('active', timerTempEvent === item.id);
            button.classList.toggle('timer-other-project', !item.fullName);
            button.classList.toggle('timer-other-fullname', Boolean(item.fullName));
            if (!item.fullName) {
                const icon = document.createElement('span');
                icon.className = item.iconClass ? 'cubing-icon ' + item.iconClass : 'timer-other-text-icon';
                icon.setAttribute('aria-hidden', 'true');
                icon.textContent = item.icon;
                button.append(icon);
            }
            const label = document.createElement('span');
            label.textContent = item.name;
            button.append(label);
            button.onclick = () => selectTimerProject(item.id, button);
            grid.append(button);
        }
    }
}
function switchTimerRelay(direction,event){event?.stopPropagation();event?.preventDefault();if(timerState!=='IDLE'||!timerScrambleReady||!timerRelayScrambles.length)return;timerRelayIndex=(timerRelayIndex+direction+timerRelayScrambles.length)%timerRelayScrambles.length;const item=timerRelayScrambles[timerRelayIndex];renderTimerScramble(item.scramble,item.event);}
function getTimerAttemptScramble(){return getTimerRelayEvents(currentTimerEvent)?timerRelayScrambles.map(item=>item.event+': '+item.scramble.replace(/<br>/g,' ')).join('\n'):getVisibleTimerScrambleMoves();}
let timerTempEvent = '333';

function initTimer() {
    ensureTwistyPlayer().catch(error => console.warn('打乱图组件加载失败', error));
    loadTimerData();
    if (typeof syncCachedMonthlyTimerHistory === 'function') syncCachedMonthlyTimerHistory();
    restoreTimerProject();
    applyTimerMode();
    syncTimerPracticeControls();

    if (!timerHistoryData[getTimerHistoryKey()]) {
        timerHistoryData[getTimerHistoryKey()] = [];
    }

    try { recalculateSessionStats(true); } catch(e) {}
    try { generateScramble(); } catch(e) {}
    switchTimerTab('main');
}

let timerEventChevronDegrees = 0;
function setTimerEventPopupExpanded(expanded) {
    const selector = document.getElementById('timer-event-selector');
    const state = String(expanded);
    if (!selector || selector.getAttribute('aria-expanded') === state) return;
    timerEventChevronDegrees += 180;
    selector.setAttribute('aria-expanded', state);
    selector.style.setProperty('--timer-event-chevron-turn', timerEventChevronDegrees + 'deg');
}

function openTimerEventPopup() {
    document.getElementById('timer-more-dropdown').style.display = 'none';
    timerTempEvent = currentTimerEvent;
    timerTempMode = currentTimerMode;
    timerTempSmartEvent = timerSmartEvent;
    timerDraftPractice = ftoPractice;
    timerDraftOrientations = { ...ftoOrientations };
    resetTimerPracticePanel();
    renderTimerEventGrid();

    const popup = document.getElementById('timer-event-popup');
    popup.classList.remove('popup-fade-out');
    popup.style.display = 'flex';
    setTimerEventPopupExpanded(true);
    popup.querySelector('#timer-event-grid button.active')?.focus({ preventScroll: true });
}

function renderTimerEventGrid() {
    renderTimerModeChoice();
    if (timerTempMode === 'smart') {
        timerTempSmartEvent = '333';
        renderTimerPracticePicker();
        renderSmartTimerEventGrid(undefined, selectTimerProject);
        return;
    }
 if(timerTempMode==='other'){if(!timerOtherEvents.some(e=>e.id===timerTempEvent))timerTempEvent='888';renderTimerPracticePicker();renderOtherTimerEventGrid();return;}
 if(timerOtherEvents.some(e=>e.id===timerTempEvent))timerTempEvent='333';
    renderTimerPracticePicker();
    const grid = document.getElementById('timer-event-grid');
    grid.innerHTML = '';
    const excludedEvents = ['magic', 'mmagic', '333ft', 'mbf', '333mbf', '333fm'];

    eventDict.forEach(ev => {
        if (!excludedEvents.includes(ev.id)) {
            let isActive = timerTempEvent === ev.id ? 'active' : '';
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `chal-event-item ${isActive}`;
            btn.innerHTML = `<span class="cubing-icon event-${ev.id}" aria-hidden="true" style="font-size: 24px; display:block; margin-bottom:5px;"></span><span style="font-size:12px; font-weight:600;">${ev.name}</span>`;

            btn.onclick = () => selectTimerProject(ev.id, btn);
            grid.appendChild(btn);
        }
    });
}

const timerProjectScrambles=new Map();
function getTimerProjectScrambleKey() {
    return getTimerHistoryKey() + (getTimerFtoOrientation() === 'yellow-blue' ? ':yellow-blue' : '');
}
function rememberTimerProjectScramble(){
 if(currentTimerMode!=='smart'&&timerScrambleReady&&!getTimerRelayEvents(currentTimerEvent)){
 const text=getVisibleTimerScrambleMoves();
 if(text)timerProjectScrambles.set(getTimerProjectScrambleKey(),text);
 }
}
function restoreTimerProjectScramble() {
    const previousScramble = timerProjectScrambles.get(getTimerProjectScrambleKey());
    if (!previousScramble) {
        void generateScramble();
        return;
    }
    ++timerScrambleRequest;
    timerScrambleReady = true;
    renderTimerScramble(previousScramble, currentTimerEvent);
}

function selectTimerProject(id, button) {
    if (timerState !== 'IDLE') return;
    if (timerTempMode === 'smart') {
        timerTempSmartEvent = id;
        renderTimerEventGrid();
        document.querySelector('#timer-event-grid .chal-event-item.active')?.focus({ preventScroll: true });
        return;
    }
    timerTempEvent = id;
    // Keep the scroll container and its tiles intact when changing the draft selection.
    button.parentElement.querySelector('.chal-event-item.active')?.classList.remove('active');
    button.classList.add('active');
    renderTimerPracticePicker();
}

function confirmTimerEvent() {
    if (timerState !== 'IDLE') return;
    closeTimerEventPopup(undefined, true);
    applyTimerEventSelection();
}

function applyTimerEventSelection() {
    const previousMode = currentTimerMode;
    const previousScrambleKey = getTimerProjectScrambleKey();
    rememberTimerProjectScramble();
    if (isDraftFto()) {
        ftoPractice = timerDraftPractice;
        ftoOrientations = { ...timerDraftOrientations };
    }
    currentTimerMode = timerTempMode;
    if (currentTimerMode === 'smart') timerSmartEvent = timerTempSmartEvent;
    else currentTimerEvent = timerTempEvent;
    saveTimerProject(currentTimerMode, currentTimerEvent, timerSmartEvent);
    timerHistoryData[getTimerHistoryKey()] ??= [];
    applyTimerMode();
    syncTimerPracticeControls();
    if (currentTimerMode !== 'smart' && (previousMode !== currentTimerMode || previousScrambleKey !== getTimerProjectScrambleKey())) {
        restoreTimerProjectScramble();
    }
    recalculateSessionStats(true);
}

function closeTimerEventPopup(e, immediate = false) {
    if (e && e.target.id !== 'timer-event-popup') return;
    const popup = document.getElementById('timer-event-popup');
    if (!popup) return;
    setTimerEventPopupExpanded(false);
    if (immediate) {
        popup.style.display = 'none';
        popup.classList.remove('popup-fade-out');
        return;
    }
    if (popup.style.display !== 'flex' || popup.classList.contains('popup-fade-out')) return;

    popup.classList.add('popup-fade-out');
    setTimeout(() => {
        if (!popup.classList.contains('popup-fade-out')) return;
        popup.style.display = 'none';
        popup.classList.remove('popup-fade-out');
    }, 200);
}

function formatTimerOutput(ms) {
    let totalSec = Math.floor(ms / 10);
    let sec = Math.floor(totalSec / 100);
    let centi = (totalSec % 100).toString().padStart(2, '0');
    if (sec >= 60) {
        let min = Math.floor(sec / 60);
        let remSec = (sec % 60).toString().padStart(2, '0');
        return `${min}:${remSec}.${centi}`;
    }
    return `${sec}.${centi}`;
}

function startTimer(stamp = performance.now()) {
    if (!timerScrambleReady) { timerState = 'IDLE'; return; }
    stamp = nbTimerInputStamp(stamp);
    if (timerState === 'READY_INSPECTION') activeSolvePenalty = finishInspection(stamp);
    else activeSolvePenalty = '';
    timerState = 'RUNNING';
    const display = document.getElementById('timer-display');
    display.classList.remove('ready', 'waiting');
    setInspectionColor('');
    solveStartTime = stamp;

    function update() {
        if (timerState !== 'RUNNING') return;
        let elapsed = Math.floor(performance.now() - solveStartTime);
        display.innerText = formatNbRunningTime(elapsed);
        display.classList.toggle('nb-status-text', ['onlyInspection', 'hidden'].includes(uiSettings.nbDisplayMode));
        requestAnimFrameId = requestAnimationFrame(update);
    }
    requestAnimationFrame(update);
}

// SQ1 每层按 12 个 30° 单位记录；角块占两格，棱块占一格。
// 先检查斜切两端都落在块间，再真正交换两层的半圈。
function rotateSquare1Layer(layer, amount) {
    const shift = ((amount % 12) + 12) % 12;
    return shift ? layer.slice(12 - shift).concat(layer.slice(0, 12 - shift)) : layer.slice();
}

function canSliceSquare1(layer) {
    return layer[2] !== layer[3] && layer[8] !== layer[9];
}

function hasSquare1CubeShape(layer) {
    const start = layer.findIndex((piece, i) => piece !== layer[(i + 11) % 12]);
    if (start < 0) return false;
    const widths = [];
    for (let offset = 0; offset < 12;) {
        const piece = layer[(start + offset) % 12];
        let width = 1;
        while (offset + width < 12 && layer[(start + offset + width) % 12] === piece) width++;
        widths.push(width);
        offset += width;
    }
    return widths.length === 8 && widths.every((width, i) =>
        (width === 1 || width === 2) && width !== widths[(i + 1) % widths.length]);
}

function sliceSquare1(top, bottom) {
    const nextTop = top.slice(), nextBottom = bottom.slice();
    for (const slot of [9, 10, 11, 0, 1, 2]) {
        nextTop[11 - slot] = bottom[slot];
        nextBottom[11 - slot] = top[slot];
    }
    return [nextTop, nextBottom];
}

function getSquare1Scramble() {
    let top = [0, 0, 8, 1, 1, 9, 2, 2, 10, 3, 3, 11];
    let bottom = [4, 4, 12, 5, 5, 13, 6, 6, 14, 7, 7, 15];
    const moves = [];
    let variedOpeningMoves = 0;

    for (let step = 0; step < 12; step++) {
        const candidates = [];
        for (let upper = -5; upper <= 6; upper++) {
            for (let lower = -5; lower <= 6; lower++) {
                if (upper === 0 && lower === 0) continue;
                const nextTop = rotateSquare1Layer(top, upper);
                const nextBottom = rotateSquare1Layer(bottom, -lower);
                if (!canSliceSquare1(nextTop) || !canSliceSquare1(nextBottom)) continue;
                const [slicedTop, slicedBottom] = sliceSquare1(nextTop, nextBottom);
                if (step < 5 && (!hasSquare1CubeShape(slicedTop) || !hasSquare1CubeShape(slicedBottom))) continue;
                const isVaried = upper % 3 !== 0 || lower % 3 !== 0;
                if (step < 5 && step >= 3 && variedOpeningMoves < 2 && !isVaried) continue;
                if (moves.length && moves[moves.length - 1] === `(${upper},${lower})`) continue;
                candidates.push({ upper, lower, slicedTop, slicedBottom, isVaried });
            }
        }
        const move = candidates[Math.floor(Math.random() * candidates.length)];
        if (!move) throw new Error('SQ1 无法生成合法的后续斜切');
        moves.push(`(${move.upper},${move.lower})`);
        if (step < 5 && move.isVaried) variedOpeningMoves++;
        top = move.slicedTop;
        bottom = move.slicedBottom;
    }
    return moves.join(' / ') + ' /';
}

// All practice entry points share Cube Space's own local generators.
let timerScrambleReady = false, challengeScrambleReady = false, monthlyScrambleReady = false;
let currentMonthlyScramble = "";
let timerScrambleRequest = 0, challengeScrambleRequest = 0, monthlyScrambleRequest = 0;
function getScrambleByEvent(ev) { return nbScrambleEngine.getScramble(ev); }

// =========================================
// 官方打乱图组件事件映射与动态缩放补偿字典
// =========================================
function getCubingJsPuzzle(eventId) {
    const map = {
        '222': '2x2x2', '333': '3x3x3', '333oh': '3x3x3', '333bf': '3x3x3', '333fm': '3x3x3', '333mbf': '3x3x3', '333ft': '3x3x3','mirror':'3x3x3',
        '444': '4x4x4', '444bf': '4x4x4',
        '555': '5x5x5', '555bf': '5x5x5',
        '666': '6x6x6', '777': '7x7x7',
        'pyram': 'pyraminx', 'minx': 'megaminx', 'skewb': 'skewb', 'sq1': 'square1', 'clock': 'clock', 'fto': 'fto'
    };
    return map[eventId] || '3x3x3';
}

// 核心新增：专门对抗官方组件“高阶缩水”的放大补偿系数
function getScrambleZoom(eventId) {
    const zoomMap = {
        '222': 0.9,
        '333': 1.0, '333oh': 1.0, '333bf': 1.0, '333fm': 1.0, '333mbf': 1.0, '333ft': 1.0,
        '444': 1.20, '444bf': 1.20, // 四阶放大
        '555': 1.20, '555bf': 1.20, // 五阶放大
        '666': 1.20,                // 六阶放大
        '777': 1.20,                // 七阶放大
        'minx': 1.05,               // 五魔方形状特殊，稍微放大
        'pyram': 1.0,
        'sq1': 1.0,
        'fto': 1.0,
        'skewb': 1.15,
        'clock': 1.0
    };
    return zoomMap[eventId] || 1.0;
}

// Bencisco L3T: three U corners and six triangles are free. The other
// pieces stay solved. These sequences generate the 1,440 distinct L3T states.
// TCP uses the paired subset, in the grip with the unflipped triple at slot 0.
// Piece indexing cross-checked against csTimer's FTO cubie model and L3T subset.
function buildFtoPracticeScrambles() {
    const generators = [
        ["B L' B' L", [2, 0, 1], [1, 0, 1], [5, 0, 4, 2, 3, 1]],
        ["L' B L B'", [1, 2, 0], [0, 1, 1], [1, 5, 3, 4, 2, 0]],
        ["R B' R' B", [2, 0, 1], [0, 1, 1], [2, 3, 4, 5, 0, 1]],
        ["B' R B R'", [1, 2, 0], [1, 1, 0], [4, 5, 0, 1, 2, 3]],
        ["B L F L' B' L F' L'", [2, 0, 1], [0, 1, 1], [2, 1, 4, 3, 0, 5]],
        ["L F L' B L F' L' B'", [1, 2, 0], [1, 1, 0], [4, 1, 0, 3, 2, 5]],
        ["B L F' L B' L' F L'", [0, 1, 2], [0, 1, 1], [0, 4, 5, 2, 3, 1]],
        ["L F' L B L' F L' B'", [0, 1, 2], [0, 1, 1], [0, 5, 3, 4, 1, 2]],
        ["B L B' R B' R' B L'", [0, 1, 2], [0, 1, 1], [0, 4, 5, 3, 1, 2]],
        ["L B' R B R' B L' B'", [0, 1, 2], [0, 1, 1], [0, 4, 5, 3, 1, 2]],
        ["L R' L' R", [2, 0, 1], [1, 1, 0], [5, 3, 1, 2, 0, 4]],
        ["R' L R L'", [1, 2, 0], [1, 0, 1], [4, 2, 3, 1, 5, 0]],
        ["R B R' L R' L' R B'", [0, 1, 2], [1, 1, 0], [3, 4, 2, 0, 1, 5]],
        ["B R' L R L' R B' R'", [0, 1, 2], [1, 1, 0], [3, 4, 2, 0, 1, 5]],
        ["L R BR R' L' R BR' R'", [2, 0, 1], [1, 0, 1], [5, 0, 2, 3, 4, 1]],
        ["R BR R' L R BR' R' L'", [1, 2, 0], [0, 1, 1], [1, 5, 2, 3, 4, 0]],
        ["L R BR' R L' R' BR R'", [0, 1, 2], [1, 0, 1], [3, 1, 5, 2, 0, 4]],
        ["R BR' R L R' BR R' L'", [0, 1, 2], [1, 0, 1], [4, 1, 3, 0, 5, 2]],
        ["L R L' B L' B' L R'", [0, 1, 2], [1, 0, 1], [3, 1, 5, 0, 4, 2]],
        ["R L' B L B' L R' L'", [0, 1, 2], [1, 0, 1], [3, 1, 5, 0, 4, 2]],
        ["B' R' F R' B R F' R", [0, 1, 2], [0, 1, 1], [0, 4, 5, 1, 2, 3]],
        ["R' F R' B' R F' R B", [0, 1, 2], [0, 1, 1], [0, 3, 4, 5, 1, 2]],
        ["B' R' F' R B R' F R", [1, 2, 0], [0, 1, 1], [1, 5, 2, 3, 4, 0]],
        ["R' F' R B' R' F R B", [2, 0, 1], [1, 0, 1], [5, 0, 2, 3, 4, 1]],
        ["R' L' BL L' R L BL' L", [0, 1, 2], [1, 1, 0], [3, 4, 2, 1, 5, 0]],
        ["L' BL L' R' L BL' L R", [0, 1, 2], [1, 1, 0], [5, 3, 2, 0, 1, 4]],
        ["R' L' BL' L R L' BL L", [1, 2, 0], [1, 1, 0], [4, 1, 0, 3, 2, 5]],
        ["L' BL' L R' L' BL L R", [2, 0, 1], [0, 1, 1], [2, 1, 4, 3, 0, 5]]
    ];
    const keyFor = ({ corners, flips, colors }) => corners.join('') + flips.join('') + colors.join('');
    const solved = { corners: [0, 1, 2], flips: [0, 0, 0], colors: [0, 0, 0, 1, 2, 3], scramble: '' };
    const states = [solved], seen = new Set([keyFor(solved)]);
    const cases = { top: [], tcp: [] };
    for (const state of states) {
        for (const [alg, cornerSources, flipDelta, triangleSources] of generators) {
            const next = {
                corners: cornerSources.map(source => state.corners[source]),
                flips: cornerSources.map((source, index) => state.flips[source] ^ flipDelta[index]),
                colors: triangleSources.map(source => state.colors[source]),
                scramble: state.scramble ? state.scramble + ' ' + alg : alg
            };
            const key = keyFor(next);
            if (seen.has(key)) continue;
            seen.add(key);
            states.push(next);
            cases.top.push(next.scramble);
            if (!next.flips[0] && !next.colors[0] && next.colors[1] && next.colors[2]) {
                cases.tcp.push(next.scramble);
            }
        }
    }
    return cases;
}

let ftoPracticeScrambles;
const ftoPracticeDecks = new Map();
const ftoPracticeRepeatGap = 3;

function getFtoPracticeScramble(mode) {
    ftoPracticeScrambles ??= buildFtoPracticeScrambles();
    if (!ftoPracticeDecks.has(mode)) ftoPracticeDecks.set(mode, { remaining: [], recent: [] });
    const { remaining, recent } = ftoPracticeDecks.get(mode);
    if (!remaining.length) {
        remaining.push(...ftoPracticeScrambles[mode]);
        for (let index = remaining.length - 1; index > 0; index--) {
            const other = Math.floor(Math.random() * (index + 1));
            [remaining[index], remaining[other]] = [remaining[other], remaining[index]];
        }
        // Keep the last three cases out of the first three draws of the new cycle.
        const boundary = remaining.length - recent.length;
        for (let index = boundary; index < remaining.length; index++) {
            if (!recent.includes(remaining[index])) continue;
            const other = remaining.findIndex((scramble, position) => position < boundary && !recent.includes(scramble));
            [remaining[index], remaining[other]] = [remaining[other], remaining[index]];
        }
    }
    const scramble = remaining.pop();
    recent.push(scramble);
    if (recent.length > ftoPracticeRepeatGap) recent.shift();
    return scramble;
}

async function generateScramble() {
    closeNbDirectionalCards();
    if (timerState !== 'IDLE') return;
    const request = ++timerScrambleRequest, event = currentTimerEvent, key = getTimerHistoryKey(), scrambleKey = getTimerProjectScrambleKey();
    timerScrambleReady = false;
    const practice = getFtoPracticeProject(key);
    let scramble,batch;const relay=getTimerRelayEvents(event);
    try{batch=relay?await Promise.all(relay.map(async event=>({event,scramble:await getScrambleByEvent(event)}))):[];scramble=practice?getFtoPracticeScramble(key.slice(4)):relay?batch[0].scramble:await getScrambleByEvent(event);}catch(error){console.warn('打乱生成失败，保留上一条公式',error);return;}
    if(request!==timerScrambleRequest||scrambleKey!==getTimerProjectScrambleKey())return;
    timerRelayScrambles=batch;timerRelayIndex=0;timerScrambleReady=true;
    renderTimerScramble(scramble,relay?relay[0]:event);
}
function getVisibleTimerScrambleMoves() {
    const text = document.getElementById('scramble-text');
    return (text.querySelector('.timer-scramble-moves') || text).innerText;
}

function renderTimerScramble(scramble,displayEvent){
    const relay=getTimerRelayEvents(currentTimerEvent);const navigation=document.getElementById('timer-relay-navigation');document.querySelector('#timer-tab-main .scramble-container').appendChild(navigation);navigation.hidden=!relay;
    if(relay){const current=document.getElementById('timer-relay-current'),icon=document.createElement('span'),name=document.createElement('span');icon.className='cubing-icon event-'+displayEvent;icon.setAttribute('aria-hidden','true');name.textContent=eventDict.find(e=>e.id===displayEvent)?.name||displayEvent;current.replaceChildren(icon,name);}
    const text = document.getElementById('scramble-text');
    const orientation = displayEvent === 'fto' ? getTimerFtoOrientation() : 'standard';
    if (orientation === 'yellow-blue') {
        const label = document.createElement('span');
        label.className = 'timer-scramble-grip';
        label.textContent = '黄顶蓝前：';
        const moves = document.createElement('span');
        moves.className = 'timer-scramble-moves';
        moves.textContent = scramble;
        text.replaceChildren(label, moves);
    } else {
        text.innerHTML = displayEvent === 'minx' ? timerScrambleLines(scramble, displayEvent).replaceAll('\n', '<br>') : scramble;
    }
    document.getElementById('timer-page').classList.toggle('long-scramble',
        ['555', '666', '777', 'minx'].includes(currentTimerEvent) || scramble.replace(/<[^>]*>/g, '').length > 260);

    // 同步更新右下角打乱图
    const displayEl = document.getElementById('timer-scramble-display');
    const unsupported=timerOtherEvents.some(e=>e.id===currentTimerEvent)&&!getTimerRelayEvents(currentTimerEvent);const panel=document.getElementById('timer-scramble-draw-panel');if(panel)panel.hidden=unsupported;
    if(displayEl&&!unsupported)void updateTimerDiagram('timer-scramble-display',getFtoDiagramScramble(scramble,orientation),displayEvent);else timerDiagramJobs.get('timer-scramble-display')?.controller.abort();
}

const timerDiagramJobs = new Map();

async function waitForTimerDiagramValue(signal, read) {
    while (true) {
        signal.throwIfAborted();
        const value = await read();
        if (value) return value;
        // The component can publish its scene wrapper without changing the DOM.
        await new Promise(resolve => setTimeout(resolve, 60));
    }
}

async function renderTimerDiagram(id, scramble, event, signal) {
    await ensureTwistyPlayer();
    signal.throwIfAborted();
    const existing = document.getElementById(id);
    const reuseFto = event === 'fto' && existing.dataset.fto2dReady === 'true';
    const player = reuseFto ? existing : document.createElement('twisty-player');
    player.id = id;
    player.dataset.diagramPending = '';
    if (!reuseFto) {
        player.setAttribute('control-panel', 'none');
        player.setAttribute('background', 'none');
        player.setAttribute('puzzle', getCubingJsPuzzle(event));
        player.setAttribute('visualization', '2D');
        player.style.cssText = existing.style.cssText;
        player.style.transform = 'scale(' + getScrambleZoom(event) + ')';
    }
    player.setAttribute('alg', String(scramble).replace(/<br\s*\/?>/gi, ' '));
    player.timestamp = 'end';
    if (!reuseFto) existing.replaceWith(player);
    const model = await waitForTimerDiagramValue(signal, () => player.experimentalModel);
    const parsed = await model.puzzleAlg.get();
    signal.throwIfAborted();
    if (parsed.issues.errors.length) throw new Error('打乱内容无法绘图');
    const position = await model.legacyPosition.get();
    signal.throwIfAborted();
    const scene = await waitForTimerDiagramValue(signal, () => player.contentWrapper?.querySelector('twisty-2d-scene-wrapper'));
    const wrapper = await waitForTimerDiagramValue(signal, () => scene.currentTwisty2DPuzzleWrapper?.());
    const puzzle = await wrapper.twisty2DPuzzle();
    signal.throwIfAborted();
    puzzle.svgWrapper.draw(position.pattern);
    if (event === 'fto') player.dataset.fto2dReady = 'true';
    signal.throwIfAborted();
    return player;
}

async function updateTimerDiagram(id, scramble, event) {
    timerDiagramJobs.get(id)?.controller.abort();
    const initial = document.getElementById(id);
    if (!initial) return;
    const controller = new AbortController();
    timerDiagramJobs.set(id, { controller });
    const parent = initial.parentElement;
    let status = parent.querySelector('.timer-diagram-status');
    if (!status) {
        status = document.createElement('button');
        status.type = 'button';
        status.className = 'timer-diagram-status';
        parent.append(status);
    }
    initial.dataset.diagramPending = '';
    status.hidden = false;
    status.disabled = true;
    status.setAttribute('aria-label', '正在加载打乱图');
    const spinner = document.createElement('span');
    spinner.className = 'spinner timer-diagram-spinner';
    status.replaceChildren(spinner);
    status.onclick = () => void updateTimerDiagram(id, scramble, event);

    for (let attempt = 0; attempt < 2 && !controller.signal.aborted; attempt++) {
        const attemptController = new AbortController();
        const signal = attemptController.signal;
        const cancelAttempt = () => attemptController.abort();
        controller.signal.addEventListener('abort', cancelAttempt, { once: true });
        let timeout, abort;
        try {
            const interrupted = new Promise((_, reject) => {
                abort = () => reject(signal.reason);
                signal.addEventListener('abort', abort, { once: true });
                timeout = setTimeout(() => attemptController.abort(new Error('打乱图加载超时')), 9000);
            });
            const player = await Promise.race([renderTimerDiagram(id, scramble, event, signal), interrupted]);
            signal.throwIfAborted();
            delete player.dataset.diagramPending;
            status.hidden = true;
            return;
        } catch (error) {
            if (controller.signal.aborted) return;
            if (attempt === 1) {
                status.removeAttribute('aria-label');
                status.textContent = '打乱图加载失败，点击重试';
                status.disabled = false;
                console.warn('打乱图加载失败', error);
                return;
            }
        } finally {
            clearTimeout(timeout);
            signal.removeEventListener('abort', abort);
            controller.signal.removeEventListener('abort', cancelAttempt);
            attemptController.abort();
        }
    }
}

// ================= 空格键与右键监听控制 =================
document.addEventListener('keydown', (e) => {
    const activePage = document.querySelector('.page-container.active');
    if (!activePage || activePage.id !== 'timer-page') return;
    if (e.isComposing || (e.key !== 'Escape' && e.target.closest?.('#nb-manual-modal .manual-score-desktop'))) return;
    if (document.getElementById('timer-group-stats-popup').style.display === 'flex') {
        if (e.key === 'Escape') { e.preventDefault(); closeTimerGroupStats(); }
        return;
    }
    if (document.getElementById('timer-sort-dialog').open || document.getElementById('avg-details-popup').style.display === 'flex') return;
    if (['timer-import-modal', 'timer-export-modal', 'timer-db-result-modal'].some(id => document.getElementById(id)?.style.display === 'flex')) return;
    if (e.target.closest?.('#timer-history-list, #timer-history-scrollbar, #sidebar-view-music, #font-size-slider, #scramble-size-slider, #nb-start-delay, .timer-bottom-bar button, .desktop-sidebar-nav button')) return;
    if (currentTimerMode === 'smart') return;
    if (!timerScrambleReady && timerState === 'IDLE' && e.code !== 'ArrowRight') return;

    // 👇 核心升级：如果确认卡片在屏幕上，敲击【任意键】直接记录成绩并关闭卡片！
    const postModal = document.getElementById('post-solve-modal');
    if (postModal && postModal.style.display === 'flex') {
        e.preventDefault();
        if (!e.repeat) confirmPostSolve(); // 长按停表键不能连带确认
        return;
    }

    const directionalCardOpen = ['nb-manual-modal','nb-delete-last-modal','nb-edit-last-modal'].some(id=>document.getElementById(id)?.style.display==='flex');
    if (directionalCardOpen && e.code === 'Escape') { e.preventDefault(); closeNbDirectionalCards(); return; }
    if (directionalCardOpen && e.code === 'Space') { e.preventDefault(); return; }

    const softwareTiming = nbTimerSource() === 'timer';
    if (softwareTiming && uiSettings.inspection && timerState === 'IDLE' && e.code === 'Space' && !e.repeat && !e.target.closest('input, textarea, select, button, [contenteditable="true"]')) {
        e.preventDefault();
        pendingInspectionKey = 'Space';
        setInspectionColor('inspection-arming');
        return;
    }
    if (softwareTiming && uiSettings.inspection && timerState === 'OBSERVING' && e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        beginNbTimerHold(e, true);
        return;
    }

    if (timerState === 'IDLE') {
        if (e.code.startsWith('Arrow') && !nbGestureEnabled(e.code.slice(5).toLowerCase())) return;
        if (e.code === 'ArrowRight') {
            e.preventDefault();
            if(e.repeat) return;
            generateScramble();
            return;
        }
        if (e.code === 'ArrowDown') {
            e.preventDefault();
            openNbManualInput();
            return;
        }
        if (e.code === 'ArrowLeft') {
            e.preventDefault();
            openNbDeleteLast();
            return;
        }
        if (e.code === 'ArrowUp') {
            e.preventDefault();
            openNbEditLast();
            return;
        }
        if (softwareTiming && e.code === 'Space') {
            e.preventDefault();
            if (document.activeElement) document.activeElement.blur();
            if (e.repeat) return;
            beginNbTimerHold(e);
        }
    } else if (softwareTiming && timerState === 'RUNNING' && e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        stopTimer(nbTimerInputStamp(e));
    }
});

document.addEventListener('keyup', (e) => {
    const activePage = document.querySelector('.page-container.active');
    if (!activePage || activePage.id !== 'timer-page') return;
    if (document.getElementById('timer-group-stats-popup').style.display === 'flex') return;
    if (document.getElementById('timer-sort-dialog').open || document.getElementById('avg-details-popup').style.display === 'flex') return;
    if (['timer-import-modal', 'timer-export-modal', 'timer-db-result-modal'].some(id => document.getElementById(id)?.style.display === 'flex')) return;
    if (e.target.closest?.('#timer-history-list, #timer-history-scrollbar, #sidebar-view-music, .timer-bottom-bar button, .desktop-sidebar-nav button')) return;
    if (currentTimerMode === 'smart' || nbTimerSource() !== 'timer') return;
    if (!timerScrambleReady && timerState === 'IDLE') return;
    if (uiSettings.inspection && timerState === 'IDLE' && pendingInspectionKey === 'Space' && e.code === 'Space') {
        pendingInspectionKey = null;
        beginInspection(nbTimerInputStamp(e));
        return;
    }
    if (e.code === 'Space') {
        resolveNbTimerHold(e);
        const display = document.getElementById('timer-display');
        if (timerState === 'WAITING_INSPECTION') {
            clearTimeout(timerHoldTimeout);
            timerState = 'OBSERVING';
            setInspectionColor('inspecting');
            return;
        }
        if (timerState === 'READY_INSPECTION') {
            startTimer(nbTimerInputStamp(e));
            return;
        }
        if (timerState === 'WAITING') {
            clearTimeout(timerHoldTimeout);
            timerState = 'IDLE';
            display.classList.remove('waiting');
        } else if (timerState === 'READY') {
            startTimer(nbTimerInputStamp(e));
        }
    }
});

// =======================================================
// 手机端：限定区域内的滑动切打乱/弹出卡片与长按屏幕计时逻辑 (NB Timer)
// =======================================================
let touchStartX = 0;
let touchStartY = 0;
let nbSwipeAction = null;
let nbHardwareSwipeTouch = null;
const isScrollableTimerScrambleTouch = target => {
    const text = target.closest?.('#scramble-text');
    return text && text.scrollHeight > text.clientHeight + 1;
};

document.getElementById('timer-tab-main').addEventListener('touchstart', (e) => {
    const activePage = document.querySelector('.page-container.active');
    if (!activePage || activePage.id !== 'timer-page') return;
    if (currentTimerMode === 'smart') return;
    if (!timerScrambleReady && timerState === 'IDLE') return;
    if (e.target.closest?.('#timer-relay-navigation, .timer-diagram-status')) return;
    if (isScrollableTimerScrambleTouch(e.target)) return;

    // 👇 绝对防御：如果确认卡片在屏幕上，强行没收所有触摸指令！
    const postModal = document.getElementById('post-solve-modal');
    if (postModal && postModal.style.display === 'flex') return;

    const isTimerArea = e.target.closest('#timer-tab-main');
    if (!isTimerArea) return;

    touchStartX = e.changedTouches[0].screenX;
    touchStartY = e.changedTouches[0].screenY;
    nbSwipeAction = null;
    nbHardwareSwipeTouch = null;

    if (nbTimerSource() !== 'timer') {
        if (timerState === 'IDLE' && e.touches.length === 1 && !e.target.closest('button, input, textarea, select, a')) {
            nbHardwareSwipeTouch = e.changedTouches[0].identifier;
        }
        return;
    }

    if (timerState === 'RUNNING') {
        if(e.cancelable) e.preventDefault();
        stopTimer(nbTimerInputStamp(e));
        return;
    }

    if (timerState === 'IDLE') {
        if (uiSettings.inspection) {
            touchWasIdle = true;
            setInspectionColor('inspection-arming');
            return;
        }
        beginNbTimerHold(e);
    } else if (uiSettings.inspection && timerState === 'OBSERVING') {
        beginNbTimerHold(e, true);
    }
}, { passive: false });

document.getElementById('timer-tab-main').addEventListener('touchmove', (e) => {
    const activePage = document.querySelector('.page-container.active');
    if (!activePage || activePage.id !== 'timer-page') return;
    if (currentTimerMode === 'smart') return;
    if (!timerScrambleReady && timerState === 'IDLE') return;
    if (isScrollableTimerScrambleTouch(e.target)) return;
    const isTimerArea = e.target.closest('#timer-tab-main');
    const hardwareTiming = nbTimerSource() !== 'timer';
    const touch = e.changedTouches[0];
    const hardwareSwipe = hardwareTiming && nbHardwareSwipeTouch !== null &&
        nbHardwareSwipeTouch === touch.identifier && timerState === 'IDLE';

    if (isTimerArea && (hardwareTiming ? hardwareSwipe :
        timerState === 'WAITING' || timerState === 'READY' || timerState === 'WAITING_INSPECTION' || timerState === 'READY_INSPECTION' || touchWasIdle)) {
        let currentX = touch.screenX;
        let currentY = touch.screenY;

        // 扩充四个方向的判定
        if (currentX - touchStartX > 50) {
            nbSwipeAction = 'right';
        } else if (currentX - touchStartX < -50) {
            nbSwipeAction = 'left';
        } else if (currentY - touchStartY > 50) {
            nbSwipeAction = 'down';
        } else if (currentY - touchStartY < -50) {
            nbSwipeAction = 'up';
        }

        // 判定发生滑动，立即中断长按状态并恢复原色
        if (nbSwipeAction && !hardwareTiming) {
            clearTimeout(timerHoldTimeout);
            timerHoldReadyAt = null;
            if (timerState === 'WAITING_INSPECTION' || timerState === 'READY_INSPECTION') timerState = 'OBSERVING';
            else if (!touchWasIdle) timerState = 'IDLE';
            touchWasIdle = false;
            document.getElementById('timer-display').classList.remove('waiting', 'ready');
            if (uiSettings.inspection) setInspectionColor(timerState === 'OBSERVING' ? 'inspecting' : '');
        }

        if(e.cancelable) e.preventDefault();
    }
}, { passive: false });

document.addEventListener('touchend', (e) => {
    const activePage = document.querySelector('.page-container.active');
    if (!activePage || activePage.id !== 'timer-page') return;
    if (currentTimerMode === 'smart') return;
    if (!timerScrambleReady && timerState === 'IDLE') return;
    if (isScrollableTimerScrambleTouch(e.target)) return;
    const isTimerArea = e.target.closest('#timer-tab-main');
    const hardwareTiming = nbTimerSource() !== 'timer';
    if (hardwareTiming) {
        if (nbHardwareSwipeTouch === null || nbHardwareSwipeTouch !== e.changedTouches[0].identifier) return;
        nbHardwareSwipeTouch = null;
        if (!isTimerArea || timerState !== 'IDLE' || document.getElementById('post-solve-modal').style.display === 'flex') {
            nbSwipeAction = null;
            return;
        }
    }

    if (!isTimerArea) {
        if (timerState === 'WAITING' || timerState === 'READY' || timerState === 'WAITING_INSPECTION' || timerState === 'READY_INSPECTION') {
            clearTimeout(timerHoldTimeout);
            timerHoldReadyAt = null;
            timerState = uiSettings.inspection ? 'OBSERVING' : 'IDLE';
            document.getElementById('timer-display').classList.remove('waiting', 'ready');
        }
        touchWasIdle = false;
        if (uiSettings.inspection) setInspectionColor(timerState === 'OBSERVING' ? 'inspecting' : '');
        return;
    }

    const swipeAction = nbSwipeAction;
    nbSwipeAction = null;
    if (swipeAction && !nbGestureEnabled(swipeAction)) return;
    if (swipeAction === 'right') {
        touchWasIdle = false;
        generateScramble();
        return;
    } else if (swipeAction === 'down') {
        touchWasIdle = false;
        openNbManualInput();
        return;
    } else if (swipeAction === 'left') {
        touchWasIdle = false;
        openNbDeleteLast();
        return;
    } else if (swipeAction === 'up') {
        touchWasIdle = false;
        openNbEditLast();
        return;
    }

    if (hardwareTiming) return;
    const display = document.getElementById('timer-display');
    if (touchWasIdle && uiSettings.inspection && timerState === 'IDLE') {
        touchWasIdle = false;
        beginInspection(nbTimerInputStamp(e));
        return;
    }
    resolveNbTimerHold(e);
    if (timerState === 'WAITING_INSPECTION') {
        clearTimeout(timerHoldTimeout);
        timerState = 'OBSERVING';
        setInspectionColor('inspecting');
        return;
    }
    if (timerState === 'READY_INSPECTION') {
        if (e.cancelable) e.preventDefault();
        startTimer(nbTimerInputStamp(e));
        return;
    }
    if (timerState === 'WAITING') {
        clearTimeout(timerHoldTimeout);
        timerState = 'IDLE';
        display.classList.remove('waiting');
    } else if (timerState === 'READY') {
        if(e.cancelable) e.preventDefault();
        startTimer(nbTimerInputStamp(e));
    }
}, { passive: false });

document.addEventListener('touchcancel', (e) => {
    if (!document.getElementById('timer-page').classList.contains('active') || currentTimerMode === 'smart' || !e.target.closest('#timer-tab-main')) return;
    nbSwipeAction = null;
    nbHardwareSwipeTouch = null;
    if (nbTimerSource() !== 'timer') return;
    clearTimeout(timerHoldTimeout);
    timerHoldReadyAt = null;
    if (touchWasIdle) {
        touchWasIdle = false;
        setInspectionColor('');
    } else if (timerState === 'WAITING_INSPECTION' || timerState === 'READY_INSPECTION') {
        timerState = 'OBSERVING';
        setInspectionColor('inspecting');
    } else if (timerState === 'WAITING' || timerState === 'READY') {
        timerState = 'IDLE';
        document.getElementById('timer-display').classList.remove('waiting', 'ready');
    }
}, { passive: false });


// =======================================================
// 手机端专属：巅峰月赛滑动防误触与卡片触发
// =======================================================
let monthlyTimerTouchId = null;
let monthlyHoldReadyAt = null;

function monthlyTimingAvailable() {
    return document.getElementById('monthly-timer-page').classList.contains('active')
        && monthlyScrambleReady && !monthlyHasFinished && !isMonthlyManualOpen()
        && document.getElementById('monthly-penalty-modal').style.display !== 'flex'
        && document.getElementById('monthly-exit-modal').style.display !== 'flex';
}

function beginMonthlyHold(event) {
    monthlyHoldReadyAt = nbTimerInputStamp(event) + getNbStartDelayMs();
    const display = document.getElementById('monthly-timer-display');
    monthlyTimerState = 'WAITING';
    display.classList.add('waiting');
    const markReady = () => {
        if (monthlyTimerState !== 'WAITING') return;
        monthlyTimerState = 'READY';
        display.classList.replace('waiting', 'ready');
    };
    const remaining = monthlyHoldReadyAt - performance.now();
    if (remaining <= 0) markReady();
    else monthlyHoldTimeout = setTimeout(markReady, remaining);
}

function cancelMonthlyHold() {
    if (monthlyTimerState !== 'WAITING' && monthlyTimerState !== 'READY') return;
    clearTimeout(monthlyHoldTimeout);
    monthlyHoldReadyAt = null;
    monthlyTimerState = 'IDLE';
    document.getElementById('monthly-timer-display').classList.remove('waiting', 'ready');
}

function releaseMonthlyHold(event) {
    if (monthlyTimerState !== 'WAITING' && monthlyTimerState !== 'READY') return;
    const releasedAt = nbTimerInputStamp(event);
    const ready = monthlyHoldReadyAt !== null && releasedAt >= monthlyHoldReadyAt;
    cancelMonthlyHold();
    if (ready && monthlyTimingAvailable()) {
        if (event.cancelable) event.preventDefault();
        startMonthlyTimer(releasedAt);
    }
}

const monthlyTimingSurface = document.getElementById('monthly-timer-main-area');
monthlyTimingSurface.addEventListener('touchstart', (e) => {
    if (!monthlyTimingAvailable() || e.target.closest('.monthly-timer-actions, .timer-diagram-status')) return;
    if (monthlyTimerState === 'RUNNING') {
        if (e.cancelable) e.preventDefault();
        stopMonthlyTimer();
    } else if (monthlyTimerState === 'IDLE') {
        const scramble = e.target.closest('#monthly-scramble-text');
        if (scramble && scramble.scrollHeight > scramble.clientHeight) return;
        monthlyTimerTouchId = e.changedTouches[0].identifier;
        beginMonthlyHold(e);
    }
}, { passive: false });

function isMonthlyTimingTouch(event) {
    return monthlyTimerTouchId !== null
        && Array.from(event.changedTouches).some(touch => touch.identifier === monthlyTimerTouchId);
}

monthlyTimingSurface.addEventListener('touchmove', (e) => {
    if (isMonthlyTimingTouch(e) && e.cancelable) e.preventDefault();
}, { passive: false });

document.addEventListener('touchend', (e) => {
    if (!isMonthlyTimingTouch(e)) return;
    monthlyTimerTouchId = null;
    releaseMonthlyHold(e);
}, { passive: false });

document.addEventListener('touchcancel', (e) => {
    if (!isMonthlyTimingTouch(e)) return;
    monthlyTimerTouchId = null;
    cancelMonthlyHold();
});

// =========================================
// NB Challenge 核心逻辑引擎 (含独立赛点/胜利特写系统)
// =========================================
let chalScoreTop = 0;
let chalScoreBottom = 0;
let chalState = 'IDLE';
let chalTopPressed = false;
let chalBottomPressed = false;
let chalTopState = 'IDLE';
let chalBottomState = 'IDLE';
let chalHoldTimeout = null;
let chalStartTime = 0;
let chalAnimFrame = null;
let chalTopTime = 0;
let chalBottomTime = 0;
let chalRoundHandicapSide = 'none';
let chalRoundHandicapMs = 0;
let chalCurrentEvent = '333';
let chalHasInit = false;

// 游戏规则参数 (独立赛点与胜利标记)
let chalWinScore = 11;
let chalHasWinner = false;
let matchPointShownTop = false;
let matchPointShownBottom = false;
let chalAlertTimer = null;

function initChallenge() {
    if (!chalHasInit) {
        updateChallengeScores();
        generateChallengeScramble();
        chalHasInit = true;
    }
    if (!challengeScrambleObserver) {
        challengeScrambleObserver = new ResizeObserver(updateChallengeScrambleBounds);
        ['top', 'bottom'].forEach(side => {
            challengeScrambleObserver.observe(document.getElementById(`challenge-${side}-area`));
            challengeScrambleObserver.observe(document.getElementById(`challenge-timer-${side}`));
            challengeScrambleObserver.observe(document.getElementById(`challenge-scramble-${side}`));
            challengeScrambleObserver.observe(document.getElementById(`challenge-scramble-${side}-after`));
        });
    }
    requestAnimationFrame(updateChallengeScrambleBounds);
}

function getChallengeHandicapLabel() {
    return `（+${(chalRoundHandicapMs / 1000).toFixed(2).replace(/\.?0+$/, '')}）`;
}

function showChallengeHandicap() {
    for (const side of ['top', 'bottom']) {
        const suffix = document.getElementById(`challenge-handicap-${side}`);
        suffix.hidden = side !== chalRoundHandicapSide || !chalRoundHandicapMs;
        suffix.textContent = suffix.hidden ? '' : getChallengeHandicapLabel();
    }
}

let challengeScrambleObserver = null;
let challengeScrambleTokens = [];
let challengeScrambleIsMinx = false;
let challengeRenderedEvent = null;
const challengeScrambleHistory = [];
let challengeScrambleIndex = -1;

function renderChallengeScramble(tokens) {
    return challengeScrambleIsMinx
        ? tokens.map(group => `<span class="challenge-minx-group">${group}</span>`).join('')
        : tokens.join(' ');
}

function updateChallengeScrambleBounds() {
    if (chalCategory === 'smart') return;
    const mobile = window.matchMedia('(max-width: 768px), (pointer: coarse) and (max-width: 1400px)').matches;
    const pageStyle = getComputedStyle(document.getElementById('challenge-page'));
    const scrambleSize = getChallengeFontSize(pageStyle, 'scramble');
    ['top', 'bottom'].forEach(side => {
        const half = document.getElementById(`challenge-${side}-area`);
        const timer = document.getElementById(`challenge-timer-${side}`);
        const timerTop = timer.parentElement.offsetTop;
        if (!half.clientHeight) return;
        const before = document.getElementById(`challenge-scramble-${side}`);
        const after = document.getElementById(`challenge-scramble-${side}-after`);
        const navigation = half.querySelector('.challenge-scramble-navigation');
        const navigationSpace = navigation.offsetHeight ? navigation.offsetHeight + 4 : 0;
        const fullContent = renderChallengeScramble(challengeScrambleTokens);
        if (before.innerHTML !== fullContent) before.innerHTML = fullContent;
        if (after.innerHTML) after.innerHTML = '';
        if (mobile) {
            const edge = 12;
            const gap = 8;
            const timerBottom = timerTop + timer.offsetHeight;
            const beforeRoom = timerTop - gap - edge - navigationSpace;
            const afterRoom = half.clientHeight - edge - gap - timerBottom;
            function setSize(size) {
                before.style.fontSize = after.style.fontSize = size + 'px';
            }
            setSize(scrambleSize);
            const split = before.offsetHeight > beforeRoom;
            if (split) {
                const available = Math.max(1, beforeRoom) + Math.max(1, afterRoom);
                const cut = Math.max(1, Math.min(challengeScrambleTokens.length - 1,
                    Math.round(challengeScrambleTokens.length * Math.max(1, beforeRoom) / available)));
                before.innerHTML = renderChallengeScramble(challengeScrambleTokens.slice(0, cut));
                after.innerHTML = renderChallengeScramble(challengeScrambleTokens.slice(cut));
                const fits = () => before.offsetHeight <= beforeRoom && after.offsetHeight <= afterRoom;
                if (!fits()) {
                    let low = Math.min(10, scrambleSize);
                    let high = scrambleSize;
                    while (high - low > .5) {
                        const size = (low + high) / 2;
                        setSize(size);
                        if (fits()) low = size;
                        else high = size;
                    }
                    setSize(low);
                }
            }
            before.style.top = edge + 'px';
            after.style.top = split ? Math.max(timerBottom + gap, half.clientHeight - edge - after.offsetHeight) + 'px' : '';
        } else {
            before.style.fontSize = after.style.fontSize = '';
            before.style.top = side === 'top'
                ? `${half.clientHeight - before.offsetHeight - 16 - navigationSpace}px`
                : '16px';
            after.style.top = '';
        }
        navigation.style.top = `${before.offsetTop + before.offsetHeight + 4}px`;
    });
}

function exitChallenge() {
    if (chalState === 'RUNNING') return;
    goBack();
}

async function generateChallengeScramble() {
    if (chalState === 'RUNNING' || chalCategory === 'smart') return;
    const request = ++challengeScrambleRequest, event = chalCurrentEvent;
    challengeScrambleReady = false;
    let scramble;
    try { scramble = await getScrambleByEvent(event); }
    catch (error) {
        if (request === challengeScrambleRequest && event === challengeRenderedEvent) challengeScrambleReady = true;
        console.warn('挑战打乱生成失败', error);
        return;
    }
    if (request !== challengeScrambleRequest || event !== chalCurrentEvent) return;
    challengeScrambleReady = true;
    challengeRenderedEvent = event;
    challengeScrambleIsMinx = chalCurrentEvent === 'minx';
    const tokens = challengeScrambleIsMinx
        ? timerScrambleLines(scramble, 'minx').split('\n')
        : scramble.replace(/<br\s*\/?\s*>/gi, ' ').trim().split(/\s+/);
    challengeScrambleHistory.push(tokens);
    showChallengeScramble(challengeScrambleHistory.length - 1);
}

function showChallengeScramble(index) {
    challengeScrambleIndex = index;
    challengeScrambleTokens = challengeScrambleHistory[index];
    document.querySelectorAll('.challenge-scramble-previous').forEach(button => { button.disabled = index === 0; });
    ['top', 'bottom'].forEach(side => {
        const before = document.getElementById(`challenge-scramble-${side}`);
        const after = document.getElementById(`challenge-scramble-${side}-after`);
        [before, after].forEach(element => element.classList.toggle('minx-grid', challengeScrambleIsMinx));
        before.innerHTML = renderChallengeScramble(challengeScrambleTokens);
        after.innerHTML = '';
    });
    requestAnimationFrame(updateChallengeScrambleBounds);
}

function updateChallengeScores() {
    const segments = {
        a: '3,1.5 4.5,0 13.5,0 15,1.5 13.5,3 4.5,3',
        b: '16.5,3 18,4.5 18,12.5 16.5,14 15,12.5 15,4.5',
        c: '16.5,16 18,17.5 18,25.5 16.5,27 15,25.5 15,17.5',
        d: '3,28.5 4.5,27 13.5,27 15,28.5 13.5,30 4.5,30',
        e: '1.5,16 3,17.5 3,25.5 1.5,27 0,25.5 0,17.5',
        f: '1.5,3 3,4.5 3,12.5 1.5,14 0,12.5 0,4.5',
        g: '3,15 4.5,13.5 13.5,13.5 15,15 13.5,16.5 4.5,16.5'
    };
    const digitSegments = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgecd', 'abc', 'abcdefg', 'abfgcd'];
    const renderScore = (value, flipped) => String(value).split('').map(char => {
        const active = digitSegments[Number(char)] || 'g';
        const shapes = [...active].map(key => `<polygon points="${segments[key]}"/>`).join('');
        return `<svg viewBox="0 0 18 30" aria-hidden="true" focusable="false"><g transform="${flipped ? 'rotate(180 9 15)' : ''}">${shapes}</g></svg>`;
    }).join('');
    [['top', chalScoreTop], ['bottom', chalScoreBottom]].forEach(([side, value]) => {
        const element = document.getElementById(`challenge-score-${side}`);
        element.innerHTML = renderScore(value, side === 'top');
        element.setAttribute('role', 'img');
        element.setAttribute('aria-label', String(value));
    });
}

// ============== 更多下拉菜单逻辑 ==============
function toggleChalMore(e) {
    e.stopPropagation();
    const menu = document.getElementById('chal-more-dropdown');
    menu.style.display = menu.style.display === 'block' ? 'none' : 'block';
}

// 拦截全局点击，点击空白处自动收起各种菜单
document.addEventListener('click', (e) => {
    // 拦截普通 Timer 的更多菜单
    const timerMenu = document.getElementById('timer-more-dropdown');
    if (timerMenu && timerMenu.style.display === 'block' && !e.target.closest('.btn-more') && !e.target.closest('#timer-more-dropdown')) {
        timerMenu.style.display = 'none';
    }
    // 拦截 Challenge 的更多菜单：只要点击的不是“更多”按钮本身，也不是菜单内部，就立刻关闭
    const chalMenu = document.getElementById('chal-more-dropdown');
    if (chalMenu && chalMenu.style.display === 'block' && !e.target.closest('.chal-more-btn') && !e.target.closest('#chal-more-dropdown')) {
        chalMenu.style.display = 'none';
    }
});

// ============== 弹窗设置面板 ==============
const challengeFontControls = [
    {id: 'scramble', label: '打乱公式', key: 'chalScrambleSizePx', min: 12, max: 30},
    {id: 'timer', label: '计时器', key: 'chalTimerSizePx', min: 40, max: 120}
];

function getChallengeFontSize(style, id) {
    return parseFloat(style.getPropertyValue(`--chal-${id}-preview-size`))
        || parseFloat(style.getPropertyValue(`--chal-${id}-size`))
        || parseFloat(style.getPropertyValue(`--chal-${id}-default-size`));
}

function applyChallengeFontSizes() {
    const page = document.getElementById('challenge-page');
    for (const {id, key, min, max} of challengeFontControls) {
        const size = uiSettings[key];
        const property = `--chal-${id}-size`;
        if (Number.isFinite(size) && size > 0) page.style.setProperty(property, `${Math.min(max, Math.max(min, size))}px`);
        else page.style.removeProperty(property);
    }
}


function configureChallengeFontPreview(modal, body, confirm) {
    const page = document.getElementById('challenge-page');
    const pageStyle = getComputedStyle(page);
    const pending = {};
    body.innerHTML = challengeFontControls.map(({id, label, min, max}) => {
        const value = Math.round(getChallengeFontSize(pageStyle, id));
        const inputId = 'chal-' + id + '-size-input';
        return `<div class="chal-font-row">
            <label for="${inputId}">${label}</label>
            <div class="ce-stepper">
                <button type="button" data-step="-1" aria-label="缩小${label}字号">−</button>
                <input type="number" id="${inputId}" min="${min}" max="${max}" step="1" value="${value}" inputmode="numeric" aria-describedby="chal-font-unit">
                <button type="button" data-step="1" aria-label="增大${label}字号">+</button>
            </div>
        </div>`;
    }).join('') + '<span id="chal-font-unit" hidden>单位为像素</span>';
    modal.classList.add('challenge-font-preview');
    for (const {id, key, min, max} of challengeFontControls) {
        const input = document.getElementById('chal-' + id + '-size-input');
        const buttons = [...input.parentElement.querySelectorAll('button')];
        const updateButtons = value => {
            buttons[0].disabled = value <= min;
            buttons[1].disabled = value >= max;
        };
        const setValue = value => {
            const size = Math.min(max, Math.max(min, Math.round(value)));
            input.value = size;
            pending[key] = size;
            updateButtons(size);
            page.style.setProperty('--chal-' + id + '-preview-size', size + 'px');
            updateChallengeScrambleBounds();
        };
        const initial = input.valueAsNumber;
        updateButtons(initial);
        for (const button of buttons) {
            button.onclick = () => setValue((input.valueAsNumber || pending[key] || initial) + Number(button.dataset.step));
        }
        input.oninput = () => {
            if (input.validity.valid && Number.isFinite(input.valueAsNumber)) setValue(input.valueAsNumber);
        };
        input.onblur = () => setValue(input.valueAsNumber || pending[key] || initial);
    }
    confirm.onclick = () => {
        Object.assign(uiSettings, pending);
        applyChallengeFontSizes();
        saveTimerOptionsOnly();
        closeChalSettings();
    };
}

function openChalSettingsModal(type) {
    closeChalSettings();
    document.getElementById('chal-more-dropdown').style.display = 'none';
    const titleEl = document.getElementById('chal-settings-title');
    const bodyEl = document.getElementById('chal-settings-body');
    const confirmBtn = document.getElementById('chal-settings-confirm');

    if (type === 'clear') {
        titleEl.innerText = '清空比分';
        bodyEl.innerHTML = '<p class="chal-clear-message">是否确认清空当前比分？</p>';
        confirmBtn.onclick = () => {
            chalScoreTop = 0; chalScoreBottom = 0;
            // 核心修复：清空比分时重置所有状态
            chalHasWinner = false;
            ChallengeSmart.resetMatch();
            matchPointShownTop = false;
            matchPointShownBottom = false;
            updateChallengeScores();
            closeChalSettings();
        };
    } else if (type === 'winScore') {
        titleEl.innerText = '设置胜利得分';
        bodyEl.innerHTML = `
            <input type="number" id="chal-input-winscore" class="chal-number-input settings-text-input" min="1" step="1" inputmode="numeric" aria-label="胜利得分" value="${chalWinScore}">`;
        confirmBtn.onclick = () => {
            let val = parseInt(document.getElementById('chal-input-winscore').value);
            if (!isNaN(val) && val > 0) chalWinScore = val;
            checkChalWinCondition();
            closeChalSettings();
        };
    } else if (type === 'handicap') {
        titleEl.innerText = '公平让秒';
        const side = uiSettings.chalHandicapSide || 'none';
        const savedSeconds = Number(uiSettings.chalHandicapSeconds);
        const secondsValue = Number.isFinite(savedSeconds) && savedSeconds > 0 ? String(savedSeconds) : '';
        bodyEl.innerHTML = `
            <div class="chal-handicap-choices" role="radiogroup" aria-label="让秒玩家">
                <label><input type="radio" name="chal-handicap-side" value="none" ${side === 'none' ? 'checked' : ''}>不让秒</label>
                <label><input type="radio" name="chal-handicap-side" value="top" ${side === 'top' ? 'checked' : ''}>上屏玩家</label>
                <label><input type="radio" name="chal-handicap-side" value="bottom" ${side === 'bottom' ? 'checked' : ''}>下屏玩家</label>
            </div>
            <div class="chal-handicap-amount">
                <span>让</span>
                <input type="number" id="chal-handicap-seconds" class="chal-number-input settings-text-input" min="0.01" max="120" step="0.01" value="${secondsValue}" inputmode="decimal" aria-label="让秒数">
                <span>秒</span>
            </div>`;
        confirmBtn.onclick = () => {
            const selected = document.querySelector('input[name="chal-handicap-side"]:checked')?.value || 'none';
            const value = Number(document.getElementById('chal-handicap-seconds').value);
            if (selected !== 'none' && (!Number.isFinite(value) || value <= 0 || value > 120)) {
                alert('请输入大于 0 且不超过 120 秒的让秒数。');
                return;
            }
            uiSettings.chalHandicapSide = selected;
            uiSettings.chalHandicapSeconds = selected === 'none' ? 0 : Math.round(value * 100) / 100;
            saveTimerData();
            closeChalSettings();
        };
    } else if (type === 'sync') {
        ChallengeTimerSync.renderSettings(titleEl, bodyEl, confirmBtn);
    } else if (type === 'adjust') {
        titleEl.innerText = '手动调整比分';
        bodyEl.innerHTML = `
            <div class="chal-score-inputs">
                <label>上屏玩家<input type="number" id="chal-input-top" class="chal-number-input settings-text-input" min="0" step="1" inputmode="numeric" value="${chalScoreTop}"></label>
                <span aria-hidden="true">:</span>
                <label>下屏玩家<input type="number" id="chal-input-bot" class="chal-number-input settings-text-input" min="0" step="1" inputmode="numeric" value="${chalScoreBottom}"></label>
            </div>`;
        confirmBtn.onclick = () => {
            let t = parseInt(document.getElementById('chal-input-top').value);
            let b = parseInt(document.getElementById('chal-input-bot').value);
            if (!isNaN(t) && t >= 0) chalScoreTop = t;
            if (!isNaN(b) && b >= 0) chalScoreBottom = b;
            updateChallengeScores();
            checkChalWinCondition();
            if (t === 0 && b === 0) ChallengeSmart.resetMatch();
            closeChalSettings();
        };
    }
    // 👇 从这里开始追加全新的字体调节模块 👇
    else if (type === 'font') {
        titleEl.innerText = '调整字体大小';
        configureChallengeFontPreview(document.getElementById('chal-settings-modal'), bodyEl, confirmBtn);
    }
    document.getElementById('chal-settings-modal').style.display = 'flex';
}

function closeChalSettings() {
    const modal = document.getElementById('chal-settings-modal');
    modal.style.display = 'none';
    if (!modal.classList.contains('challenge-font-preview')) return;
    modal.classList.remove('challenge-font-preview');
    const page = document.getElementById('challenge-page');
    for (const {id} of challengeFontControls) page.style.removeProperty(`--chal-${id}-preview-size`);
    updateChallengeScrambleBounds();
}

// ============== 赛点与胜利判定特效 (独立逻辑引擎) ==============
function checkChalWinCondition() {
    // 逻辑一：如果因为调比分退出了胜利线，恢复游戏状态
    if (chalScoreTop < chalWinScore && chalScoreBottom < chalWinScore) {
        chalHasWinner = false;
    }

    // 逻辑二：一旦有人获胜过，不再弹任何提示（哪怕另一方追上来）
    if (chalHasWinner) return;

    // 逻辑三：判定是否有人获胜
    if (chalScoreTop >= chalWinScore || chalScoreBottom >= chalWinScore) {
        chalHasWinner = true;
        let winner = chalScoreTop >= chalWinScore ? "上屏玩家" : "下屏玩家";
        showChalAlert('🎉', '比赛结束', `${winner} 获胜！`);
        return;
    }

    // 逻辑四：只要无人获胜，谁到了赛点（且没弹过），就弹一次赛点
    if (chalScoreTop === chalWinScore - 1 && !matchPointShownTop) {
        matchPointShownTop = true;
        showChalAlert('✨', '赛 点', `上屏玩家距离胜利仅差一分`);
    } else if (chalScoreTop < chalWinScore - 1) {
        matchPointShownTop = false; // 分数掉下去后解冻，允许下次再触发
    }

    if (chalScoreBottom === chalWinScore - 1 && !matchPointShownBottom) {
        matchPointShownBottom = true;
        showChalAlert('✨', '赛 点', `下屏玩家距离胜利仅差一分`);
    } else if (chalScoreBottom < chalWinScore - 1) {
        matchPointShownBottom = false;
    }
}

function showChalAlert(icon, title, desc) {
    document.getElementById('chal-alert-icon').innerText = icon;
    document.getElementById('chal-alert-title').innerText = title;
    document.getElementById('chal-alert-desc').innerText = desc;
    const modal = document.getElementById('chal-alert-modal');

    // 移除可能残留的消失动画，确保卡片能正常弹出
    modal.classList.remove('popup-fade-out');
    modal.style.display = 'flex';

    clearTimeout(chalAlertTimer);
    chalAlertTimer = setTimeout(() => {
        closeChalAlert();
    }, 3000);
}

function closeChalAlert() {
    const modal = document.getElementById('chal-alert-modal');
    if (modal.style.display === 'none') return;

    // 增加消失动画类名，延迟 200 毫秒后再真正隐藏元素
    modal.classList.add('popup-fade-out');
    clearTimeout(chalAlertTimer);

    setTimeout(() => {
        modal.style.display = 'none';
        modal.classList.remove('popup-fade-out');
    }, 200);
}

// ============== 项目选择悬浮窗逻辑 ==============
let chalTempEvent = '333'; // 新增：用于暂存点击选中、但还未确定的项目
let chalCategory = 'wca';
let chalTempCategory = 'wca';

function openChalEventPopup() {
    document.getElementById('chal-more-dropdown').style.display = 'none';
    chalTempEvent = chalCurrentEvent; // 每次打开时，将暂存值同步为当前真实项目
    chalTempCategory = chalCategory;
    renderChalEventGrid();

    const popup = document.getElementById('chal-event-popup');
    popup.classList.remove('popup-fade-out');
    popup.style.display = 'flex';
}

function cycleChalCategory() {
    chalTempCategory = chalTempCategory === 'wca' ? 'smart' : 'wca';
    renderChalEventGrid();
    document.getElementById('chal-event-grid').scrollTop = 0;
}

// 抽离出的独立渲染函数，只管渲染高亮，不碰真实的打乱和计分板
function renderChalEventGrid() {
    const grid = document.getElementById('chal-event-grid');
    document.getElementById('chal-category-label').textContent = chalTempCategory === 'smart' ? '智能魔方' : 'WCA';
    if (chalTempCategory === 'smart') {
        chalTempEvent = '333';
        renderSmartTimerEventGrid(grid);
        return;
    }
    grid.innerHTML = '';
    const excludedEvents = ['magic', 'mmagic', '333ft', 'mbf', '333mbf', '333fm'];

    eventDict.forEach(ev => {
        if (!excludedEvents.includes(ev.id)) {
            let isActive = chalTempEvent === ev.id ? 'active' : '';
            let btn = document.createElement('div');
            btn.className = `chal-event-item ${isActive}`;
            btn.innerHTML = `<span class="cubing-icon event-${ev.id}" style="font-size: 24px; display:block; margin-bottom:5px;"></span><span style="font-size:12px; font-weight:600;">${ev.name}</span>`;

            // 点击时只更新暂存变量，并刷新界面的高亮效果，坚决不触发真正的数据变更
            btn.onclick = () => {
                chalTempEvent = ev.id;
                renderChalEventGrid();
            };
            grid.appendChild(btn);
        }
    });
}

// 点击“确定”按钮时执行的终极确认函数
function confirmChalEvent() {
    const changed = chalCategory !== chalTempCategory || chalCurrentEvent !== chalTempEvent;
    chalCategory = chalTempCategory;
    if (changed) {
        challengeTouches.clear();
        cancelChallengePreparation();
        chalState = 'IDLE';
        challengeScrambleRequest++;
        challengeScrambleHistory.length = 0;
        challengeScrambleIndex = -1;
        if (chalScoreTop > 0 || chalScoreBottom > 0) {
            chalScoreTop = 0;
            chalScoreBottom = 0;
            chalHasWinner = false;
            matchPointShownTop = false;
            matchPointShownBottom = false;
            updateChallengeScores();
        }

        chalCurrentEvent = chalTempEvent;

        document.getElementById('chal-event-icon').className = `cubing-icon event-${chalCurrentEvent}`;
        ChallengeSmart.updateMode();
        if (chalCategory === 'wca') void generateChallengeScramble();
    }

    const eventName = (chalCategory === 'smart' ? smartTimerProjects.find(([id]) => id === chalCurrentEvent)?.[1] : eventDict.find(event => event.id === chalCurrentEvent)?.name) || '未知';
    document.getElementById('chal-event-name').textContent =
        chalCategory === 'smart' ? `智能${eventName}` : eventName;

    // 执行完毕后关闭弹窗
    closeChalEventPopup();
}

function closeChalEventPopup(e) {
    if (e && e.target.id !== 'chal-event-popup') return;
    const popup = document.getElementById('chal-event-popup');
    if (popup.style.display === 'none') return;

    popup.classList.add('popup-fade-out');
    setTimeout(() => {
        popup.style.display = 'none';
        popup.classList.remove('popup-fade-out');
    }, 200);
}

// ============== 计时核心逻辑 ==============
function handleChalPress(player) {
    if (chalCategory === 'smart' || !challengeScrambleReady) return;
    // 核心新增：如果“更多”菜单在开着，强制拦截触摸/点击，必须关了才能按计时器
    const chalMore = document.getElementById('chal-more-dropdown');
    if (chalMore && chalMore.style.display === 'block') return;

    if (chalState === 'DONE') {
        chalState = 'IDLE';
        chalTopState = 'IDLE';
        chalBottomState = 'IDLE';
    }

    if (chalState === 'RUNNING') {
        if (player === 'top' && chalTopState === 'RUNNING') {
            chalTopState = 'STOPPED';
            chalTopTime = performance.now() - chalStartTime;
            document.getElementById('challenge-timer-top').innerText = formatTimerOutput(chalTopTime);
            checkChallengeFinish();
        }
        if (player === 'bottom' && chalBottomState === 'RUNNING') {
            chalBottomState = 'STOPPED';
            chalBottomTime = performance.now() - chalStartTime;
            document.getElementById('challenge-timer-bottom').innerText = formatTimerOutput(chalBottomTime);
            checkChallengeFinish();
        }
        return;
    }

    if (player === 'top') {
        chalTopPressed = true;
        const topEl = document.getElementById('challenge-timer-top');
        topEl.classList.add('waiting');
        topEl.classList.remove('ready');
    }
    if (player === 'bottom') {
        chalBottomPressed = true;
        const botEl = document.getElementById('challenge-timer-bottom');
        botEl.classList.add('waiting');
        botEl.classList.remove('ready');
    }

    if (chalState === 'IDLE' && chalTopPressed && chalBottomPressed) {
        chalState = 'WAITING';
        chalHoldTimeout = setTimeout(() => {
            if (chalState === 'WAITING' && chalTopPressed && chalBottomPressed) {
                chalState = 'READY';
                document.getElementById('challenge-timer-top').classList.replace('waiting', 'ready');
                document.getElementById('challenge-timer-bottom').classList.replace('waiting', 'ready');
            }
        }, 400);
    }
}

function handleChalRelease(player) {
    if (chalCategory === 'smart') return;
    if (player === 'top') {
        chalTopPressed = false;
        if (chalState !== 'RUNNING' && chalState !== 'DONE') {
            document.getElementById('challenge-timer-top').classList.remove('waiting', 'ready');
        }
    }
    if (player === 'bottom') {
        chalBottomPressed = false;
        if (chalState !== 'RUNNING' && chalState !== 'DONE') {
            document.getElementById('challenge-timer-bottom').classList.remove('waiting', 'ready');
        }
    }

    if (chalState === 'WAITING') {
        clearTimeout(chalHoldTimeout);
        chalState = 'IDLE';
    } else if (chalState === 'READY') {
        startChallenge();
    }
}

function startChallenge() {
    if (!challengeScrambleReady) { chalState = 'IDLE'; return; }
    chalState = 'RUNNING';
    chalTopState = 'RUNNING';
    chalBottomState = 'RUNNING';
    chalStartTime = performance.now();
    chalRoundHandicapSide = uiSettings.chalHandicapSide || 'none';
    chalRoundHandicapMs = Math.round(Number(uiSettings.chalHandicapSeconds || 0) * 1000);
    showChallengeHandicap();

    document.getElementById('challenge-timer-top').className = 'challenge-timer';
    document.getElementById('challenge-timer-bottom').className = 'challenge-timer';

    function update() {
        if (chalState !== 'RUNNING') return;
        let elapsed = Math.floor(performance.now() - chalStartTime);
        let timeStr = formatTimerOutput(elapsed);

        if (chalTopState === 'RUNNING') document.getElementById('challenge-timer-top').innerText = timeStr;
        if (chalBottomState === 'RUNNING') document.getElementById('challenge-timer-bottom').innerText = timeStr;

        chalAnimFrame = requestAnimationFrame(update);
    }
    requestAnimationFrame(update);
}

function checkChallengeFinish() {
    if (chalState === 'RUNNING' && chalTopState === 'STOPPED' && chalBottomState === 'STOPPED') {
        chalState = 'DONE';
        cancelAnimationFrame(chalAnimFrame);

        const adjustedTop = chalTopTime + (chalRoundHandicapSide === 'top' ? chalRoundHandicapMs : 0);
        const adjustedBottom = chalBottomTime + (chalRoundHandicapSide === 'bottom' ? chalRoundHandicapMs : 0);
        if (adjustedTop < adjustedBottom) {
            chalScoreTop++;
        } else if (adjustedBottom < adjustedTop) {
            chalScoreBottom++;
        }
        updateChallengeScores();
        const side = ChallengeTimerSync.selectedSide();
        if (side !== 'none') {
            ChallengeTimerSync.record(chalCurrentEvent, challengeScrambleTokens, { rawMs: side === 'top' ? chalTopTime : chalBottomTime });
        }
        generateChallengeScramble();
        checkChalWinCondition();
    }
}

/* ================= 触屏与鼠标事件绑定 ================= */
const isChalActive = () => document.querySelector('.page-container.active')?.id === 'challenge-page';

const challengeTouches = new Map();
const challengeWrapper = document.querySelector('#challenge-page .challenge-wrapper');
const challengeSide = target => target.closest('.challenge-half')?.id === 'challenge-top-area'
    ? 'top' : target.closest('#challenge-bottom-area') ? 'bottom' : null;

function cancelChallengePreparation() {
    chalTopPressed = chalBottomPressed = false;
    clearTimeout(chalHoldTimeout);
    if (chalState === 'WAITING' || chalState === 'READY') chalState = 'IDLE';
    for (const side of ['top', 'bottom']) {
        document.getElementById(`challenge-timer-${side}`).classList.remove('waiting', 'ready');
    }
}

function switchChallengeScramble(direction = 1) {
    if (chalCategory === 'smart') return;
    if ((chalState === 'IDLE' || chalState === 'DONE') && !chalTopPressed && !chalBottomPressed) {
        const next = challengeScrambleIndex + direction;
        if (next >= 0 && next < challengeScrambleHistory.length) {
            if (challengeScrambleReady) showChallengeScramble(next);
        } else if (direction > 0) void generateChallengeScramble();
    }
}

challengeWrapper.addEventListener('contextmenu', e => {
    if (challengeSide(e.target)) e.preventDefault();
});

challengeWrapper.addEventListener('touchstart', e => {
    const side = challengeSide(e.target);
    if (!side || e.target.closest('button') || ChallengeSmart.choosing) return;
    const formula = chalCategory === 'smart' && e.target.closest('.challenge-scramble');
    if (formula && formula.scrollHeight > formula.clientHeight) return;
    if (e.cancelable) e.preventDefault();
    for (const touch of e.changedTouches) {
        if ([...challengeTouches.values()].some(start => start.side === side)) continue;
        challengeTouches.set(touch.identifier, {
            side, x: touch.clientX, y: touch.clientY, canCancelPreparation: chalState !== 'RUNNING'
        });
        handleChalPress(side);
    }
}, { passive: false });

function endChallengeTouch(e) {
    let startSmartRound = false;
    for (const touch of e.changedTouches) {
        const start = challengeTouches.get(touch.identifier);
        if (!start) continue;
        challengeTouches.delete(touch.identifier);
        if (e.type === 'touchcancel') {
            if (start.canCancelPreparation) cancelChallengePreparation();
        } else if (chalCategory === 'smart') {
            const dx = touch.clientX - start.x, dy = touch.clientY - start.y;
            startSmartRound ||= dy * (start.side === 'bottom' ? -1 : 1) >= 45 && Math.abs(dy) > Math.abs(dx) * 1.4;
        } else {
            handleChalRelease(start.side);
        }
    }
    if (startSmartRound) void ChallengeSmart.startFromSwipe();
}
challengeWrapper.addEventListener('touchend', endChallengeTouch);
challengeWrapper.addEventListener('touchcancel', endChallengeTouch);

challengeWrapper.addEventListener('mousedown', e => {
    if (e.target.closest('.challenge-scramble-navigation')) return;
    const side = challengeSide(e.target);
    if (side && e.button === 0) handleChalPress(side);
});
document.addEventListener('mouseup', e => {
    if (!isChalActive() || e.button !== 0 || e.target.closest('.challenge-scramble-navigation')) return;
    const side = challengeSide(e.target);
    if (side) handleChalRelease(side);
    else if (chalState !== 'RUNNING') cancelChallengePreparation();
});

/* ================= 键盘事件绑定 ================= */
const topKeys = ['w', 'a', 's'];
const bottomKeys = ['arrowup', 'arrowdown', 'arrowleft'];

document.addEventListener('keydown', (e) => {
    if (!isChalActive() || e.ctrlKey || e.altKey || e.metaKey ||
        e.target.closest?.('input, textarea, select, [contenteditable], #chal-event-popup, #chal-settings-modal, #chal-alert-modal')) return;
    const key = e.key.toLowerCase();
    if (e.repeat) return;
    if (topKeys.includes(key)) { e.preventDefault(); handleChalPress('top'); }
    if (bottomKeys.includes(key)) { e.preventDefault(); handleChalPress('bottom'); }
});

document.addEventListener('keyup', (e) => {
    if (!isChalActive()) return;
    const key = e.key.toLowerCase();
    if (topKeys.includes(key)) { e.preventDefault(); handleChalRelease('top'); }
    if (bottomKeys.includes(key)) { e.preventDefault(); handleChalRelease('bottom'); }
});

// ================= 本地数据持久化引擎 =================
let timerDataLoaded=false;
let timerMonthlyRoundIds = new Set();
function loadTimerData(force=false,settingsOnly=false) {
    if(timerDataLoaded&&!force)return;
    if(!settingsOnly)timerDataLoaded=true;
    try {
        const saved = localStorage.getItem('nbTimerConfig');
        if (saved) {
            const parsed = JSON.parse(saved);
            if (parsed.historyCompressed && !settingsOnly) {
                const historyText = LZString.decompressFromUTF16(parsed.historyCompressed);
                if (!historyText) throw new Error('本地成绩压缩数据无法读取');
                parsed.history = JSON.parse(historyText);
            }
            if (!settingsOnly) {
                if (parsed.history) timerHistoryData = parsed.history;
                timerMonthlyRoundIds = new Set(Array.isArray(parsed.monthlyRoundIds) ? parsed.monthlyRoundIds : []);
            }
            if (parsed.stat1) stat1 = parsed.stat1;
            if (parsed.stat2) stat2 = parsed.stat2;
            if (parsed.uiSettings) uiSettings = { ...uiSettings, ...parsed.uiSettings };
            if (!['none', 'puffpi'].includes(uiSettings.smartCubeLogo)) uiSettings.smartCubeLogo = 'puffpi';
            for (const target of ['smart', 'virtual']) {
                const key = `${target}CubeAppearance`;
                if (uiSettings[key] === 'modern') uiSettings[key] = 'black';
                const options = target === 'smart' ? smartCubeAppearanceOptions : cubeAppearanceOptions;
                if (!options.some(option => option.id === uiSettings[key])) uiSettings[key] = 'black';
            }

            document.getElementById('input-stat1-count').value = stat1.count;
            document.getElementById('input-stat2-count').value = stat2.count;

            ['ao', 'mo'].forEach(type => {
                document.getElementById(`btn-stat1-${type}`).classList.remove('active');
                document.getElementById(`btn-stat2-${type}`).classList.remove('active');
            });
            document.getElementById(`btn-stat1-${stat1.type}`).classList.add('active');
            document.getElementById(`btn-stat2-${stat2.type}`).classList.add('active');
        }
    } catch (e) { timerDataLoaded=false;console.warn("读取本地历史数据失败", e); }

    try{const options=JSON.parse(localStorage.getItem('nbTimerOptions')||'null');if(options){uiSettings={...uiSettings,...options.uiSettings};if(options.stat1)stat1=options.stat1;if(options.stat2)stat2=options.stat2;}}catch(error){console.warn('设置缓存读取失败',error);}
    for(const n of [1,2]){const stat=n===1?stat1:stat2;document.getElementById(`input-stat${n}-count`).value=stat.count;for(const type of ['ao','mo'])document.getElementById(`btn-stat${n}-${type}`).classList.toggle('active',stat.type===type);}
    delete uiSettings.homeLayout;
    delete uiSettings.modernHomeMigration;

    // 核心防御：包裹 UI 设置，就算报错也绝不中断网页启动
    try { applyUiSettings(); } catch(e) { console.warn("UI配置应用失败", e); }
}

function timerConfigForStorage(history = timerHistoryData, compress = true) {
    const savedHistory = {};
    for (const [key, records] of Object.entries(history)) savedHistory[key] = records.map(record => {
        // These fields are recomputed from the real solves on load. Keeping them
        // in localStorage doubles large sessions and blocks every new save.
        const { effectiveMs, displayTime, isPb, stat1Str, stat1Ms, isStat1Pb,
            stat2Str, stat2Ms, isStat2Pb, ...saved } = record;
        return saved;
    });
    const config = { history: savedHistory, stat1, stat2, uiSettings };
    if (timerMonthlyRoundIds.size) config.monthlyRoundIds = [...timerMonthlyRoundIds];
    if (compress) {
        const text = JSON.stringify(savedHistory);
        if (text.length > 1000000) { config.historyCompressed = LZString.compressToUTF16(text); delete config.history; }
    }
    return config;
}
function saveTimerDataSync() {
    if(!timerDataLoaded){console.warn("成绩尚未成功载入，阻止覆盖本地历史");return;}
    try {
        // Database imports may exceed 10000 solves per event. Never silently
        // truncate these records on the next ordinary solve/settings save.
        const dataToSave = timerConfigForStorage();
        localStorage.setItem('nbTimerConfig', JSON.stringify(dataToSave));
        localStorage.removeItem('nbTimerOptions');
    } catch (e) { console.warn("本地存储已满", e); }
}

// ================= 新增：界面设置交互引擎 =================
function saveOptionalEmail(value) {
    uiSettings.optionalEmail = value;
    saveTimerData();
}

function applyUiSettings() {
    const optionalEmail = document.getElementById('setting-email');
    if (optionalEmail) optionalEmail.value = uiSettings.optionalEmail || '';
    syncInspectionVoiceRate();
    syncNbStartDelay();
    applyTimerBackground();syncTimerFontColor();
    for(const key of ['promptAction','inspection','inspectionVoice']){const input=document.getElementById('nb-toggle-'+key);if(input)input.checked=!!uiSettings[key];}
    const profileLayoutLabel=document.getElementById('person-layout-label');if(profileLayoutLabel)profileLayoutLabel.textContent=uiSettings.personLayout==='card'?'卡片':'经典';
    const smartCube = document.getElementById('timer-virtual-cube');
    if (smartCube) smartCube.dataset.logo = uiSettings.smartCubeLogo === 'none' ? 'none' : 'puffpi';
    const logoLabel = document.getElementById('smart-cube-logo-label');
    if (logoLabel) logoLabel.textContent = uiSettings.smartCubeLogo === 'none' ? '不显示' : 'PuffPi';
    for (const target of ['smart', 'virtual']) {
        const options = target === 'smart' ? smartCubeAppearanceOptions : cubeAppearanceOptions;
        const option = options.find(item => item.id === uiSettings[`${target}CubeAppearance`]) || options[0];
        const label = document.getElementById(`${target}-cube-appearance-label`);
        if (label) label.textContent = option.name;
        if (target === 'smart') {
            const timerLabel = document.getElementById('timer-smart-cube-appearance-label');
            if (timerLabel) timerLabel.textContent = option.name;
        }
        if (target === 'smart') document.getElementById('timer-virtual-cube')?.setAttribute('data-appearance', option.id);
        else formulaDetailCube?.setAppearance(option.id);
    }
    for (const [name, enabled] of [['inspection', !!uiSettings.inspection], ['inspection-voice', !!uiSettings.inspectionVoice]]) {
        document.getElementById(`btn-${name}-no`)?.classList.toggle('active', !enabled);
        document.getElementById(`btn-${name}-yes`)?.classList.toggle('active', enabled);
    }
    const modeNames = { realtime: '实时', noDecimals: '不显示小数', onlyInspection: '仅观察', hidden: '隐藏' };
    const modeLabel = document.getElementById('nb-display-mode-label');
    if (modeLabel) modeLabel.innerText = modeNames[uiSettings.nbDisplayMode] || '实时';
    const precisionLabel = document.getElementById('nb-precision-label');
    if (precisionLabel) precisionLabel.innerText = uiSettings.nbPrecision === 3 ? '0.001 秒' : '0.01 秒';

    applyChallengeFontSizes();

    let fontObj = fontOptions.find(f => f.id === uiSettings.font) || fontOptions[0];
    const isSevenSegment = fontObj.id === 'sevenSegment';
    document.documentElement.style.setProperty('--timer-font', isSevenSegment ? fontOptions[0].family : fontObj.family);
    for (const id of ['timer-display', 'monthly-timer-display', 'challenge-timer-top', 'challenge-timer-bottom']) {
        const style = document.getElementById(id)?.style;
        if (isSevenSegment) style?.setProperty('--timer-font', fontObj.family);
        else style?.removeProperty('--timer-font');
    }

    let fontNameEl = document.getElementById('current-font-name');
    if (fontNameEl) fontNameEl.innerText = fontObj.name;

    document.documentElement.style.setProperty('--timer-font-scale', uiSettings.fontSize / 100);
    document.documentElement.style.setProperty('--scramble-font-scale', uiSettings.scrambleSize / 100);
    syncTimerFontSizeControls();
    document.documentElement.style.setProperty('--smart-cube-scale', (uiSettings.smartCubeSize || 100) / 100);
    document.documentElement.style.setProperty('--smart-cube-clearance', Math.max(0, (uiSettings.smartCubeSize || 100) - 100) * .4 + 'px');
    const smartCubeSlider = document.getElementById('smart-cube-size-slider');
    if (smartCubeSlider) {
        smartCubeSlider.value = uiSettings.smartCubeSize || 100;
        globalThis.syncRangeTrack?.(smartCubeSlider);
    }
    const smartCubeValue = document.getElementById('smart-cube-size-val');
    if (smartCubeValue) smartCubeValue.innerText = (uiSettings.smartCubeSize || 100) + '%';
    // 👆 新增结束 👆

    document.documentElement.style.setProperty('--pb-single-color', uiSettings.colorSingle);
    document.documentElement.style.setProperty('--pb-avg-color', uiSettings.colorAvg);

    let singleDisp = document.getElementById('color-single-display');
    if (singleDisp) singleDisp.style.background = uiSettings.colorSingle;

    let singleHex = document.getElementById('color-single-hex');
    if (singleHex) singleHex.value = uiSettings.colorSingle.toUpperCase();

    let avgDisp = document.getElementById('color-avg-display');
    if (avgDisp) avgDisp.style.background = uiSettings.colorAvg;

    let avgHex = document.getElementById('color-avg-hex');
    if (avgHex) avgHex.value = uiSettings.colorAvg.toUpperCase();

    for (const monthPeriod of document.querySelectorAll('[data-modern-month-period]')) monthPeriod.textContent=getCurrentMonthKey().replace('-', ' / ');

    // --- 👇直接在这里追加：读取并显示用户名和 WCA ID ---
    let userEl = document.getElementById('setting-username');
    if (userEl) userEl.value = uiSettings.username || '';

    let wcaEl = document.getElementById('setting-wcaid');
    if (wcaEl) wcaEl.textContent = uiSettings.wcaId || '未登录';

    // 👇 核心新增：渲染每次成绩确认开关 👇
    let btnPromptNo = document.getElementById('btn-prompt-no');
    applyTimerShowPb();
    let btnPromptYes = document.getElementById('btn-prompt-yes');
    if (btnPromptNo && btnPromptYes) {
        btnPromptNo.classList.toggle('active', !uiSettings.promptAction);
        btnPromptYes.classList.toggle('active', !!uiSettings.promptAction);
    }
}

let timerOptionSaveTask=0;
function saveTimerOptionsOnly(){try{localStorage.setItem('nbTimerOptions',JSON.stringify({uiSettings,stat1,stat2}));}catch(error){console.warn('设置保存失败',error);}}
function queueTimerOptionSave(){clearTimeout(timerOptionSaveTask);timerOptionSaveTask=setTimeout(()=>{timerOptionSaveTask=0;saveTimerOptionsOnly();},180);}
addEventListener('pagehide',()=>{if(timerStatRefreshTask){clearTimeout(timerStatRefreshTask);timerStatRefreshTask=0;saveTimerData();}if(timerOptionSaveTask){clearTimeout(timerOptionSaveTask);timerOptionSaveTask=0;saveTimerOptionsOnly();}});
function setNbTimingOption(option, value) {
    if (option === 'inspection') {
        uiSettings.inspection = !!value;
        if (!value) {
            if (!inspectionFromBluetooth) resetInspection();
            if (uiSettings.nbDisplayMode === 'onlyInspection') uiSettings.nbDisplayMode = 'realtime';
        }
    } else if (option === 'inspectionVoice') {
        uiSettings.inspectionVoice = !!value;
        inspectionVoiceTimers.forEach(clearTimeout);
        inspectionVoiceTimers = [];
        if(!value)stopInspectionCue();
        if (!value && window.speechSynthesis) window.speechSynthesis.cancel();
        if (value && ['OBSERVING', 'WAITING_INSPECTION', 'READY_INSPECTION'].includes(timerState)) scheduleInspectionVoice();
    } else if (option === 'display') {
        if (value === 'onlyInspection' && !uiSettings.inspection) {
            window.alert('请先开启「使用 WCA 观察」');
            return;
        }
        uiSettings.nbDisplayMode = value;
    } else if (option === 'precision') {
        uiSettings.nbPrecision = value;
        recalculateSessionStats();
        if (timerState === 'IDLE' && document.getElementById('post-solve-modal').style.display !== 'flex') {
            const latest = timerHistoryData[getTimerHistoryKey()]?.[0];
            document.getElementById('timer-display').innerText = latest ? latest.displayTime : formatNbTimerOutput(0);
        }
    }
    applyUiSettings();
    queueTimerOptionSave();
}

function openNbTimingModal(kind) {
    const options = kind === 'source' ? [
        ['timer', '计时器'],
        ...nbBluetoothTimerOptions()
    ] : kind === 'category' ? [['wca','WCA'],['smart','智能魔方'],['other','其他']] : kind === 'display' ? [
        ['realtime', '实时'], ['noDecimals', '不显示小数'], ['onlyInspection', '仅观察'], ['hidden', '隐藏']
    ] : [[2, '0.01 秒'], [3, '0.001 秒']];
    const selected = { source: nbTimerSource(), category: timerTempMode, display: uiSettings.nbDisplayMode, precision: uiSettings.nbPrecision }[kind];
    document.getElementById('nb-timing-modal-title').innerText = kind === 'source' ? '产生成绩通过' : kind === 'category' ? '计时项目分类' : kind === 'display' ? '计时器显示方式' : '计时器精确度';
    const list = document.getElementById('nb-timing-options');
    list.replaceChildren();
    for (const [value, label] of options) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = value === selected ? 'chal-event-item active' : 'chal-event-item';
        button.disabled = value === null;
        button.setAttribute('aria-pressed', String(value === selected));
        button.innerText = label;
        button.onclick = () => {
            if (kind === 'display' && value === 'onlyInspection' && !uiSettings.inspection) {
                window.alert('请先开启「使用 WCA 观察」');
                return;
            }
            if (kind === 'category') setTimerTempMode(value);
            else if (kind === 'source') selectNbTimerSource(value);
            else setNbTimingOption(kind, value);
            closeNbTimingModal();
        };
        list.appendChild(button);
    }
    if (kind === 'source') {
        for (const text of [
            'GAN 星环计时器支持双手触碰面板开始观察、读秒播报（需打开观察语音提示），也支持直接启动计时器。当双手接触面板的瞬间，立刻启动观察计时，达到启动条件并松手后，计时器正常启动。',
            '奇艺蓝牙发射器可接入史塔克五代计时器等设备，若无法连接可尝试长按蓝牙发射器上的按钮 5 秒重置发射器蓝牙，重置成功指示灯亮 5 秒。'
        ]) {
            const hint = document.createElement('p');
            hint.className = 'timer-smart-support';
            hint.textContent = text;
            list.appendChild(hint);
        }
    }
    const modal = document.getElementById('nb-timing-modal');
    modal.classList.toggle('nb-timing-compact', kind === 'display');
    showNbTimerSettingOverlay(modal, kind !== 'category');
}

function showNbTimerSettingOverlay(modal, frosted = false) {
    // Keep all timer setting backdrops at the same DOM level as the appearance picker.
    if (modal.parentElement !== document.body) document.body.appendChild(modal);
    modal.classList.add('timer-setting-overlay');
    modal.classList.toggle('timer-frosted', frosted);
    modal.style.display = 'flex';
}

function closeNbTimingModal(e) {
    if (e && e.target.id !== 'nb-timing-modal') return;
    document.getElementById('nb-timing-modal').style.display = 'none';
}

function openFontModal() {
    const list = document.getElementById('font-options-list');
    list.innerHTML = '';
    fontOptions.forEach(f => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `chal-event-item ${uiSettings.font === f.id ? 'active' : ''}`;
        btn.setAttribute('aria-pressed', String(uiSettings.font === f.id));
        const label = document.createElement('span');
        label.style.fontFamily = f.family;
        label.textContent = f.name;
        const preview = document.createElement('span');
        preview.className = 'timer-font-preview';
        preview.style.fontFamily = f.family;
        preview.textContent = '19:45.815';
        preview.setAttribute('aria-hidden', 'true');
        btn.append(label, preview);
        btn.onclick = () => {
            uiSettings.font = f.id;
            queueTimerOptionSave();
            applyUiSettings();
            closeFontModal();
        };
        list.appendChild(btn);
    });
    showNbTimerSettingOverlay(document.getElementById('font-select-modal'));
}

function closeFontModal(e) {
    if (e && e.target.id !== 'font-select-modal') return;
    document.getElementById('font-select-modal').style.display = 'none';
}

function syncTimerFontSizeControls(setting) {
    const settings = setting === 'fontSizePx' || setting === 'scrambleSizePx' ? [setting] : ['fontSizePx', 'scrambleSizePx'];
    for (const key of settings) {
        const timer = key === 'fontSizePx';
        const property = timer ? '--nb-timer-font-size' : '--nb-scramble-font-size';
        const id = timer ? 'font-size' : 'scramble-size';
        const min = timer ? 60 : 12;
        const max = timer ? 120 : 30;
        let pixels = uiSettings[key];
        if (timer && !Number.isFinite(pixels)) {
            const legacyScale = Number(uiSettings.fontSize);
            const legacyBase = Math.min(timerTouchLayout.matches ? 85 : 95, Math.max(60, innerWidth * 0.2));
            const page = document.getElementById('timer-page');
            pixels = legacyScale > 0 && legacyScale !== 100 ? legacyBase * legacyScale / 100
                : parseFloat(getComputedStyle(page).getPropertyValue('--nb-timer-default-font-size'));
        }
        if (timer) pixels = Math.min(max, Math.max(min, pixels));
        const hasPixels = Number.isFinite(pixels) && pixels > 0;
        const style = document.documentElement.style;
        if (hasPixels) style.setProperty(property, pixels + 'px');
        else style.removeProperty(property);

        const size = hasPixels ? pixels : parseFloat(getComputedStyle(document.getElementById('scramble-text')).fontSize);
        const slider = document.getElementById(id + '-slider');
        const rounded = Math.round(size);
        slider.min = Math.min(min, rounded);
        slider.max = Math.max(max, rounded);
        slider.value = rounded;
        globalThis.syncRangeTrack?.(slider);
        const label = Number(size.toFixed(1)) + ' px';
        document.getElementById(id + '-val').textContent = label;
        slider.setAttribute('aria-valuetext', label);
    }
}

function updateTimerFontPixels(key, pixels) {
    uiSettings[key] = pixels;
    syncTimerFontSizeControls(key);
    queueTimerOptionSave();
}

function updateSmartCubeSize(val) {
    uiSettings.smartCubeSize = parseInt(val, 10);
    applyUiSettings();
    queueTimerOptionSave();
}

// 👇 核心新增：控制提示选项的函数 👇
function setPromptAction(val) {
    uiSettings.promptAction = val;
    applyUiSettings();
    queueTimerOptionSave();
}

function applyTimerShowPb() {
    const enabled = uiSettings.showPb === true;
    document.getElementById('nb-toggle-showPb').checked = enabled;
    document.querySelector('.timer-history-pb').hidden = !enabled;
}

function setTimerShowPb(enabled) {
    uiSettings.showPb = enabled;
    applyTimerShowPb();
    queueTimerOptionSave();
}

function updateColor(type, val) {
    let hex = val.startsWith('#') ? val : '#' + val;
    if (!/^#[0-9A-Fa-f]{6}$/i.test(hex)) {
        if (hex.length === 7) return;
    } else {
        if(type==='font'){setTimerFontColor(hex);return;}if(type==='background')uiSettings.timerBackgroundColor=hex;else if (type === 'single') uiSettings.colorSingle = hex;
        else uiSettings.colorAvg = hex;
        applyUiSettings();
        queueTimerOptionSave();
    }
}

// ---- 专属颜色卡片逻辑 ----
let currentColorTarget = 'single';

function openColorModal(type) {
    currentColorTarget = type;
    const palette=document.querySelector('#color-picker-modal .color-swatch-grid');
    if(!palette.dataset.original)palette.dataset.original=palette.innerHTML;
    if(type==='font'){
        palette.replaceChildren(...['#334155','#64748b','#ffffff','#000000','#f59e0b','#ef4444','#3b82f6','#10b981','#8b5cf6','#ec4899'].map(hex=>{const button=document.createElement('button');button.type='button';button.className='color-swatch';button.style.background=hex;button.style.border='1px solid rgba(148,163,184,.35)';button.title=hex.toUpperCase();button.setAttribute('aria-label',hex.toUpperCase());button.onclick=()=>applyQuickColor(hex);return button;}));
    }else palette.innerHTML=palette.dataset.original;
    document.getElementById('timer-background-reset').hidden=!['background','font'].includes(type);
    document.getElementById('color-palette-actions').classList.toggle('has-background-reset',['background','font'].includes(type));
    document.getElementById('color-modal-title').innerText = type==='font'?'选择计时页字体颜色':type==='background'?'选择背景颜色':type === 'single' ? '选择颜色：最快单次' : '选择颜色：最快平均';

    // 初始化同步显示当前的十六进制文本与原生调色盘底色
    let currentColor = type==='font'?timerFontDefault():type==='background'?(uiSettings.timerBackgroundColor||'#f8fafc'):type === 'single' ? uiSettings.colorSingle : uiSettings.colorAvg;
    document.getElementById('custom-color-btn-text').innerText = currentColor.toUpperCase();
    document.getElementById('native-color-picker').value = currentColor;

    const popup = document.getElementById('color-picker-modal');
    popup.classList.remove('popup-fade-out');
    showNbTimerSettingOverlay(popup);
}

function closeColorModal(e) {
    if (e && e.target.id !== 'color-picker-modal') return;
    const popup = document.getElementById('color-picker-modal');
    if (popup.style.display === 'none') return;
    popup.classList.add('popup-fade-out');
    setTimeout(() => { popup.style.display = 'none'; popup.classList.remove('popup-fade-out'); }, 200);
}

// 修复：剥离了导致报错的不存在的 input 元素
function applyQuickColor(hex) {
    document.getElementById('custom-color-btn-text').innerText = hex.toUpperCase();
    if(currentColorTarget==='font'){setTimerFontColor(hex);return;}if(currentColorTarget==='background')uiSettings.timerBackgroundColor=hex;else if (currentColorTarget === 'single') uiSettings.colorSingle = hex;
    else uiSettings.colorAvg = hex;
    applyUiSettings();
    queueTimerOptionSave();
    closeColorModal();
}

let nativeColorPreviewFrame = 0;
function applyNativeColor(hex) {
    document.getElementById('custom-color-btn-text').innerText = hex.toUpperCase();
    if(currentColorTarget==='font'){setTimerFontColor(hex);return;}if(currentColorTarget==='background')uiSettings.timerBackgroundColor=hex;
    else if(currentColorTarget==='single')uiSettings.colorSingle=hex;
    else uiSettings.colorAvg=hex;
    if (!nativeColorPreviewFrame) nativeColorPreviewFrame = requestAnimationFrame(() => {
        nativeColorPreviewFrame = 0;
        if(currentColorTarget==='background') applyTimerBackground();
        else applyUiSettings();
    });
}
function commitNativeColor(hex) {
    applyNativeColor(hex);
    queueTimerOptionSave();
}

// Original interactive 3D homepage is preserved in docs/design_archive/home_3d_20261016.
function openModernTimer(mode){
    currentTimerMode=mode==='smart'?'smart':'wca';
    navigateTo('timer-page', true);initTimer();
}

// ================= 用户名与 WCA ID 保存引擎 =================
function saveUsername(val) {
    uiSettings.username = val.trim();
    queueTimerOptionSave();
    if (typeof updateAccountNickname === 'function') updateAccountNickname(val);
}

function saveWcaId(val) {
    if (typeof accountProfile !== 'undefined' && accountProfile) val = accountProfile.wca_id;
    uiSettings.wcaId = val.trim().toUpperCase();
    queueTimerOptionSave();
    // 失去焦点时自动变成大写并刷新显示
    let wcaEl = document.getElementById('setting-wcaid');
    if (wcaEl) wcaEl.textContent = uiSettings.wcaId;
}

// ================= 巅峰月赛渲染引擎 =================

// =========================================
// 巅峰月赛底层数据引擎与计时逻辑
// =========================================
let currentMonthlyEventTarget = '';
let currentMonthlyEventName = '';
let monthlyTimerState = 'IDLE';
let monthlyHoldTimeout = null;
let monthlyStartTime = 0;
let monthlyAnimFrame = null;
let monthlyAttempts = [];
let monthlyHasFinished = false;
let currentMonthlyRawMs = 0;
let currentMonthlyPen = '';
let monthlyFinishTimer = null;

function getCurrentMonthKey() {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit'
    }).formatToParts(new Date());
    const year = parts.find(part => part.type === 'year').value;
    const month = parts.find(part => part.type === 'month').value;
    return `${year}-${month}`;
}

function getCurrentMonthCloudRange(monthKey = getCurrentMonthKey()) {
    const [year, month] = monthKey.split('-').map(Number);
    const start = new Date(`${year}-${String(month).padStart(2, '0')}-01T00:00:00+08:00`);
    const nextYear = month === 12 ? year + 1 : year;
    const nextMonth = month === 12 ? 1 : month + 1;
    const end = new Date(`${nextYear}-${String(nextMonth).padStart(2, '0')}-01T00:00:00+08:00`);
    return { start: start.toISOString(), end: end.toISOString() };
}

function getMonthlyRankingWeeks(monthKey) {
    const first = new Date(monthKey + '-01T00:00:00Z');
    const end = Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1);
    const day = 86400000;
    const monday = first.getTime() - ((first.getUTCDay() + 6) % 7) * day;
    const dateKey = time => new Date(time).toISOString().slice(0, 10);
    const shortDate = time => dateKey(time).slice(5).replace('-', '.');
    const weeks = [];
    for (let start = monday; start < end; start += 7 * day) {
        const range = shortDate(start) + ' - ' + shortDate(start + 6 * day);
        weeks.push({key: dateKey(start), end: dateKey(start + 7 * day), range});
    }
    return weeks;
}

function getMonthlyLeaderboardRange(monthKey) {
    const weeks = getMonthlyRankingWeeks(monthKey);
    return {
        start: new Date(weeks[0].key + 'T00:00:00+08:00').toISOString(),
        end: new Date(weeks.at(-1).end + 'T00:00:00+08:00').toISOString()
    };
}

function getCurrentWeekKey() {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date());
    const value = type => parts.find(part => part.type === type).value;
    const monday = new Date(`${value('year')}-${value('month')}-${value('day')}T00:00:00Z`);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    return monday.toISOString().slice(0, 10);
}

function getCurrentWeekCloudRange() {
    const monday = new Date(`${getCurrentWeekKey()}T00:00:00+08:00`);
    const nextMonday = new Date(monday.getTime() + 7 * 86400000);
    return { start: monday.toISOString(), end: nextMonday.toISOString() };
}

function getEventFormat(evId) {
    if (['666', '777', '333bf', '444bf', '555bf', '333fm'].includes(evId)) return { count: 3 };
    return { count: 5 };
}

// 参赛按北京时间周封存，榜单仍按月份聚合。
function getMonthlyAttempts(eventId) {
    const data = JSON.parse(localStorage.getItem('monthlyParticipation') || '{}');
    const record = data[getCurrentMonthKey()]?.[eventId];
    if (Array.isArray(record) || record === 'DNF') {
        const attempts = Array.isArray(record) ? record :
            Array.from({length:getEventFormat(eventId).count}, () => ({rawMs:0, penalty:'DNS'}));
        data[getCurrentMonthKey()][eventId] = { [getCurrentWeekKey()]: attempts };
        localStorage.setItem('monthlyParticipation', JSON.stringify(data));
        return attempts;
    }
    return record?.[getCurrentWeekKey()] || null;
}

function getMonthlyBestAttempts(eventId) {
    const data = JSON.parse(localStorage.getItem('monthlyParticipation') || '{}');
    const record = data[getCurrentMonthKey()]?.[eventId];
    const weeks = Array.isArray(record) ? [record] : Object.values(record || {});
    return weeks.filter(Array.isArray).reduce((best, attempts) =>
        !best || processMonthlyResults(attempts, eventId).sortAvgMs < processMonthlyResults(best, eventId).sortAvgMs
            ? attempts : best, null);
}

function markMonthlyParticipated(eventId, attemptsArr) {
    let data = JSON.parse(localStorage.getItem('monthlyParticipation') || '{}');
    let key = getCurrentMonthKey();
    if (!data[key]) data[key] = {};
    const old = data[key][eventId];
    data[key][eventId] = Array.isArray(old) ? { [getCurrentWeekKey()]: old } : (old || {});
    data[key][eventId][getCurrentWeekKey()] = attemptsArr || 'DNF';
    localStorage.setItem('monthlyParticipation', JSON.stringify(data));
}

async function ensureMonthlyScrambles(eventId) {
    const week = getCurrentWeekKey();
    const key = 'monthlyScrambles_week_' + week;
    const lastMonth = week.slice(0, 7);
    const cached = localStorage.getItem(key) ||
        localStorage.getItem('monthlyScrambles_v2_' + lastMonth + '_' + week) ||
        localStorage.getItem('monthlyScrambles_v2_' + getCurrentMonthKey() + '_' + week);
    if (cached && !localStorage.getItem(key)) localStorage.setItem(key, cached);
    const generated = cached ? JSON.parse(cached) : {};
    if (eventId && !generated[eventId]) {
        generated[eventId] = await Promise.all(Array.from({length:getEventFormat(eventId).count}, () => getScrambleByEvent(eventId)));
        const latest = JSON.parse(localStorage.getItem(key) || '{}');
        if (latest[eventId]) generated[eventId] = latest[eventId];
        else { latest[eventId] = generated[eventId]; localStorage.setItem(key, JSON.stringify(latest)); }
    }
    return generated;
}

// ---------------- 成绩解析与智能格式化引擎 ----------------
function processMonthlyResults(attemptsData, evId) {
    let format = getEventFormat(evId);
    let isBlind = ['333bf', '444bf', '555bf'].includes(evId);

    if (!Array.isArray(attemptsData)) {
        return { avgDisp: 'DNF (未完赛)', detailsStr: 'DNS', sortAvgMs: Infinity, sortSingleMs: Infinity };
    }

    let formattedList = attemptsData.map(a => {
        if (a.penalty === 'DNS') return { disp: 'DNS', ms: Infinity };
        if (a.penalty === 'DNF') return { disp: 'DNF', ms: Infinity };
        let ms = a.penalty === '+2' ? a.rawMs + 2000 : a.rawMs;
        return { disp: formatTimerOutput(ms) + (a.penalty === '+2' ? '+' : ''), ms };
    });

    let dnfOrDnsCount = attemptsData.filter(a => a.penalty === 'DNF' || a.penalty === 'DNS').length;
    let isUnfinished = attemptsData.some(a => a.penalty === 'DNS');

    let avgDisp = 'DNF';
    let sortAvgMs = Infinity;
    let sortSingleMs = Math.min(...formattedList.map(a => a.ms));

    if (isBlind) {
        if (sortSingleMs === Infinity) {
            avgDisp = isUnfinished ? 'DNF (未完赛)' : 'DNF';
        } else {
            avgDisp = formatTimerOutput(sortSingleMs);
        }
        sortAvgMs = sortSingleMs;
    } else if (format.count === 3) {
        if (dnfOrDnsCount > 0) {
            avgDisp = isUnfinished ? 'DNF (未完赛)' : 'DNF';
        } else {
            let sum = formattedList.reduce((acc, a) => acc + a.ms, 0);
            sortAvgMs = Math.floor(sum / 3);
            avgDisp = formatTimerOutput(sortAvgMs);
        }
    } else if (format.count === 5) {
        if (dnfOrDnsCount > 1) {
            avgDisp = isUnfinished ? 'DNF (未完赛)' : 'DNF';
        } else {
            let validMs = formattedList.map(a => a.ms).sort((a,b) => a-b);
            let sum = 0;
            for (let i = 1; i < 4; i++) sum += validMs[i];
            sortAvgMs = Math.floor(sum / 3);
            avgDisp = formatTimerOutput(sortAvgMs);
        }
    }

    let bestMs = sortSingleMs;
    let worstMs = Math.max(...formattedList.map(a => a.ms));
    let bestMarked = false; let worstMarked = false;

    let detailsStr = formattedList.map(a => {
        let s = a.disp;
        // 核心修改：只有在计算得出有效平均成绩的前提下，才给最好最慢加上括号
        if (format.count === 5 && sortAvgMs !== Infinity) {
            if (a.ms === worstMs && !worstMarked) { s = `(${s})`; worstMarked = true; }
            else if (a.ms === bestMs && !bestMarked) { s = `(${s})`; bestMarked = true; }
        }
        return s;
    }).join(' ');

    return { avgDisp, detailsStr, sortAvgMs, sortSingleMs };
}

// ---------------- 身份验证与路由分发 ----------------
function initMonthly() {
    ensureTwistyPlayer().catch(error => console.warn(error));
    if (!uiSettings.username) {
        document.getElementById('monthly-input-name').value = '';
        document.getElementById('monthly-input-wcaid').value = '';
        document.getElementById('monthly-name-modal').style.display = 'flex';
    } else {
        renderMonthlyList();
        // 如果是从 3D 首页进来的，此处不加 true，确保不污染返回栈
        navigateTo('monthly-page');
    }
}

function cancelMonthlyName() {
    document.getElementById('monthly-name-modal').style.display = 'none';
    goBack();
}

function confirmMonthlyName() {
    const nameEl = document.getElementById('monthly-input-name');
    const wcaEl = document.getElementById('monthly-input-wcaid');
    const nameVal = nameEl.value.trim();

    if (nameEl.dataset.error === 'true' || !nameVal) {
        nameEl.dataset.error = 'true';
        nameEl.value = '不可输入空白用户名';
        nameEl.style.color = '#e63946';
        return;
    }

    uiSettings.username = nameVal;
    uiSettings.wcaId = wcaEl.value.trim().toUpperCase();
    saveTimerData();
    applyUiSettings();

    document.getElementById('monthly-name-modal').style.display = 'none';
    renderMonthlyList();
    navigateTo('monthly-page');
}

// ---------------- 巅峰月赛 列表主页渲染引擎 (异步秒开版) ----------------
function formatMonthlyDateRange(monthKey) {
    const [year, month] = monthKey.split('-');
    const lastDay = new Date(Number(year), Number(month), 0).getDate();
    return `${month}.01 - ${month}.${lastDay}`;
}

let monthlyLobbyRequest;
function loadMonthlyLobby(monthKey) {
    if (monthlyLobbyRequest?.monthKey === monthKey && Date.now() < monthlyLobbyRequest.expires) return monthlyLobbyRequest.promise;
    const range = getMonthlyLeaderboardRange(monthKey);
    const promise = monthlyCloudRequest(ensureSupabaseClient().then(client => client.from('WeeklyRecord')
        .select('event_id, wca_id, username, raw_ms').gte('created_at', range.start).lt('created_at', range.end)));
    monthlyLobbyRequest = { monthKey, expires: Date.now() + 15000, promise };
    return promise;
}

async function renderMonthlyList() {
    const monthKey = getCurrentMonthKey();
    document.getElementById('monthly-date-range').innerText = formatMonthlyDateRange(monthKey);

    const list = document.getElementById('monthly-event-list');
    list.innerHTML = ''; // 取消转圈动画，瞬间清空

    const rankElements = new Map();
    const excludedEvents = ['magic', 'mmagic', '333ft', 'mbf', '333mbf', '333fm'];
    const validEvents = eventDict.filter(ev => !excludedEvents.includes(ev.id));

    // 第一步：瞬间把 UI 画出来，人数暂留占位符 [...]
    validEvents.forEach(ev => {
        let cnName = ev.name.split('（')[0].split('(')[0].trim();
        let attemptsData = getMonthlyAttempts(ev.id);
        let bestAttempts = getMonthlyBestAttempts(ev.id);

        // 预留排名的 span，给它一个专属 ID 方便等下填入数据
        let rankHtml = `<span id="monthly-rank-${ev.id}" style="font-size: 13.5px; color: var(--text-muted); font-weight: normal; margin-left: 10px; font-family: 'SFMono-Regular', Consolas, monospace;">[...]</span>`;

        let btnAction = `event.stopPropagation(); openMonthlyEntry('${ev.id}', '${cnName}')`;
        let resultHtml = `<button class="btn btn-outline monthly-btn" onclick="${btnAction}">参加</button>`;

        if (attemptsData || bestAttempts) {
            const res = processMonthlyResults(bestAttempts || attemptsData, ev.id);

            resultHtml = `
                <div class="monthly-event-result">
                    <div class="monthly-event-average">${res.avgDisp}</div>
                    <div class="monthly-event-details">${res.detailsStr}</div>
                </div>
            `;
        }

        let row = document.createElement('div');
        row.dataset.monthlyEvent = ev.id;
        row.className = attemptsData || bestAttempts ? 'monthly-event-row monthly-event-completed' : 'monthly-event-row';
        row.style.cursor = 'pointer';
        row.onclick = () => { openMonthlyRanking(ev.id, cnName, monthKey); };

        row.innerHTML = `
            <div class="monthly-event-identity">
                <span class="cubing-icon event-${ev.id}" style="font-size: 24px; color: var(--primary-color); margin-right: 12px;"></span>
                <span>${cnName}</span>
                ${rankHtml}
            </div>
            ${resultHtml}
        `;
        list.appendChild(row);
        rankElements.set(ev.id, row.querySelector(`#monthly-rank-${ev.id}`));
    });

    // 第二步：后台静默拉取云端数据，不阻塞页面交互
    try {
        if (navigator.onLine === false) throw new Error('当前离线');
        const { data, error } = await loadMonthlyLobby(monthKey);
        if (error) throw error;
        if (data) {
            let eventLeaderboards = {};
            data.forEach(row => {
                const eventId = row.event_id;
                if (!eventLeaderboards[eventId]) eventLeaderboards[eventId] = [];
                eventLeaderboards[eventId].push(row);
            });

            // 数据回来后，悄悄把每个项目的人数填进去
            validEvents.forEach(ev => {
                let cloudData = eventLeaderboards[ev.id] || [];
                let attemptsData = getMonthlyBestAttempts(ev.id);

                if (attemptsData) {
                    let res = processMonthlyResults(attemptsData, ev.id);
                    cloudData.push({
                        username: uiSettings.username,
                        wca_id: uiSettings.wcaId || '',
                        raw_ms: res.sortAvgMs === Infinity ? 99999999 : res.sortAvgMs
                    });
                }

                let userMap = {};
                cloudData.forEach(entry => {
                    let key = entry.wca_id ? entry.wca_id.toUpperCase() : entry.username;
                    if (!userMap[key] || entry.raw_ms < userMap[key].raw_ms) userMap[key] = entry;
                });

                let finalEntries = Object.values(userMap);
                finalEntries.sort((a, b) => a.raw_ms - b.raw_ms);

                let totalParticipants = finalEntries.length;
                let myRank = -1;

                if (uiSettings.username) {
                    let myKey1 = uiSettings.wcaId ? uiSettings.wcaId.toUpperCase() : null;
                    let myKey2 = uiSettings.username;
                    for (let i = 0; i < finalEntries.length; i++) {
                        let entry = finalEntries[i];
                        let entryKey = entry.wca_id ? entry.wca_id.toUpperCase() : entry.username;
                        if ((myKey1 && entryKey === myKey1) || (!myKey1 && entryKey === myKey2)) {
                            myRank = i + 1; break;
                        }
                    }
                }

                let rankEl = rankElements.get(ev.id);
                if (rankEl) {
                    if (totalParticipants > 0) {
                        rankEl.innerText = myRank !== -1 ? `[${myRank}/${totalParticipants}]` : `[${totalParticipants}]`;
                    } else {
                        rankEl.innerText = '';
                    }
                }
            });
        }
    } catch (e) {
        console.warn("后台拉取云端统计数据失败", e);
        validEvents.forEach(ev => {
            const rankEl = rankElements.get(ev.id);
            if (rankEl) {
                rankEl.innerText = '[暂不可用]';
                rankEl.title = '月赛云端数据暂时无法连接，请稍后重试';
            }
        });
    }
}

// 网络或项目域名异常时，避免月赛占位符和排行榜无限等待。
async function monthlyCloudRequest(query) {
    let timeoutId;
    try {
        return await Promise.race([
            query,
            new Promise((_, reject) => {
                timeoutId = setTimeout(() => reject(new Error('月赛云端请求超时')), 10000);
            })
        ]);
    } finally {
        clearTimeout(timeoutId);
    }
}

// ---------------- 巅峰月赛 排行榜渲染引擎 (核心升级：直连全网云端) ----------------
async function openMonthlyRanking(evId, cnName, monthKey = getCurrentMonthKey()) {
    document.getElementById('monthly-ranking-title').innerText = `月赛排行榜 - ${cnName}`;
    document.getElementById('monthly-ranking-date-range').innerText = formatMonthlyDateRange(monthKey);
    const list = document.getElementById('monthly-ranking-list');

    showLoadingStatus(list);
    navigateTo('monthly-ranking-page', true);
    setMonthlyRankingEntry(evId, cnName, monthKey);

    let cloudData;
    try {
        const leaderboard = await fetchWeeklyLeaderboard(evId, monthKey);
        cloudData = leaderboard.rows;
        if (leaderboard.cachedAt) {
            const time = new Date(leaderboard.cachedAt).toLocaleString('zh-CN');
            document.getElementById('monthly-ranking-date-range').textContent =
                formatMonthlyDateRange(monthKey) + ' · 榜单缓存于 ' + time;
        }
    } catch (error) {
        console.warn('月赛排行榜加载失败', error);
        list.innerHTML = '<div style="padding: 40px 20px; text-align: center; color: var(--text-muted); font-size: 15px;">月赛云端数据暂不可用，请稍后重试</div>';
        return;
    }
    let allEntries = [];

    // 补入这个榜单所覆盖周次的个人最佳成绩。
    let attemptsData = getMonthlyBestAttempts(evId, monthKey);
    if (attemptsData) {
        let res = processMonthlyResults(attemptsData, evId);
        allEntries.push({
            username: uiSettings.username,
            wca_id: uiSettings.wcaId || '',
            details: res.detailsStr,
            raw_ms: res.sortAvgMs === Infinity ? 99999999 : res.sortAvgMs,
            sortSingleMs: res.sortSingleMs
        });
    }

    if (cloudData && cloudData.length > 0) {
        allEntries = allEntries.concat(cloudData);
    }

    // 核心新增：基于 WCA ID 或 用户名 进行智能去重，同一个选手只取他最好的一次成绩
    let userMap = {};
    allEntries.forEach(entry => {
        let key = entry.wca_id ? entry.wca_id.toUpperCase() : entry.username;
        if (!userMap[key] || entry.raw_ms < userMap[key].raw_ms) {
            userMap[key] = entry;
        }
    });

    let finalEntries = Object.values(userMap);

    if (finalEntries.length === 0) {
        list.innerHTML = '<div style="padding: 40px 20px; text-align: center; color: var(--text-main); font-size: 15px;">暂无成绩</div>';
        return;
    }

    // 重新排序
    finalEntries.sort((a, b) => {
        if (a.raw_ms !== b.raw_ms) return a.raw_ms - b.raw_ms;
        return (a.sortSingleMs || Infinity) - (b.sortSingleMs || Infinity);
    });

    list.innerHTML = '';

    finalEntries.forEach((entry, index) => {
        let row = document.createElement('div');
        row.className = 'monthly-event-row monthly-ranking-row';
        row.style.cursor = 'default';

        row.innerHTML = `
            <span class="monthly-ranking-place"></span>
            <div class="monthly-ranking-person"></div>
            <div class="monthly-event-result">
                <div class="monthly-event-average"></div>
                <div class="monthly-event-details"></div>
            </div>
        `;
        row.querySelector('.monthly-ranking-place').textContent = index + 1;
        const person = row.querySelector('.monthly-ranking-person');
        person.textContent = entry.username;
        if (entry.wca_id) {
            const wcaId = document.createElement('span');
            wcaId.className = 'monthly-ranking-wca-id';
            wcaId.textContent = entry.wca_id;
            person.append(document.createElement('br'), wcaId);
            person.style.cursor = 'pointer';
            person.onclick = () => handleMonthlyRankingClick(entry.wca_id);
        }
        row.querySelector('.monthly-event-average').textContent =
            entry.raw_ms >= 99999999 ? 'DNF' : formatTimerOutput(entry.raw_ms);
        row.querySelector('.monthly-event-details').textContent = entry.details;
        list.appendChild(row);
    });
}

// ---------------- 巅峰月赛 个人主页跳转与校验引擎 ----------------
let wcaidCheckTimer = null;

async function handleMonthlyRankingClick(wcaId) {
    if (!wcaId) return;

    // 1. 弹出专属卡片，展示“载入中”状态
    const modal = document.getElementById('wcaid-check-modal');
    const spinner = document.getElementById('wcaid-check-spinner');
    const textEl = document.getElementById('wcaid-check-text');

    clearTimeout(wcaidCheckTimer);
    modal.classList.remove('popup-fade-out');
    modal.style.display = 'flex';

    // 初始化卡片为加载状态
    spinner.style.display = 'block';
    textEl.innerText = '载入中...';
    textEl.style.color = 'var(--text-main)';

    let player = null;
    // 2. 本地全量库内秒查
    let exact = allCubersData.find(c => c && c.person && c.person.wca_id.toUpperCase() === wcaId.toUpperCase());

    if (exact) {
        player = exact;
    } else {
        // 3. 本地查无此人，静默去 WCA 官方库捞数据
        try {
            let res = await fetch(`https://www.worldcubeassociation.org/api/v0/persons/${wcaId.toUpperCase()}`);
            if (res.ok) player = await res.json();
        } catch(e) {}
    }

    if (player) {
        // 4. 找到数据，直接隐藏卡片并跳转
        modal.style.display = 'none';
        addSearchHistory(player);
        renderPersonPage(player);
    } else {
        // 5. 查无此人，卡片就地无缝变身错误提示
        spinner.style.display = 'none'; // 隐藏转圈动画
        textEl.innerText = 'WCA ID 不存在';
        textEl.style.color = 'var(--text-main)'; // 保持和“载入中”同款的高级灰黑底色

        // 3秒后自动解封关闭
        wcaidCheckTimer = setTimeout(() => {
            closeWcaidCheckModal();
        }, 3000);
    }
}

function closeWcaidCheckModal(e) {
    if (e) {
        // 绝对防御：强行吃掉所有的点击穿透事件，确保不会误点到下面的其他选手
        e.stopPropagation();
        e.preventDefault();
    }
    const modal = document.getElementById('wcaid-check-modal');
    if (modal.style.display === 'none') return;

    modal.classList.add('popup-fade-out');
    setTimeout(() => {
        modal.style.display = 'none';
        modal.classList.remove('popup-fade-out');
    }, 200);
}

// ---------------- 弹窗与进出控制 ----------------
let monthlyEntryChecking = false;
async function openMonthlyEntry(evId, cnName) {
    if (monthlyEntryChecking) return;
    if (getMonthlyAttempts(evId)) {
        alert('本周该项目已经参加过，下周可再次参赛。');
        return;
    }
    monthlyEntryChecking = true;
    try {
        const client = await ensureSupabaseClient();
        const range = getCurrentWeekCloudRange();
        const {data, error} = await monthlyCloudRequest(client.from('WeeklyRecord')
            .select('wca_id,username').eq('event_id', evId)
            .gte('created_at', range.start).lt('created_at', range.end));
        if (error) throw error;
        const myId = (uiSettings.wcaId || '').trim().toUpperCase();
        if (data.some(entry => myId ? (entry.wca_id || '').trim().toUpperCase() === myId
            : !(entry.wca_id || '').trim() && entry.username === uiSettings.username)) {
            alert('本周该项目已经参加过，下周可再次参赛。');
            return;
        }
    } catch (error) {
        console.warn('月赛参赛资格验证失败', error);
        alert('暂时无法验证本周参赛记录，请稍后重试。');
        return;
    } finally {
        monthlyEntryChecking = false;
    }
    currentMonthlyEventTarget = evId;
    currentMonthlyEventName = cnName;
    document.getElementById('monthly-entry-modal').style.display = 'flex';
}
function closeMonthlyEntry() { document.getElementById('monthly-entry-modal').style.display = 'none'; }
let monthlyExitDestination = null;

function requestMonthlyExit(destination) {
    if (!document.querySelector('#monthly-timer-page.active') || monthlyHasFinished) return false;
    const modal = document.getElementById('monthly-exit-modal');
    if (modal.style.display !== 'flex') {
        monthlyExitDestination = destination;
        modal.style.display = 'flex';
    }
    return true;
}

// Defer the entire navigation action, including the destination's setup.
document.querySelector('.global-nav-header').addEventListener('click', event => {
    const link = event.target.closest('.nav-logo, .dropdown-content a, .nav-search [onclick], #autocomplete-home [onclick]');
    if (!link || !requestMonthlyExit(() => link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
}, true);

function closeMonthlyExit() {
    monthlyExitDestination = null;
    document.getElementById('monthly-exit-modal').style.display = 'none';
}

function finishMonthlyExit() {
    const destination = monthlyExitDestination || goBack;
    monthlyHasFinished = true;
    cancelMonthlyHold();
    monthlyTimerTouchId = null;
    monthlyTimerState = 'IDLE';
    cancelAnimationFrame(monthlyAnimFrame);
    document.getElementById('monthly-penalty-modal').style.display = 'none';
    closeMonthlyManualInput();
    closeMonthlyExit();
    renderMonthlyList();
    destination();
}

function confirmMonthlyExit() {
    // 核心修复：自动给未完成的次数强行塞入 DNS 并立即封存本地成绩
    let format = getEventFormat(currentMonthlyEventTarget);
    let finalAttempts = [...monthlyAttempts];
    while (finalAttempts.length < format.count) {
        finalAttempts.push({ rawMs: Infinity, penalty: 'DNS' });
    }

    markMonthlyParticipated(currentMonthlyEventTarget, finalAttempts);
    finishMonthlyExit();
}

function confirmMonthlyEntry() {
    if (getMonthlyAttempts(currentMonthlyEventTarget)) {
        closeMonthlyEntry();
        alert('本周该项目已经参加过，下周可再次参赛。');
        return;
    }
    // 无论渲染组件出现任何报错，都绝不能阻断页面跳转
    try {
        document.getElementById('monthly-entry-modal').style.display = 'none';
        monthlyAttempts = [];
        monthlyHasFinished = false;
        monthlyTimerState = 'IDLE';

        let displayEl = document.getElementById('monthly-timer-display');
        if(displayEl) {
            displayEl.innerText = formatNbTimerOutput(0);
            displayEl.className = 'timer-display';
        }

        let titleEl = document.getElementById('monthly-timer-title');
        if(titleEl) {
            titleEl.innerText = `巅峰月赛 - ${currentMonthlyEventName}`;
        }
        const monthlyWatermark = document.getElementById('monthly-event-watermark');
        if (monthlyWatermark) monthlyWatermark.className = `cubing-icon event-${currentMonthlyEventTarget}`;

        // 开始时即封存本周名额，刷新或中途退出也不能重复领取同一组打乱。
        markMonthlyParticipated(currentMonthlyEventTarget,
            Array.from({length:getEventFormat(currentMonthlyEventTarget).count}, () => ({rawMs:0, penalty:'DNS'})));
        renderMonthlyAttemptsList();
        renderMonthlyScramble(0);
    } catch (err) {
        console.warn("UI 渲染出现波动，已被系统拦截", err);
    } finally {
        // 核心修复：放在 finally 中，确保 100% 会执行跳转指令
        navigateTo('monthly-timer-page', true);
    }
}

function renderMonthlyAttemptsList() {
    const panel = document.getElementById('monthly-stats-panel');
    if (!panel) return;

    panel.innerHTML = '';

    const format = getEventFormat(currentMonthlyEventTarget);
    if (monthlyAttempts.length >= format.count) document.getElementById('monthly-manual-toggle').disabled = true;

    for (let i = 0; i < format.count; i++) {
        let valStr = '-';

        if (i < monthlyAttempts.length) {
            const att = monthlyAttempts[i];

            if (att.penalty === '+2') {
                valStr = formatNbTimerOutput(att.rawMs + 2000) + '+';
            } else if (att.penalty === 'DNF') {
                valStr = 'DNF';
            } else if (att.penalty === 'DNS') {
                valStr = 'DNS';
            } else {
                valStr = formatNbTimerOutput(att.rawMs);
            }
        }

        const row = document.createElement('div');
        row.className = 'monthly-attempt-row';
        const index = document.createElement('span');
        index.textContent = i + 1;
        const score = document.createElement('span');
        score.textContent = valStr;
        row.append(index, score);
        panel.appendChild(row);
    }
}

async function renderMonthlyScramble(attemptIndex, savedScrambles = null) {
    const request = ++monthlyScrambleRequest, event = currentMonthlyEventTarget;
    const manualButton = document.getElementById('monthly-manual-toggle');
    manualButton.disabled = true;
    monthlyScrambleReady = false;
    try {
        const scrambles = savedScrambles ?? (await ensureMonthlyScrambles(event))[event];
        if (request !== monthlyScrambleRequest || event !== currentMonthlyEventTarget) return;

        if (!scrambles || attemptIndex >= scrambles.length) return;

        const scramble = scrambles[attemptIndex];
        currentMonthlyScramble = scramble;
        monthlyScrambleReady = true;
        manualButton.disabled = false;
        let textEl = document.getElementById('monthly-scramble-text');
        if (textEl) textEl.innerHTML = currentMonthlyEventTarget === 'minx'
            ? timerScrambleLines(scramble, 'minx').replaceAll('\n', '<br>') : scramble;
        const monthlyPage = document.getElementById('monthly-timer-page');
        if (monthlyPage) monthlyPage.classList.toggle('long-scramble',
            ['555', '666', '777', 'minx'].includes(currentMonthlyEventTarget) || scramble.replace(/<[^>]*>/g, '').length > 260);

        const displayEl = document.getElementById('monthly-scramble-display');
        if (displayEl && currentMonthlyEventTarget === 'fto') {
            void updateTimerDiagram(displayEl.id, scramble, currentMonthlyEventTarget);
        } else if (displayEl) {
            timerDiagramJobs.get(displayEl.id)?.controller.abort();
            delete displayEl.dataset.diagramPending;
            delete displayEl.dataset.fto2dReady;
            const oldStatus = displayEl.parentElement.querySelector('.timer-diagram-status');
            if (oldStatus) oldStatus.hidden = true;
            let cleanScramble = scramble.replace(/<br>/g, ' ');

            // 给官方组件的操作套上异常捕获罩，即使报错也只在后台静默处理
            try {
                displayEl.setAttribute('puzzle', getCubingJsPuzzle(currentMonthlyEventTarget));
                displayEl.setAttribute('visualization', '2D');
                displayEl.setAttribute('alg', cleanScramble);
                displayEl.style.transition = "transform 0.3s cubic-bezier(0.25, 0.8, 0.25, 1)";
                displayEl.style.transform = `scale(${getScrambleZoom(currentMonthlyEventTarget)})`;

                setTimeout(() => {
                    try { displayEl.timestamp = "end"; } catch(e){}
                }, 10);
            } catch(renderErr) {
                console.warn(`[${currentMonthlyEventTarget}] 项目的打乱图渲染失败，已降级为仅文本显示`, renderErr);
            }
        }
    } catch (err) {
        console.warn("打乱引擎生成失败", err);
    }
}

// ---------------- 计时与判定逻辑 ----------------
function startMonthlyTimer(stamp = performance.now()) {
    if (!monthlyScrambleReady) { monthlyTimerState = 'IDLE'; return; }
    monthlyTimerState = 'RUNNING';
    document.getElementById('monthly-manual-toggle').disabled = true;
    const display = document.getElementById('monthly-timer-display');
    display.classList.remove('ready');
    monthlyStartTime = stamp;

    let lastOutput;
    function update() {
        if (monthlyTimerState !== 'RUNNING') return;
        const output = formatNbTimerOutput(performance.now() - monthlyStartTime);
        if (output !== lastOutput) {
            display.textContent = output;
            lastOutput = output;
        }
        monthlyAnimFrame = requestAnimationFrame(update);
    }
    monthlyAnimFrame = requestAnimationFrame(update);
}

function stopMonthlyTimer() {
    monthlyTimerState = 'IDLE';
    cancelAnimationFrame(monthlyAnimFrame);
    currentMonthlyRawMs = Math.floor(performance.now() - monthlyStartTime);
    document.getElementById('monthly-timer-display').innerText = formatNbTimerOutput(currentMonthlyRawMs);

    document.getElementById('monthly-penalty-index').innerText = `#${monthlyAttempts.length + 1}`;
    setMonthlyPenalty('');
    document.getElementById('monthly-penalty-modal').style.display = 'flex';
}

function setMonthlyPenalty(pen) {
    currentMonthlyPen = pen;
    ['none', 'plus2', 'dnf'].forEach(id => document.getElementById(`monthly-pen-${id}`).classList.remove('active'));
    if (pen === '') document.getElementById('monthly-pen-none').classList.add('active');
    else if (pen === '+2') document.getElementById('monthly-pen-plus2').classList.add('active');
    else if (pen === 'DNF') document.getElementById('monthly-pen-dnf').classList.add('active');

    let simDisp = "";
    if (pen === '+2') simDisp = formatNbTimerOutput(currentMonthlyRawMs + 2000) + '+';
    else if (pen === 'DNF') simDisp = 'DNF';
    else simDisp = formatNbTimerOutput(currentMonthlyRawMs);
    document.getElementById('monthly-penalty-time').innerText = simDisp;
}

function showMonthlyFinishAlert() {
    const modal = document.getElementById('monthly-finish-modal');
    modal.classList.remove('popup-fade-out');
    modal.style.display = 'flex';
    clearTimeout(monthlyFinishTimer);
    monthlyFinishTimer = setTimeout(() => {
        closeMonthlyFinishAlert();
    }, 3000);
}

function closeMonthlyFinishAlert() {
    const modal = document.getElementById('monthly-finish-modal');
    if (modal.style.display === 'none') return;
    modal.classList.add('popup-fade-out');
    setTimeout(() => { modal.style.display = 'none'; modal.classList.remove('popup-fade-out'); }, 200);
}

function finishMonthlyAttempt(rawMs, penalty) {
    if (monthlyHasFinished || !monthlyScrambleReady) return;
    monthlyScrambleReady = false;
    monthlyAttempts.push({ rawMs, penalty, timestamp: getNowFormatted(), scramble: currentMonthlyScramble });

    const eventId = currentMonthlyEventTarget;
    renderMonthlyAttemptsList();
    if (monthlyAttempts.length < getEventFormat(eventId).count) {
        renderMonthlyScramble(monthlyAttempts.length);
        return;
    }

    monthlyHasFinished = true;
    markMonthlyParticipated(eventId, monthlyAttempts);
    renderMonthlyList();
    showMonthlyFinishAlert();
    syncMonthlyResultToCloud();

    const records = monthlyAttempts.slice();
    setTimeout(() => syncMonthlyTimerHistory(eventId, records), 0);
}

function syncMonthlyTimerHistory(eventId, attempts) {
    loadTimerData();
    if (!timerDataLoaded) return;
    const history = timerHistoryData[eventId] ??= [];
    history.unshift(...attempts.slice().reverse());
    saveTimerData();
}

function resumeMonthlyTimer() {
    const modal = document.getElementById('monthly-penalty-modal');
    if (modal.style.display !== 'flex' || !monthlyScrambleReady || monthlyHasFinished ||
        !document.querySelector('#monthly-timer-page.active')) return;
    modal.style.display = 'none';
    setMonthlyPenalty('');
    startMonthlyTimer(performance.now() - currentMonthlyRawMs);
}

function confirmMonthlyPenalty() {
    if (document.getElementById('monthly-penalty-modal').style.display !== 'flex') return;
    document.getElementById('monthly-penalty-modal').style.display = 'none';
    finishMonthlyAttempt(currentMonthlyRawMs, currentMonthlyPen);
}

// ---------------- 手动成绩输入与解析引擎 ----------------
let currentManualPenalty = '';
let invalidToastTimer = null;

function isMonthlyManualOpen() {
    return document.getElementById('monthly-manual-modal').style.display === 'flex';
}

function toggleMonthlyManualInput() {
    if (isMonthlyManualOpen()) {
        closeMonthlyManualInput();
        return;
    }
    if (!monthlyTimingAvailable() || monthlyTimerState !== 'IDLE') return;
    setManualPenalty('');
    openManualScoreCard('monthly-manual-modal');
    document.getElementById('monthly-manual-toggle').setAttribute('aria-expanded', 'true');
}

function closeMonthlyManualInput() {
    const modal = document.getElementById('monthly-manual-modal');
    const restoreFocus = modal.contains(document.activeElement);
    modal.style.display = 'none';
    const button = document.getElementById('monthly-manual-toggle');
    button.setAttribute('aria-expanded', 'false');
    if (restoreFocus) button.focus({ preventScroll: true });
}

document.addEventListener('click', (event) => {
    if (!isMonthlyManualOpen() || event.target.closest?.('#monthly-manual-modal, #monthly-manual-toggle, #invalid-input-toast')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    closeMonthlyManualInput();
}, true);

function setManualPenalty(pen) {
    currentManualPenalty = pen;
    ['none', 'plus2', 'dnf'].forEach(id => document.getElementById(`manual-pen-${id}`).classList.remove('active'));
    if (pen === '') document.getElementById('manual-pen-none').classList.add('active');
    else if (pen === '+2') document.getElementById('manual-pen-plus2').classList.add('active');
    else if (pen === 'DNF') document.getElementById('manual-pen-dnf').classList.add('active');
}

function manualInput(val) {
    const inputEl = document.getElementById('monthly-manual-input');
    if (val === 'CLEAR') {
        inputEl.value = '';
    } else if (val === 'BACK') {
        inputEl.value = inputEl.value.slice(0, -1);
    } else {
        if (inputEl.value.length < 12) inputEl.value += val;
    }
}

function showInvalidInputToast() {
    const toast = document.getElementById('invalid-input-toast');
    toast.style.display = 'block';
    clearTimeout(invalidToastTimer);
    invalidToastTimer = setTimeout(() => { toast.style.display = 'none'; }, 2000);
}

function parseManualTime(str) {
    const time = /^(?:(\d+):)?(\d*)(?:\.(\d*))?$/.exec(str.trim().replaceAll('：', ':'));
    if (!time || (!time[2] && !time[3])) return null;
    const [, minutes, seconds, fraction = ''] = time;
    if (minutes && Number(seconds) >= 60) return null;
    const ms = Number(minutes || 0) * 60000 + Number(seconds) * 1000 + Number(fraction.slice(0, 3).padEnd(3, '0'));
    return Number.isSafeInteger(ms) ? ms : null;
}

const manualScoreDesktop = matchMedia('(pointer: fine)');

function openManualScoreCard(id) {
    const modal = document.getElementById(id);
    const desktopInput = modal.querySelector('.manual-score-desktop input');
    for (const input of modal.querySelectorAll('input')) {
        input.value = '';
        input.placeholder = formatNbTimerOutput(0);
    }
    modal.style.display = 'flex';
    if (manualScoreDesktop.matches) desktopInput.focus({ preventScroll: true });
}

function readManualScore(id, penalty) {
    const modal = document.getElementById(id);
    if (modal.style.display !== 'flex') return null;
    const desktop = manualScoreDesktop.matches;
    const input = modal.querySelector(desktop ? '.manual-score-desktop input' : '.manual-score-readout');
    let value = input.value.trim();
    if (desktop && /^dnf$/i.test(value)) return { rawMs: Infinity, penalty: 'DNF' };
    if (desktop && value.endsWith('+2')) {
        penalty = '+2';
        value = value.slice(0, -2);
    }
    if (!value && penalty === 'DNF') return { rawMs: Infinity, penalty };
    const rawMs = parseManualTime(value);
    if (rawMs !== null) return { rawMs, penalty };
    showInvalidInputToast();
    if (desktop) input.focus({ preventScroll: true });
    return null;
}

function confirmMonthlyManual() {
    const attempt = readManualScore('monthly-manual-modal', currentManualPenalty);
    if (!attempt) return;
    finishMonthlyAttempt(attempt.rawMs, attempt.penalty);
    closeMonthlyManualInput();
}

// ---------------- 专属按键与触屏控制 ----------------
document.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape' && isMonthlyManualOpen()) {
        e.preventDefault();
        closeMonthlyManualInput();
        return;
    }
    if (!monthlyTimingAvailable() || e.target.closest?.('.monthly-timer-actions')) return;
    if (monthlyTimerState === 'IDLE' && e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) beginMonthlyHold(e);
    } else if (monthlyTimerState === 'RUNNING' && e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        stopMonthlyTimer();
    }
});

document.addEventListener('keyup', (e) => {
    if (e.code !== 'Space' || monthlyTimerTouchId !== null) return;
    if (!document.getElementById('monthly-timer-page').classList.contains('active')) return;
    releaseMonthlyHold(e);
});

// ================= NB Timer 手动成绩输入引擎 =================
let currentNbManualPenalty = '';

function closeNbDirectionalCards() {
    ['nb-manual-modal','nb-delete-last-modal','nb-edit-last-modal'].forEach(id=>{
        const card=document.getElementById(id);
        if(card) card.style.display='none';
    });
}

function openNbManualInput() {
    closeNbDirectionalCards();
    if (!timerScrambleReady) return;
    setNbManualPenalty('');
    openManualScoreCard('nb-manual-modal');
}

function closeNbManualInput() {
    document.getElementById('nb-manual-modal').style.display = 'none';
}

function setNbManualPenalty(pen) {
    currentNbManualPenalty = pen;
    ['none', 'plus2', 'dnf'].forEach(id => document.getElementById(`nb-manual-pen-${id}`).classList.remove('active'));
    if (pen === '') document.getElementById('nb-manual-pen-none').classList.add('active');
    else if (pen === '+2') document.getElementById('nb-manual-pen-plus2').classList.add('active');
    else if (pen === 'DNF') document.getElementById('nb-manual-pen-dnf').classList.add('active');
}

function nbManualInput(val) {
    const inputEl = document.getElementById('nb-manual-input');
    if (val === 'CLEAR') {
        inputEl.value = '';
    } else if (val === 'BACK') {
        inputEl.value = inputEl.value.slice(0, -1);
    } else {
        if (inputEl.value.length < 12) inputEl.value += val;
    }
}

function confirmNbManual() {
    const attempt = readManualScore('nb-manual-modal', currentNbManualPenalty);
    if (!attempt) return;

    addNbTimerSolve({
        rawMs: attempt.rawMs,
        penalty: attempt.penalty,
        timestamp: getNowFormatted(),
        ftoOrientation: getTimerFtoOrientation() === 'yellow-blue' ? 'yellow-blue' : undefined,
        scramble: currentTimerMode === 'smart' ? '' : getTimerAttemptScramble()
    });

    closeNbManualInput();
    recalculateSessionStats();
    saveTimerData();
    generateScramble();
}

// ================= NB Timer 快捷弹窗功能 (删除与编辑最新成绩) =================
let currentNbEditLastPenalty = '';

function openNbDeleteLast() {
    closeNbDirectionalCards();
    const records = timerHistoryData[getTimerHistoryKey()];
    if (!records || records.length === 0) return; // 如果没有成绩，不响应

    // 渲染序号与成绩
    document.getElementById('delete-last-index').innerText = `#${records.length}`;
    document.getElementById('delete-last-time').innerText = records[0].displayTime;

    document.getElementById('nb-delete-last-modal').style.display = 'flex';
}

function closeNbDeleteLast() {
    document.getElementById('nb-delete-last-modal').style.display = 'none';
}

function confirmNbDeleteLast() {
    const records = timerHistoryData[getTimerHistoryKey()];
    if (records && records.length > 0) {
        records.shift(); // 移除最新的一次成绩
        recalculateSessionStats();
        saveTimerData();
    }
    closeNbDeleteLast();
}

function openNbEditLast() {
    closeNbDirectionalCards();
    const records = timerHistoryData[getTimerHistoryKey()];
    if (!records || records.length === 0) return;

    const r = records[0];
    document.getElementById('edit-last-index').innerText = `#${records.length}`;
    setNbEditLastPenalty(r.penalty); // 自动匹配并展示当前状态

    document.getElementById('nb-edit-last-modal').style.display = 'flex';
}

function closeNbEditLast() {
    document.getElementById('nb-edit-last-modal').style.display = 'none';
}

function setNbEditLastPenalty(pen) {
    currentNbEditLastPenalty = pen;
    ['none', 'plus2', 'dnf'].forEach(id => document.getElementById(`edit-last-pen-${id}`).classList.remove('active'));

    if (pen === '') document.getElementById('edit-last-pen-none').classList.add('active');
    else if (pen === '+2') document.getElementById('edit-last-pen-plus2').classList.add('active');
    else if (pen === 'DNF') document.getElementById('edit-last-pen-dnf').classList.add('active');

    const records = timerHistoryData[getTimerHistoryKey()];
    if (!records || records.length === 0) return;

    let simDisp = "";
    if (pen === '+2') simDisp = formatNbTimerOutput(records[0].rawMs + 2000) + '+';
    else if (pen === 'DNF') simDisp = 'DNF';
    else simDisp = formatNbTimerOutput(records[0].rawMs);

    document.getElementById('edit-last-time').innerText = simDisp;
}

function confirmNbEditLast() {
    const records = timerHistoryData[getTimerHistoryKey()];
    if (records && records.length > 0) {
        records[0].penalty = currentNbEditLastPenalty;
        recalculateSessionStats();
        saveTimerData();
    }
    closeNbEditLast();
}

// ================= 云端数据库接口：周赛/月赛系统 =================

// ================= 云端同步辅助函数 =================
function syncMonthlyResultToCloud() {
    // 利用现成的成绩解析引擎，直接算出最终成绩和带括号的明细文本
    let res = processMonthlyResults(monthlyAttempts, currentMonthlyEventTarget);

    // 数据库的 int8 无法存储 JS 的 Infinity（DNF代表值）
    // 将其转化为 99999999，确保在云端升序排列时 DNF 自动垫底
    let uploadMs = res.sortAvgMs;
    if (uploadMs === Infinity) {
        uploadMs = 99999999;
    }

    // 触发 Supabase 上传接口
    uploadWeeklyResult(
        uiSettings.wcaId || '',
        uiSettings.username || '匿名魔友',
        currentMonthlyEventTarget,
        uploadMs,
        res.detailsStr
    );
}

// 1. 上传成绩到全网
async function uploadWeeklyResult(wcaId, username, eventId, rawMs, details) {
    const client = await ensureSupabaseClient();
    const { data, error } = await client
        .from('WeeklyRecord')
        .insert([
            {
                wca_id: wcaId,
                username: username,
                event_id: eventId,
                raw_ms: rawMs,
                details: details
            }
        ]);

    if (error) {
        console.error('成绩上传失败：', error);
    } else {
        console.log('成绩已同步至排行榜！');
    }
}

// 2. 从全网拉取排行榜
async function fetchWeeklyLeaderboard(eventId, monthKey = getCurrentMonthKey()) {
    const cacheKey = monthKey + ':' + eventId;
    let cache = {};
    try { cache = JSON.parse(localStorage.getItem('nbMonthlyFullWeekRankCache') || '{}'); } catch {}
    if (navigator.onLine === false && cache[cacheKey]) return {rows:cache[cacheKey].rows,cachedAt:cache[cacheKey].savedAt};
    try {
    const monthRange = getMonthlyLeaderboardRange(monthKey);
    const { data, error } = await monthlyCloudRequest(ensureSupabaseClient().then(client => client
        .from('WeeklyRecord')
        .select('*')
        .eq('event_id', eventId)
        .gte('created_at', monthRange.start)
        .lt('created_at', monthRange.end)
        .order('raw_ms', { ascending: true }))); // 月内每周成绩在客户端按选手取最佳

    if (error) {
        console.error('拉取排行榜失败：', error);
        throw error;
    }
    delete cache[cacheKey];
    cache[cacheKey] = { rows: data, savedAt: Date.now() };
    try { localStorage.setItem('nbMonthlyFullWeekRankCache', JSON.stringify(Object.fromEntries(Object.entries(cache).slice(-6)))); } catch {}
    return {rows:data};
    } catch (error) {
        if (cache[cacheKey]) return {rows:cache[cacheKey].rows,cachedAt:cache[cacheKey].savedAt};
        throw error;
    }
}

// =========================================
// 全新简约版首页及衍生页面核心数据引擎
// =========================================

if (typeof window.hasHomeEngineInit === 'undefined') {
    window.hasHomeEngineInit = true;

    window.allCompsData = [];
    window.currentCompsPage = 1;
    window.COMPS_PER_PAGE = 30;

    window.allNewsData = [];
    window.currentNewsPage = 1;
    window.NEWS_PER_PAGE = 10;

    window.originalInitData = initData;
    initData = async function() {
        const ready = window.originalInitData();
        void initHomeData().catch(error => console.warn('首页数据加载失败', error));
        await ready;
    };
}

// ================= 新增：全局搜索跳转直连引擎 =================
window.executeHomeSearch = function() {
    const input = document.getElementById('home-search-input');
    const val = input.value.trim();
    if (!val) return;

    openSearchPage();
    document.getElementById('search-input').value = val;
    input.value = '';
    performSearch();
};

async function initHomeData() {
    setupAutocomplete('home-search-input', 'autocomplete-home', (wcaId) => {
        document.getElementById('home-search-input').value = '';
        showPerson(wcaId);
    });

    document.getElementById('home-search-input').addEventListener('keypress', function (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            executeHomeSearch();
        }
    });

    const competitions = ensureChineseCompetitions().then(fetchCompetitions);
    const newsList = document.getElementById('news-list');
    const recordsList = document.getElementById('mini-records-list');
    const records = ensureLocalPlayers().then(renderHomeRecords).catch(() => {
        recordsList.textContent = '纪录暂时无法读取，请稍后刷新';
    }).finally(() => recordsList.closest('.records-section').classList.remove('is-loading'));
    // Give the first home frame priority over processing historical results.
    const news = new Promise(resolve => {
        if (window.requestIdleCallback) window.requestIdleCallback(() => resolve(), {timeout: 800});
        else setTimeout(resolve, 50);
    }).then(ensureNewsTimeline).catch(error => {
        console.warn('首页资讯加载失败', error);
        newsList.textContent = '资讯暂时无法读取，请稍后刷新';
    });
    await Promise.allSettled([competitions, records, news]);
}

// ---------------- 1. 赛事引擎 ----------------
let competitionListLoadFailed = false;

async function fetchCompetitions() {
    const grid = document.getElementById('recent-comps-grid');
    try {
        const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' });
        let competitions = [...chineseCompsById.values()].map(item => ({
            id: item.id, name: item.name, start_date: item.startDate,
            end_date: item.endDate || item.startDate, city: getChineseCompetitionLocation(item),
            alias: item.alias, province: item.province, cityName: item.city,
            venue: item.venue, venueAddress: item.venueAddress, eventIds: item.eventIds
        }));
        if (!competitions.length) {
            const year = new Date().getFullYear();
            const responses = await Promise.allSettled([year, year + 1].map(y =>
                fetch(`https://wca-api.cubing.com/competition/search?countryId=China&year=${y}&skip=0&take=100`,
                    { signal: AbortSignal.timeout(8000) })
                    .then(response => response.ok ? response.json() : Promise.reject(new Error(`赛事接口 ${response.status}`)))
            ));
            competitions = responses.flatMap(result => result.status === 'fulfilled' ? result.value.data : [])
                .map(item => ({
                    id: item.wcaId, name: item.name, nameZh: item.nameZh,
                    start_date: item.startDate, end_date: item.startDate,
                    city: item.cityName || '中国'
                }));
            if (!competitions.length) throw new Error('赛事缓存及在线接口均不可用');
        }
        const upcomingComps = competitions.filter(c => c.end_date >= todayStr)
            .sort((a, b) => a.start_date.localeCompare(b.start_date));
        const pastComps = competitions.filter(c => c.end_date < todayStr)
            .sort((a, b) => b.start_date.localeCompare(a.start_date));
        competitionNeedsRefresh = true;
        window.allCompsData = [...upcomingComps, ...pastComps];
        if (document.getElementById('comps-page').classList.contains('active')) renderCompsPage();

        let displayComps = [];
        let homeUpcoming = upcomingComps.slice(0, 8);
        displayComps.push(...homeUpcoming);

        if (displayComps.length < 8) {
            let needed = 8 - displayComps.length;
            displayComps.push(...pastComps.slice(0, needed));
        }

        if (displayComps.length === 0) {
            grid.innerHTML = '<div style="color: var(--text-muted); font-size: 14px;">近期暂无赛事</div>';
            return;
        }

        grid.replaceChildren(...displayComps.map(comp => createCompCard(comp, false)));

    } catch (e) {
        grid.innerHTML = '<div style="color: #e63946; font-size: 14px;">赛事数据拉取失败，请检查网络连接</div>';
        competitionListLoadFailed = !window.allCompsData.length;
        if (competitionListLoadFailed) renderCompsPage();
    }
}

function competitionStatus(comp) {
    const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
    if((comp.end_date||comp.start_date)<today)return {text:'已结束',className:'status-ended'};
    if(comp.start_date>today)return {text:'未开始',className:'status-upcoming'};
    return {text:'进行中',className:'status-active'};
}
function createCompCard(comp, isListPage = false) {
    const compName = comp.nameZh || getChineseCompetitionName(comp.name, comp.id);
    const city = comp.city || '中国';

    const {text:statusText,className:statusClass}=competitionStatus(comp);

    const card = document.createElement('div');
    card.className = 'comp-card';
    card.setAttribute('role', 'link');
    card.tabIndex = 0;
    card.setAttribute('aria-label', `查看${compName}详情`);
    card.onclick = () => openCompetitionDetail(comp);
    card.onkeydown = event => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openCompetitionDetail(comp);
        }
    };

    let tagHtml = statusText ? `<div class="comp-status-tag ${statusClass}">${statusText}</div>` : '';

    card.innerHTML = `
        <div class="comp-title">${compName}</div>
        <div class="comp-meta-col">
            <div class="comp-meta-row"><span class="comp-meta-icon" aria-hidden="true">📍</span><span class="comp-meta-text">${city}</span></div>
            <div class="comp-meta-row"><span class="comp-meta-icon" aria-hidden="true">📅</span><span class="comp-meta-text">${comp.start_date}</span></div>
        </div>
        ${tagHtml}
    `;
    if (!isListPage) {
        const meta=card.querySelector('.comp-meta-col'),date=meta.lastElementChild,tag=card.querySelector('.comp-status-tag');
        const line=document.createElement('div');line.className='comp-date-status';line.append(date);if(tag)line.append(tag);meta.append(line);
    }
    return card;
}

let competitionDetailController = null;
let competitionWcifPromise = null;
let activeCompetitionChineseVenue = null;

function competitionDetailDate(start, end) {
    if (!start) return '待公布';
    return end && end !== start ? `${start} 至 ${end}` : start;
}

function competitionDetailFact(label, value, countdownId = '') {
    if (value === undefined || value === null || value === '') return;
    const group = document.createElement('div');
    group.className = 'competition-detail-registration-group';
    const row = document.createElement('div');
    row.className = 'competition-detail-fact';
    const title = document.createElement('span');
    title.textContent = label;
    const content = document.createElement('span');
    content.textContent = String(value);
    row.append(title, content);
    group.append(row);
    if (countdownId) {
        const countdown = document.createElement('div');
        countdown.id = countdownId;
        countdown.className = 'competition-detail-countdown';
        countdown.hidden = true;
        group.append(countdown);
    }
    document.getElementById('competition-detail-registration').appendChild(group);
}

function renderCompetitionDetail(comp, detail) {
    const name = comp.nameZh || getChineseCompetitionName(detail?.name || comp.name, comp.id);
    const start = detail?.start_date || comp.start_date;
    const end = detail?.end_date || comp.end_date;
    document.getElementById('competition-detail-name').textContent = name;
    document.getElementById('competition-detail-date').textContent = competitionDetailDate(start, end);
    document.getElementById('competition-detail-city').textContent = comp.city || detail?.city || '中国';
    const capacity = detail?.competitor_limit || activeCompetitionWcif?.competitorLimit;
    document.getElementById('competition-detail-capacity').textContent = capacity ? `${capacity} 人` : '人数待公布';
    const facts = document.getElementById('competition-detail-registration');
    facts.replaceChildren();
    competitionDetailFact('开放', competitionDetailTime(detail?.registration_open || activeCompetitionWcif?.registrationInfo?.openTime), 'competition-detail-open-countdown');
    competitionDetailFact('截止', competitionDetailTime(detail?.registration_close || activeCompetitionWcif?.registrationInfo?.closeTime), 'competition-detail-close-countdown');
    if (!facts.childElementCount) facts.textContent = '报名时间待公布';
    startCompetitionCountdown();
    const venue = detail?.venue || '';
    const chineseVenue = venue.match(/[（(]([^（）()]*[\u3400-\u9fff][^（）()]*)[）)]/)?.[1];
    document.getElementById('competition-detail-venue').textContent = activeCompetitionChineseVenue?.venue || chineseVenue || venue || '场馆待公布';
    const address = [detail?.venue_address, detail?.venue_details].filter(Boolean).join(' · ');
    document.getElementById('competition-detail-address').textContent = activeCompetitionChineseVenue?.address || address;
    const eventIds = Array.isArray(detail?.event_ids) ? detail.event_ids : [];
    const eventsSection = document.getElementById('competition-detail-events-section');
    const events = document.getElementById('competition-detail-events');
    events.replaceChildren();
    eventsSection.hidden = !eventIds.length;
    document.getElementById('competition-detail-event-count').textContent = eventIds.length ? `共 ${eventIds.length} 项` : '';
    renderCompetitionEventFilters(eventIds);
    eventIds.forEach(id => {
        const item = document.createElement('span');
        const icon = document.createElement('i');
        icon.className = `cubing-icon event-${id}`;
        icon.setAttribute('aria-hidden', 'true');
        item.append(icon, document.createTextNode(eventDict.find(event => event.id === id)?.name || id));
        events.appendChild(item);
    });
    const rawInfo = typeof detail?.information === 'string' ? detail.information.trim() : '';
    const info = rawInfo.includes('<') ? new DOMParser().parseFromString(rawInfo, 'text/html').body.textContent.trim() : rawInfo;
    const genericInfo = /please check the competition website for more information/i.test(info);
    document.getElementById('competition-detail-info-section').hidden = !info || genericInfo;
    document.getElementById('competition-detail-info').textContent = genericInfo ? '' : info;
}

function competitionDetailTime(value) {
    if (!value) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false
    }).format(date);
}

function paintCompetitionCountdown(element, remainingMs) {
    if (!element) return;
    const total = Math.max(0, Math.ceil(remainingMs / 1000));
    const values = [Math.floor(total / 86400), Math.floor(total % 86400 / 3600), Math.floor(total % 3600 / 60), total % 60];
    const labels = ['天', '小时', '分钟', '秒'];
    if (!element.firstElementChild) {
        values.forEach((_, index) => {
            const part = document.createElement('span');
            part.className = 'competition-detail-countdown-part';
            const number = document.createElement('strong');
            const label = document.createElement('small');
            label.textContent = labels[index];
            part.append(number, label);
            element.append(part);
        });
    }
    [...element.children].forEach((part, index) => { part.firstElementChild.textContent = String(values[index]); });
}

function updateCompetitionCountdown() {
    const detail = activeCompetitionWcaData;
    const openEl = document.getElementById('competition-detail-open-countdown');
    const closeEl = document.getElementById('competition-detail-close-countdown');
    if (!openEl && !closeEl) return;
    const open = Date.parse(detail?.registration_open || activeCompetitionWcif?.registrationInfo?.openTime || '');
    const close = Date.parse(detail?.registration_close || activeCompetitionWcif?.registrationInfo?.closeTime || '');
    const now = Date.now();
    const capacity = Number(detail?.competitor_limit || activeCompetitionWcif?.competitorLimit);
    const accepted = activeCompetitionWcif ? (activeCompetitionWcif.persons || []).filter(person => person.registration?.status === 'accepted' && person.registration?.isCompeting !== false).length : null;
    const availabilityKnown = Number.isFinite(capacity) && capacity > 0 && accepted !== null;
    if (openEl) {
        openEl.hidden = !Number.isFinite(open) || (now >= open && !availabilityKnown);
        if (!openEl.hidden) paintCompetitionCountdown(openEl, open - now);
    }
    if (closeEl) {
        closeEl.hidden = !Number.isFinite(close) || !Number.isFinite(open) || now < open || !availabilityKnown || accepted >= capacity;
        if (!closeEl.hidden) paintCompetitionCountdown(closeEl, close - now);
    }
}

function startCompetitionCountdown() {
    if (competitionCountdownTimer) clearInterval(competitionCountdownTimer);
    updateCompetitionCountdown();
    if (document.getElementById('competition-detail-page').classList.contains('active') &&
        (activeCompetitionWcaData?.registration_open || activeCompetitionWcaData?.registration_close || activeCompetitionWcif?.registrationInfo?.openTime)) {
        competitionCountdownTimer = setInterval(updateCompetitionCountdown, 1000);
    }
}

function startCompetitionAvailabilityRefresh(comp) {
    if (competitionAvailabilityTimer) clearInterval(competitionAvailabilityTimer);
    competitionAvailabilityTimer = setInterval(() => {
        if (activeCompetitionDetail !== comp || !document.getElementById('competition-detail-page').classList.contains('active')) return;
        const open = Date.parse(activeCompetitionWcaData?.registration_open || activeCompetitionWcif?.registrationInfo?.openTime || '');
        const close = Date.parse(activeCompetitionWcaData?.registration_close || activeCompetitionWcif?.registrationInfo?.closeTime || '');
        if (Number.isFinite(open) && Number.isFinite(close) && Date.now() >= open && Date.now() < close) {
            competitionWcifPromise = null;
            activeCompetitionWcif = null;
            updateCompetitionCountdown();
            loadCompetitionWcif(comp);
        }
    }, 5 * 60 * 1000);
}

async function openCompetitionDetail(comp) {
    if (!comp?.id || !/^[A-Za-z0-9_-]+$/.test(comp.id)) return;
    competitionDetailController?.abort();
    const controller = new AbortController();
    competitionDetailController = controller;
    activeCompetitionDetail = comp;
    activeCompetitionWcaData = null;
    activeCompetitionChineseVenue = null;
    activeCompetitionWcif = null;
    competitionPeopleEventFilter = '';
    competitionPeopleSortType = 'average';
    competitionWcifPromise = null;
    if (competitionAvailabilityTimer) clearInterval(competitionAvailabilityTimer);
    navigateTo('competition-detail-page', true);
    renderCompetitionDetail(comp, null);
    showLoadingStatus(document.getElementById('competition-detail-schedule'));
    showLoadingStatus(document.getElementById('competition-detail-people'));
    showLoadingStatus(document.getElementById('competition-detail-hot-people'));
    showCompetitionDetailTab('schedule');
    loadCompetitionWcif(comp);
    const cubingId = comp.alias || comp.id.replace(/([a-z])([A-Z])/g, '$1-$2').replace(/([A-Za-z])(\d{4})$/, '$1-$2');
    document.getElementById('competition-detail-wca-link').href = `https://www.worldcubeassociation.org/competitions/${encodeURIComponent(comp.id)}`;
    document.getElementById('competition-detail-cubing-link').href = `https://cubing.com/competition/${encodeURIComponent(cubingId)}`;
    // This is the same Cubing China search API already used for the competition list.
    // Its optional Chinese venue fields vary, so only use values that contain Chinese text.
    const year = String(comp.start_date || '').slice(0, 4);
    if (/^\d{4}$/.test(year)) {
        fetch(`https://wca-api.cubing.com/competition/search?countryId=China&year=${year}&skip=0&take=100`, { signal: controller.signal })
            .then(response => response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`)))
            .then(result => {
                if (controller.signal.aborted || activeCompetitionDetail !== comp) return;
                const item = (Array.isArray(result.data) ? result.data : []).find(entry => entry.wcaId === comp.id);
                if (!item) return;
                const chineseFields = Object.entries(item).filter(([key, value]) =>
                    /venue|address|location|place|hall/i.test(key) && typeof value === 'string' && /[\u3400-\u9fff]/.test(value));
                const venue = chineseFields.find(([key]) => /venue|hall|place/i.test(key))?.[1] || '';
                const address = chineseFields.find(([key]) => /address|location/i.test(key))?.[1] || '';
                if (venue || address) {
                    activeCompetitionChineseVenue = { venue, address };
                    renderCompetitionDetail(comp, activeCompetitionWcaData);
                }
            }).catch(error => { if (error.name !== 'AbortError') console.info('粗饼接口暂无可用的中文场馆资料', error); });
    }
    try {
        const response = await fetch(`https://www.worldcubeassociation.org/api/v0/competitions/${encodeURIComponent(comp.id)}`, { signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const result = await response.json();
        if (controller.signal.aborted || activeCompetitionDetail !== comp) return;
        activeCompetitionWcaData = result.competition || result;
        renderCompetitionDetail(comp, activeCompetitionWcaData);
    } catch (error) {
        if (error.name === 'AbortError') return;
        console.warn('赛事详情加载失败', error);
    }
}

function getCompetitionWcif(comp) {
    if (!competitionWcifPromise) {
        const url = `https://www.worldcubeassociation.org/api/v0/competitions/${encodeURIComponent(comp.id)}/wcif/public`;
        const signal = competitionDetailController?.signal;
        const request = (async () => {
            for (let attempt = 0; attempt < 2; attempt++) {
                const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
                if (response.ok) return response.json();
                if (attempt === 0 && [429, 502, 503, 504].includes(response.status)) {
                    await new Promise(resolve => setTimeout(resolve, 1200));
                    continue;
                }
                throw new Error(`HTTP ${response.status}`);
            }
        })();
        competitionWcifPromise = request;
        request.catch(() => { if (competitionWcifPromise === request) competitionWcifPromise = null; });
    }
    return competitionWcifPromise;
}

function showCompetitionDetailTab(tab) {
    for (const name of ['schedule', 'people']) {
        const selected = name === tab;
        document.getElementById(`competition-detail-${name}`).hidden = !selected;
        const button = document.getElementById(`competition-detail-${name}-tab`);
        button.classList.toggle('active', selected);
        button.setAttribute('aria-selected', String(selected));
    }
}

async function loadCompetitionWcif(comp) {
    try {
        const wcif = await getCompetitionWcif(comp);
        if (activeCompetitionDetail !== comp) return;
        activeCompetitionWcif = wcif;
        renderCompetitionDetail(comp, activeCompetitionWcaData);
        updateCompetitionCountdown();
        loadCompetitionSchedule(wcif);
        loadCompetitionPeople(wcif);
    } catch (error) {
        if (activeCompetitionDetail !== comp || error.name === 'AbortError') return;
        console.warn('公开 WCIF 加载失败', error);
        const message = error.message === 'HTTP 404' ? 'WCA 暂未提供这场赛事的公开 WCIF 数据。' : `WCA 公开接口暂时无法读取${/^HTTP \d+$/.test(error.message) ? `（${error.message}）` : '（网络错误）'}，请稍后重试。`;
        document.getElementById('competition-detail-schedule').textContent = message;
        document.getElementById('competition-detail-people').textContent = message;
        document.getElementById('competition-detail-hot-people').textContent = message;
    }
}

function loadCompetitionSchedule(wcif = activeCompetitionWcif) {
    const comp = activeCompetitionDetail;
    if (!comp) return;
    const container = document.getElementById('competition-detail-schedule');
    if (!wcif) return;
    try {
        const rounds = new Map((wcif.events || []).flatMap(event => (event.rounds || []).map((round, index) =>
            [round.id, { index: index + 1, count: event.rounds.length, advancement: round.advancementCondition }])));
        const activityMap = new Map();
        const collect = (activities, room) => (activities || []).forEach(activity => {
            const code = String(activity.activityCode || '').match(/^([^-]+-r\d+)(?:-(?:g|a)\d+)*$/)?.[1];
            if (code && activity.startTime && activity.endTime) {
                const existing = activityMap.get(code);
                if (!existing) activityMap.set(code, { activityCode: code, startTime: activity.startTime, endTime: activity.endTime, room });
                else {
                    if (activity.startTime < existing.startTime) existing.startTime = activity.startTime;
                    if (activity.endTime > existing.endTime) existing.endTime = activity.endTime;
                }
            }
            collect(activity.childActivities, room);
        });
        (wcif.schedule?.venues || []).forEach(venue => (venue.rooms || []).forEach(room => collect(room.activities, room.name)));
        const activities = [...activityMap.values()];
        activities.sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)));
        container.replaceChildren();
        if (!activities.length) {
            container.textContent = '该赛事暂未公布公开赛程。';
            return;
        }
        let currentDay = '';
        activities.forEach(activity => {
            const date = new Date(activity.startTime);
            if (Number.isNaN(date.getTime())) return;
            const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
            if (day !== currentDay) {
                currentDay = day;
                const heading = document.createElement('div');
                heading.className = 'competition-detail-day';
                const dateText = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric' }).format(date);
                const weekdayText = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', weekday: 'long' }).format(date);
                heading.textContent = `${dateText} ${weekdayText}`;
                container.appendChild(heading);
            }
            const row = document.createElement('div');
            row.className = 'competition-detail-schedule-row';
            const eventId = activity.activityCode.split('-')[0];
            const eventName = eventDict.find(event => event.id === eventId)?.name || eventId;
            const round = rounds.get(activity.activityCode);
            const roundNumber = round?.index || Number(activity.activityCode.match(/-r(\d+)$/)?.[1]) || 1;
            const roundCount = round?.count || roundNumber;
            const roundName = roundNumber === roundCount ? '决赛' : roundNumber === 1 ? '初赛' : roundNumber === roundCount - 1 && roundCount >= 4 ? '半决赛' : '复赛';
            const time = document.createElement('time');
            const clock = value => new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value));
            time.textContent = `${clock(activity.startTime)}–${clock(activity.endTime)}`;
            const content = document.createElement('div');
            const title = document.createElement('strong');
            title.textContent = `${eventName} · ${roundName}`;
            const meta = document.createElement('span');
            meta.className = 'competition-detail-advancement';
            const advance = round?.advancement;
            const advancementText = advance?.type === 'ranking' ? `前 ${advance.level} 名晋级` :
                advance?.type === 'percent' ? `前 ${advance.level}% 晋级` : '';
            meta.textContent = advancementText;
            content.append(title);
            row.append(time, content, meta);
            container.appendChild(row);
        });
    } catch (error) {
        console.warn('赛事赛程加载失败', error);
        if (activeCompetitionDetail === comp) {
            container.textContent = '赛程暂时无法读取，请稍后重试。';
        }
    }
}

let competitionPeopleEventFilter = '';
let competitionPeopleSortType = 'average';
const competitionSingleRankEvents = new Set(['333bf', '444bf', '555bf', '333mbf']);
function competitionPersonName(person) {
    const name = person.name || '未署名';
    const match = name.match(/^(.+?)\s*[（(]([^（）()]*[\u3400-\u9fff][^（）()]*)[）)]$/);
    return match ? `${match[2]} (${match[1].trim()})` : name;
}

function competitionPersonRecord(person, eventId, type) {
    return (person.personalBests || []).find(best => best.eventId === eventId && best.type === type && Number(best.best) > 0);
}

function competitionPersonRank(person, eventId, type = competitionSingleRankEvents.has(eventId) ? 'single' : 'average') {
    const record = competitionPersonRecord(person, eventId, type);
    return Number(record?.best) > 0 ? Number(record.best) : Infinity;
}

function competitionPersonScore(person, eventId, type) {
    const record = competitionPersonRecord(person, eventId, type);
    return record ? formatWcaResult(Number(record.best), eventId, type).replace(/&nbsp;/g, ' ') : '—';
}

function competitionEventIcon(eventId) {
    const icon = document.createElement('i');
    icon.className = `cubing-icon event-${eventId}`;
    icon.setAttribute('aria-hidden', 'true');
    return icon;
}

function renderCompetitionEventFilters(eventIds) {
    const filter = document.getElementById('competition-detail-event-filters');
    if (!filter) return;
    filter.replaceChildren();
    const add = (id, label) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'records-event-tab';
        button.classList.toggle('active', competitionPeopleEventFilter === id);
        button.setAttribute('aria-pressed', String(competitionPeopleEventFilter === id));
        button.title = label;
        button.setAttribute('aria-label', label);
        if (id) {
            const icon = document.createElement('span');
            icon.className = 'cubing-icon event-' + id;
            icon.setAttribute('aria-hidden', 'true');
            button.append(icon);
        }
        else button.textContent = '全部';
        button.onclick = () => { competitionPeopleEventFilter = id; competitionPeopleSortType = competitionSingleRankEvents.has(id) ? 'single' : 'average'; loadCompetitionPeople(); };
        filter.appendChild(button);
    };
    add('', '全部');
    eventIds.forEach(id => add(id, eventDict.find(event => event.id === id)?.name || id));
}

function loadCompetitionPeople(wcif = activeCompetitionWcif) {
    if (!wcif || !activeCompetitionDetail) return;
    const container = document.getElementById('competition-detail-people');
    const hot = document.getElementById('competition-detail-hot-people');
    const previousSearch = container.querySelector('input[type="search"]')?.value || '';
    const people = (wcif.persons || []).filter(person =>
        person.registration?.status === 'accepted' && person.registration?.isCompeting !== false);
    container.replaceChildren();
    hot.replaceChildren();
    if (!people.length) {
        container.textContent = 'WCA 公开数据尚未同步这场赛事的选手名单。';
        if (activeCompetitionDetail.alias) {
            const link = document.createElement('a');
            link.href = `https://cubing.com/competition/${encodeURIComponent(activeCompetitionDetail.alias)}/competitors`;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = '在粗饼查看已公布的名单 ↗';
            link.className = 'competition-detail-fallback-link';
            container.append(link);
        }
        hot.textContent = 'WCA 公开数据尚未同步选手名单';
        return;
    }
    const eventIds = (wcif.events || []).map(event => event.id);
    const filter = document.createElement('div');
    filter.id = 'competition-detail-event-filters';
    filter.className = 'competition-detail-event-filters';
    const count = document.createElement('p');
    count.className = 'competition-detail-people-count';
    const search = document.createElement('input');
    search.type = 'search';
    search.className = 'settings-text-input';
    search.placeholder = '搜索选手姓名或 WCA ID';
    search.setAttribute('aria-label', '搜索参赛选手');
    search.value = previousSearch;
    const list = document.createElement('div');
    list.className = 'competition-detail-people-list';
    const columns = document.createElement('div');
    columns.className = 'competition-detail-person-columns';
    if (competitionPeopleEventFilter) columns.classList.add('has-scores');
    const numberHeading = document.createElement('span');
    numberHeading.textContent = competitionPeopleEventFilter ? '排名' : '序号';
    const nameHeading = document.createElement('span');
    nameHeading.textContent = '姓名';
    columns.append(numberHeading, nameHeading);
    if (competitionPeopleEventFilter) {
        for (const type of ['single', 'average']) {
            const heading = document.createElement('button');
            heading.type = 'button';
            heading.className = competitionPeopleSortType === type ? 'active' : '';
            heading.textContent = type === 'single' ? '单次' : '平均';
            heading.onclick = () => {
                if (competitionPeopleSortType === type) return;
                competitionPeopleSortType = type;
                loadCompetitionPeople();
            };
            columns.append(heading);
        }
    }
    container.append(filter, count, search, columns, list);
    renderCompetitionEventFilters(eventIds);
    const selected = competitionPeopleEventFilter;
    const sorted = people.map((person, index) => ({ person, index })).sort((a, b) => {
        if (!selected) {
            const aId = Number(a.person.registrantId || a.person.registration?.wcaRegistrationId) || Infinity;
            const bId = Number(b.person.registrantId || b.person.registration?.wcaRegistrationId) || Infinity;
            return aId - bId || a.index - b.index;
        }
        const aRegistered = a.person.registration.eventIds?.includes(selected) ? 0 : 1;
        const bRegistered = b.person.registration.eventIds?.includes(selected) ? 0 : 1;
        return aRegistered - bRegistered || (aRegistered ? a.index - b.index : competitionPersonRank(a.person, selected, competitionPeopleSortType) - competitionPersonRank(b.person, selected, competitionPeopleSortType) || a.index - b.index);
    });
    sorted.forEach((entry, index) => { entry.rank = index + 1; });
    const render = () => {
        list.replaceChildren();
        const query = search.value.trim().toLowerCase();
        const matches = sorted.filter(({ person }) => `${person.name} ${person.wcaId || ''}`.toLowerCase().includes(query));
        count.textContent = `已公开 ${people.length} 位参赛选手`;
        matches.forEach(({ person, rank }) => {
            const item = document.createElement('div');
            item.className = 'competition-detail-person';
            if (selected) item.classList.add('has-scores');
            const number = document.createElement('span');
            number.className = 'competition-detail-person-number';
            number.textContent = selected ? (person.registration.eventIds?.includes(selected) ? String(rank) : '—') : String(rank);
            const label = document.createElement('button');
            label.type = 'button';
            label.className = 'competition-detail-person-name';
            label.textContent = competitionPersonName(person);
            if (person.wcaId && /^[0-9]{4}[A-Z]{4}[0-9]{2}$/.test(person.wcaId)) label.onclick = () => showPerson(person.wcaId);
            else label.disabled = true;
            item.append(number, label);
            if (selected) {
                for (const type of ['single', 'average']) {
                    const value = document.createElement('span');
                    value.className = 'competition-detail-person-score';
                    value.textContent = person.registration.eventIds?.includes(selected) ? competitionPersonScore(person, selected, type) : '—';
                    item.append(value);
                }
            } else {
                const icons = document.createElement('span');
                icons.className = 'competition-detail-person-events';
                (person.registration.eventIds || []).forEach(id => { const icon = competitionEventIcon(id); icon.title = eventDict.find(event => event.id === id)?.name || id; icons.append(icon); });
                item.append(icons);
            }
            list.appendChild(item);
        });
        if (!matches.length) list.textContent = '没有找到匹配的选手。';
    };
    search.addEventListener('input', render);
    render();
    const seen = new Set();
    eventIds.forEach(id => {
        const leaders = people.filter(person => person.registration.eventIds?.includes(id) && Number.isFinite(competitionPersonRank(person, id)))
            .sort((a, b) => competitionPersonRank(a, id) - competitionPersonRank(b, id)).slice(0, 3)
            .filter(person => !seen.has(person.wcaId || person.registrantId || person.name));
        if (!leaders.length) return;
        const section = document.createElement('section');
        section.className = 'competition-detail-hot-section';
        const heading = document.createElement('h4');
        heading.append(competitionEventIcon(id), document.createTextNode(eventDict.find(event => event.id === id)?.name || id));
        section.append(heading);
        leaders.forEach(person => {
                const key = person.wcaId || person.registrantId || person.name;
                seen.add(key);
                const row = document.createElement('div');
                row.className = 'competition-detail-hot-person';
                const name = document.createElement('button');
                name.type = 'button';
                name.textContent = competitionPersonName(person);
                if (person.wcaId && /^[0-9]{4}[A-Z]{4}[0-9]{2}$/.test(person.wcaId)) name.onclick = () => showPerson(person.wcaId);
                else name.disabled = true;
                row.append(name);
                section.appendChild(row);
            });
        hot.append(section);
    });
    if (!seen.size) hot.textContent = '暂无可用于预排名的官方成绩。';
}

// ---------------- 翻页组件与跳转引擎 ----------------
function renderPaginationHTML(currentPage, totalItems, itemsPerPage, clickHandlerName) {
    const totalPages = Math.ceil(totalItems / itemsPerPage);
    if (totalPages <= 1) return '';

    let html = `<button class="page-btn" onclick="${clickHandlerName}(1)" ${currentPage === 1 ? 'disabled' : ''}>首页</button>`;
    html += `<button class="page-btn" onclick="${clickHandlerName}(${currentPage - 1})" ${currentPage === 1 ? 'disabled' : ''}>上一页</button>`;

    let start = Math.max(1, currentPage - 2);
    let end = Math.min(totalPages, currentPage + 2);

    if (start > 1) {
        html += `<button class="page-btn page-num-btn" onclick="${clickHandlerName}(1)">1</button>`;
        if (start > 2) html += `<span class="page-dots">...</span>`;
    }

    for (let i = start; i <= end; i++) {
        if (i === currentPage) {
            html += `<button class="page-btn page-num-btn active">${i}</button>`;
        } else {
            html += `<button class="page-btn page-num-btn" onclick="${clickHandlerName}(${i})">${i}</button>`;
        }
    }

    if (end < totalPages) {
        if (end < totalPages - 1) html += `<span class="page-dots">...</span>`;
        html += `<button class="page-btn page-num-btn" onclick="${clickHandlerName}(${totalPages})">${totalPages}</button>`;
    }

    html += `<button class="page-btn" onclick="${clickHandlerName}(${currentPage + 1})" ${currentPage === totalPages ? 'disabled' : ''}>下一页</button>`;
    html += `<button class="page-btn" onclick="${clickHandlerName}(${totalPages})" ${currentPage === totalPages ? 'disabled' : ''}>末页</button>`;

    return html;
}

function openCompsPage(isForward = true) {
    window.currentCompsPage ||= 1;
    const alreadyOpen = document.getElementById('comps-page').classList.contains('active');
    navigateTo('comps-page', isForward);
    if (alreadyOpen) renderCompsPage();
}

function goToCompsPage(page) {
    const totalPages = Math.ceil(filteredCompetitionList().length / window.COMPS_PER_PAGE);
    if (page < 1 || page > totalPages) return;
    window.currentCompsPage = page;
    renderCompsPage();
}

const competitionListEvents = new Set(), competitionMetadataRequests = new Map();
let competitionListSequence = 0, competitionNeedsRefresh = false;
function initCompetitionListFilters() {
    const year = document.getElementById('comps-year');
    if (year.options.length === 1) {
        [...new Set(window.allCompsData.map(comp=>comp.start_date.slice(0,4)))].sort().reverse().forEach(value=>year.add(new Option(value,value)));
    }
    const picker = document.getElementById('comps-event-filters');
    if (picker.childElementCount) return;
    const official = eventDict.filter(event=>!['magic','mmagic','333ft','mbf'].includes(event.id)).map(event=>event.id);
    for (const id of official) {
        const button = document.createElement('button');button.type='button';button.className='records-event-tab';button.dataset.event=id;
        const label=eventDict.find(event=>event.id===id)?.name || id;
        button.title=label;button.setAttribute('aria-label',label);button.setAttribute('aria-pressed','false');
        const icon=document.createElement('span');icon.className=`cubing-icon event-${id}`;icon.setAttribute('aria-hidden','true');button.append(icon);
        button.onclick=()=>{competitionListEvents.has(id)?competitionListEvents.delete(id):competitionListEvents.add(id);button.setAttribute('aria-pressed',String(competitionListEvents.has(id)));button.classList.toggle('active',competitionListEvents.has(id));filterCompetitionList();};
        picker.append(button);
    }
}
function filterCompetitionList(){window.currentCompsPage=1;renderCompsPage();}
function resetCompetitionFilters(){
    for(const id of ['comps-year','comps-city','comps-name'])document.getElementById(id).value='';
    document.getElementById('comps-year-value').textContent = '全部年份';
    competitionListEvents.clear();document.querySelectorAll('#comps-event-filters button').forEach(button=>{button.setAttribute('aria-pressed','false');button.classList.remove('active');});filterCompetitionList();
}
function filteredCompetitionList(includeUnknown=false){
    const year=document.getElementById('comps-year').value,city=document.getElementById('comps-city').value.trim().toLowerCase(),name=document.getElementById('comps-name').value.trim().toLowerCase();
    return window.allCompsData.filter(comp=>(!year||comp.start_date.startsWith(year))&&(!city||(comp.cityName||comp.city||'').toLowerCase().includes(city))&&(!name||`${comp.nameZh||getChineseCompetitionName(comp.name,comp.id)} ${comp.name} ${comp.id}`.toLowerCase().includes(name))&&
        (!competitionListEvents.size||(includeUnknown&&!Array.isArray(comp.eventIds))||[...competitionListEvents].every(id=>comp.eventIds?.includes(id))));
}
async function loadCompetitionListMetadata(comp){
    if(Array.isArray(comp.eventIds))return;
    if(!competitionMetadataRequests.has(comp.id))competitionMetadataRequests.set(comp.id,(async()=>{
        const key='competitionList:'+comp.id;
        try{const cached=JSON.parse(localStorage.getItem(key)||'null');if(cached&&Date.now()-cached.at<86400000&&Array.isArray(cached.eventIds)){Object.assign(comp,cached);return;}}catch{}
        const response=await fetch(`https://www.worldcubeassociation.org/api/v0/competitions/${encodeURIComponent(comp.id)}`,{signal:AbortSignal.timeout(15000)});
        if(!response.ok)throw new Error('赛事资料读取失败');
        const detail=await response.json();if(!Array.isArray(detail.event_ids))throw new Error('赛事项目资料暂不可用');
        Object.assign(comp,{eventIds:detail.event_ids,venue:(detail.venue||'').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1'),venueAddress:detail.venue_address||''});
        try{localStorage.setItem(key,JSON.stringify({at:Date.now(),eventIds:comp.eventIds,venue:comp.venue,venueAddress:comp.venueAddress}));}catch{}
    })().finally(()=>competitionMetadataRequests.delete(comp.id)));
    return competitionMetadataRequests.get(comp.id);
}
function paintCompetitionList(){
    const grid=document.getElementById('all-comps-grid'),data=filteredCompetitionList(),rows=document.createDocumentFragment();
    window.currentCompsPage=Math.min(window.currentCompsPage,Math.max(1,Math.ceil(data.length/window.COMPS_PER_PAGE)));
    const start=(window.currentCompsPage-1)*window.COMPS_PER_PAGE;
    for(const comp of data.slice(start,start+window.COMPS_PER_PAGE)){
        const row=document.createElement('tr');
        row.dataset.competitionId = comp.id;
        const values=[comp.end_date&&comp.end_date!==comp.start_date?`${comp.start_date} 至 ${comp.end_date}`:comp.start_date,comp.nameZh||getChineseCompetitionName(comp.name,comp.id),comp.province||'—',comp.cityName||comp.city||'—',[comp.venue,comp.venueAddress].filter(Boolean).join(' · ')||(Array.isArray(comp.eventIds)?'地点待公布':'地点暂未读取')];
        values.forEach((value,index)=>{const cell=document.createElement('td');if(index===1){const link=document.createElement('button');link.type='button';link.className='competition-name-link';link.textContent=value;link.onclick=()=>openCompetitionDetail(comp);cell.append(link);}else if(index===0){
            cell.className='competition-list-date';
            const start=document.createElement('time');start.textContent=comp.start_date;cell.append(start);
            if(comp.end_date&&comp.end_date!==comp.start_date){
                const separator=document.createElement('span');separator.className='competition-list-date-separator';separator.textContent=' 至 ';
                const end=document.createElement('time');end.textContent=comp.end_date;cell.append(separator,end);
            }
        }else cell.textContent=value;row.append(cell);if(index===1){const statusCell=document.createElement('td'),badge=document.createElement('span'),status=competitionStatus(comp);badge.className=`comp-status-tag ${status.className}`;badge.textContent=status.text;statusCell.append(badge);row.append(statusCell);}});rows.append(row);
    }
    if(!data.length){const row=document.createElement('tr'),cell=row.insertCell();cell.colSpan=6;cell.textContent='没有符合条件的比赛。';cell.className='competition-empty';rows.append(row);}
    grid.replaceChildren(rows);
    const pager=document.querySelector('#comps-page .pagination-controls');pager.classList.add('news-compact-pagination');pager.innerHTML=renderCompactPager(window.currentCompsPage,Math.max(1,Math.ceil(data.length/window.COMPS_PER_PAGE)),'goToCompsPage','openCompsPagePicker');
    return data;
}
let paintedCompetitionData;
async function renderCompsPage(resume = false){
    if (enteringTables.has('comps-page') || !document.getElementById('comps-page').classList.contains('active')) return;
    if (!window.allCompsData.length) {
        if (competitionListLoadFailed) {
            showTableStatus(document.getElementById('all-comps-grid'), '赛事暂时无法读取，请稍后刷新', false);
        }
        return;
    }
    initCompetitionListFilters();
    const sequence=++competitionListSequence,status=document.getElementById('comps-list-status');
    // Resume metadata requests without recreating unchanged competition rows.
    const data = resume === true && paintedCompetitionData === window.allCompsData
        ? filteredCompetitionList() : paintCompetitionList();
    paintedCompetitionData = window.allCompsData;
    const start=(window.currentCompsPage-1)*window.COMPS_PER_PAGE;
    const pending=(competitionListEvents.size?filteredCompetitionList(true):data.slice(start,start+window.COMPS_PER_PAGE)).filter(comp=>!Array.isArray(comp.eventIds));
    const showCount = (count, remaining = 0) => {
        status.textContent = `共 ${count} 场比赛${remaining ? ` · 正在补充 ${remaining} 场赛事资料` : ''}`;
    };
    competitionNeedsRefresh = pending.length > 0;
    showCount(data.length, pending.length);
    if (!pending.length) return;
    let next = 0, finished = 0, failed = 0;
    const filteringByEvent = competitionListEvents.size > 0;
    await Promise.all(Array.from({length: Math.min(4, pending.length)}, async () => {
        while (next < pending.length && sequence === competitionListSequence) {
            const comp = pending[next++];
            try { await loadCompetitionListMetadata(comp); }
            catch { failed++; }
            finished++;
            if (sequence === competitionListSequence && finished % 8 === 0) {
                showCount(data.length, pending.length - finished);
            }
        }
    }));
    if (sequence !== competitionListSequence) return;
    competitionNeedsRefresh = failed > 0;
    const updated = filteredCompetitionList();
    const rows = document.getElementById('all-comps-grid').rows;
    const shown = updated.slice(start, start + window.COMPS_PER_PAGE);
    if (shown.length !== rows.length ||
        shown.some((comp, index) => rows[index].dataset.competitionId !== comp.id)) {
        paintCompetitionList();
    } else {
        shown.forEach((comp, index) => {
            const venue = [comp.venue, comp.venueAddress].filter(Boolean).join(' · ');
            const text = venue || (Array.isArray(comp.eventIds) ? '地点待公布' : '地点暂未读取');
            const cell = rows[index].cells[5];
            if (cell.textContent !== text) cell.textContent = text;
        });
    }
    showCount(updated.length);
    if (failed) status.append(`；${failed} 场赛事资料暂时无法读取${filteringByEvent ? '，未纳入项目筛选' : ''}。`);
    if(failed){const retry=document.createElement('button');retry.type='button';retry.className='account-text-link';retry.textContent='重试';retry.onclick=()=>renderCompsPage();status.append(retry);}
}

let newsTimelinePromise;

function ensureNewsTimeline() {
    if (!newsTimelinePromise) {
        newsTimelinePromise = Promise.all([ensureLocalPlayers(), ensureHistoryData(), ensureChineseCompetitions()]).then(buildNewsTimeline).catch(error => {
            newsTimelinePromise = null;
            throw error;
        });
    }
    return newsTimelinePromise;
}

async function openNewsPage() {
    navigateTo('news-page', true);
    const list = document.getElementById('all-news-list');
    if (list.querySelector('.news-card-item')) return;
    window.currentNewsPage = 1;
    showLoadingStatus(list, '正在读取资讯…');
    try {
        await ensureNewsTimeline();
        if (document.getElementById('news-page').classList.contains('active')) renderNewsPage();
    } catch {
        list.textContent = '资讯暂时无法读取，请稍后重试';
    }
}

function goToNewsPage(page) {
    const totalPages = Math.ceil(window.allNewsData.length / window.NEWS_PER_PAGE);
    if (page < 1 || page > totalPages) return;
    window.currentNewsPage = page;
    renderNewsPage();
}

function renderNewsPage() {
    const list = document.getElementById('all-news-list');
    const start = (window.currentNewsPage - 1) * window.NEWS_PER_PAGE;
    const end = start + window.NEWS_PER_PAGE;
    const pageData = window.allNewsData.slice(start, end);
    list.replaceChildren(...pageData.map(news => createNewsCard(news, true)));

    const controlsWrap = document.querySelector('#news-page .pagination-controls');
    const total=Math.max(1,Math.ceil(window.allNewsData.length/window.NEWS_PER_PAGE)),current=window.currentNewsPage;
    controlsWrap.classList.add('news-compact-pagination');
    controlsWrap.innerHTML='<button class="page-btn" onclick="goToNewsPage(1)" '+(current===1?'disabled':'')+'>首页</button><button class="page-btn" onclick="goToNewsPage('+(current-1)+')" '+(current===1?'disabled':'')+'>上一页</button><button class="page-btn news-current-page" onclick="openNewsPagePicker()" aria-label="选择资讯页码">'+current+' / '+total+'</button><button class="page-btn" onclick="goToNewsPage('+(current+1)+')" '+(current===total?'disabled':'')+'>下一页</button><button class="page-btn" onclick="goToNewsPage('+total+')" '+(current===total?'disabled':'')+'>末页</button>';
}

// ---------------- 2. 资讯引擎 ----------------
function buildNewsTimeline() {
    let globalAttempts = [];

    for (let wcaId in allHistoryData) {
        let userEvents = allHistoryData[wcaId];
        let cuber = allCubersData.find(c => c && c.person && c.person.wca_id === wcaId);
        if (!cuber) continue;
        let name = formatName(cuber.person.name);

        for (let evId in userEvents) {
            userEvents[evId].forEach(attempt => {
                globalAttempts.push({ wcaId, name, evId, attempt, dateStr: attempt.date });
            });
        }
    }

    globalAttempts.sort((a, b) => new Date(a.dateStr) - new Date(b.dateStr));

    let rollingNR = {};
    let personalBest = {};
    window.allNewsData = [];

    globalAttempts.forEach(item => {
        let attempt = item.attempt;
        let evObj = eventDict.find(e => e.id === item.evId);
        let evName = evObj ? evObj.name.split('（')[0] : item.evId;

        ['single', 'average'].forEach(type => {
            let score = attempt[type];
            if (score && score > 0) {
                let pbKey = `${item.wcaId}_${item.evId}_${type}`;
                let nrKey = `${item.evId}_${type}`;
                let isPB = false;
                let isNR = false;

                if (!personalBest[pbKey] || score < personalBest[pbKey]) {
                    personalBest[pbKey] = score;
                    isPB = true;
                }
                if (!rollingNR[nrKey] || score < rollingNR[nrKey]) {
                    rollingNR[nrKey] = score;
                    isNR = true;
                }

                if (isPB) {
                    window.allNewsData.push({
                        wcaId: item.wcaId, name: item.name, evId: item.evId, evName: evName,
                        type: type === 'single' ? '单次' : '平均',
                        score, isNR, date: attempt.date, comp: attempt.comp
                    });
                }
            }
        });
    });

    window.allNewsData.reverse();

    const list = document.getElementById('news-list');
    const topNews = window.allNewsData.slice(0, 12);
    if (topNews.length) list.replaceChildren(...topNews.map(news => createNewsCard(news, false)));
    else list.textContent = '暂无资讯';
}

function createNewsCard(news, isFullPage) {
    let timeDisp = formatWcaResult(news.score, news.evId, news.type === '单次' ? 'single' : 'average');
    let nrBadge = news.isNR ? `<span class="badge-nr-break">宁波纪录</span>` : '';
    let levelText = news.isNR ? "宁波" : "个人";

    let titleHtml = `
        <div class="news-title">
            <span class="news-name-link" onclick="showPerson('${news.wcaId}')">${news.name}</span> 
            以 <span class="highlight">${timeDisp}</span> 的成绩刷新了 ${news.evName}${news.type}${levelText}纪录！${nrBadge}
        </div>
    `;

    let descHtml = `在 <strong>${getChineseCompetitionName(news.comp)}</strong> 上，他凭借优异的发挥突破了极限。`;

    let item = document.createElement('div');
    item.className = isFullPage ? 'news-card-item' : 'news-item';
    item.innerHTML = `
        <span class="news-event-watermark" aria-hidden="true"><span class="cubing-icon event-${news.evId}"></span></span>
        ${titleHtml}
        <div class="news-desc">${descHtml}</div>
        <div class="news-footer">️发布时间：${news.date} &nbsp;·&nbsp; WCA ID：${news.wcaId}</div>
    `;
    return item;
}

// ---------------- 3. 全景简约纪录引擎 ----------------
function renderHomeRecords() {
    const list = document.getElementById('mini-records-list');
    list.innerHTML = '';

    const excludedEvents = ['magic', 'mmagic', '333ft', 'mbf', '333mbf', '333fm'];
    const targetEvents = eventDict.filter(ev => !excludedEvents.includes(ev.id));

    targetEvents.forEach(evObj => {
        let evId = evObj.id;
        let bestSingle = { score: Infinity, name: '' };
        let bestAverage = { score: Infinity, name: '' };

        allCubersData.forEach(cuber => {
            if (!cuber || !cuber.personal_records || !cuber.personal_records[evId]) return;
            const rec = cuber.personal_records[evId];

            if (rec.single && rec.single.best < bestSingle.score) {
                bestSingle.score = rec.single.best;
                bestSingle.name = formatName(cuber.person.name);
            }
            if (rec.average && rec.average.best < bestAverage.score) {
                bestAverage.score = rec.average.best;
                bestAverage.name = formatName(cuber.person.name);
            }
        });

        let hasSingle = bestSingle.score !== Infinity;
        let hasAvg = bestAverage.score !== Infinity;

        if (hasSingle) {
            let item = document.createElement('div');
            item.className = 'mini-record-row';
            item.innerHTML = `
                <div style="display: flex; align-items: center; gap: 12px; font-size: 14px; font-weight: 600; color: var(--text-main);">
                    <span class="cubing-icon event-${evId}" style="font-size: 18px; color: var(--primary-color); width: 18px; text-align: center;"></span>
                    <span style="font-size: 12px; width: 26px;">单次</span>
                    <span>${bestSingle.name}</span>
                </div>
                <div style="font-family: 'SFMono-Regular', Consolas, monospace; font-size: 15px; font-weight: bold; color: var(--primary-color);">
                    ${formatWcaResult(bestSingle.score, evId, 'single')}
                </div>
            `;
            list.appendChild(item);
        }

        if (hasAvg) {
            let item = document.createElement('div');
            item.className = 'mini-record-row';
            let iconHtml = hasSingle
                ? `<span style="width: 18px; display: inline-block;"></span>`
                : `<span class="cubing-icon event-${evId}" style="font-size: 18px; color: var(--primary-color); width: 18px; text-align: center;"></span>`;

            item.innerHTML = `
                <div style="display: flex; align-items: center; gap: 12px; font-size: 14px; font-weight: 600; color: var(--text-main);">
                    ${iconHtml}
                    <span style="font-size: 12px; width: 26px;">平均</span>
                    <span>${bestAverage.name}</span>
                </div>
                <div style="font-family: 'SFMono-Regular', Consolas, monospace; font-size: 15px; font-weight: bold; color: var(--primary-color);">
                    ${formatWcaResult(bestAverage.score, evId, 'average')}
                </div>
            `;
            list.appendChild(item);
        }
    });

    // 👇 核心新增：在最底部追加“全项目综合排名”专属彩蛋 👇
    const customHtml = `
        <div class="mini-record-row">
            <div style="display: flex; align-items: center; gap: 12px; font-size: 14px; font-weight: 600; color: var(--text-main);">
                <div style="font-size: 12px; font-weight: 900; color: var(--primary-color); width: 18px; display: flex; justify-content: center; white-space: nowrap;">全项</div>
                <span style="font-size: 12px; width: 26px;">单次</span>
                <span>孙凯霖（Kailin Sun）</span>
            </div>
            <div style="font-family: 'SFMono-Regular', Consolas, monospace; font-size: 15px; font-weight: bold; color: var(--primary-color);">
                NR67
            </div>
        </div>
        <div class="mini-record-row">
            <div style="display: flex; align-items: center; gap: 12px; font-size: 14px; font-weight: 600; color: var(--text-main);">
                <span style="width: 18px; display: inline-block;"></span>
                <span style="font-size: 12px; width: 26px;">平均</span>
                <span>郭畅（Chang Guo）</span>
            </div>
            <div style="font-family: 'SFMono-Regular', Consolas, monospace; font-size: 15px; font-weight: bold; color: var(--primary-color);">
                NR${ningboOverallAverage.nationalRank}
            </div>
        </div>
    `;
    list.insertAdjacentHTML('beforeend', customHtml);
}

// Local practice totals for the selected NB Timer event.
const timerDailyStats={period:'day',date:null,key:null};
let timerDailyRenderTimer=0;
const timerDailyDateCache=new WeakMap();
let timerDailyCachedRecords=null,timerDailyCachedLength=0;
const timerDailyAggregateCache=new Map();
function cancelTimerDailyRender(){clearTimeout(timerDailyRenderTimer);timerDailyRenderTimer=0;}
function syncTimerDailyTabs(){
    const tabs=document.querySelector('.timer-daily-tabs');tabs.dataset.period=timerDailyStats.period;
    for(const button of tabs.querySelectorAll('button')){const active=button.dataset.period===timerDailyStats.period;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));}
}
function timerDailyStart(date,period){return new Date(date.getFullYear(),period==='year'?0:date.getMonth(),period==='day'?date.getDate():1);}
function timerDailyBounds(date,period){const start=timerDailyStart(date,period),end=new Date(start);if(period==='day')end.setDate(end.getDate()+1);else if(period==='month')end.setMonth(end.getMonth()+1);else end.setFullYear(end.getFullYear()+1);return {start,end};}
function timerDailyTimestamp(value){if(typeof value!=='string')return null;const match=value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/);const date=match?new Date(+match[1],+match[2]-1,+match[3],+(match[4]||0),+(match[5]||0),+(match[6]||0)):new Date(value);return Number.isFinite(date.getTime())?date:null;}
function calculateTimerDailyStats(records,date,period){
    const {start,end}=timerDailyBounds(date,period),size=period==='day'?24:period==='month'?new Date(start.getFullYear(),start.getMonth()+1,0).getDate():12,bins=Array(size).fill(0),startMs=+start,endMs=+end;let total=0,valid=0,sum=0,best=Infinity,worst=-Infinity;
    for(const record of records){let cached=timerDailyDateCache.get(record);if(!cached||cached.value!==record.timestamp){const date=timerDailyTimestamp(record.timestamp);cached={value:record.timestamp,date,ms:date?+date:NaN};timerDailyDateCache.set(record,cached);}const timestamp=cached.date;if(!timestamp||cached.ms<startMs||cached.ms>=endMs)continue;total++;bins[period==='day'?timestamp.getHours():period==='month'?timestamp.getDate()-1:timestamp.getMonth()]++;
        if(record.penalty==='DNF'||record.smartAborted)continue;const time=Number(record.rawMs)+(record.penalty==='+2'?2000:0);if(Number.isFinite(time)&&time>=0){valid++;sum+=time;best=Math.min(best,time);worst=Math.max(worst,time);}
    }
    return {start,end,bins,total,valid,mean:valid?sum/valid:null,best:valid?best:null,worst:valid?worst:null};
}
function openTimerDailyStats(){cancelTimerDailyRender();timerDailyAggregateCache.clear();document.getElementById('timer-more-dropdown').style.display='none';Object.assign(timerDailyStats,{period:'day',date:timerDailyStart(new Date(),'day'),key:getTimerHistoryKey()});document.getElementById('timer-daily-overlay').hidden=false;renderTimerDailyStats();}
function closeTimerDailyStats(){cancelTimerDailyRender();document.getElementById('timer-daily-chart').removeAttribute('aria-busy');document.getElementById('timer-daily-overlay').hidden=true;}
function setTimerDailyPeriod(period){if(!['day','month','year'].includes(period))return;timerDailyStats.period=period;timerDailyStats.date=timerDailyStart(new Date(),period);syncTimerDailyTabs();cancelTimerDailyRender();document.getElementById('timer-daily-chart').setAttribute('aria-busy','true');timerDailyRenderTimer=setTimeout(()=>{timerDailyRenderTimer=0;if(!document.getElementById('timer-daily-overlay').hidden)renderTimerDailyStats();},220);}
function moveTimerDailyPeriod(direction){const state=timerDailyStats,date=new Date(state.date);if(state.period==='day')date.setDate(date.getDate()+direction);else if(state.period==='month')date.setMonth(date.getMonth()+direction);else date.setFullYear(date.getFullYear()+direction);const floor=new Date(1974,0,1),ceiling=timerDailyStart(new Date(),state.period);if(date<floor||date>ceiling)return;state.date=date;renderTimerDailyStats();}

function layoutTimerDailyTimeLabels(labels, spacing, axisY, canvasHeight) {
    const bounds = labels.map(label => label.getBBox());
    const maxWidth = Math.max(...bounds.map(box => box.width));
    const maxHeight = Math.max(...bounds.map(box => box.height));
    const gap = 2;
    // In the rotated text coordinates, either axis can provide the needed separation.
    if (spacing >= maxWidth + gap) return;

    const layout = [25, 35].map(angle => {
        const radians = angle * Math.PI / 180;
        const cos = Math.cos(radians), sin = Math.sin(radians);
        return { angle, distance: Math.min((maxWidth + gap) / cos, (maxHeight + gap) / sin), height: maxWidth * sin + maxHeight * cos };
    }).find(option => spacing >= option.distance && axisY + 8 + option.height <= canvasHeight);
    if (!layout) {
        const stride = Math.ceil((maxWidth + gap) / spacing);
        labels.forEach((label, index) => { if (index % stride !== 0) label.remove(); });
        return;
    }

    const targetY = axisY + 8 + layout.height / 2;
    labels.forEach((label, index) => {
        const box = bounds[index];
        const centerX = box.x + box.width / 2;
        const centerY = box.y + box.height / 2;
        label.setAttribute('transform', `translate(0 ${targetY - centerY}) rotate(${-layout.angle} ${centerX} ${centerY})`);
    });
}

function renderTimerDailyStats(){
    cancelTimerDailyRender();document.getElementById('timer-daily-chart').removeAttribute('aria-busy');
    const state=timerDailyStats,floor=new Date(1974,0,1),now=timerDailyStart(new Date(),state.period);state.date=timerDailyStart(state.date||now,state.period);if(state.date<floor)state.date=floor;if(state.date>now)state.date=now;
    const records=timerHistoryData[state.key]||[];
    if(timerDailyCachedRecords!==records||timerDailyCachedLength!==records.length){timerDailyAggregateCache.clear();timerDailyCachedRecords=records;timerDailyCachedLength=records.length;}
    const cacheKey=state.period+'/'+Number(state.date);let stats=timerDailyAggregateCache.get(cacheKey);if(!stats){stats=calculateTimerDailyStats(records,state.date,state.period);if(timerDailyAggregateCache.size>=60)timerDailyAggregateCache.clear();timerDailyAggregateCache.set(cacheKey,stats);}
    const format=date=>date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');const last=new Date(stats.end);last.setDate(last.getDate()-1);
    document.getElementById('timer-daily-range').textContent=state.period==='day'?format(stats.start):format(stats.start)+' - '+format(last);
    document.getElementById('timer-daily-prev').disabled=stats.start<=floor;document.getElementById('timer-daily-next').disabled=stats.start>=now;
    syncTimerDailyTabs();
    document.getElementById('timer-daily-count').textContent=stats.valid+'/'+stats.total;document.getElementById('timer-daily-mean').textContent=stats.mean===null?'N/A':formatNbTimerOutput(stats.mean);document.getElementById('timer-daily-best').textContent=stats.best===null?'-':formatNbTimerOutput(stats.best);document.getElementById('timer-daily-worst').textContent=stats.worst===null?'-':formatNbTimerOutput(stats.worst);
    const chart = document.getElementById('timer-daily-chart');
    const touch = timerTouchLayout.matches;
    const canvasHeight = 248;
    const chartWidth = Math.max(280, chart.clientWidth);
    const y=18,height=190,maximum=Math.max(1,...stats.bins),step=Math.max(1,Math.ceil((maximum/0.88)/4)),top=step*4;
    const labelWidth = String(top).length * 7;
    let canvasWidth = chartWidth;
    let labelGap = 9;
    let x = Math.max(28, labelWidth + 10);
    let right = canvasWidth - 10;
    if (touch) {
        const bounds = chart.getBoundingClientRect();
        canvasWidth = bounds.width * canvasHeight / bounds.height;
        labelGap = 5;
        x = 30;
        right = canvasWidth - 8;
    }
    const width = right - x;
    const unit = width / stats.bins.length;
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox',`0 0 ${canvasWidth} ${canvasHeight}`);svg.setAttribute('role','img');svg.setAttribute('aria-label','各时间段复原次数，总计 '+stats.total+' 次');let selected=null;const clearCount=()=>{svg.querySelectorAll('.daily-count-tip').forEach(node=>node.remove());svg.querySelectorAll('.daily-bar.active').forEach(node=>node.classList.remove('active'));selected=null;};svg.addEventListener('click',clearCount);
    function element(tag,attributes,text){const node=document.createElementNS(ns,tag);for(const [name,value]of Object.entries(attributes))node.setAttribute(name,value);if(text!==undefined)node.textContent=text;svg.append(node);return node;}
    for(let tick=0;tick<=4;tick++){const py=y+height-tick/4*height;element('line',{x1:x,y1:py,x2:right,y2:py,class:'daily-grid'});element('text',{x:x-labelGap,y:py+4,'text-anchor':'end',class:'daily-axis'},String(tick*step));}
    stats.bins.forEach((count,index)=>{if(!count)return;const barHeight=count/top*height;const rect=element('rect',{x:x+index*unit+unit*.16,y:y+height-barHeight,width:unit*.68,height:barHeight,rx:Math.min(4,unit*.1),class:'daily-bar','data-count':count});const title=document.createElementNS(ns,'title');const slot=state.period==='day'?index+' - '+(index+1)+' 时':state.period==='month'?(index+1)+' 日':(index+1)+' 月';title.textContent=slot+'：'+count+' 次';rect.append(title);rect.setAttribute('role','button');rect.setAttribute('tabindex','0');rect.setAttribute('aria-label',title.textContent);const select=event=>{event.stopPropagation();const wasSelected=selected===index;clearCount();if(wasSelected)return;selected=index;rect.classList.add('active');element('text',{x:x+index*unit+unit*.5,y:y+height-barHeight-7,'text-anchor':'middle',class:'daily-count-tip'},String(count));};rect.addEventListener('click',select);rect.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();select(event);}});});
    const ticks=state.period==='day'?Array.from({length:25},(_,i)=>i):Array.from({length:stats.bins.length},(_,i)=>i+1);
    const timeLabels = [];
    for (const tick of ticks) {
        const px = state.period === 'day' ? x + tick * unit : x + (tick - .5) * unit;
        element('line', {x1:px,y1:y+height,x2:px,y2:y+height+4,class:'daily-grid'});
        const show = state.period === 'day' ? tick % 4 === 0 : state.period === 'month' ? tick === 1 || tick === stats.bins.length || tick % 5 === 0 : chartWidth >= 420 || tick === 12 || tick % 2 === 1;
        if (touch || show) timeLabels.push(element('text', {x:px,y:y+height+23,'text-anchor':'middle',class:'daily-axis'}, state.period === 'year' ? tick + '月' : String(tick)));
    }
    chart.replaceChildren(svg);
    if (touch) layoutTimerDailyTimeLabels(timeLabels, unit, y + height, canvasHeight);
    document.getElementById('timer-daily-overlay').onclick=event=>{clearCount();if(event.target===event.currentTarget)closeTimerDailyStats();};
}

window.addEventListener('resize',()=>{if(!document.getElementById('timer-daily-overlay')?.hidden&&timerDailyStats.date)renderTimerDailyStats();});

function applyTimerBackground() {
    syncTimerContrastButton();
    const image = uiSettings.timerBackgroundEnabled && timerBackgroundImage;
    const color = uiSettings.timerBackgroundColor;
    const opacity = Number.isFinite(uiSettings.timerBackgroundOpacity) ? uiSettings.timerBackgroundOpacity : 100;
    const blur = Math.max(0, Math.min(30, Number(uiSettings.timerBackgroundBlur) || 0));
    const imageValue = image ? 'url(' + JSON.stringify(image) + ')' : 'none';
    for (const page of document.querySelectorAll('#timer-page, #monthly-timer-page')) {
        page.classList.toggle('timer-custom-background', !!(image || color));
        page.style.setProperty('--timer-custom-color', color || 'transparent');
        page.style.setProperty('--timer-custom-image', imageValue);
        page.style.setProperty('--timer-background-opacity', opacity / 100);
        page.style.setProperty('--timer-background-blur', blur + 'px');
    }
    if (uiSettings.timerAutoContrast) requestAnimationFrame(adaptTimerTextToBackground);

    const blurPercent = Math.round(Math.sqrt(blur / 30) * 100);
    document.getElementById('timer-background-blur').value = blurPercent;
    document.getElementById('timer-background-blur-value').textContent = blurPercent + '%';
    const field = document.getElementById('color-background-hex');
    if (field) field.value = (color || '#f8fafc').toUpperCase();
    document.getElementById('color-background-display').style.background = color || '#f8fafc';
    document.getElementById('timer-background-enabled').checked = !!uiSettings.timerBackgroundEnabled;
    document.getElementById('timer-background-opacity').value = opacity;
    document.getElementById('timer-background-opacity-value').textContent = opacity + '%';
    for (const id of ['timer-background-opacity', 'timer-background-blur']) globalThis.syncRangeTrack?.(document.getElementById(id));
}
async function prepareBackgroundImage(file) {
    if (!file.type.startsWith('image/')) throw new Error('请选择图片文件');
    const bitmap = await globalThis.createImageBitmap?.(file).catch(() => null);
    const imageUrl = bitmap ? null : URL.createObjectURL(file);
    const image = bitmap || new Image();
    try {
        if (imageUrl) {
            await new Promise((resolve, reject) => {
                image.onload = resolve;
                image.onerror = () => reject(new Error('无法读取这张图片'));
                image.src = imageUrl;
            });
        }
        const width = image.naturalWidth || image.width;
        const height = image.naturalHeight || image.height;
        const scale = Math.min(1, 1600 / Math.max(width, height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', .82);
    } finally {
        bitmap?.close();
        if (imageUrl) URL.revokeObjectURL(imageUrl);
    }
}

async function importTimerBackground(file) {
    if (!file) return;
    try {
        const data = await prepareBackgroundImage(file);
        localStorage.setItem('nbTimerBackgroundImage', data);
        timerBackgroundImage = data;
        uiSettings.timerBackgroundEnabled = true;
        applyTimerBackground();
        queueTimerOptionSave();
    } catch (error) {
        alert('背景图片导入失败：' + error.message);
    }
}

function resetTimerBackgroundColor(){delete uiSettings.timerBackgroundColor;applyTimerBackground();document.getElementById('custom-color-btn-text').textContent='#F8FAFC';document.getElementById('native-color-picker').value='#f8fafc';queueTimerOptionSave();}

let timerContrastTask=0;
let timerDecodedBackground=null,timerDecodedBackgroundSource=null;
async function adaptTimerTextToBackground() {
 const root=document.documentElement;
 const task=++timerContrastTask,page=document.getElementById('timer-page'),base=getComputedStyle(root);
 const hasBackground=!!(uiSettings.timerBackgroundColor||(uiSettings.timerBackgroundEnabled&&timerBackgroundImage));
 if(!hasBackground||(uiSettings.timerBackgroundOpacity??100)===0){clearTimerBackgroundContrast();return;}

 page.style.setProperty('--timer-control-main',base.getPropertyValue('--text-main'));
 page.style.setProperty('--timer-control-muted',base.getPropertyValue('--text-muted'));
 const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;const ctx=canvas.getContext('2d',{willReadFrequently:true});
 ctx.fillStyle=base.getPropertyValue('--bg-color');ctx.fillRect(0,0,64,64);ctx.globalAlpha=(uiSettings.timerBackgroundOpacity??100)/100;
 if(uiSettings.timerBackgroundColor){ctx.fillStyle=uiSettings.timerBackgroundColor;ctx.fillRect(0,0,64,64);}
 if(uiSettings.timerBackgroundEnabled&&timerBackgroundImage){const source=timerBackgroundImage;if(timerDecodedBackgroundSource!==source){timerDecodedBackgroundSource=source;const image=new Image();image.src=source;timerDecodedBackground=image.decode().then(()=>image);}const img=await timerDecodedBackground;if(task!==timerContrastTask)return;const scale=Math.max(64/img.width,64/img.height),w=img.width*scale,h=img.height*scale;ctx.drawImage(img,(64-w)/2,(64-h)/2,w,h);}
 const data=ctx.getImageData(0,0,64,64).data;
 const luminance=rgb=>rgb.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
 const contrast=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
 const defaultMain=base.getPropertyValue('--text-main').trim(),defaultMuted=base.getPropertyValue('--text-muted').trim();
 const parseHex=hex=>[0,1,2].map(i=>parseInt(hex.replace('#','').slice(i*2,i*2+2),16));
 const pixels=[];for(let i=0;i<data.length;i+=4)pixels.push(luminance([data[i],data[i+1],data[i+2]]));
 const score=hex=>{const l=luminance(parseHex(hex)),ratios=pixels.map(p=>contrast(p,l)).sort((a,b)=>a-b);return ratios[Math.floor(ratios.length*.15)];};
 // Preserve the existing palette whenever it is already readable.
 const main=score(defaultMain)>=4.5?defaultMain:score('#ffffff')>score('#17212f')?'#ffffff':'#17212f';
 const muted=main===defaultMain?defaultMuted:main==='#ffffff'?'#ffffff':'#17212f';
 const overlay=score(main)<4.5?(main==='#ffffff'?'rgba(0,0,0,.38)':'rgba(255,255,255,.22)'):'transparent';
 for(const surface of document.querySelectorAll('#timer-page, #monthly-timer-page')) {
     surface.style.setProperty('--timer-contrast-overlay',overlay);
     surface.style.setProperty('--timer-adaptive-main',main);
 }
 page.style.setProperty('--timer-adaptive-muted',muted);
 if(!uiSettings.timerAutoContrast&&!Object.prototype.hasOwnProperty.call(uiSettings,'timerFontBeforeAdapt'))uiSettings.timerFontBeforeAdapt=uiSettings.timerFontColor||null;
 uiSettings.timerFontColor=main;syncTimerFontColor();page.classList.add('timer-auto-contrast');uiSettings.timerAutoContrast=true;syncTimerContrastButton();queueTimerOptionSave();
}
function clearTimerBackgroundContrast() {
    document.getElementById('timer-page').classList.remove('timer-auto-contrast');
    for (const surface of document.querySelectorAll('#timer-page, #monthly-timer-page')) {
        surface.style.removeProperty('--timer-contrast-overlay');
        surface.style.removeProperty('--timer-adaptive-main');
    }
}
function resetTimerTextContrast(){delete uiSettings.timerFontBeforeAdapt;delete uiSettings.timerFontColor;syncTimerFontColor();++timerContrastTask;clearTimerBackgroundContrast();delete uiSettings.timerAutoContrast;syncTimerContrastButton();queueTimerOptionSave();}

function saveTimerProject(mode,event,smartEvent) {
 try{localStorage.setItem('nbTimerLastProject',JSON.stringify({mode,event,smartEvent,ftoPractice,ftoOrientations}));}catch(e){}
}
function restoreTimerProject() {
 try{
 const saved=JSON.parse(localStorage.getItem('nbTimerLastProject')||'null');if(!saved)return;
 if(!['wca','normal','other','smart'].includes(saved.mode))return;
 const valid=eventDict.some(e=>e.id===saved.event)||timerOtherEvents.some(e=>e.id===saved.event);
 if(!valid)return;
 currentTimerEvent=saved.event;currentTimerMode=saved.mode==='normal'?'wca':saved.mode;
 ftoPractice=Object.hasOwn(ftoPracticeLabels,saved.ftoPractice)?saved.ftoPractice:'standard';
 ftoOrientations={...defaultFtoOrientations};
 for(const mode of Object.keys(ftoOrientations)){const value=saved.ftoOrientations?.[mode];if(value==='standard'||value==='yellow-blue')ftoOrientations[mode]=value;}
 if(['222','333'].includes(saved.smartEvent))timerSmartEvent=saved.smartEvent;
 }catch(e){}
}

function syncTimerContrastButton(){
 const button=document.getElementById('timer-font-contrast-adapt');
 if(button){button.textContent=uiSettings.timerAutoContrast?'取消适应':'适应背景';button.setAttribute('aria-pressed',String(!!uiSettings.timerAutoContrast));}
}
async function toggleTimerTextContrast(){
 if(uiSettings.timerAutoContrast){const previous=uiSettings.timerFontBeforeAdapt;resetTimerTextContrast();if(previous)setTimerFontColor(previous);return;}
 await adaptTimerTextToBackground();
 syncTimerContrastButton();
}

function fitNavDropdown(item) {
 const menu=item.querySelector('.dropdown-content');if(!menu)return;
 menu.style.translate='0px';const rect=menu.getBoundingClientRect(),viewport=window.visualViewport;
 const left=(viewport?.offsetLeft||0)+8,right=(viewport?.offsetLeft||0)+(viewport?.width||innerWidth)-8;
 let shift=rect.right>right?right-rect.right:0;if(rect.left+shift<left)shift=left-rect.left;
 menu.style.translate=shift+'px';
}
window.addEventListener('resize',()=>document.querySelectorAll('.nav-menu-item.dropdown-open').forEach(fitNavDropdown));
window.visualViewport?.addEventListener('resize',()=>document.querySelectorAll('.nav-menu-item.dropdown-open').forEach(fitNavDropdown));


function openCompsPagePicker(){openNewsPagePicker('comps');}
function openNewsPagePicker(kind='news'){
 const competitions=kind==='comps';
 const total=competitions?Math.max(1,Math.ceil(filteredCompetitionList().length/window.COMPS_PER_PAGE)):Math.max(1,Math.ceil(window.allNewsData.length/window.NEWS_PER_PAGE));
 const current=competitions?window.currentCompsPage:window.currentNewsPage;
 openSharedPagePicker(total,current,competitions?goToCompsPage:goToNewsPage);
}
function openSharedPagePicker(total,current,onJump){
 let dialog=document.getElementById('news-page-picker');
 if(!dialog){dialog=document.createElement('dialog');dialog.id='news-page-picker';dialog.className='news-page-picker';dialog.setAttribute('aria-labelledby','news-picker-title');document.body.append(dialog);}
 dialog.innerHTML='<div class="news-picker-heading"><h3 id="news-picker-title">前往页码</h3><button type="button" aria-label="关闭">×</button></div><form><label for="news-page-input">输入页码（1–'+total+'）</label><div class="news-picker-input"><input id="news-page-input" class="settings-text-input" type="number" inputmode="numeric" min="1" max="'+total+'" step="1" required value="'+current+'"><button class="btn" type="submit">前往</button></div></form><div class="news-picker-pages" aria-label="快捷页码"></div>';
 dialog.querySelector('.news-picker-heading button').onclick=()=>dialog.close();
 const jump=n=>{dialog.close();onJump(n);};
 dialog.querySelector('form').onsubmit=e=>{e.preventDefault();const input=dialog.querySelector('input');if(input.reportValidity())jump(Number(input.value));};
 const grid=dialog.querySelector('.news-picker-pages'),fragment=document.createDocumentFragment();
 for(let n=1;n<=total;n++){const b=document.createElement('button');b.type='button';b.textContent=n;b.className='page-btn';if(n===current){b.classList.add('active');b.setAttribute('aria-current','page');}b.onclick=()=>jump(n);fragment.append(b);}
 grid.append(fragment);
 dialog.showModal();
 lockPagePickerBackground(dialog);
}

function renderCompactPager(current,total,handler,picker){
 return '<button class="page-btn" onclick="'+handler+'(1)" '+(current===1?'disabled':'')+'>首页</button><button class="page-btn" onclick="'+handler+'('+(current-1)+')" '+(current===1?'disabled':'')+'>上一页</button><button class="page-btn news-current-page" onclick="'+picker+'()" aria-label="选择页码">'+current+' / '+total+'</button><button class="page-btn" onclick="'+handler+'('+(current+1)+')" '+(current===total?'disabled':'')+'>下一页</button><button class="page-btn" onclick="'+handler+'('+total+')" '+(current===total?'disabled':'')+'>末页</button>';
}

function lockPagePickerBackground(dialog){
 if(dialog.releasePageLock)dialog.releasePageLock();
 const x=scrollX,y=scrollY,body=document.body,html=document.documentElement;
 const properties=['position','top','left','right','width','overflow'];
 const saved=properties.map(key=>[key,body.style.getPropertyValue(key),body.style.getPropertyPriority(key)]);
 const htmlOverflow=html.style.overflow;
 body.style.position='fixed';body.style.top=-y+'px';body.style.left=-x+'px';body.style.right='0';body.style.width='100%';body.style.overflow='hidden';html.style.overflow='hidden';
 const preventOutside=e=>{if(!dialog.contains(e.target))e.preventDefault();};
 document.addEventListener('touchmove',preventOutside,{passive:false});
 document.addEventListener('wheel',preventOutside,{passive:false});
 let pressedOutside=false;
 const outside=e=>{const r=dialog.getBoundingClientRect();return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom;};
 dialog.onpointerdown=e=>{pressedOutside=e.target===dialog&&outside(e);};
 dialog.onclick=e=>{if(pressedOutside&&e.target===dialog&&outside(e))dialog.close();pressedOutside=false;};
 const release=()=>{
  if(dialog.releasePageLock!==release)return;
  dialog.releasePageLock=null;
  for(const [key,value,priority]of saved){if(value)body.style.setProperty(key,value,priority);else body.style.removeProperty(key);}
  html.style.overflow=htmlOverflow;
  document.removeEventListener('touchmove',preventOutside);document.removeEventListener('wheel',preventOutside);
  window.scrollTo(x,y);
 };
 dialog.releasePageLock=release;dialog.onclose=release;
}

function updateTimerScrambleRoom(){
 const page=document.getElementById('timer-page'),text=document.getElementById('scramble-text'),display=document.getElementById('timer-display');
 if(!page?.classList.contains('active')||!text||!display)return;
 const room=Math.max(40,display.getBoundingClientRect().top-text.getBoundingClientRect().top-14);
 page.style.setProperty('--timer-scramble-room',room+'px');
}
const timerBoundsObserver=new ResizeObserver(()=>requestAnimationFrame(updateTimerScrambleRoom));
for(const id of ['timer-display','timer-main-area','scramble-text']){const el=document.getElementById(id);if(el)timerBoundsObserver.observe(el);}
addEventListener('resize',updateTimerScrambleRoom);

// Touch tabs need viewport overlays. Desktop project and score cards belong to the sidebar.
const timerTouchLayout = matchMedia('(max-width: 768px), (pointer: coarse) and (max-width: 1400px)');
const timerSidebarModals = ['timer-event-popup', 'edit-score-popup', 'avg-score-popup', 'avg-details-popup', 'timer-group-stats-popup']
    .map(id => document.getElementById(id))
    .filter(Boolean)
    .map(modal => ({ modal, parent: modal.parentElement }));
function syncTimerSidebarModals() {
    for (const { modal, parent } of timerSidebarModals) {
        (timerTouchLayout.matches ? document.body : parent).append(modal);
        modal.classList.toggle('timer-screen-overlay', timerTouchLayout.matches);
    }
}
syncTimerSidebarModals();
timerTouchLayout.addEventListener('change', syncTimerSidebarModals);
for (const [id, close] of [
    ['edit-score-popup', closeEditPopup],
    ['avg-score-popup', closeAvgPopup]
]) {
    const overlay = document.getElementById(id);
    let pressedOutside = false;
    overlay.addEventListener('pointerdown', event => {
        pressedOutside = event.target === overlay;
    });
    overlay.addEventListener('click', event => {
        if (overlay.classList.contains('timer-screen-overlay') && pressedOutside && event.target === overlay) close();
        pressedOutside = false;
    });
}
timerTouchLayout.addEventListener('change', syncTimerFontSizeControls);
addEventListener('resize', syncTimerFontSizeControls);
for (const id of ['nb-manual-modal', 'nb-delete-last-modal', 'nb-edit-last-modal']) {
    const modal = document.getElementById(id);
    if (modal) {
        document.body.append(modal);
        modal.classList.add('timer-screen-overlay');
    }
}

let timerStorageWorker=null,timerStorageRevision=0,timerStoragePending=false;
function saveTimerData(){
 if(!timerDataLoaded){saveTimerOptionsOnly();return;}
 const revision=++timerStorageRevision;timerStoragePending=true;
 // Settings remain small and durable even while the history worker is busy.
 saveTimerOptionsOnly();
 try{
  if(!timerStorageWorker){
   timerStorageWorker=new Worker('timer_storage_worker.js?v=1.51.0');
   timerStorageWorker.onmessage=({data})=>{
    if(data.revision!==timerStorageRevision)return;
    try{localStorage.setItem('nbTimerConfig',data.text);timerStoragePending=false;}
    catch(error){console.warn('成绩保存失败',error);}
   };
   timerStorageWorker.onerror=()=>{timerStorageWorker?.terminate();timerStorageWorker=null;if(timerStoragePending){saveTimerDataSync();timerStoragePending=false;}};
  }
  timerStorageWorker.postMessage({revision,config:timerConfigForStorage(timerHistoryData,false)});
 }catch(error){saveTimerDataSync();timerStoragePending=false;}
}
addEventListener('pagehide',()=>{if(timerStoragePending){++timerStorageRevision;saveTimerDataSync();timerStoragePending=false;}});

function timerFontDefault(){return uiSettings.timerFontColor||getComputedStyle(document.documentElement).getPropertyValue('--text-main').trim()||'#334155';}
function syncTimerFontColor(){const p=document.getElementById('timer-page');if(!p)return;const c=timerFontDefault();p.style.setProperty('--timer-font-color',c);p.classList.toggle('timer-manual-color',!!uiSettings.timerFontColor);const f=document.getElementById('color-font-hex');if(f)f.value=c.toUpperCase();const b=document.getElementById('color-font-display');if(b)b.style.background=c;}
function setTimerFontColor(c){if(!/^#[0-9a-f]{6}$/i.test(c))return;++timerContrastTask;delete uiSettings.timerFontBeforeAdapt;delete uiSettings.timerAutoContrast;uiSettings.timerFontColor=c;clearTimerBackgroundContrast();syncTimerFontColor();syncTimerContrastButton();document.getElementById('custom-color-btn-text').textContent=c.toUpperCase();document.getElementById('native-color-picker').value=c;queueTimerOptionSave();}
document.querySelectorAll('#sidebar-view-settings input[type=range]').forEach(input => {
    const relativeDrag = input.hasAttribute('data-relative-drag');
    let gesture;
    input.addEventListener('touchstart', event => {
        const touch = event.touches[0];
        gesture = {x: touch.clientX, y: touch.clientY, value: input.valueAsNumber};
    }, {passive: true});
    input.addEventListener('touchmove', event => {
        if (!gesture) return;
        const touch = event.touches[0];
        const dx = touch.clientX - gesture.x;
        const dy = touch.clientY - gesture.y;
        if (!gesture.axis && Math.max(Math.abs(dx), Math.abs(dy)) >= 8) {
            gesture.axis = Math.abs(dx) > Math.abs(dy) * 1.3 ? 'x' : 'y';
            gesture.dragStart = gesture.x + Math.sign(dx) * 8;
        }
        if (gesture.axis !== 'x') return;
        event.preventDefault();
        const rect = input.getBoundingClientRect();
        const min = Number(input.min), max = Number(input.max), step = Number(input.step) || 1;
        const value = relativeDrag
            ? gesture.value + (touch.clientX - gesture.dragStart) * (max - min) / Math.max(100, rect.width)
            : min + (touch.clientX - rect.left) * (max - min) / rect.width;
        const previous = input.value;
        input.value = min + Math.round((value - min) / step) * step;
        if (!relativeDrag || input.value !== previous) input.dispatchEvent(new Event('input', {bubbles: true}));
    }, {passive: false});
    input.addEventListener('touchend', () => {
        if (gesture?.axis === 'x') input.dispatchEvent(new Event('change', {bubbles: true}));
        gesture = null;
    });
    input.addEventListener('touchcancel', () => { gesture = null; });
    input.addEventListener('pointerdown', event => { if (event.pointerType === 'touch') event.preventDefault(); });
});

function syncNbStartDelay() {
    const seconds = (getNbStartDelayMs() / 1000).toFixed(2);
    const input = document.getElementById('nb-start-delay');
    input.value = seconds;
    globalThis.syncRangeTrack?.(input);
    input.setAttribute('aria-valuetext', seconds + ' 秒');
    document.getElementById('nb-start-delay-value').textContent = seconds + ' 秒';
}

function setNbStartDelay(value) {
    uiSettings.nbStartDelayMs = Math.round(Number(value) * 1000);
    syncNbStartDelay();
    queueTimerOptionSave();
}

function getInspectionVoiceRate(){const value=Number(uiSettings.inspectionVoiceRate);return Number.isFinite(value)&&value>=0.5&&value<=2?value:1;}
function syncInspectionVoiceRate(){const rate=getInspectionVoiceRate(),input=document.getElementById('inspection-voice-rate'),label=document.getElementById('inspection-voice-rate-value');if(input){input.value=rate;globalThis.syncRangeTrack?.(input);}if(label)label.textContent=rate.toFixed(1)+'×';}
function setInspectionVoiceRate(value){const rate=Number(value);if(!Number.isFinite(rate))return;uiSettings.inspectionVoiceRate=Math.round(Math.max(0.5,Math.min(2,rate))*10)/10;syncInspectionVoiceRate();queueTimerOptionSave();}

// Holding an active navigation icon opens that tab's secondary action.
(()=>{
 const actions = [
  ['btn-tab-main', openTimerEventPopup, true],
  ['btn-tab-list', openTimerGroupStats, true],
  ['btn-sidebar-history', openTimerGroupStats, false]
 ];
 let hold=null,suppressClickUntil=0;
 const allowed=(button,touchLayout)=>nbGestureEnabled(button.id==='btn-tab-main'?'project':'stats')&&timerTouchLayout.matches===touchLayout&&document.getElementById('timer-page').classList.contains('active')&&button.classList.contains('active')&&timerState==='IDLE'&&(typeof timerSmartAttempt==='undefined'||!['INSPECTION','SOLVING'].includes(timerSmartAttempt.phase))&&!document.querySelector('.edit-score-popup[style*="display: flex"],.timer-setting-overlay[style*="display: flex"]');
 const cancel=()=>{if(hold)clearTimeout(hold.timeout);hold=null;};
 for (const [id, open, touchLayout] of actions) {
  const button=document.getElementById(id);
  button.addEventListener('pointerdown',event=>{
   if(hold){cancel();return;}if(!event.isPrimary||event.button!==0||!allowed(button,touchLayout))return;
   hold={id:event.pointerId,x:event.clientX,y:event.clientY};
   hold.timeout=setTimeout(()=>{
    if(!allowed(button,touchLayout)){cancel();return;}
    hold.opened=true;
    open();
   },Math.max(0,350-(performance.now()-nbTimerInputStamp(event))));
  });
  button.addEventListener('pointerleave',()=>{if(!hold?.opened)cancel();});
  button.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();});
  button.addEventListener('selectstart',event=>event.preventDefault());
  button.addEventListener('dragstart',event=>event.preventDefault());
 }
 document.addEventListener('pointerdown',event=>{suppressClickUntil=0;if(hold&&event.pointerId!==hold.id)cancel();},true);
 document.addEventListener('pointermove',event=>{if(hold&&!hold.opened&&event.pointerId===hold.id&&Math.hypot(event.clientX-hold.x,event.clientY-hold.y)>10)cancel();},{passive:true});
 document.addEventListener('pointerup',event=>{if(!hold||event.pointerId!==hold.id)return;if(hold.opened)suppressClickUntil=performance.now()+700;cancel();},true);
 document.addEventListener('pointercancel',cancel,true);
 window.addEventListener('blur',cancel);document.addEventListener('visibilitychange',cancel);
 document.addEventListener('click',event=>{if(performance.now()<suppressClickUntil&&!event.target.closest?.('.global-nav-header')){event.preventDefault();event.stopImmediatePropagation();suppressClickUntil=0;}},true);
})();

// Capture keyboard input while the project picker owns timer interaction.
document.addEventListener('keydown',event=>{const popup=document.getElementById('timer-event-popup');if(popup?.style.display!=='flex'||event.target.closest?.('.global-nav-header'))return;if(event.key==='Escape'){if(!document.getElementById('timer-practice-panel').hidden){void closeTimerPracticePanel();}else closeTimerEventPopup();event.preventDefault();event.stopImmediatePropagation();}else if(!popup.contains(event.target)){event.preventDefault();event.stopImmediatePropagation();}},true);


let directoryWorker = null, directoryPage = 0, directoryPages = 1, directorySequence = 0, directoryCountries = [];
let directoryRequest = null, directoryReady = false;

async function loadPlayerDirectory() {
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    renderPlayerDirectory(directoryRequest?.page ?? 0);
}

function isCurrentDirectoryRequest(request) {
    return !!request && request === directoryRequest && document.getElementById('search-page').classList.contains('active');
}

function displayDirectoryRecords({ rows, total, page, pages }, label, emptyMessage = '暂无符合条件的选手') {
    directoryPage = page;
    directoryPages = pages;
    const body = document.getElementById('directory-rows');
    body.replaceChildren();
    for (const [name, id, country, gender] of rows) {
        const tr = body.insertRow();
        const link = document.createElement('button');
        link.type = 'button';
        link.className = 'directory-person-name';
        link.textContent = formatName(name);
        link.onclick = () => {
            document.getElementById('search-input').value = id;
            void performSearch();
        };
        tr.insertCell().append(link);
        for (const value of [id, country ? getCountryName(country) : '—', ({ m: '男', f: '女' })[gender] || '—']) {
            tr.insertCell().textContent = value;
        }
    }
    if (!rows.length) {
        const cell = body.insertRow().insertCell();
        cell.colSpan = 4;
        cell.textContent = emptyMessage;
    }
    document.getElementById('directory-count').textContent = label + ' · ' + total.toLocaleString() + ' 人';
    document.querySelector('.directory-pages').innerHTML = renderCompactPager(page + 1, pages, 'goDirectoryPage', 'openDirectoryPagePicker');
}

function directoryPersonRows(people, request) {
    const regionCountries = new Set(directoryCountries.filter(row => '@' + row[2] === request.country).map(row => row[0]));
    return people.filter(person => person?.name && person.wca_id
        && (person.name + ' ' + person.wca_id).toLowerCase().includes(request.name)
        && (!request.gender || person.gender === request.gender)
        && (!request.country || (request.country.startsWith('@')
            ? regionCountries.has(person.country_iso2) : person.country_iso2 === request.country)))
        .map(person => [person.name, person.wca_id, person.country_iso2, person.gender]);
}

function displayDirectoryFallback(rows, request, label, emptyMessage) {
    const perPage = 50;
    const pages = Math.max(1, Math.ceil(rows.length / perPage));
    const page = Math.max(0, Math.min(request.page, pages - 1));
    displayDirectoryRecords({ rows: rows.slice(page * perPage, (page + 1) * perPage), total: rows.length, page, pages }, label, emptyMessage);
}

function localDirectoryPeople() {
    return allCubersData.map(entry => entry?.person);
}

async function recoverDirectorySearch(request) {
    if (!isCurrentDirectoryRequest(request)) return;
    await ensureLocalPlayers().catch(() => {});
    if (!isCurrentDirectoryRequest(request)) return;
    const local = directoryPersonRows(localDirectoryPeople(), request);
    displayDirectoryFallback(local, request, '宁波选手', '全站名单暂不可用，可输入姓名或 WCA ID 搜索');
    if (local.length || !request.name) return;

    const count = document.getElementById('directory-count');
    showLoadingStatus(count, '正在查询 WCA 成绩…');
    try {
        const id = /^\d{4}[a-z]{4}\d{2}$/.test(request.name) ? request.name.toUpperCase() : null;
        const data = await fetchWcaPerson(id ? '/' + id : '?q=' + encodeURIComponent(request.name));
        if (!isCurrentDirectoryRequest(request)) return;
        const matches = id ? (data ? [data] : []) : Array.isArray(data) ? data : (data?.persons || data?.items || data?.results || []);
        const rows = directoryPersonRows(matches.map(entry => entry.person || entry), request);
        displayDirectoryFallback(rows, request, 'WCA 选手', '暂无符合条件的选手');
    } catch {
        if (isCurrentDirectoryRequest(request)) count.textContent = 'WCA 查询暂不可用，请稍后重试';
    }
}

function renderPlayerDirectory(page = 0) {
    if (!document.getElementById('search-page').classList.contains('active')) return;
    directoryReady = false;
    const request = directoryRequest = {
        id: ++directorySequence,
        page,
        name: document.getElementById('directory-name').value.trim().toLowerCase(),
        country: document.getElementById('directory-country').value,
        gender: document.getElementById('directory-gender').value,
        meta: !directoryCountries.length
    };
    const local = request.name ? directoryPersonRows(localDirectoryPeople(), request) : [];
    if (local.length) {
        displayDirectoryFallback(local, request, '宁波选手', '');
    } else {
        showLoadingStatus(document.getElementById('directory-count'), '正在载入选手…');
    }

    try {
        if (!directoryWorker) {
            directoryWorker = new Worker('player_directory_worker.js?v=1.101.0-dataset-fallback');
            directoryWorker.onmessage = ({ data }) => {
                const current = directoryRequest;
                if (data.id !== current?.id || !isCurrentDirectoryRequest(current)) return;
                if (data.error) {
                    void recoverDirectorySearch(current);
                    return;
                }
                if (data.countries) directoryCountries = data.countries;
                if (!data.total && current.name) {
                    const local = directoryPersonRows(localDirectoryPeople(), current);
                    if (local.length) {
                        displayDirectoryFallback(local, current, '宁波选手', '');
                        return;
                    }
                }
                displayDirectoryRecords(data, '选手列表');
                directoryReady = true;
            };
            directoryWorker.onerror = () => {
                directoryWorker.terminate();
                directoryWorker = null;
                void recoverDirectorySearch(directoryRequest);
            };
        }
        directoryWorker.postMessage(request);
    } catch {
        void recoverDirectorySearch(request);
    }
}
function goDirectoryPage(page){renderPlayerDirectory(page-1);}
function openDirectoryPagePicker(){openSharedPagePicker(directoryPages,directoryPage+1,goDirectoryPage);}
function openDirectoryFilter(type){
 if(type==='gender'){toggleDirectoryGender();return;}
 const existing=document.getElementById('directory-filter-dialog');if(existing){existing.remove();return;}
 document.getElementById('directory-gender-menu')?.remove();
 const dialog=document.createElement('div');dialog.id='directory-filter-dialog';dialog.setAttribute('role','region');document.getElementById('directory-filters').append(dialog);dialog.close=()=>dialog.remove();
 dialog.replaceChildren();const list=document.createElement('div');list.className='directory-filter-options';
 const regions=[['Asia','亚洲'],['Europe','欧洲'],['Africa','非洲'],['North America','北美洲'],['South America','南美洲'],['Oceania','大洋洲'],['Antarctica','南极洲']];const options=type==='gender'?[['','全部'],['m','男'],['f','女']]:[['','世界'],...regions.map(([k,v])=>['@'+k,v]),...directoryCountries.filter(r=>/^[A-Z]{2}$/.test(r[0])&&!/^Multiple Countries/i.test(r[1])).slice().sort((a,b)=>a[1].localeCompare(b[1],'en')).map(r=>[r[0],getCountryName(r[0])===r[0]?(new Intl.DisplayNames(['zh-CN'],{type:'region'}).of(r[0])||r[1]):getCountryName(r[0])])];for(const [index,[value,label]] of options.entries()){if(type==='country'&&(index===1||index===8)){const divider=document.createElement('hr');list.append(divider);}const button=document.createElement('button');button.type='button';button.textContent=label;button.classList.toggle('active',document.getElementById('directory-'+type).value===value);button.onclick=()=>{document.getElementById('directory-'+type).value=value;document.getElementById('directory-'+type+'-button').querySelector('span').textContent=label;dialog.close();};list.append(button);}if(type==='country'){const search=document.createElement('input');search.type='search';search.placeholder='输入地区';search.className='directory-region-search settings-text-input';search.setAttribute('aria-label','输入地区');const applySearch=()=>{const query=search.value.trim().toLowerCase();for(const button of list.querySelectorAll('button'))button.hidden=!button.textContent.toLowerCase().includes(query);for(const line of list.querySelectorAll('hr'))line.hidden=!!query;};const form=document.createElement('div');form.className='directory-region-form';search.addEventListener('keydown',e=>{if(e.key==='Enter')e.preventDefault();});search.addEventListener('input',applySearch);form.append(search);dialog.append(form);}dialog.append(list);const anchor=document.getElementById('directory-country-button').getBoundingClientRect(),parent=document.getElementById('directory-filters').getBoundingClientRect();dialog.style.left=(anchor.left-parent.left)+'px';dialog.style.width=anchor.width+'px';dialog.style.top=(anchor.bottom-parent.top+6)+'px';dialog.style.maxHeight=Math.max(160,innerHeight-anchor.bottom-20)+'px';
}

let directoryPK=false;
function toggleDirectoryPK(){directoryPK=!directoryPK;document.getElementById('directory-filters').classList.toggle('directory-pk-mode',directoryPK);document.querySelector('.directory-search').textContent=directoryPK?'对比':'搜索';document.getElementById('directory-name').placeholder=directoryPK?'选手 A':'姓名或 WCA ID';document.getElementById('directory-pk-toggle').setAttribute('aria-pressed',String(directoryPK));document.getElementById('directory-pk-toggle').textContent=directoryPK?'取消':'PK';if(!directoryPK)document.getElementById('directory-name-b').value='';}
async function directoryPlayerId(input, label) {
    const id = input.match(/(?:^|[（(])(\d{4}[a-z]{4}\d{2})[）)]?$/i);
    if (id) return id[1].toUpperCase();
    if (document.getElementById('pk-lookup-loading').hidden) await showPkLookupLoading();
    const results = await fetchAutocomplete(input);
    const exact = results.filter(player => [player.name, formatName(player.name),
        ...player.name.split(/[（()）]/)].some(name => name.trim().toLowerCase() === input.toLowerCase()));
    const matches = exact.length ? exact : results;
    if (!matches.length) {
        hidePkLookupLoading();
        alert(label + '未找到，请检查姓名或输入 WCA ID。');
        return null;
    }
    if (matches.length === 1) return matches[0].wca_id;
    const selected = await showSelectionModal(matches.map(person => ({ person })), label, true);
    return selected?.person.wca_id;
}

async function submitDirectorySearch() {
    if (!directoryPK) return renderPlayerDirectory(0);
    const button = document.querySelector('.directory-search');
    if (button.disabled) return;
    const inputA = document.getElementById('directory-name');
    const inputB = document.getElementById('directory-name-b');
    const a = inputA.value.trim(), b = inputB.value.trim();
    if (!a || !b) return alert('请输入两位选手的姓名或 WCA ID');
    const stillCurrent = () => directoryPK && document.getElementById('search-page').classList.contains('active')
        && inputA.value.trim() === a && inputB.value.trim() === b;
    button.disabled = true;
    try {
        const idA = await directoryPlayerId(a, '选手 A');
        if (!idA || !stillCurrent()) return;
        const idB = await directoryPlayerId(b, '选手 B');
        if (!idB || !stillCurrent()) return;
        await compareDirectoryPlayers(idA, idB);
    } finally {
        hidePkLookupLoading();
        button.disabled = false;
    }
}
for (const [input, dropdown] of [['directory-name', 'directory-autocomplete-a'], ['directory-name-b', 'directory-autocomplete-b']]) {
    setupAutocomplete(input, dropdown, null, () => directoryPK && !document.querySelector('.directory-search').disabled);
}

function toggleDirectoryGender(){document.getElementById('directory-filter-dialog')?.remove();let menu=document.getElementById('directory-gender-menu');if(menu){menu.remove();return;}menu=document.createElement('div');menu.id='directory-gender-menu';menu.setAttribute('role','menu');for(const [value,label] of [['','全部'],['m','男'],['f','女']]){const b=document.createElement('button');b.type='button';b.textContent=label;b.classList.toggle('active',document.getElementById('directory-gender').value===value);b.onclick=()=>{document.getElementById('directory-gender').value=value;document.getElementById('directory-gender-button').querySelector('span').textContent=label;menu.remove();};menu.append(b);}document.getElementById('directory-filters').append(menu);const button=document.getElementById('directory-gender-button'),r=button.getBoundingClientRect(),parent=document.getElementById('directory-filters').getBoundingClientRect();menu.style.left=(r.left-parent.left)+'px';menu.style.top=(r.bottom-parent.top+6)+'px';menu.style.width=r.width+'px';}
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#directory-gender-menu,#directory-gender-button'))document.getElementById('directory-gender-menu')?.remove();});window.addEventListener('resize',()=>document.getElementById('directory-gender-menu')?.remove());

document.addEventListener('pointerdown',e=>{if(!e.target.closest('#directory-filter-dialog,#directory-country-button'))document.getElementById('directory-filter-dialog')?.remove();});window.addEventListener('resize',()=>document.getElementById('directory-filter-dialog')?.remove());document.addEventListener('keydown',e=>{if(e.key==='Escape'){document.getElementById('directory-filter-dialog')?.remove();document.getElementById('directory-gender-menu')?.remove();}});

// Track every open/close transition so both halves of the turn remain clockwise.
const directoryArrowState={country:{open:false,turn:90},gender:{open:false,turn:90}};
function syncDirectoryArrows(){for(const type of ['country','gender']){const state=directoryArrowState[type],open=!!document.getElementById(type==='country'?'directory-filter-dialog':'directory-gender-menu'),button=document.getElementById('directory-'+type+'-button');if(!button)continue;if(open!==state.open){state.turn+=180;state.open=open;}button.setAttribute('aria-expanded',String(open));button.querySelector('.setting-chevron').style.transform='rotate('+state.turn+'deg)';}}
new MutationObserver(syncDirectoryArrows).observe(document.getElementById('directory-filters'), { childList: true });
syncDirectoryArrows();

function setInlinePickerOpen(trigger, open) {
    const menu = trigger.nextElementSibling;
    if (menu.hidden === !open) return;
    menu.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    const turn = Number(trigger.dataset.arrowTurn || 90) + 180;
    trigger.dataset.arrowTurn = turn;
    trigger.style.setProperty('--picker-angle', turn + 'deg');
}

function toggleInlineOptions(trigger, options, selected, onSelect, showEventIcons = false) {
    const menu = trigger.nextElementSibling;
    if (!menu.hidden) return setInlinePickerOpen(trigger, false);
    menu.replaceChildren();
    for (const [value, label, retired] of options) {
        const button = document.createElement('button');
        button.type = 'button';
        if (retired) button.classList.add('ranking-retired-event');
        if (showEventIcons) {
            const icon = document.createElement('span');
            icon.className = 'cubing-icon event-' + value;
            icon.setAttribute('aria-hidden', 'true');
            button.append(icon);
        }
        button.append(label);
        button.setAttribute('aria-pressed', String(value === selected));
        button.onclick = () => {
            setInlinePickerOpen(trigger, false);
            trigger.focus();
            onSelect(value, label);
        };
        menu.append(button);
    }
    setInlinePickerOpen(trigger, true);
}

function toggleCcaCompetitionYear() {
    const trigger = document.getElementById('cca-year-trigger');
    const label = document.getElementById('cca-year-value');
    const year = new Date().getFullYear();
    const options = [['全部年份', '全部年份']];
    for (let value = year; value >= 2025; value--) {
        options.push([String(value), String(value)]);
    }
    toggleInlineOptions(trigger, options, label.textContent, (_, text) => {
        label.textContent = text;
    });
}

function toggleCompetitionYear() {
    const trigger = document.getElementById('comps-year-trigger');
    const select = document.getElementById('comps-year');
    const options = Array.from(select.options, option => [option.value, option.text]);
    toggleInlineOptions(trigger, options, select.value, (value, label) => {
        select.value = value;
        document.getElementById('comps-year-value').textContent = label;
        filterCompetitionList();
    });
}

document.addEventListener('pointerdown', event => {
    for (const trigger of document.querySelectorAll('.inline-picker-trigger[aria-expanded="true"]')) {
        if (!trigger.parentElement.contains(event.target)) setInlinePickerOpen(trigger, false);
    }
});
document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    for (const trigger of document.querySelectorAll('.inline-picker-trigger[aria-expanded="true"]')) {
        setInlinePickerOpen(trigger, false);
        if (trigger.parentElement.contains(event.target)) trigger.focus();
    }
});

function syncRangeTrack(input) {
    if (!input?.matches('input[type="range"]')) return;
    const min = input.min === '' ? 0 : Number(input.min);
    const max = input.max === '' ? 100 : Number(input.max);
    const fraction = max > min ? Math.min(1, Math.max(0, (input.valueAsNumber - min) / (max - min))) : 0;
    input.style.setProperty('--range-track-progress', fraction * 100 + '%');
}

document.addEventListener('input', event => syncRangeTrack(event.target));
document.querySelectorAll('input[type="range"]').forEach(syncRangeTrack);
new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
        if (!(node instanceof Element)) continue;
        syncRangeTrack(node);
        node.querySelectorAll('input[type="range"]').forEach(syncRangeTrack);
    }
}).observe(document.body, { childList: true, subtree: true });

document.addEventListener('click', event => {
    const target = event.target;
    if (!(target instanceof Element) || target.closest('a, button, input, select, textarea, label, [role="button"], [contenteditable]')) return;
    const row = target.closest('tbody > tr:not(.table-status-row)');
    const table = row?.closest('table');
    if (table?.closest('#comps-page, #cca-comps-page')) return;
    if (!table?.matches('table:has(> thead):not(.smart-analysis-table, .timer-group-stats-table, #pk-result-page table, #monthly-page table, #monthly-ranking-page table)')) return;
    const selected = table.querySelector(':scope > tbody > .table-row-selected');
    selected?.classList.remove('table-row-selected');
    if (selected !== row) row.classList.add('table-row-selected');
});
