let competitionCountdownTimer = null;
let competitionAvailabilityTimer = null;
let activeCompetitionDetail = null;
let activeCompetitionWcaData = null;
let activeCompetitionWcif = null;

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

function getChineseCompetitionName(name, id) {
    const entry = (id && chineseCompsById.get(id)) || chineseCompsById.get(name) || chineseCompsByName.get(name);
    return entry?.nameZh || name || '-';
}

function getChineseCompetitionLocation(entry) {
    return [entry?.province, entry?.city].filter(Boolean).join(' · ') || '中国';
}

let competitionListRequest;
function ensureCompetitionList() {
    return competitionListRequest ||= ensureChineseCompetitions().then(fetchCompetitions).finally(() => {
        if (!window.allCompsData.length) competitionListRequest = null;
    });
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
