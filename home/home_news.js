function loadHomeNews() {
    return ensureNewsTimeline().catch(() => {
        document.getElementById('news-list').textContent = '资讯暂时无法读取，请稍后重试';
    });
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
