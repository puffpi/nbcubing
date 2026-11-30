/* Shared Supabase identity for forum and monthly competition. */
const accountDeviceStorage = 'nbAccountDeviceProfile';
let accountProfile = readAccountDeviceProfile(), accountMonthly = new Map(), accountActiveEntry = null;
let accountAuthClient = null, accountRefreshSequence = 0, accountSaveBusy = false;
let accountRefreshTask = null, accountIdentityRevision = 0;
let accountNicknameTimer = null;
const wcaLoginStorage = 'nbWcaAuthorization';
let accountPageDestination = {page:'account'};
const accountEl = id => document.getElementById(id);
function readAccountDeviceProfile() {
    try {
        const profile = JSON.parse(localStorage.getItem(accountDeviceStorage));
        return profile?.user_id && profile.wca_id && typeof profile.nickname === 'string' ? profile : null;
    } catch { return null; }
}
function saveAccountDeviceProfile(profile) {
    try {
        if (profile) localStorage.setItem(accountDeviceStorage, JSON.stringify(profile));
        else localStorage.removeItem(accountDeviceStorage);
    } catch { /* The current session still works when local storage is unavailable. */ }
}
function showAccountIdentity() {
    const profile = accountProfile;
    accountEl('account-nav-entry').textContent = profile ? '我的主页' : '登录';
    accountEl('account-signed-in').hidden = !profile;
    accountEl('account-login-form').hidden = Boolean(profile);
    if (typeof syncAccountQuestionView === 'function') syncAccountQuestionView();
    if (profile) accountEl('account-profile-title').textContent = accountWelcome();
    const wca = accountEl('setting-wcaid');
    if (wca) wca.textContent = profile?.wca_id || '未登录';
    if (typeof loadAccountDashboard === 'function' && accountEl('account-page').classList.contains('active')) loadAccountDashboard();
    window.dispatchEvent(new Event('account-identity-changed'));
}
async function accountClient() {
    const client = await ensureForumClient();
    if (accountAuthClient !== client) {
        accountAuthClient = client;
        client.auth.onAuthStateChange((event,session) => {
            if(event!=='INITIAL_SESSION')accountIdentityRevision++;
            setTimeout(async () => {
                try { await refreshAccount(); } catch { /* explicit actions show errors */ }
            },0);
        });
    }
    return client;
}
function accountWelcome(){return accountProfile?.wca_id==='2024GUOC01' && forumAdmin ? '欢迎开发者2024GUOC01登录' : `欢迎用户${accountProfile?.nickname || ''}登录`;}
async function accountSession(client){
    let timer;
    try{return await Promise.race([client.auth.getSession(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new DOMException('账号状态检查超时','TimeoutError')),35000);})]);}
    finally{clearTimeout(timer);}
}
function accountError(error) {
    if (/Failed to fetch|NetworkError|Load failed|脚本加载|脚本未初始化/i.test(error?.message || '')) return '暂时无法连接账号服务，请检查网络或切换 Wi-Fi / 移动网络后重试。已有练习记录仍保存在本机。';
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return '连接账号服务超时，请检查网络后重试。';
    const code=String(error?.code || ''),detail=error?.message ? `\n${error.message}` : '';
    if (/^PGRST30[123]$/.test(code)) return `登录凭证无效或未提供，请退出账号后重新登录再试。（${code}）`;
    if (code==='PGRST202') return `月赛数据库函数未找到或接口缓存尚未刷新，并不表示部署过期。请检查错误中对应的函数及参数。（${code}）${detail}`;
    if (['PGRST204','PGRST205','42P01','42703','42883'].includes(code)) return `数据库结构或函数与当前页面不一致，请检查对应的数据库更新。（${code}）${detail}`;
    if (/^PGRST00[0-3]$/.test(code)) return `数据库暂时无法连接，请稍后重试，并检查 Supabase 项目运行状态。（${code}）${detail}`;
    if (code==='42501') return `当前账号没有执行此操作的权限，请重新登录；若仍失败，请检查月赛函数的授权。（${code}）${detail}`;
    if (code) return `${error?.message || '账号或月赛请求失败，请稍后重试。'}\n错误代码：${code}`;
    return error?.message || '暂时无法连接账号服务，请稍后重试。';
}
async function refreshAccount() {
    if(accountRefreshTask)return accountRefreshTask;
    const task=(async()=>{
        for(;;){const revision=accountIdentityRevision;const profile=await refreshAccountOnce(revision);if(revision===accountIdentityRevision)return profile;}
    })();
    accountRefreshTask=task;
    try{return await task;}finally{if(accountRefreshTask===task)accountRefreshTask=null;}
}
async function refreshAccountOnce(revision) {
    const sequence=++accountRefreshSequence,client=await accountClient();
    const session=await accountSession(client);
    if (session.error) {
        if (revision === accountIdentityRevision && ['refresh_token_not_found','refresh_token_already_used','session_not_found','user_not_found'].includes(session.error.code)) {
            clearAccountDevice();
        }
        throw session.error;
    }
    const user=session.data.session?.user;
    if (!user && accountProfile) throw new Error('暂时无法恢复云端账号会话。');
    let profile=null,records=[];
    if(user && !user.is_anonymous) {
        const result=await client.from('account_profiles').select('user_id,wca_id,nickname').eq('user_id',user.id).maybeSingle();if(result.error)throw result.error;
        profile=result.data;
    }
    if(sequence!==accountRefreshSequence || revision!==accountIdentityRevision)return accountProfile;
    accountProfile=profile;
    saveAccountDeviceProfile(profile);
    if (profile?.user_id !== readMonthlyOffline().owner) {
        accountMonthly.clear();
        accountActiveEntry = null;
        try {
            const store = readMonthlyOffline();
            store.owner = profile?.user_id || null;
            saveMonthlyOffline(store);
        } catch (error) { console.warn('月赛离线身份保存失败',error); }
    }
    forumUser=user || null;
    forumAdmin=false;
    showAccountIdentity();
    if (profile) {
        const range = getMonthlyLeaderboardRange(getCurrentMonthKey());
        const result = await client.from('account_monthly_entries').select('*').gte('created_at',range.start).lt('created_at',range.end).order('created_at',{ascending:false});
        if (result.error) throw result.error;
        if (sequence !== accountRefreshSequence || revision !== accountIdentityRevision) return accountProfile;
        records = result.data || [];
    }
    accountMonthly=new Map(records.map(row=>[row.event_id + ':' + monthlyEntryWeek(row),row]));
    try {
        const store=readMonthlyOffline();
        store.owner=profile?.user_id || null;
        const currentWeeks = new Set(getMonthlyRankingWeeks(getCurrentMonthKey()).map(week => week.key));
        for (const [id, row] of Object.entries(store.entries)) {
            if (!row.month_key || currentWeeks.has(monthlyEntryWeek(row)) || row.pending?.length) continue;
            // Keep older rounds available for backfill until the timer save has settled.
            if ((!timerMonthlyRoundIds.has(id) || timerStoragePending) && monthlyTimerRoundAttempts(row)) continue;
            delete store.entries[id];
        }
        for (const row of records) {
            if (row.status === 'started' && !store.entries[row.id]?.pending?.length) {
                store.entries[row.id] = {...store.entries[row.id], ...row, week_key: monthlyEntryWeek(row), pending: []};
            }
        }
        saveMonthlyOffline(store);
    } catch (error) { console.warn('月赛离线身份保存失败',error); }
    if(profile) {
        uiSettings.username=profile.nickname;uiSettings.wcaId=profile.wca_id;saveTimerData();
        const name=accountEl('setting-username'),wca=accountEl('setting-wcaid');if(name)name.value=profile.nickname;if(wca)wca.textContent=profile.wca_id;
        localStorage.removeItem('forumGuestName');
    }
    renderMonthlyRankingEntry();
    if(user)void client.rpc('is_forum_admin').then(admin=>{
        if(sequence!==accountRefreshSequence)return;forumAdmin=admin.data===true;
        if(accountProfile)accountEl('account-profile-title').textContent=accountWelcome();
    }).catch(error=>console.warn('账号权限检查暂不可用',error));
    return profile;
}
async function accountRequest(action,fields,{proofToken, deferSession = false} = {}) {
    if(!['wca_start','wca_finish','question_start','question_setup','question_login','question_prove_legacy'].includes(action))throw new Error('无效操作。');
    let accessToken = proofToken;
    if (!accessToken && ['question_start','question_setup'].includes(action)) {
        const session = await accountSession(await accountClient());
        accessToken = session.data?.session?.access_token;
    }
    // Supabase display-name edits do not change the deployed function's slug.
    const response=await accountServiceFetch(`${SUPABASE_URL}/functions/v1/swift-processor`,{
        method:'POST',headers:{'Content-Type':'application/json',apikey:SUPABASE_KEY,...(accessToken ? {Authorization:`Bearer ${accessToken}`} : {})},
        body:JSON.stringify({action,...fields})
    });
    let result;
    try { result = await response.json(); }
    catch { throw new Error(`账号服务暂不可用（HTTP ${response.status}），请稍后重试。`); }
    if (!response.ok) {
        if (action.startsWith('wca_') && response.status === 400 && result?.error === '无效操作。') {
            throw new Error('网站的账号服务尚未更新到 WCA 授权版本。');
        }
        const error = new Error(result?.error || `账号操作失败（HTTP ${response.status}）。`);
        error.accountCode = result?.code;
        throw error;
    }
    if (result.session && !deferSession) await applyAccountSession(result.session);
    return result;
}
async function applyAccountSession(session) {
    const client = await accountClient();
    const signed = await client.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
    if (signed.error) throw signed.error;
    try { await refreshAccount(); }
    catch (error) {
        if (accountProfile?.user_id !== signed.data?.session?.user?.id || !accountProfile) throw error;
    }
}
function navigateToAccountPage(destination) {
    const page = accountEl('account-page');
    accountPageDestination = destination;
    if (!page.classList.contains('active') && typeof closeAccountQuestion === 'function') closeAccountQuestion();
    page.classList.remove('account-resolving');
    navigateTo('account-page',true);
}
async function openAccountPage() {
    const destination = {page:'account'};
    navigateToAccountPage(destination);
    accountEl('account-page').classList.add('account-resolving');
    accountEl('account-status').textContent='正在检查登录状态…';
    if (accountProfile) {
        accountEl('account-status').textContent = '';
        accountEl('account-page').classList.remove('account-resolving');
        showAccountIdentity();
        void refreshAccount().catch(error => console.warn('账号自动恢复暂不可用', error));
        return;
    }
    try {
        await refreshAccount();
        if (accountPageDestination !== destination) return;
        accountEl('account-status').textContent = '';
    } catch (error) {
        if (accountPageDestination !== destination) return;
        accountEl('account-page').classList.remove('account-resolving');
        accountEl('account-status').textContent = accountError(error);
    }
}
function wcaBase64Url(bytes) {
    return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

async function beginWcaSignIn(name, wcaId, destination) {
    name = name.trim();
    wcaId = wcaId.trim().toUpperCase();
    if (!name || !/^\d{4}[A-Z]{4}\d{2}$/.test(wcaId)) throw new Error('请输入姓名和有效的 WCA ID。');
    if (!globalThis.crypto?.subtle) throw new Error('请在 HTTPS 网站上使用 WCA 授权。');
    const verifier = wcaBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    const challenge = wcaBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    const result = await accountRequest('wca_start', {name,wcaId,challenge});
    const authorize = new URL(result.authorizeUrl);
    const state = authorize.searchParams.get('state');
    if (authorize.origin !== 'https://www.worldcubeassociation.org' || authorize.pathname !== '/oauth/authorize' || !state) {
        throw new Error('WCA 授权地址暂不可用。');
    }
    sessionStorage.setItem(wcaLoginStorage, JSON.stringify({name,wcaId,verifier,state,destination}));
    location.assign(authorize.href);
}

async function submitAccountForm(event) {
    event.preventDefault();
    const form = event.currentTarget, status = accountEl('account-status'), button = form.querySelector('button[type="submit"]');
    if (button.disabled) return;
    const { name, wcaId } = form.elements;
    button.disabled = true;
    status.textContent = '正在核对账号…';
    try {
        await startAccountQuestion(name.value, wcaId.value, accountPageDestination);
    } catch (error) {
        status.textContent = accountError(error);
    } finally {
        button.disabled = false;
    }
}
function clearAccountDevice() {
    saveAccountDeviceProfile(null);
    const store=readMonthlyOffline();store.owner=null;try{saveMonthlyOffline(store);}catch{}
    accountProfile=null;accountMonthly.clear();accountActiveEntry=null;forumUser=null;forumAdmin=false;
    uiSettings.username='';uiSettings.wcaId='';saveTimerData();showAccountIdentity();
}
async function accountSignOut(){
    if(accountSaveBusy || monthlyTimerState==='RUNNING'){alert('请先完成当前计时及成绩保存。');return;}
    try {
        const client=await accountClient();
        const result=await client.auth.signOut({scope:'local'});
        if(result.error)throw result.error;
        ++accountIdentityRevision;
        clearAccountDevice();
        accountEl('account-status').textContent='已退出登录。';
    } catch(error) { accountEl('account-status').textContent=accountError(error); }
}
async function updateAccountNickname(value){
    if(!accountProfile)return;clearTimeout(accountNicknameTimer);
    const owner=accountProfile.user_id,nickname=value.trim() || `用户${accountProfile.user_id.replace(/-/g,'').slice(0,6)}`;
    accountNicknameTimer=setTimeout(async()=>{try{if(accountProfile?.user_id!==owner)return;const client=await accountClient();const {error}=await client.from('account_profiles').update({nickname}).eq('user_id',owner);if(error)throw error;accountProfile.nickname=nickname;}catch(error){console.warn('昵称同步失败',error);}},600);
}

// Local settings are a view of authenticated records, not a source of eligibility.
const monthlyOfflineStorage = 'nbMonthlyOffline';
let monthlyOfflineSync = null;
function readMonthlyOffline() {
    try { return JSON.parse(localStorage.getItem(monthlyOfflineStorage)) || { owner: null, entries: {} }; }
    catch { return { owner: null, entries: {} }; }
}
function saveMonthlyOffline(store) {
    localStorage.setItem(monthlyOfflineStorage, JSON.stringify(store));
}
function saveMonthlyOfflineEntry(row) {
    const store = readMonthlyOffline();
    store.entries[row.id] = row;
    saveMonthlyOffline(store);
}
function monthlyTimerRoundAttempts(row) {
    if (typeof row.id !== 'string' || row.id.startsWith('test-') || !row.attempt_count) return null;
    const attempts = [...(row.attempts || []), ...(row.pending || [])];
    if (attempts.length !== row.attempt_count || attempts.some(attempt =>
        !Number.isFinite(attempt?.rawMs) || !['', '+2', 'DNF'].includes(attempt.penalty))) return null;
    return attempts;
}
function syncCachedMonthlyTimerHistory() {
    const {owner, entries} = readMonthlyOffline();
    if (!owner || !timerDataLoaded) return;
    let changed = false;
    for (const row of Object.values(entries)) {
        if (row.user_id !== owner || timerMonthlyRoundIds.has(row.id)) continue;
        const attempts = monthlyTimerRoundAttempts(row);
        if (!attempts) continue;
        const history = timerHistoryData[row.event_id] ??= [];
        if (!history.some(record => record.monthlyRoundId === row.id)) {
            const roundDate = timerDailyTimestamp(row.updated_at || row.created_at);
            attempts.forEach((attempt, index) => {
                const timestamp = row.timerAttemptTimestamps?.[index] || (roundDate ? getNowFormatted(roundDate) : '');
                const date = timerDailyTimestamp(timestamp);
                const position = date ? history.findIndex(record => {
                    const existingDate = timerDailyTimestamp(record.timestamp);
                    return !existingDate || existingDate <= date;
                }) : 0;
                history.splice(position === -1 ? history.length : position, 0, {
                    rawMs: attempt.rawMs, penalty: attempt.penalty, timestamp,
                    scramble: row.scrambles?.[index] || '', monthlyRoundId: row.id
                });
            });
        }
        timerMonthlyRoundIds.add(row.id);
        changed = true;
    }
    if (changed) saveTimerData();
}
function currentMonthlyAccountEntry(eventId) {
    return accountMonthly.get(eventId + ':' + getCurrentWeekKey());
}
function cachedMonthlyEntry(eventId) {
    const store = readMonthlyOffline();
    return Object.values(store.entries).find(row => store.owner && row.user_id === store.owner &&
        row.event_id === eventId && row.week_key === getCurrentWeekKey());
}
getMonthlyAttempts=function(eventId){const row=currentMonthlyAccountEntry(eventId) || cachedMonthlyEntry(eventId);return row?.status==='completed'?row.attempts:null;};
getMonthlyBestAttempts=function(eventId, monthKey=getCurrentMonthKey()){
    let best = null;
    const weekKeys = new Set(getMonthlyRankingWeeks(monthKey).map(week => week.key));
    for (const row of accountMonthly.values()) {
        if (row.event_id !== eventId || !weekKeys.has(monthlyEntryWeek(row)) || row.status !== 'completed') continue;
        if (!best || processMonthlyResults(row.attempts,eventId).sortAvgMs < processMonthlyResults(best,eventId).sortAvgMs) best = row.attempts;
    }
    return best;
};
let monthlyRankingEntry;
function setMonthlyRankingEntry(eventId, name, monthKey) {
    monthlyRankingEntry = {eventId, name, monthKey};
    toggleMonthlyRankingWeeks(null, false);
    renderMonthlyRankingEntry();
}

function toggleMonthlyRankingWeeks(event, expanded) {
    if (event?.target.closest('#monthly-ranking-entry-action')) return;
    const toggle = accountEl('monthly-ranking-entry-title');
    const open = expanded ?? toggle.getAttribute('aria-expanded') !== 'true';
    if (toggle.getAttribute('aria-expanded') !== String(open)) {
        const arrow = toggle.querySelector('svg');
        const turns = Number(arrow.dataset.halfTurns || 0) + 1;
        arrow.dataset.halfTurns = String(turns);
        arrow.style.transform = 'rotate(' + (-180 * turns) + 'deg)';
    }
    toggle.setAttribute('aria-expanded', String(open));
    accountEl('monthly-ranking-weeks').inert = !open;
}

function renderMonthlyRankingWeeks(eventId, monthKey) {
    const store = readMonthlyOffline();
    const entries = [...accountMonthly.values(), ...Object.values(store.entries).filter(row => store.owner && row.user_id === store.owner)];
    const currentWeek = getCurrentWeekKey();
    const weeks = getMonthlyRankingWeeks(monthKey);
    const week = weeks.find(item => item.key === currentWeek);
    accountEl('monthly-ranking-entry-dates').textContent = week ? '(' + week.range + ')' : '';
    accountEl('monthly-ranking-week-list').replaceChildren(...weeks.map(({key, range}, index) => {
        const candidates = entries.filter(row => row.event_id === eventId && monthlyEntryWeek(row) === key);
        const completed = candidates.find(row => row.status === 'completed');
        const queued = candidates.find(row => row.pending?.length && row.attempts.length + row.pending.length >= row.attempt_count);
        const row = document.createElement('div');
        row.className = 'monthly-event-row monthly-ranking-week';
        const label = document.createElement('div');
        label.className = 'monthly-ranking-week-label';
        label.textContent = '第 ' + (index + 1) + ' 周';
        const dates = document.createElement('span');
        dates.className = 'monthly-date-range';
        dates.textContent = range;
        label.append(dates);
        const value = document.createElement('div');
        value.className = 'monthly-event-result';
        if (completed || queued) {
            const attempts = completed?.attempts || [...queued.attempts, ...queued.pending];
            const result = processMonthlyResults(attempts, eventId);
            const average = document.createElement('div');
            average.className = 'monthly-event-average';
            average.textContent = result.avgDisp;
            const details = document.createElement('div');
            details.className = 'monthly-event-details';
            details.textContent = result.detailsStr;
            value.append(average, details);
        } else {
            const status = key < currentWeek ? 'absent' : key === currentWeek ? 'active' : 'upcoming';
            const badge = document.createElement('span');
            badge.className = 'comp-status-tag status-' + status;
            badge.textContent = {absent:'未参赛', active:'进行中', upcoming:'未开始'}[status];
            value.append(badge);
        }
        row.append(label, value);
        return row;
    }));
}

function renderMonthlyRankingEntry() {
    if (!monthlyRankingEntry) return;
    const {eventId, name, monthKey} = monthlyRankingEntry;
    const card = accountEl('monthly-ranking-entry');
    card.hidden = monthKey !== getCurrentMonthKey();
    if (card.hidden) return;

    const action = accountEl('monthly-ranking-entry-action');
    const cached = cachedMonthlyEntry(eventId);
    const confirmed = currentMonthlyAccountEntry(eventId);
    const row = cached?.pending?.length ? cached : confirmed || cached;
    const completedCount = (row?.attempts?.length || 0) + (row?.pending?.length || 0);
    const previousUnderMonthlyRule = !row && [...accountMonthly.values()].some(entry =>
        entry.event_id === eventId && entry.month_key === monthKey && !entry.week_key);
    action.classList.remove('monthly-entry-completed');
    action.textContent = '参加';
    action.title = '';
    action.onclick = () => openMonthlyEntry(eventId, name);

    if (row?.pending?.length && completedCount >= row.attempt_count) {
        action.textContent = '补传成绩';
        action.disabled = navigator.onLine === false;
        action.onclick = async () => {
            action.disabled = true;
            await flushMonthlyOffline();
            renderMonthlyRankingEntry();
        };
    } else {
        action.disabled = false;
        if (row?.status === 'completed') {
            action.textContent = '已完成';
            action.disabled = true;
            action.classList.add('monthly-entry-completed');
        } else if (row?.status === 'started') {
            action.textContent = '继续参赛';
        } else if (previousUnderMonthlyRule) {
            action.disabled = true;
            action.title = '每周再参赛暂未开放';
        } else if (navigator.onLine === false) {
            action.title = '联网后可开启本周轮次';
            action.disabled = true;
        }
    }
    renderMonthlyRankingWeeks(eventId, monthKey);
}
window.addEventListener('online', renderMonthlyRankingEntry);
window.addEventListener('offline', renderMonthlyRankingEntry);

function monthlyEntryWeek(row) {
    if (row.week_key) return row.week_key;
    const date = new Date(new Date(row.created_at).getTime() + 8 * 3600000);
    date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
    return date.toISOString().slice(0, 10);
}
function storeMonthlyAccountEntry(row) {
    accountMonthly.set(row.event_id + ':' + monthlyEntryWeek(row), row);
}
async function flushMonthlyOffline() {
    if (monthlyOfflineSync || navigator.onLine === false) return monthlyOfflineSync;
    const store = readMonthlyOffline(), owner = store.owner;
    if (!owner || !Object.values(store.entries).some(row => row.user_id === owner && row.pending?.length)) return;
    monthlyOfflineSync = (async () => {
        const client = await monthlyCloudRequest(accountClient());
        const {data, error} = await monthlyCloudRequest(accountSession(client));
        if (error || data.session?.user?.id !== owner) return;
        let changed = false;
        for (const id of Object.keys(store.entries)) {
            for (;;) {
                const latest = readMonthlyOffline();
                const row = latest.entries[id];
                if (latest.owner !== owner || row?.user_id !== owner || !row.pending?.length) break;
                const [attempt] = row.pending;
                const result = await monthlyCloudRequest(client.rpc('account_monthly_append',
                    {p_entry: id, p_index: row.attempts.length, p_attempt: attempt}));
                if (result.error?.code === 'P0001') {
                    console.warn('月赛上传发生跨设备冲突，原记录仍保存在本机', result.error);
                    break;
                }
                if (result.error) throw result.error;
                const updated = readMonthlyOffline();
                const current = updated.entries[id];
                if (!current || current.attempts.length !== row.attempts.length) continue;
                updated.entries[id] = {...current, ...result.data, week_key: monthlyEntryWeek(result.data), pending: current.pending.slice(1)};
                saveMonthlyOffline(updated);
                if (readMonthlyOffline().owner === owner) storeMonthlyAccountEntry(result.data);
                changed = true;
            }
        }
        if (changed) {
            monthlyLobbyRequest = null;
            renderMonthlyRankingEntry();
            if (accountEl('monthly-page').classList.contains('active')) void renderMonthlyList();
        }
    })().catch(error => console.warn('月赛待上传成绩已留在本机', error)).finally(() => { monthlyOfflineSync = null; });
    return monthlyOfflineSync;
}
window.addEventListener('online', () => void flushMonthlyOffline());
window.addEventListener('online', () => {
    if (accountProfile) void refreshAccount().catch(error => console.warn('账号自动恢复暂不可用',error));
});
window.addEventListener('storage', event => {
    if (event.key !== accountDeviceStorage || event.newValue !== null || !accountProfile) return;
    ++accountIdentityRevision;
    clearAccountDevice();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) void flushMonthlyOffline(); });
