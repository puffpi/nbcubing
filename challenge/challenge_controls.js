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
