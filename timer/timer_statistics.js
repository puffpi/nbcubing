// 两列滚动平均跟随成绩分组。普通、智能及 FTO 各练习共用计时器已有的分组键。
let stat1 = { type: 'ao', count: 5 };
let stat2 = { type: 'ao', count: 12 };
let timerStatRefreshTask = 0;
let timerAverageKey;
let timerAveragesByProject = Object.create(null);

function timerOptionsForStorage() {
    if (timerAverageKey) timerAveragesByProject[timerAverageKey] = { stat1, stat2 };
    return { uiSettings, averagesByProject: timerAveragesByProject };
}

function readTimerAverage(value, fallbackCount) {
    const count = Number(value?.count);
    return {
        type: value?.type === 'mo' ? 'mo' : 'ao',
        count: Number.isSafeInteger(count) && count > 0 ? count : fallbackCount
    };
}

function syncTimerAverageControl(number, stat) {
    document.getElementById(`input-stat${number}-count`).value = stat.count;
    for (const type of ['ao', 'mo']) {
        document.getElementById(`btn-stat${number}-${type}`).classList.toggle('active', stat.type === type);
    }
}

function selectTimerAverages(key) {
    if (key === timerAverageKey) return;
    clearTimeout(timerStatRefreshTask);
    timerAverageKey = key;
    const saved = timerAveragesByProject[key];
    stat1 = readTimerAverage(saved?.stat1, 5);
    stat2 = readTimerAverage(saved?.stat2, 12);
    // 切换发生在延迟保存之前也能保留刚改过的值。
    timerAveragesByProject[key] = { stat1, stat2 };
    syncTimerAverageControl(1, stat1);
    syncTimerAverageControl(2, stat2);
}

function restoreTimerAverages(config, options) {
    const groups = options?.averagesByProject ?? config?.averagesByProject;
    timerAveragesByProject = Object.assign(Object.create(null), groups);
    timerAverageKey = undefined;
    const legacy = !groups && (options?.stat1 || options?.stat2 || config?.stat1 || config?.stat2);
    if (legacy) {
        // 旧版只有一组全局设置，仅迁移至上次使用的项目，其他项目使用默认值。
        const last = readTimerProject();
        timerAveragesByProject[last ? getTimerHistoryKey(last) : '333'] = {
            stat1: options?.stat1 ?? config?.stat1,
            stat2: options?.stat2 ?? config?.stat2
        };
    }
    // 首页只恢复设置，智能魔方脚本加载失败也不能中断启动。
    selectTimerAverages(typeof currentTimerMode === 'undefined' ? currentTimerEvent : getTimerHistoryKey());
    // 迁移后立刻写小型设置缓存，避免只切换项目就刷新时把旧配置迁移到另一组。
    if (legacy) saveTimerOptionsOnly();
}

function setStatType(statNum, type) {
    const stat = statNum === 1 ? stat1 : stat2;
    stat.type = type;
    syncTimerAverageControl(statNum, stat);
    queueTimerOptionSave();
    clearTimeout(timerStatRefreshTask);
    timerStatRefreshTask = setTimeout(() => recalculateSessionStats(), 220);
}

function setStatCount(statNum, count) {
    const stat = statNum === 1 ? stat1 : stat2;
    const value = Number.parseInt(count, 10);
    stat.count = Number.isSafeInteger(value) && value > 0 ? value : 1;
    syncTimerAverageControl(statNum, stat);
    clearTimeout(timerStatRefreshTask);
    recalculateSessionStats();
    queueTimerOptionSave();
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
        if (isWcaProject && Number.isFinite(median)) {
            showLoadingStatus(rank, '');
            const status = rank.firstElementChild;
            status.style.justifyContent = 'center';
            status.setAttribute('aria-label', '正在载入排名');
            rankings.push({ rank, kind, ms: median });
        } else {
            rank.textContent = '—';
        }
        return row;
    }));
    const popup = document.getElementById('timer-group-stats-popup');
    popup.style.display = 'flex';
    popup.querySelector('button').focus({ preventScroll: true });
    if (rankings.length) void loadTimerChinaRanks().then(data => {
        for (const { rank, kind, ms } of rankings) {
            const times = data?.[kind]?.[key];
            rank.textContent = times?.length ? `NR ${findTimerChinaRank(times, ms, kind)}` : '—';
        }
    });
}