markMonthlyParticipated=function(){/* Completion is committed by the database RPC. */};
syncMonthlyResultToCloud=function(){/* RPC commits the leaderboard with the last attempt. */};
uploadWeeklyResult=async function(){throw new Error('月赛成绩只能通过已登录账号逐次提交。');};
const accountOriginalMonthlyList=renderMonthlyList;
renderMonthlyList=async function(){
    const rendering=accountOriginalMonthlyList();
    for (const row of accountEl('monthly-event-list').querySelectorAll('[data-monthly-event]')) {
        const event = row.dataset.monthlyEvent;
        const cached = cachedMonthlyEntry(event);
        const button = row.querySelector('button');
        if (!button) continue;
        if (cached?.pending?.length && cached.attempts.length + cached.pending.length >= cached.attempt_count) {
            button.textContent = '待上传';
            button.onclick = click => { click.stopPropagation(); void flushMonthlyOffline(); };
        } else if (currentMonthlyAccountEntry(event)?.status === 'started' || cached?.status === 'started') {
            button.textContent = '继续';
        }
    }
    await rendering;
};

function setMonthlyEntryLoading(loading, message = '') {
    const card = accountEl('monthly-entry-modal').querySelector('.monthly-entry-card');
    const status = card.querySelector('.monthly-entry-loading');
    const dismiss = status.querySelector('.monthly-entry-dismiss');
    card.classList.toggle('monthly-entry-busy', loading || Boolean(message));
    card.setAttribute('aria-busy', String(loading));
    status.hidden = !loading && !message;
    status.querySelector('.spinner').hidden = !loading;
    status.querySelector('.monthly-entry-status').textContent = message || '载入中...';
    dismiss.hidden = !message;
    if (message) dismiss.focus();
}
function showMonthlyOfflineNotice(eventId) {
    const cached = cachedMonthlyEntry(eventId);
    const canContinue = cached?.status === 'started' && cached.attempts.length + (cached.pending?.length || 0) < cached.attempt_count;
    setMonthlyEntryLoading(false);
    const modal = accountEl('monthly-entry-modal');
    const notice = accountEl('monthly-entry-offline');
    modal.classList.add('monthly-entry-offline-mode');
    modal.setAttribute('aria-label','离线月赛');
    accountEl('monthly-entry-offline-text').textContent = canContinue
        ? '可以继续本机已缓存的月赛。成绩先保存在本机，连接恢复后会自动上传。'
        : cached?.pending?.length
            ? '本周成绩已保存在本机，连接恢复后会自动上传。'
            : cached?.status === 'completed'
                ? '本周该项目已完成。'
                : '连接不稳定，请关闭 WIFI 或在移动流量状态下切换电话卡后再尝试。';
    notice.hidden = false;
    notice.querySelector('.monthly-entry-offline-continue').hidden = !canContinue;
    notice.querySelector('button').focus();
}
function isMonthlyConnectionFailure(error) {
    return navigator.onLine === false || ['AbortError','TimeoutError','AuthRetryableFetchError','NetworkError'].includes(error?.name)
        || /^PGRST00[0-3]$/.test(error?.code || '') || [502,503,504,544].includes(error?.status)
        || /Failed to fetch|NetworkError|Load failed|请求超时|脚本加载|脚本未初始化|暂时无法恢复云端账号会话/i.test(error?.message || '');
}
const closeMonthlyEntryDialog = closeMonthlyEntry;
closeMonthlyEntry = function() {
    closeMonthlyEntryDialog();
    const modal = accountEl('monthly-entry-modal');
    modal.classList.remove('monthly-entry-offline-mode');
    modal.setAttribute('aria-label','参赛确认');
    accountEl('monthly-entry-offline').hidden = true;
};
initMonthly=function(){
    navigateTo('monthly-page');
    void renderMonthlyList();
    if (navigator.onLine === false) return;
    const previous = JSON.stringify([...accountMonthly]);
    void refreshAccount().then(()=>{
        if (previous !== JSON.stringify([...accountMonthly]) && accountEl('monthly-page').classList.contains('active')) void renderMonthlyList();
        void flushMonthlyOffline();
    }).catch(error=>console.warn('月赛账号状态暂不可用',error));
    void flushMonthlyOffline();
};
function openMonthlyAccountModal(after=initMonthly,allowGuest=false,destination={page:'monthly'}){
    if(forumModalBusy)return;
    const form=forumNode('form','account-auth-form');
    const name=forumFormField(form,'姓名','input',120);name.autocomplete='name';
    const wca=forumFormField(form,'WCA ID','input',10);
    wca.minLength=10;wca.placeholder='2009ZEMD01';wca.spellcheck=false;wca.autocapitalize='characters';
    const status=forumNode('p','forum-form-status');form.append(status);
    status.setAttribute('role','status');
    const actions=forumNode('div','forum-modal-actions'),submit=forumNode('button','btn btn-primary','登录');submit.type='submit';actions.append(submit);form.append(actions);
    form.onsubmit=async event=>{
        event.preventDefault();
        if(forumModalBusy)return;
        forumModalBusy=true;actions.querySelectorAll('button').forEach(button=>button.disabled=true);
        status.textContent='正在核对账号…';
        const target=allowGuest?{page:'forum',topicId:activeForumTopic?.id,draft:accountEl('forum-comment-body')?.value}:destination;
        try{
            await startAccountQuestion(name.value,wca.value,target);
            if (accountQuestionFlow) {
                forumModalBusy=false;
                closeForumModal();
                accountEl('account-page').querySelector('.account-auth-form:not([hidden]) input:not([readonly])')?.focus();
            }
        }
        catch(error){status.textContent=accountError(error);}finally{forumModalBusy=false;actions.querySelectorAll('button').forEach(button=>button.disabled=false);}
    };
    if(allowGuest){const guest=forumNode('button','btn btn-outline account-guest-login','游客登录');guest.type='button';guest.onclick=()=>{if(!forumModalBusy)confirmForumGuest(after);};actions.prepend(guest);}
    showForumModal(allowGuest?'登录后参与交流':'账号登录',form);
}
openMonthlyEntry=async function(evId,cnName){
    if(monthlyEntryChecking)return;monthlyEntryChecking=true;
    const modal = accountEl('monthly-entry-modal');
    currentMonthlyEventTarget = evId;
    currentMonthlyEventName = cnName;
    try {
        if (accountProfile || cachedMonthlyEntry(evId)) {
            modal.style.display = 'flex';
            if (navigator.onLine === false) {
                showMonthlyOfflineNotice(evId);
                return;
            }
            setMonthlyEntryLoading(true);
        }
        await monthlyCloudRequest(refreshAccount());
        if (!accountProfile && !cachedMonthlyEntry(evId)) {
            closeMonthlyEntry();
            navigateToAccountPage({page:'monthly',eventId:evId,eventName:cnName});
            return;
        }
        modal.style.display = 'flex';
        if (getMonthlyAttempts(evId)) {
            setMonthlyEntryLoading(false, '本周该项目已参加，下周可再次参赛。');
            return;
        }
        setMonthlyEntryLoading(false);
    } catch (error) {
        modal.style.display = 'flex';
        if ((accountProfile || cachedMonthlyEntry(evId)) && isMonthlyConnectionFailure(error)) showMonthlyOfflineNotice(evId);
        else setMonthlyEntryLoading(false, accountError(error));
    } finally {
        monthlyEntryChecking = false;
    }
};
confirmMonthlyEntry=async function(){
    if(accountSaveBusy || monthlyEntryChecking)return;accountSaveBusy=true;setMonthlyEntryLoading(true);
    try{
        const cached = cachedMonthlyEntry(currentMonthlyEventTarget);
        let data = cached;
        if (!data) {
            const client = await monthlyCloudRequest(accountClient());
            const existing = currentMonthlyAccountEntry(currentMonthlyEventTarget);
            const scrambles = existing?.status === 'started'
                ? existing.scrambles
                : (await ensureMonthlyScrambles(currentMonthlyEventTarget))[currentMonthlyEventTarget];
            const result=await monthlyCloudRequest(client.rpc('account_monthly_start',{p_event:currentMonthlyEventTarget,p_scrambles:scrambles}));
            if(result.error)throw result.error;
            data = {...result.data, week_key: monthlyEntryWeek(result.data), pending: []};
            storeMonthlyAccountEntry(data);
            if (data.status === 'started') saveMonthlyOfflineEntry(data);
        }
        if (data.attempts.length + (data.pending?.length || 0) >= data.attempt_count) {
            void flushMonthlyOffline();
            setMonthlyEntryLoading(false, data.pending?.length ? '本周成绩已保存在本机，等待上传。' : '本周该项目已完成。');
            return;
        }
        enterMonthlyRound(data);
        closeMonthlyEntry();
        setMonthlyEntryLoading(false);
    } catch (error) {
        if (accountProfile && isMonthlyConnectionFailure(error)) showMonthlyOfflineNotice(currentMonthlyEventTarget);
        else setMonthlyEntryLoading(false, accountError(error));
    } finally {
        accountSaveBusy = false;
    }
};
function continueOfflineMonthlyEntry() {
    const cached = cachedMonthlyEntry(currentMonthlyEventTarget);
    if (!cached || cached.status !== 'started' || cached.attempts.length + (cached.pending?.length || 0) >= cached.attempt_count) {
        showMonthlyOfflineNotice(currentMonthlyEventTarget);
        return;
    }
    enterMonthlyRound(cached);
    closeMonthlyEntry();
}
function enterMonthlyRound(data) {
    accountActiveEntry=data;
    monthlyAttempts=[...data.attempts,...(data.pending || [])];
    monthlyHasFinished=false;
    monthlyTimerState='IDLE';
    accountEl('monthly-timer-display').textContent='0.00';
    accountEl('monthly-timer-display').className='timer-display';
    accountEl('monthly-timer-title').textContent='巅峰月赛 - ' + currentMonthlyEventName;
    accountEl('monthly-event-watermark').className='cubing-icon event-' + currentMonthlyEventTarget;
    renderMonthlyAttemptsList();
    renderMonthlyScramble(monthlyAttempts.length);
    navigateTo('monthly-timer-page',true);
}
const accountOriginalRenderScramble=renderMonthlyScramble;
renderMonthlyScramble = function(index) {
    const savedScrambles = accountActiveEntry?.event_id === currentMonthlyEventTarget ? accountActiveEntry.scrambles : null;
    return accountOriginalRenderScramble(index, savedScrambles);
};
async function accountAppendAttempt(rawMs,penalty,modalId){
    if(accountSaveBusy || !accountActiveEntry)return;accountSaveBusy=true;
    try{
        const row = readMonthlyOffline().entries[accountActiveEntry.id];
        const testing = accountActiveEntry.id.startsWith('test-');
        if (!row || (!testing && row.user_id !== readMonthlyOffline().owner)) throw new Error('请重新登录原参赛账号。');
        const attempt = {rawMs:Number.isFinite(rawMs)?Math.round(rawMs):0,penalty};
        if (testing) {
            row.attempts.push(attempt);
            if (row.attempts.length === row.attempt_count) row.status = 'completed';
        } else {
            row.timerAttemptTimestamps ??= [];
            row.timerAttemptTimestamps[row.attempts.length + (row.pending?.length || 0)] = getNowFormatted();
            row.pending = [...(row.pending || []), attempt];
        }
        saveMonthlyOfflineEntry(row);
        monthlyAttempts.push(attempt);
        accountEl(modalId).style.display='none';
        renderMonthlyAttemptsList();
        if (monthlyAttempts.length === row.attempt_count) {
            monthlyHasFinished = true;
            loadTimerData();
            syncCachedMonthlyTimerHistory();
            renderMonthlyRankingEntry();
            void renderMonthlyList();
            showMonthlyFinishAlert();
        } else renderMonthlyScramble(monthlyAttempts.length);
        void flushMonthlyOffline();
    }catch(error){alert(`${accountError(error)}\n本次成绩尚未确认，请保留此页面重试。`);}finally{accountSaveBusy=false;}
}
confirmMonthlyPenalty=function(){return accountAppendAttempt(currentMonthlyRawMs,currentMonthlyPen,'monthly-penalty-modal');};
confirmMonthlyManual=function(){
    const value=accountEl('monthly-manual-input').value;let ms=value?parseManualTime(value):0;
    if(ms===null){showInvalidInputToast();return;}if(!value && currentManualPenalty!=='DNF')return;
    return accountAppendAttempt(ms,currentManualPenalty,'monthly-manual-modal');
};
confirmMonthlyExit=async function(){
    if (accountSaveBusy || !accountActiveEntry) return;
    accountSaveBusy = true;
    const buttons = accountEl('monthly-exit-modal').querySelectorAll('button');
    buttons.forEach(button => button.disabled = true);
    try {
        const store = readMonthlyOffline();
        const row = store.entries[accountActiveEntry.id];
        if (!row || (!row.id.startsWith('test-') && row.user_id !== store.owner)) throw new Error('请重新登录原参赛账号。');
        if (row.id.startsWith('test-')) {
            row.status='completed';saveMonthlyOfflineEntry(row);finishMonthlyExit();return;
        }
        const remaining = row.attempt_count - monthlyAttempts.length;
        row.pending = [...(row.pending || []), ...Array.from({length:remaining}, () => ({rawMs:0,penalty:'DNS'}))];
        saveMonthlyOfflineEntry(row);
        monthlyAttempts = [...row.attempts,...row.pending];
        renderMonthlyRankingEntry();
        finishMonthlyExit();
        void flushMonthlyOffline();
    } catch (error) {
        alert(accountError(error));
    } finally {
        accountSaveBusy = false;
        buttons.forEach(button => button.disabled = false);
    }
};
// Retired email links must never restore credentials or open a password form.
function discardRetiredAccountLink(){
    const url=new URL(location.href),fragment=new URLSearchParams(url.hash.slice(1));
    const retired=url.searchParams.get('account')==='recovery' || url.searchParams.has('token_hash') || url.searchParams.has('code') || fragment.has('access_token') || fragment.get('type')==='recovery';
    if(!retired)return false;
    url.hash='';
    for(const key of ['account','code','token_hash','access_token','refresh_token','type','error','error_code','error_description'])url.searchParams.delete(key);
    history.replaceState(null,'',url.pathname+url.search);
    return true;
}
async function initializeAccountFromLocation(){
    const url = new URL(location.href);
    if (url.searchParams.get('account') === 'wca') {
        await completeWcaSignIn(url);
        return;
    }
    if(discardRetiredAccountLink()){
        await openAccountPage();
        accountEl('account-status').textContent='该链接已停用，请使用 WCA 授权登录。';
        return;
    }
    if (!accountProfile) {
        // Older versions saved the verified owner and display fields in separate stores.
        try {
            const { user } = JSON.parse(localStorage.getItem('nbcubing-forum-auth')) || {};
            if (user && !user.is_anonymous && user.id === readMonthlyOffline().owner && uiSettings.wcaId && uiSettings.username) {
                accountProfile = { user_id:user.id, wca_id:uiSettings.wcaId, nickname:uiSettings.username };
                saveAccountDeviceProfile(accountProfile);
            }
        } catch { /* A fresh online session can restore the complete profile. */ }
    }
    if (accountProfile) showAccountIdentity();
    try{await refreshAccount();}catch(error){console.warn('账号自动恢复暂不可用',error);}
}

