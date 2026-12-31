let currentRankingType = 'single';
let currentRankingGender = 'all';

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

// Build one screen plus lookahead. Keep the last row observed across cached tab switches.
let rankingObserver;
function fillRankingRows(body, results, build) {
    const lazy = 'IntersectionObserver' in window &&
        matchMedia('(max-width:768px), (pointer:coarse) and (max-width:1400px)').matches;
    let cursor = 0;
    function appendBatch() {
        const fragment = document.createDocumentFragment();
        const end = lazy ? Math.min(cursor + 18, results.length) : results.length;
        while (cursor < end) {
            fragment.append(build(results[cursor], cursor));
            cursor++;
        }
        body.append(fragment);
        if (cursor < results.length) rankingObserver.observe(body.lastElementChild);
    }
    if (lazy) rankingObserver = new IntersectionObserver((entries, observer) => {
        if (rankingObserver !== observer || !entries.some(e => e.isIntersecting)) return;
        observer.disconnect();
        requestAnimationFrame(() => {
            if (rankingObserver !== observer) return;
            if (body.closest('.page-container.active')) appendBatch();
            else observer.observe(body.lastElementChild);
        });
    }, {rootMargin:'900px 0px'});
    appendBatch();
}

function updateRanking(animateRows = true) {
    if (enteringTables.has('ranking-page')) return;
    rankingObserver?.disconnect();
    rankingObserver = null;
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

    fillRankingRows(tbody, validResults, (result, index) => {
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
        return tr;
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

// 旧版离线数据没有综合纪录。首次收到每日更新的数据后，两处页面都读取同一份纪录快照。
const initialOverallRecords = {
    single: { id: '2018SUNK01', best: 5278, country_rank: 67, continent_rank: 267, world_rank: 1531,
        comp_name: 'Vietnam Championship 2023', comp_date: '2023-07-16' },
    average: { id: '2024GUOC01', best: 5402, country_rank: 66, continent_rank: 300, world_rank: 1515,
        comp_name: '2026WCA丽水魔方公开赛', comp_date: '2026-12-06' }
};

function getNingboOverallRecords() {
    return Object.entries(initialOverallRecords).flatMap(([type, baseline]) => {
        const label = type === 'single' ? '单次' : '平均';
        const holders = new Map();
        let bestNR = baseline.country_rank;
        const original = allCubersData.find(c => c?.person?.wca_id === baseline.id);
        if (original) holders.set(baseline.id, { person: original.person, record: baseline, label });
        for (const cuber of allCubersData) {
            const record = cuber?.overall_records?.[type];
            const nr = record?.country_rank;
            const id = cuber?.person?.wca_id;
            if (!id || !Number.isSafeInteger(nr) || nr < 1 || nr > bestNR) continue;
            if (nr < bestNR) {
                holders.clear();
                bestNR = nr;
            }
            if (!holders.has(id)) holders.set(id, { person: cuber.person, record, label });
        }
        return [...holders.values()].sort((a, b) => a.record.comp_date.localeCompare(b.record.comp_date));
    });
}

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

    getNingboOverallRecords().forEach(({ record, person, label }, i) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${i === 0 ? '全项目综合排名' : ''}</td>
            <td><span class="type-badge">${label}</span></td>
            <td class="clickable-name-cell"><span class="clickable-name"></span></td>
            <td class="highlight-score">${record.best}</td>
            <td>${formatRank(record.country_rank, 'NR')}</td>
            <td>${formatRank(record.continent_rank, getContinentRankPrefix(person.country_iso2))}</td>
            <td>${formatRank(record.world_rank, 'WR')}</td>
            <td class="result-competition">
                <div style="font-size: 13px; font-weight: bold; color: var(--text-main); white-space: nowrap;"></div>
                <div style="font-size: 12px; color: var(--text-muted); margin-top: 3px; white-space: nowrap;"></div>
            </td>
        `;
        const name = tr.querySelector('.clickable-name');
        name.textContent = formatName(person.name);
        name.onclick = () => showPerson(person.wca_id);
        const competition = tr.querySelector('.result-competition');
        competition.firstElementChild.textContent = getChineseCompetitionName(record.comp_name);
        competition.lastElementChild.textContent = record.comp_date;
        tbody.appendChild(tr);
    });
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
