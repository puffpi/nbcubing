// Reports load on entry. The other panels load only when first opened or refreshed.
const resetDeveloperCapacity = (() => {
    const page = document.getElementById('forum-developer-page');
    const list = document.getElementById('versions-list');
    const countLabel = document.getElementById('versions-count');
    const pager = document.getElementById('versions-pages');
    const [previous, next] = pager.querySelectorAll('button');
    const perPage = 8;
    let accounts = [], pageIndex = 0, sequence = 0;

    function authorized() {
        return page.classList.contains('active') && forumDeveloperProfileMatches() &&
            forumDeveloperUserId === forumUser.id && !forumUser.is_anonymous;
    }
    function bindPanel(check, refresh, initiallyOpen = false) {
        const toggle = check.closest('.forum-admin-heading').querySelector('.developer-toggle');
        const body = document.getElementById(toggle.getAttribute('aria-controls'));
        let started = initiallyOpen;
        function expand(open) {
            toggle.setAttribute('aria-expanded', String(open));
            body.hidden = !open;
        }
        toggle.addEventListener('click', () => {
            if (!authorized()) return;
            if (!started) check.click();
            else expand(body.hidden);
        });
        check.addEventListener('click', () => {
            if (check.disabled || !authorized()) return;
            started = true;
            expand(true);
            refresh();
        });
        return () => {
            check.disabled = false;
            started = initiallyOpen;
            expand(initiallyOpen);
        };
    }
    const resetReports = bindPanel(document.getElementById('forum-reports-refresh'), loadForumReports, true);

    function bind(name, method, render, clear) {
        const check = document.getElementById(name + '-check');
        const results = document.getElementById(name + '-results');
        const status = document.getElementById(name + '-status');
        function clearResults() {
            results.hidden = true;
            status.textContent = '';
            clear();
        }
        const resetPanel = bindPanel(check, async () => {
            clearResults();
            const request = sequence, owner = forumDeveloperUserId;
            const current = () => sequence === request && authorized() && owner === forumDeveloperUserId;
            check.disabled = true;
            status.textContent = '正在检查…';
            try {
                const client = await ensureForumClient();
                if (!current()) return;
                const {data, error} = await client.rpc(method);
                if (!current()) return;
                if (error) throw error;
                status.textContent = render(data);
                results.hidden = false;
            } catch (error) {
                if (current()) {
                    clear();
                    status.textContent = error?.code === '42501' ? '当前账号没有查询权限。' : '暂时无法读取，请重试。';
                }
            } finally {
                if (sequence === request) check.disabled = false;
            }
        });
        return () => { resetPanel(); clearResults(); };
    }

    function size(bytes) {
        const units = ['B', 'KB', 'MB', 'GB', 'TB'];
        let unit = 0;
        while (bytes >= 1000 && unit < units.length - 1) {
            bytes /= 1000;
            unit++;
        }
        return bytes.toLocaleString('zh-CN', {maximumFractionDigits:2}) + ' ' + units[unit];
    }
    const breakdown = document.getElementById('capacity-breakdown');
    const files = document.getElementById('capacity-files');
    const siteData = {
        monthly:'月赛数据', account_profiles:'账号资料', client_versions:'版本记录',
        chat_messages:'聊天消息', chat_contacts:'联系人', chat_changes:'消息同步记录',
        forum_topics:'社区帖子', forum_comments:'社区评论', forum_likes:'社区点赞',
        forum_activity:'社区活动记录', forum_reports:'举报审核', forum_admins:'管理员',
        formula_favorites:'公式收藏',
        account_security_questions:'密保问题', account_question_recovery:'密保找回',
        account_attempt_limits:'账号尝试次数限制', other_app:'其他网站数据'
    };
    const systemData = {
        auth:'用户认证', sessions:'登录会话与令牌', realtime:'实时同步',
        storage:'文件元数据', cron:'定时任务', job_logs:'定时任务日志',
        supabase_migrations:'数据库迁移记录', vault:'密钥管理', system:'系统目录及其他'
    };
    function detailRow(label, value) {
        const row = forumNode('div');
        row.append(forumNode('dt', '', label), forumNode('dd', '', value));
        return row;
    }
    // Match the unit of the quota and database total for both subtotals.
    const mb = bytes => (bytes / 1000000).toLocaleString('zh-CN', {maximumFractionDigits:2}) + ' MB';
    function renderBreakdown(data) {
        const sizes = data.database_details;
        if (!sizes) return; // Older servers only have the totals.
        let counted = 0;
        for (const [title, labels] of [['网站数据', siteData], ['平台与系统', systemData]]) {
            const rows = forumNode('dl', 'capacity-details');
            let total = 0;
            for (const [key, label] of Object.entries(labels)) {
                const bytes = sizes[key];
                if (!Number.isSafeInteger(bytes) || bytes < 0) continue;
                rows.append(detailRow(label, size(bytes)));
                total += bytes;
            }
            if (!rows.childElementCount) continue;
            counted += total;
            const heading = forumNode('h4', 'capacity-heading', title);
            heading.append(forumNode('span', '', mb(total)));
            breakdown.append(heading, rows);
        }
        breakdown.append(forumNode('p', '', counted === data.database_bytes
            ? '各项已包含索引。文件内容单独计入文件存储。'
            : '数据库总量与明细暂不一致，请重新检查。'));
    }
    function renderCapacity(data) {
        const date = new Date(data.checked_at);
        const totals = [data.database_bytes, data.database_limit_bytes, data.storage_bytes,
            data.object_count, data.avatar_bytes, data.avatar_count];
        if (!Number.isFinite(date.getTime()) || !data.database_limit_bytes ||
            !totals.every(n => Number.isSafeInteger(n) && n >= 0)) throw new Error('Invalid capacity data');
        const percent = (data.database_bytes / data.database_limit_bytes * 100).toFixed(2);
        document.getElementById('capacity-percent').textContent = percent + '%';
        document.getElementById('capacity-database').textContent =
            `${mb(data.database_bytes)} / ${mb(data.database_limit_bytes)}`;
        document.getElementById('capacity-storage').textContent = `${size(data.storage_bytes)}（${data.object_count} 个文件）`;
        document.getElementById('capacity-avatars').textContent = `${size(data.avatar_bytes)}（${data.avatar_count} 张）`;
        renderBreakdown(data);
        for (const bucket of data.other_buckets || []) {
            files.append(detailRow(bucket.bucket, size(bucket.bytes) + '（' + bucket.files + ' 个文件）'));
        }
        return '检查时间　' + date.toLocaleString('zh-CN', {hour12:false});
    }
    const resetUsage = bind('capacity', 'developer_capacity', renderCapacity, () => {
        breakdown.replaceChildren();
        files.replaceChildren(files.firstElementChild);
        for (const field of page.querySelectorAll('#capacity-results dd')) field.textContent = '';
    });

    const labels = {web:'网页', android:'安卓'};
    const dateFormat = new Intl.DateTimeFormat('zh-CN', {year:'numeric', month:'2-digit', day:'2-digit',
        hour:'2-digit', minute:'2-digit', hour12:false});
    // Resolve WCA names locally. Only read the larger directory for IDs outside the local roster.
    const names = new Map();
    async function fillNames(rows) {
        const pending = new Set(rows.map(row => row.account)
            .filter(id => /^\d{4}[A-Z0-9]{4}\d{2}$/.test(id) && !names.has(id)));
        if (!pending.size) return;
        const current = () => rows === accounts && authorized();
        function match(id, name) {
            if (name && pending.delete(id)) names.set(id, ProfileContacts.localName(name));
        }
        try {
            await ensureLocalPlayers();
            if (!current()) return;
            for (const {person} of allCubersData) match(person.wca_id, person.name);
            updateNames();
        } catch { /* The directory can still resolve a missing local roster. */ }
        if (!pending.size || !current()) return;
        try {
            const people = await NbDatasets.load('persons.json');
            if (!current()) return;
            for (const [name, id] of people) {
                match(id, name);
                if (!pending.size) break;
            }
            updateNames();
        } catch { /* Nicknames and IDs stay usable without the optional directory. */ }
    }
    function updateNames() {
        for (const [i, row] of list.childNodes.entries()) {
            const account = accounts[pageIndex * perPage + i];
            const name = names.get(account.account);
            if (name && name !== account.nickname.trim()) {
                row.querySelector('.version-name').textContent = '（' + name + '）';
            }
        }
    }
    function showPage(index) {
        pageIndex = index;
        const start = index * perPage;
        list.replaceChildren();
        for (const account of accounts.slice(start, start + perPage)) {
            const row = forumNode('li');
            const identity = forumNode('div', 'monthly-ranking-person', account.nickname);
            identity.append(forumNode('span', 'version-name'), forumNode('br'),
                forumNode('span', 'monthly-ranking-wca-id', account.account));
            const clients = forumNode('div', 'version-clients');
            for (const client of account.clients) {
                const entry = forumNode('div', '', labels[client.kind] + ' ' + client.version);
                const stamp = forumNode('time', '', dateFormat.format(new Date(client.reported_at)));
                stamp.dateTime = client.reported_at;
                entry.append(stamp);
                clients.append(entry);
            }
            if (account.unreported || !account.clients.length) {
                clients.append(forumNode('div', 'version-missing', account.unreported
                    ? account.unreported + ' 条登录记录无版本号' : '暂无登录记录'));
            }
            row.append(identity, clients);
            list.append(row);
        }
        updateNames();
        const count = Math.ceil(accounts.length / perPage);
        pager.hidden = count < 2;
        pager.querySelector('span').textContent = (index + 1) + ' / ' + count;
    }
    function changePage(delta) {
        if (!authorized() || pager.hidden) return;
        const pages = Math.ceil(accounts.length / perPage);
        showPage((pageIndex + delta + pages) % pages);
        document.getElementById('versions-title').scrollIntoView({block:'nearest'});
    }
    previous.addEventListener('click', () => changePage(-1));
    next.addEventListener('click', () => changePage(1));
    const resetVersions = bind('versions', 'developer_client_versions', data => {
        if (!Array.isArray(data)) throw new Error('Invalid account list');
        accounts = data;
        countLabel.textContent = ' · ' + accounts.length.toLocaleString() + ' 人';
        if (!accounts.length) return '暂无注册账号。';
        showPage(0);
        void fillNames(accounts);
        return '';
    }, () => {
        accounts = [];
        countLabel.textContent = '';
        list.replaceChildren();
        pager.hidden = true;
        pager.querySelector('span').textContent = '';
    });
    return () => {
        ++sequence;
        names.clear();
        resetUsage();
        resetVersions();
        resetReports();
    };
})();