async function continueAccountSignIn(target) {
    if (target?.page === 'monthly') {
        if (!accountProfile || target !== accountPageDestination || !accountEl('account-page').classList.contains('active')) return;
        accountPageDestination = {page:'account'};
        await initMonthly();
        if (target.eventId) await openMonthlyEntry(target.eventId,target.eventName);
    } else if (target?.page === 'forum') {
        if (target.topicId && !forumTopics.some(topic=>topic.id===target.topicId)) await loadForumTopics();
        openForum();
        if (target.topicId) {
            openForumTopic(target.topicId);
            accountEl('forum-comment-body').value = target.draft || '';
        }
    }
}

async function completeWcaSignIn(url) {
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    for (const key of ['account','code','state','error','error_description']) url.searchParams.delete(key);
    history.replaceState(null,'',url.pathname+url.search);
    const accountPage = accountEl('account-page'), status = accountEl('account-status');
    accountPage.classList.add('account-resolving');
    navigateTo('account-page');
    try {
        const pending = JSON.parse(sessionStorage.getItem(wcaLoginStorage) || 'null');
        sessionStorage.removeItem(wcaLoginStorage);
        if (!code || !state || state !== pending?.state) throw new Error('WCA 授权未完成，请重新登录。');
        accountPageDestination = pending.destination || {page:'account'};
        const enrollment = pending.destination?.setupSecurityQuestion;
        const result = await accountRequest('wca_finish',{code,state,wcaId:pending.wcaId,verifier:pending.verifier},{deferSession:enrollment});
        if (enrollment) {
            if (!result.session) throw new Error('WCA 授权未返回登录凭证。');
            await startAccountQuestion(pending.name,pending.wcaId,pending.destination,result.session);
        } else {
            await continueAccountSignIn(pending.destination);
        }
    } catch (error) {
        accountPage.classList.remove('account-resolving');
        status.textContent = accountError(error);
    }
}
// No requests for logged-out homepage visitors; restore only saved sessions.
const accountLocation=new URL(location.href);
if(accountProfile || localStorage.getItem('nbcubing-forum-auth') || ['recovery','wca'].includes(accountLocation.searchParams.get('account')) || accountLocation.searchParams.has('token_hash') || accountLocation.searchParams.has('code') || location.hash.includes('access_token=') || location.hash.includes('type=recovery')){
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initializeAccountFromLocation,{once:true});
    else void initializeAccountFromLocation();
}