function closeTimerGroupStats() {
    document.getElementById('timer-group-stats-popup').style.display = 'none';
    document.getElementById(timerTouchLayout.matches ? 'btn-tab-list' : 'btn-sidebar-history').focus({ preventScroll: true });
}

// Local practice totals for the selected NB Timer event.
const timerDailyStats={period:'day',date:null,key:null};
let timerDailyExit = null;
const timerDailyDateCache=new WeakMap();
let timerDailyCachedRecords=null,timerDailyCachedLength=0;
const timerDailyAggregateCache=new Map();
function cancelTimerDailyRender() {
    timerDailyExit?.cancel();
    timerDailyExit = null;
}

// Animate just the bars. All periods share one baseline and the axes stay still.
function transitionTimerDailyChart(close = false) {
    const chart = document.getElementById('timer-daily-chart');
    const overlay = document.getElementById('timer-daily-overlay');
    const bars = chart.querySelector('.daily-bars');
    function finish() {
        timerDailyExit = null;
        chart.removeAttribute('aria-busy');
        if (close) overlay.hidden = true;
        else if (!overlay.hidden) renderTimerDailyStats();
    }
    if (timerDailyExit) {
        // Complete the current descent once, using the latest selection.
        if (close) timerDailyExit.onfinish = finish;
        return;
    }
    if (!bars?.childElementCount || !bars.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
        finish();
        return;
    }
    chart.querySelector('.daily-count-tip')?.remove();
    chart.setAttribute('aria-busy', 'true');
    const from = getComputedStyle(bars).transform;
    timerDailyExit = bars.animate([{ transform: from }, { transform: 'scaleY(0)' }],
        { duration: 155, easing: 'ease-in', fill: 'forwards' });
    timerDailyExit.onfinish = finish;
}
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
function closeTimerDailyStats() { transitionTimerDailyChart(true); }
function setTimerDailyPeriod(period) {
    if (!['day', 'month', 'year'].includes(period)) return;
    timerDailyStats.period = period;
    timerDailyStats.date = timerDailyStart(new Date(), period);
    syncTimerDailyTabs();
    transitionTimerDailyChart();
}
function moveTimerDailyPeriod(direction){const state=timerDailyStats,date=new Date(state.date);if(state.period==='day')date.setDate(date.getDate()+direction);else if(state.period==='month')date.setMonth(date.getMonth()+direction);else date.setFullYear(date.getFullYear()+direction);const floor=new Date(1974,0,1),ceiling=timerDailyStart(new Date(),state.period);if(date<floor||date>ceiling)return;state.date=date;transitionTimerDailyChart();}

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

function renderTimerDailyStats(animate = true){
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
    const bars = element('g', {class:'daily-bars'});
    stats.bins.forEach((count,index)=>{if(!count)return;const barHeight=count/top*height;const rect=element('rect',{x:x+index*unit+unit*.16,y:y+height-barHeight,width:unit*.68,height:barHeight,rx:Math.min(4,unit*.1),class:'daily-bar','data-count':count});bars.append(rect);const title=document.createElementNS(ns,'title');const slot=state.period==='day'?index+' - '+(index+1)+' 时':state.period==='month'?(index+1)+' 日':(index+1)+' 月';title.textContent=slot+'：'+count+' 次';rect.append(title);rect.setAttribute('role','button');rect.setAttribute('tabindex','0');rect.setAttribute('aria-label',title.textContent);const select=event=>{event.stopPropagation();if(timerDailyExit)return;const wasSelected=selected===index;clearCount();if(wasSelected)return;selected=index;rect.classList.add('active');element('text',{x:x+index*unit+unit*.5,y:y+height-barHeight-7,'text-anchor':'middle',class:'daily-count-tip'},String(count));};rect.addEventListener('click',select);rect.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();select(event);}});});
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
    if (animate && bars.childElementCount && bars.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        bars.animate([{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }],
            { duration: 285, easing: 'cubic-bezier(.2,.7,.25,1)' });
    }
    document.getElementById('timer-daily-overlay').onclick=event=>{clearCount();if(event.target===event.currentTarget)closeTimerDailyStats();};
}