/* Account dashboard and public player profiles. */
/* Independent account dashboard: shares data helpers, never renders the public person page. */
const accountAthletes=new Map();
let accountDashboardSequence=0,accountDashboardId='',accountDashboardPlayer=null,accountDashboardHistory=null,accountDashboardEvent='333',accountDashboardType='average';
let accountProgressChart=null,publicProfileView=false,lastPublicProfile=null;
const adNode=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls||'';if(text!==undefined)n.textContent=text;return n;};
function adButton(text,action,cls=''){const b=adNode('button',cls,text);b.type='button';b.onclick=action;return b;}
function adRoot(){const id=publicProfileView?'public-profile-dashboard':'account-dashboard';let root=document.getElementById(id);if(!root){root=adNode('div','account-dashboard');root.id=id;document.getElementById(publicProfileView?'person-page':'account-page').append(root);}return root;}
async function loadAccountDashboard(force=false){
 const wasPublic=publicProfileView;if(wasPublic)lastPublicProfile={player:accountDashboardPlayer,event:accountDashboardEvent,type:accountDashboardType};publicProfileView=false;if(wasPublic)document.getElementById('public-profile-dashboard')?.replaceChildren();
 const root=adRoot(),id=accountProfile?.wca_id || '';
 if(id===accountDashboardId&&!force&&!wasPublic){document.getElementById('account-page').classList.remove('account-resolving');return;}
 accountDashboardId=id;const sequence=++accountDashboardSequence;if(accountProgressChart){accountProgressChart.destroy();accountProgressChart=null;}root.replaceChildren();
 document.getElementById('account-page').classList.remove('account-has-athlete');
 document.getElementById('account-page').classList.remove('account-resolving');
 if(!/^\d{4}[A-Z]{4}\d{2}$/.test(id))return;
 root.append(adNode('p','ad-loading','正在读取你的选手档案…'));
 const current=()=>sequence===accountDashboardSequence&&accountProfile?.wca_id===id;
 try{
  let player=accountAthletes.get(id)||(typeof allCubersData!=='undefined'?allCubersData.find(p=>p.person?.wca_id===id):null);
  if(!player){try{const cached=JSON.parse(localStorage.getItem('accountAthlete:'+id)||'null');if(cached&&Date.now()-cached.at<86400000&&cached.player?.person?.wca_id===id)player=cached.player;}catch{}}
  if(!player){const response=await fetch(`https://www.worldcubeassociation.org/api/v0/persons/${encodeURIComponent(id)}`,{signal:AbortSignal.timeout(20000)});
   if(response.status===404){if(current())document.getElementById('account-page').classList.remove('account-resolving');if(current())root.replaceChildren(adNode('p','ad-loading','这个账号符合 WCA ID 格式，但尚未查到选手档案。'));return;}
   if(!response.ok)throw new Error('档案连接失败');player=await response.json();if(!player.person?.wca_id)throw new Error('档案格式异常');accountAthletes.set(id,player);try{localStorage.setItem('accountAthlete:'+id,JSON.stringify({at:Date.now(),player}));}catch{}
  }
  if(!current())return;
  document.getElementById('account-page').classList.remove('account-resolving');accountDashboardPlayer=player;accountDashboardHistory=allHistoryData[id]||remotePersonHistory.get(id)||null;
  document.getElementById('account-page').classList.add('account-has-athlete');renderAccountDashboard();
  try{
   let loaded=accountDashboardHistory;
   if(!loaded){const historyPromise=rosterIds.includes(id)?ensureHistoryData().then(()=>allHistoryData[id]||null):fetchRemotePersonHistory(id);const results=await Promise.allSettled([historyPromise,ensureChineseCompetitions()]);if(results[0].status==='rejected')throw results[0].reason;loaded=results[0].value;remotePersonHistory.set(id,loaded);}
   if(current()){accountDashboardHistory=loaded || {};renderAccountDashboard();}
  }catch(error){if(current()){const notice=root.querySelector('.ad-history-status');if(notice){notice.replaceChildren(adNode('span','','历史成绩暂时未能加载。'),adButton('重新加载',()=>loadAccountDashboard(true),'ad-link'));}}}
 }catch(error){if(current()){document.getElementById('account-page').classList.remove('account-resolving');root.replaceChildren(adNode('p','ad-loading','选手档案暂时无法连接，请稍后重试。'),adButton('重试',()=>loadAccountDashboard(true),'btn btn-outline'));accountDashboardId='';}}
}
function adIcon(event){return adNode('span',`cubing-icon event-${event}`);}
function renderAccountDashboard(){
 const root=adRoot(),p=accountDashboardPlayer,records=p.personal_records||{},history=accountDashboardHistory;
 const events=eventDict.filter(e=>records[e.id]);
 if(accountProgressChart){accountProgressChart.destroy();accountProgressChart=null;}root.replaceChildren();
 root.dataset.layout=typeof uiSettings!=='undefined'?(uiSettings.personLayout||'dense'):'card';
 const hero=adNode('section','ad-hero');
 const identity=adNode('div','ad-identity');identity.append(adNode('h1','',formatName(p.person.name)),adNode('p','ad-id',p.person.wca_id));
 const historyRounds=Object.values(history||{}).flat(),dates=historyRounds.map(r=>String(r.date)).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
 if(dates.length&&dates.length===historyRounds.length){const date=d=>d.split('-').map(Number).join('.'),career=adNode('p','ad-career');career.append(adNode('span','ad-career-label','参赛经历：'),adNode('time','',date(dates[0])),adNode('span','ad-career-separator',' ~ '),adNode('time','',date(dates.at(-1))));identity.append(career);}
 const links=adNode('div','ad-links');for(const [name,url] of [['WCA',`https://www.worldcubeassociation.org/persons/${p.person.wca_id}`],['粗饼',`https://cubing.com/results/person/${p.person.wca_id}`]]){const a=adNode('a','ad-link',`↗ ${name}`);a.href=url;a.target='_blank';a.rel='noopener noreferrer';links.append(a);}identity.append(links);
 if(!publicProfileView&&typeof forumAdmin!=='undefined'&&forumAdmin&&accountProfile?.wca_id==='2024GUOC01')identity.append(adNode('p','ad-welcome','欢迎开发者登录'));
 const identityLine=adNode('div','ad-identity-line');identityLine.append(identity.querySelector('.ad-id'));const welcome=identity.querySelector('.ad-welcome');if(welcome)identityLine.append(welcome);identity.insertBefore(identityLine,identity.querySelector('.ad-career')||identity.querySelector('.ad-links'));
 const summary=adNode('div','ad-summary');for(const [value,label] of [[getCountryName(p.person.country_iso2),'地区'],[p.person.gender==='m'?'男':p.person.gender==='f'?'女':'其他','性别'],[p.competition_count??p.competition_ids?.length??0,'参赛次数'],[events.length,'参赛项目']]){const stat=adNode('div','ad-stat');stat.append(adNode('strong','',String(value)),adNode('span','',label));summary.append(stat);}hero.append(identity,summary);
 const actions=adNode('div','ad-account-actions');actions.append(adButton('返回首页',()=>goHome()));if(!publicProfileView)actions.append(adButton('退出登录',()=>accountSignOut()));hero.append(actions);
 if(root.dataset.layout==='dense'){const toolbar=adNode('div','ad-hero-toolbar');toolbar.append(links,actions);hero.append(toolbar);}
 root.append(hero);
 const section=adNode('section','ad-section');section.append(adNode('div','ad-section-heading','个人最佳 · PERSONAL BEST'));
 const grid=adNode('div','ad-record-grid');
 for(const ev of events){const card=adNode('article','ad-record');const heading=adNode('h3','');heading.append(adIcon(ev.id),adNode('span','',ev.name));card.append(heading);
  for(const type of ['single','average']){const r=records[ev.id][type];if(!r)continue;
   const row=adNode('div','ad-record-result');row.append(adNode('span','ad-type',type==='single'?'单次':'平均'),adNode('strong','ad-score',formatWcaResult(r.best,ev.id,type)));
   const ranks=adNode('div','ad-ranks');for(const [label,value] of [['NR',r.country_rank],[getContinentRankPrefix(p.person.country_iso2),r.continent_rank],['WR',r.world_rank]]){const rank=adNode('span','');rank.append(adNode('small','',label),adNode('b',Number(value)>0&&Number(value)<=100?'ad-top100':'',value?String(value):'—'));ranks.append(rank);}row.append(ranks);card.append(row);
   const match=history?.[ev.id]?.find(round=>Number(round[type])===Number(r.best)&&r.best>0);const name=r.comp_name||match?.comp;const date=r.comp_date||match?.date;
   const source=adNode('div','ad-result-source result-competition');
   source.append(adNode('div','',name?getChineseCompetitionName(name):'比赛与日期待历史数据补全'));
   if(name)source.append(adNode('small','',date||'日期暂无'));
   card.append(source);
  }grid.append(card);
 }section.append(grid);root.append(section);
 if(root.dataset.layout==='classic')renderAccountClassic(section,records,history,p);
 if(root.dataset.layout==='dense')renderAccountDense(section,records,history,p);
 renderAccountHealth(root,records);
 renderAccountLegacyHistory(root,history);
}

const adHealthTemplate="<div class=\"card\" id=\"account-big-cube-index-card\" style=\"display: none; margin-top: 20px;\">\n            <div style=\"text-align: center; margin-bottom: 15px;\">\n                <h3 style=\"margin: 0 0 5px 0; font-size: 17px; color: var(--primary-color);\">高阶健康指数</h3>\n                <div style=\"font-size: 12px; color: var(--text-muted);\">\n                    评估四阶到七阶魔方的复原时间健康度<br>\n                    指数偏高代表比较的两方中低阶偏快或高阶偏慢，指数偏低则相反<br>\n                    参考区间：五阶/四阶 ∈ (1.7, 2.0)，六阶/五阶 ∈ (1.7, 2.0)，七阶≤六阶+五阶 即 七阶/六阶 ≈ 1.5\n                </div>\n            </div>\n            <div class=\"table-responsive\">\n                <table>\n                    <thead>\n                        <tr>\n                            <th style=\"width: 25%\">类型</th>\n                            <th style=\"width: 25%\">五阶 / 四阶</th>\n                            <th style=\"width: 25%\">六阶 / 五阶</th>\n                            <th style=\"width: 25%\">七阶 / 六阶</th>\n                        </tr>\n                    </thead>\n                    <tbody id=\"account-big-cube-tbody\"></tbody>\n                </table>\n            </div>\n        </div>";
const adHistoryTemplate="<div class=\"card\" id=\"account-history-chart-card\" style=\"display: none; margin-top: 20px;\">\n            <div id=\"account-history-event-tabs\"></div>\n            <div style=\"display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px;\">\n                <h3 style=\"margin: 0; font-size: 17px; color: var(--text-main);\">成绩变化曲线</h3>\n                <div class=\"ios-segment-control\">\n                    <div id=\"account-btn-type-single\" class=\"ios-segment-btn\" >单次</div>\n                    <div id=\"account-btn-type-average\" class=\"ios-segment-btn active\" >平均</div>\n                </div>\n            </div>\n            <div style=\"height: 250px; width: 100%; margin-bottom: 30px;\">\n                <canvas id=\"account-progressChart\"></canvas>\n            </div>\n            <h3 style=\"margin: 0 0 15px 0; font-size: 17px; color: var(--text-main);\">历史成绩详情</h3>\n            <div class=\"table-responsive\">\n                <table style=\"font-size: 13px;\">\n                    <thead>\n                        <tr>\n                            <th style=\"width: 25%;\">比赛</th>\n                            <th style=\"width: 10%;\">轮次</th>\n                            <th style=\"width: 8%;\">排名</th>\n                            <th style=\"width: 12%;\">单次</th>\n                            <th style=\"width: 12%;\">平均</th>\n                            <th style=\"width: 35%;\">详情</th>\n                        </tr>\n                    </thead>\n                    <tbody id=\"account-history-detail-tbody\"></tbody>\n                </table>\n            </div>\n        </div>";
function adTemplate(html,cls){const t=document.createElement('template');t.innerHTML=html;const card=t.content.firstElementChild;card.classList.add(cls);card.style.display='block';return card;}
function renderAccountHealth(root,records){
 const section=adTemplate(adHealthTemplate,'ad-legacy-health');root.append(section);
    const bigCubeCard = section;
    const bigCubeTbody = section.querySelector('#account-big-cube-tbody');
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

}
function renderAccountLegacyHistory(root,history){
 if(!history || !Object.keys(history).length)return;
 const card=adTemplate(adHistoryTemplate,'ad-legacy-history');root.append(card);
 const tabs=card.querySelector('#account-history-event-tabs');
 const available=eventDict.filter(ev=>history[ev.id]?.length);
 if(!history[accountDashboardEvent])accountDashboardEvent=available[0]?.id;
 for(const ev of available){const tab=adButton('',()=>{accountDashboardEvent=ev.id;tabs.querySelectorAll('button').forEach(b=>b.classList.toggle('active',b===tab));updateAccountLegacyHistory(card);},'history-event-tab'+(ev.id===accountDashboardEvent?' active':''));tab.setAttribute('aria-label',ev.name);tab.append(adIcon(ev.id));tabs.append(tab);}
 const switcher=card.querySelector('.ios-segment-control');switcher.classList.add('profile-chart-switch');switcher.setAttribute('role','group');switcher.setAttribute('aria-label','成绩变化曲线类型');switcher.style.setProperty('--profile-index',accountDashboardType==='average'?1:0);
 for(const type of ['single','average']){const button=card.querySelector('#account-btn-type-'+type);button.setAttribute('role','button');button.tabIndex=0;button.setAttribute('aria-pressed',String(type===accountDashboardType));button.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();button.click();}};button.onclick=()=>{accountDashboardType=type;switcher.style.setProperty('--profile-index',type==='average'?1:0);card.querySelectorAll('.ios-segment-btn').forEach(b=>{b.classList.toggle('active',b===button);b.setAttribute('aria-pressed',String(b===button));});updateAccountLegacyHistory(card);};button.classList.toggle('active',type===accountDashboardType);}
 updateAccountLegacyHistory(card);
}
async function updateAccountLegacyHistory(container) {
    if (!accountDashboardHistory) return;
    const type = accountDashboardType;
    const eventId = accountDashboardEvent;
    let results = accountDashboardHistory[eventId];
    if (!results) return;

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
    if (!container.isConnected || eventId !== accountDashboardEvent || type !== accountDashboardType) return;
    const profilePage = container.closest('.page-container');
    const currentScrollY = window.scrollY;
    if (plotData.length > 0 && window.Chart) {
        let chartValues = plotData.map(p => eventId === '333fm' && type === 'single' ? p.y : p.y / 100);
        let labels = plotData.map(p => p.x);

        let pointColors = plotData.map(p => p.isPr ? '#f59e0b' : '#9ca3af');
        let pointBorderColors = plotData.map(p => p.isPr ? '#ffffff' : '#ffffff');
        let pointRadii = plotData.map(p => p.isPr ? 5 : 3);
        let pointBorderWidths = plotData.map(p => p.isPr ? 2 : 1);

        const ctx = container.querySelector('#account-progressChart').getContext('2d');

        if (accountProgressChart) {
            accountProgressChart.data.labels = labels;
            accountProgressChart.data.datasets[0].data = chartValues;
            accountProgressChart.data.datasets[0].pointBackgroundColor = pointColors;
            accountProgressChart.data.datasets[0].pointBorderColor = pointBorderColors;
            accountProgressChart.data.datasets[0].pointRadius = pointRadii;
            accountProgressChart.data.datasets[0].pointBorderWidth = pointBorderWidths;

            if (accountProgressChart.options.animations && accountProgressChart.options.animations.y) {
                delete accountProgressChart.options.animations.y;
            }

            accountProgressChart._plotData = plotData;
            accountProgressChart.update();
        } else {
            accountProgressChart = new Chart(ctx, {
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
            accountProgressChart._plotData = plotData;
        }
    } else {
        if (accountProgressChart) { accountProgressChart.destroy(); accountProgressChart = null; }
    }

    const tbody = container.querySelector('#account-history-detail-tbody');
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

    if (profilePage?.classList.contains('active')) {
        window.scrollTo({ top: currentScrollY, behavior: 'instant' });
    }
}


function setPersonLayout(value){uiSettings.personLayout=value;saveTimerData();if(accountDashboardPlayer)renderAccountDashboard();}
function renderAccountClassic(section,records,history,cuber){
 const root=adRoot(),oldHero=root.querySelector('.ad-hero');
 const header=adNode('div','page-header ad-classic-header'),back=adButton('返回首页',()=>goHome()),identity=adNode('div');
 identity.append(adNode('h2','',formatName(cuber.person.name)),adNode('div','ad-classic-id',`（${cuber.person.wca_id}）`));
 const meta=adNode('div','ad-classic-meta');for(const text of [cuber.person.gender==='m'?'👦 男':cuber.person.gender==='f'?'👧 女':'🧑 其他',`🌍 ${getCountryName(cuber.person.country_iso2)}`,`🏅 参赛 ${cuber.competition_count||cuber.competition_ids?.length||0} 次`])meta.append(adNode('span','meta-tag',text));identity.append(meta);
 const links=adNode('div','ad-classic-links');for(const [name,url,cls] of [['WCA 主页',`https://www.worldcubeassociation.org/persons/${cuber.person.wca_id}`,''],['粗饼主页',`https://cubing.com/results/person/${cuber.person.wca_id}`,'btn-cubing']]){const link=adNode('a','btn btn-outline '+cls,'🔗 '+name);link.href=url;link.target='_blank';link.rel='noopener noreferrer';links.append(link);}identity.append(links);const actions=adNode('div','ad-classic-actions');actions.append(adButton('返回首页',()=>goHome()));if(!publicProfileView)actions.append(adButton('退出登录',()=>accountSignOut()));header.append(identity,actions);oldHero.replaceWith(header);
 section.className='card ad-classic-records';section.replaceChildren();
 const scroll=adNode('div','table-responsive'),table=adNode('table'),head=adNode('thead'),tr=adNode('tr');for(const [label,width] of [['项目','12%'],['类型','10%'],['成绩','16%'],['地区排名（NR）','12%'],['洲际排名（CR）','12%'],['世界排名（WR）','12%'],['比赛与日期','26%']]){const th=adNode('th','',label);th.style.width=width;tr.append(th);}head.append(tr);table.append(head);const tbody=adNode('tbody');table.append(tbody);scroll.append(table);section.append(scroll);
 const personHistory=history,iso2=cuber.person.country_iso2,crPrefix=getContinentRankPrefix(iso2);
 const bestCompetition=(eventId,type,record)=>{const match=personHistory?.[eventId]?.find(r=>Number(r[type])===Number(record?.best)&&record.best>0),name=record?.comp_name||match?.comp;return name?{name,date:record?.comp_date||match?.date||''}:null;};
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

}
function renderAccountDense(section,records,history,player){
 section.className='card ad-dense-records';section.replaceChildren();
 const scroll=adNode('div','table-responsive'),table=adNode('table','ad-dense-table'),head=adNode('thead'),tr=adNode('tr');
 for(const label of ['项目','单次','NR',getContinentRankPrefix(player.person.country_iso2),'WR','比赛与日期','平均','NR',getContinentRankPrefix(player.person.country_iso2),'WR','比赛与日期'])tr.append(adNode('th','',label));head.append(tr);table.append(head);
 const body=adNode('tbody');for(const ev of eventDict){if(!records[ev.id])continue;const row=adNode('tr'),label=adNode('td');const event=adNode('div','ad-classic-event');event.append(adIcon(ev.id),adNode('span','',ev.name));label.append(event);row.append(label);
 if(ev.id==='333mbf')row.classList.add('ad-multiblind-row');
 for(const type of ['single','average']){
   const r=records[ev.id][type];
   const score=r?formatWcaResult(r.best,ev.id,type):'—';
   row.append(adNode('td','ad-dense-score',ev.id==='333mbf'?score.replace(' （','\n（'):score));
   for(const v of [r?.country_rank,r?.continent_rank,r?.world_rank])row.append(adNode('td','ad-dense-rank '+(v>0&&v<=100?'ad-top100':''),String(v||'—')));
   const match=history?.[ev.id]?.find(h=>h[type]===r?.best),source=adNode('td','ad-dense-source');
   source.append(adNode('div','',getChineseCompetitionName(r?.comp_name||match?.comp||'—')),adNode('small','',r?.comp_date||match?.date||'—'));
   row.append(source);
 }body.append(row);}table.append(body);scroll.append(table);section.append(scroll);
}

function openPersonLayoutModal(){
 const modal=document.getElementById('cube-appearance-modal');modal.classList.remove('timer-settings-context');
 document.getElementById('cube-appearance-title').textContent='个人主页排版';const list=document.getElementById('cube-appearance-options');list.replaceChildren();
 for(const [value,name] of [['classic','经典'],['card','卡片'],['dense','密集']]){const option=adButton(name,()=>{setPersonLayout(value);applyUiSettings();closeCubeAppearanceModal();},'cube-appearance-option'+((uiSettings.personLayout||'dense')===value?' active':''));list.append(option);}modal.hidden=false;
}

async function renderUnifiedPersonPage(player,preserveScroll=false,navigate=true){
 const previousScroll=window.scrollY,sequence=++accountDashboardSequence;
 publicProfileView=true;accountDashboardId='';document.getElementById('account-dashboard')?.replaceChildren();
 const page=document.getElementById('person-page');page.classList.add('unified-person-page');
 accountDashboardPlayer=player;const id=player.person.wca_id;
 accountDashboardHistory=allHistoryData[id]||remotePersonHistory.get(id)||null;
 accountDashboardEvent=navigate?'333':lastPublicProfile?.event||'333';if(!navigate)accountDashboardType=lastPublicProfile?.type||'average';lastPublicProfile={player,event:accountDashboardEvent,type:accountDashboardType};renderAccountDashboard();
 if(navigate)navigateTo('person-page',true);
 if(preserveScroll&&page.classList.contains('active'))window.scrollTo({top:previousScroll,behavior:'instant'});
 if(accountDashboardHistory)return;
 try{const historyPromise=rosterIds.includes(id)?ensureHistoryData().then(()=>allHistoryData[id]||{}):fetchRemotePersonHistory(id);const result=await Promise.allSettled([historyPromise,ensureChineseCompetitions()]);if(result[0].status==='rejected')throw result[0].reason;
 remotePersonHistory.set(id,result[0].value);if(sequence===accountDashboardSequence&&publicProfileView){accountDashboardHistory=result[0].value;renderAccountDashboard();}
 }catch(error){if(sequence===accountDashboardSequence&&publicProfileView)adRoot().append(adNode('p','ad-history-status','历史成绩暂时无法读取，请稍后重试。'));}
}

function restorePublicProfile(){
 if(lastPublicProfile&&(!publicProfileView||!document.getElementById('public-profile-dashboard')?.childElementCount))renderUnifiedPersonPage(lastPublicProfile.player,false,false);
}
