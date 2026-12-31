const ProfileContacts = (() => {
    const robot = {nickname:'小方', name:'小方', wca_id:'', robot:true};
    const list = document.getElementById('profile-peer-list');
    const dialog = document.getElementById('profile-contact-dialog');
    const status = dialog.querySelector('[role="status"]');
    const results = dialog.querySelector('.profile-contact-results');
    const identity = document.getElementById('profile-chat-person-identity');
    const scores = document.getElementById('profile-chat-person-results');
    let profileRequest = 0;
    let searchRequest = 0;
    let refreshRequest = 0;
    let channel, connected = false;
    const threads = new Map();
    let lastOwner = accountProfile?.user_id;

    function node(tag, className, content) {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (content != null) element.textContent = content;
        return element;
    }

    function self() {
        return {user_id:accountProfile?.user_id, nickname:accountProfile?.nickname || '我', wca_id:accountProfile?.wca_id || ''};
    }

    function avatar(person) {
        const icon = node('img', 'profile-avatar-image');
        icon.alt = '';
        if (person.robot) {
            icon.loading = 'lazy';
            icon.decoding = 'async';
        }
        icon.src = person.robot ? 'image/xiaofang-avatar.png' : 'image/chat_default_avatar.svg';
        if (!person.robot) window.ProfileAvatar?.bind(icon, person.user_id || person.peer);
        return icon;
    }

    function localName(value) {
        const name = value || '未知';
        return name.split(/[（(]/).map(part => part.replace(/[）)]$/, '').trim())
            .find(part => /\p{Script=Han}/u.test(part)) || name;
    }

    document.addEventListener('pointerdown',event=>{
        const menu=identity.querySelector('.thread-actions');
        if(menu && !menu.contains(event.target)) menu.dismiss();
    },true);
    function attachClearMenu(person) {
        if (!person.robot) return;
        const wrap = node('div','thread-actions');
        const more = node('button');
        more.setAttribute('aria-label','更多操作');
        more.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>';
        const remove = node('button','thread-clear');
        remove.innerHTML = '<svg viewBox="0 0 24 24"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></svg>';
        const label = node('span');
        remove.append(label);
        let confirm = false;
        function toggle(open) {
            confirm = false;
            label.textContent = '删除聊天记录';
            remove.hidden = !open;
            more.setAttribute('aria-expanded',String(open));
        }
        toggle(false);
        wrap.dismiss = () => toggle(false);
        more.onclick = () => toggle(remove.hidden);
        wrap.onfocusout = e => { if (!wrap.contains(e.relatedTarget) && !remove.disabled) toggle(false); };
        remove.onclick = async () => {
            if (!confirm) {
                confirm = true;
                label.textContent = '确认删除';
                return;
            }
            remove.disabled = more.disabled = true;
            try {
                window.ProfileChat.clearThread(person);
                toggle(false);
            } catch {
                confirm = false;
                label.textContent = '删除失败，重试';
            } finally { remove.disabled = more.disabled = false; }
        };
        wrap.append(more,remove);
        identity.append(wrap);
    }

    function renderIdentity(container, person) {
        const guestId = person.wca_id?.startsWith('GST_') ? person.wca_id : null;
        const wca = guestId ? '' : person.wca_id;
        const details = node('div');
        const name = node('p', '', '姓名：' + (person.name || (guestId || wca ? '载入中…' : '未知')));
        const id = node(wca ? 'button' : 'span', '', wca || '无');
        if (wca) {
            id.type = 'button';
            id.onclick = () => showPerson(wca);
        }
        const line = node('p', '', 'WCA ID：');
        line.append(id);
        details.append(node('strong', '', person.nickname), name, line);
        container.replaceChildren(avatar(person), details);
        // Each lookup only owns its original node, even if the view or account changes.
        if (guestId) {
            rpc('chat_guest_name', {guest_id:guestId}).catch(() => null).then(original => {
                name.textContent = '姓名：' + (original || '暂无');
            });
        } else if (wca) {
            void resolveName(name, wca, person.name, container === identity);
        }
        return wca;
    }

    async function resolveName(label, wca, known, refresh) {
        try {
            await ensureLocalPlayers();
        } catch { /* The official lookup can still provide the profile. */ }
        const fallback = allCubersData.find(row => row.person?.wca_id === wca);
        let value = fallback?.person?.name || known;
        if (value) label.textContent = '姓名：' + localName(value);
        if (value && !refresh) return;
        try { value = (await loadCurrentWcaPlayer(wca, fallback))?.person?.name || value; }
        catch { /* Keep the local name when offline. */ }
        label.textContent = '姓名：' + localName(value);
    }

    async function showProfile(person, conversation = person) {
        const request = ++profileRequest;
        const wca = renderIdentity(identity, person);
        attachClearMenu(conversation);
        const month = getCurrentMonthKey();
        scores.previousElementSibling.textContent = '巅峰月赛（' + formatMonthlyDateRange(month) + '）';
        scores.textContent = wca ? '载入中…' : '暂无成绩';
        navigateTo('profile-chat-person-page', true);
        if (!wca) return;
        try {
            const {data, error} = await loadMonthlyLobby(month);
            if (error) throw error;
            if (request !== profileRequest) return;
            const best = [];
            for (const event of eventDict) {
                const board = new Map();
                for (const row of data) {
                    if (row.event_id !== event.id) continue;
                    const key = row.wca_id?.toUpperCase() || row.username;
                    if (!board.has(key) || row.raw_ms < board.get(key)) board.set(key, row.raw_ms);
                }
                const key = person.wca_id.toUpperCase();
                const ms = board.get(key);
                if (!(ms > 0 && ms < 99999999)) continue;
                const rank = [...board].sort((a,b) => a[1]-b[1]).findIndex(pair => pair[0] === key) + 1;
                const row = node('div', 'profile-monthly-row');
                const label = node('span','monthly-event-identity');
                label.append(node('span','cubing-icon event-' + event.id), event.name.split(/[（(]/)[0],
                    node('small', '', '[' + rank + '/' + board.size + ']'));
                row.append(label, node('strong', '', formatTimerOutput(ms)));
                best.push(row);
            }
            scores.replaceChildren(...best);
            if (!best.length) scores.textContent = '暂无成绩';
        } catch {
            if (request === profileRequest) scores.textContent = '暂时无法加载月赛成绩。';
        }
    }

    async function rpc(method, args) {
        const client = await accountClient();
        const {data, error} = await client.rpc(method, args);
        if (error) throw error;
        return data;
    }

    let inbox = [];
    const hiddenKey = wca => 'chat.hidden.' + accountProfile?.user_id + '.' + wca;
    const changeTimes = new Map();
    function acceptChange(change) {
        if(!change?.peer || change.owner!==accountProfile?.user_id ||
            changeTimes.get(change.peer)===change.changed_at) return;
        changeTimes.set(change.peer,change.changed_at);
        invalidate(change.peer);
    }
    async function reconcileChanges() {
        if(!threads.size && !pendingReads.size)return;
        const owner=accountProfile?.user_id;
        if(!owner)return;
        try {
            const client=await accountClient();
            const {data,error}=await client.from('chat_changes').select('owner,peer,changed_at').eq('owner',owner);
            if(!error && owner===accountProfile?.user_id) data.forEach(acceptChange);
        } catch { /* Retry on the next reconnect. */ }
    }
    function invalidate(peer) {
        pendingReads.delete(accountProfile?.user_id + ':' + peer);
        threads.delete(peer);
        stale.add(peer);
        const current=window.ProfileChat?.currentPeer();
        if(current?.peer===peer) void openThread(current,true);
    }
    async function removeMessage(contact,item,recall) {
        const owner=accountProfile?.user_id;
        await rpc('chat_remove',{target:contact.peer,item,recall});
        if(owner!==accountProfile?.user_id)return;
        invalidate(contact.peer);
        await refresh();
    }
    function renderList(contacts) {
        inbox = contacts;
        // Drop stale previews and cached rows after another device cleared a thread.
        const populated = new Set(contacts.filter(c => c.preview != null).map(c => c.peer));
        for (const key of threads.keys()) {
            if (populated.has(key)) continue;
            threads.delete(key);
            window.ProfileChat?.clearThread({peer:key});
        }
        const focused = list.querySelector(':focus')?.dataset.peer;
        contacts=contacts.filter(c=>!localStorage.getItem(hiddenKey(c.wca_id)));
        const signature = JSON.stringify(contacts);
        if (list.dataset.signature === signature) return;
        list.dataset.signature = signature;
        list.replaceChildren(...contacts.map(contact => {
            const button = node('button', 'card profile-message-contact');
            button.type = 'button';
            button.dataset.peer = contact.peer;
            const details = node('span');
            const preview = node('small');
            details.append(node('strong', '', contact.nickname), preview);
            ChatActions.updatePreview(preview, contact.preview || '暂无消息', contact.last_at);
            const portrait = node('span','contact-portrait');
            portrait.append(avatar(contact));
            const count = Number(contact.unread);
            if (count > 0) {
                const badge = node('span','profile-unread', count > 99 ? '99+' : String(count));
                badge.setAttribute('aria-label', count + ' 条未读消息');
                portrait.append(badge);
            }
            button.append(portrait, details);
            button.onclick = () => window.ProfileChat.open(contact);
            return ChatActions.swipe(button,async clear=>{
                const key=hiddenKey(contact.wca_id);
                if(clear) await removeMessage(contact,null,false);
                localStorage.setItem(key,'1');
                renderList(inbox);
            });
        }));
        if (focused) Array.from(list.children).find(button => button.dataset.peer === focused)?.focus({preventScroll:true});
        const unread = contacts.reduce((sum, contact) => sum + Number(contact.unread || 0), 0);
        for (const badge of document.querySelectorAll('[data-chat-unread]')) {
            badge.hidden = unread === 0;
            badge.textContent = unread ? (unread > 99 ? '99+' : String(unread)) : '';
            badge.setAttribute('aria-hidden', 'true');
            if (unread) badge.parentElement.setAttribute('aria-description', unread + ' 条未读消息');
            else badge.parentElement.removeAttribute('aria-description');
        }
    }

    async function readThread(contact, owner, after) {
        const client = await accountClient();
        const rows = [];
        const batchSize = 500;
        for (let offset = 0; ; offset += batchSize) {
            let query = client.from('chat_messages').select('id,sender,body,created_at,read_at')
                .or('and(sender.eq.' + owner + ',recipient.eq.' + contact.peer +
                    '),and(sender.eq.' + contact.peer + ',recipient.eq.' + owner + ')');
            if (after) query = query.gte('created_at', after);
            const {data, error} = await query.order('created_at', {ascending:true}).order('id', {ascending:true}).range(offset, offset + batchSize - 1);
            if (error) throw error;
            rows.push(...data);
            if (data.length < batchSize) return rows;
        }
    }

    const valid = row => Date.parse(row.created_at) > Date.now() - 14 * 86400000;
    function cached(contact) {
        return threads.get(contact.peer)?.filter(valid);
    }

    const pendingReads = new Map();
    let expiry;
    function scheduleExpiry() {
        clearTimeout(expiry);
        let oldest = Infinity;
        for (const rows of threads.values()) {
            if (rows.length) oldest = Math.min(oldest, Date.parse(rows[0].created_at));
        }
        if (!Number.isFinite(oldest)) return;
        expiry = setTimeout(() => {
            for (const [key, rows] of threads) threads.set(key, rows.filter(valid));
            const current = window.ProfileChat?.currentPeer();
            if (current && cached(current)) window.ProfileChat.receive(current, cached(current));
            scheduleExpiry();
            void refresh();
        }, Math.max(1, oldest + 14 * 86400000 - Date.now()));
    }

    async function openThread(contact, sync = false) {
        const owner = accountProfile?.user_id;
        if (!owner) return;
        const previous = cached(contact);
        if (previous) window.ProfileChat.receive(contact, previous);
        try {
            if (!previous || sync || !connected || stale.has(contact.peer)) {
                const key = owner + ':' + contact.peer;
                let task = pendingReads.get(key);
                if (!task) {
                    task = readThread(contact, owner, previous?.at(-1)?.created_at)
                        .catch(error => { if (pendingReads.get(key) === task) pendingReads.delete(key); throw error; });
                    pendingReads.set(key, task);
                }
                const fresh = await task;
                if (pendingReads.get(key) !== task) return;
                pendingReads.delete(key);
                if (owner !== accountProfile?.user_id) return;
                stale.delete(contact.peer);
                const byId = new Map([...(cached(contact) || []), ...fresh].map(row => [row.id,row]));
                threads.set(contact.peer, [...byId.values()].filter(valid).sort((a,b) =>
                    a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)));
            }
            scheduleExpiry();
            const rows = cached(contact);
            if (window.ProfileChat.currentPeer()?.peer !== contact.peer) return;
            window.ProfileChat.receive(contact, rows);
            const unread = rows.findLast(row => row.sender === contact.peer && !row.read_at);
            if (unread && !document.hidden) {
                await rpc('chat_mark_read', {target:contact.peer, through:unread.created_at});
                for (const row of rows) if (row.sender === contact.peer && row.created_at <= unread.created_at) row.read_at ||= new Date().toISOString();
                void refresh();
            }
        } catch { if (owner === accountProfile?.user_id) window.ProfileChat.failed(contact); }
    }

    async function refresh() {
        const owner = accountProfile?.user_id;
        if (!owner || document.hidden) return;
        const request = ++refreshRequest;
        try {
            const contacts = await rpc('chat_inbox_with_time');
            if (request === refreshRequest && accountProfile?.user_id === owner) renderList(contacts || []);
        } catch (error) { console.warn('私信同步失败', error.code || ''); }
    }

    function catchUp() {
        if (document.hidden) return;
        void refresh();
        void reconcileChanges();
        const current = window.ProfileChat?.currentPeer();
        for (const key of threads.keys()) if (key !== current?.peer) stale.add(key);
        if (current) void openThread(current, true);
    }

    const stale = new Set();
    async function connect() {
        const owner = accountProfile?.user_id;
        if (owner !== lastOwner) {
            lastOwner = owner;
            channel?.unsubscribe();
            channel = null;
            connected = false;
            clearTimeout(expiry);
            threads.clear();
            changeTimes.clear();
            stale.clear();
            window.ProfileChat?.clearPrivate();
            dialog.close();
            renderList([]);
        }
        if (!owner || channel) return;
        try {
            const client = await accountClient();
            if (owner !== accountProfile?.user_id || channel) return;
            const live = channel = client.channel('private-chat-' + owner);
            function onChange({new:row}) {
                if (live !== channel || owner !== accountProfile?.user_id) return;
                const key = row.sender === owner ? row.recipient : row.sender;
                const rows = cached({peer:key});
                if (rows) {
                    const i = rows.findIndex(r => r.id === row.id);
                    if (i < 0) rows.push(row);
                    else rows[i] = row;
                    threads.set(key, rows.sort((a,b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)));
                }
                const current = window.ProfileChat?.currentPeer();
                if (rows) scheduleExpiry();
                if (current?.peer === key && !document.hidden) {
                    if (rows) void openThread(current);
                    else if (row.sender && !row.read_at) {
                        // An insert can arrive while the initial history snapshot is in flight.
                        const task = pendingReads.get(owner + ':' + key);
                        if (task) void task.then(() => {
                            if (channel === live && !cached(current)?.some(item => item.id === row.id)) onChange({new:row});
                        }).catch(() => {});
                    }
                    if (rows && row.sender === key && !row.read_at) return;
                }
                void refresh();
            }
            for (const field of ['sender','recipient']) {
                live.on('postgres_changes', {event:'INSERT', schema:'public', table:'chat_messages', filter:field + '=eq.' + owner}, onChange);
            }
            live.on('postgres_changes', {event:'UPDATE', schema:'public', table:'chat_messages', filter:'recipient=eq.' + owner}, onChange);
            live.on('postgres_changes',{event:'*',schema:'public',table:'chat_changes',filter:'owner=eq.'+owner},({new:change})=>{
                if(channel!==live || !change?.peer) return;
                acceptChange(change);
                void refresh();
            });
            live.subscribe(state => {
                if (channel !== live) return;
                connected = state === 'SUBSCRIBED';
                if (connected) catchUp();
                else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') void refresh();
            });
        } catch { if (owner === lastOwner) { channel = null; void refresh(); } }
    }

    async function send(contact, text) {
        const owner = accountProfile?.user_id;
        await rpc('chat_send', {target:contact.peer, message:text});
        if (accountProfile?.user_id !== owner) return;
        pendingReads.delete(owner + ":" + contact.peer);
        // Realtime may not yet have a thread to update on the first send.
        void openThread(contact, true);
        if (!connected) void refresh();
    }

    document.getElementById('profile-add-contact').onclick = () => {
        const guest = !accountProfile?.user_id;
        dialog.querySelector('form').hidden = guest;
        status.textContent = guest ? '登录后使用该功能。' : '只能添加已在本站注册的选手。';
        dialog.showModal();
    };
    dialog.querySelector('header button').onclick = () => dialog.close();
    dialog.addEventListener('cancel', event => event.preventDefault());
    dialog.addEventListener('close', () => { dialog.querySelector('form').reset(); searchRequest++; results.replaceChildren(); status.textContent = ''; });
    dialog.querySelector('form').addEventListener('submit', async event => {
        event.preventDefault();
        const term = event.currentTarget.querySelector('input').value.trim();
        if (!term) return;
        const request = ++searchRequest;
        results.replaceChildren();
        status.textContent = '载入中…';
        try {
            const people = await window.ProfileChat.searchPeople(term);
            if (searchRequest !== request) return;
            status.textContent = people.length ? '只能添加已在本站注册的选手。' : '没有找到选手。';
            for (const person of people.slice(0, 30)) {
                const row = node('div', 'profile-contact-result');
                const button = node('button', 'btn btn-outline', '添加');
                button.type = 'button';
                if (inbox.some(c=>c.wca_id===person.wca_id) && !localStorage.getItem(hiddenKey(person.wca_id))) {
                    button.disabled=true;
                    button.textContent='已添加';
                }
                button.onclick = async () => {
                    if (button.textContent === '添加') {
                        button.classList.replace('btn-outline', 'confirm');
                        button.textContent = '确认';
                        return;
                    }
                    if (person.wca_id.toUpperCase() === accountProfile?.wca_id?.toUpperCase()) {
                        status.textContent = '无法添加自己';
                        return;
                    }
                    button.disabled = true;
                    try {
                        await rpc('chat_add_contact', {target_wca:person.wca_id});
                        localStorage.removeItem(hiddenKey(person.wca_id));
                        button.textContent = '已添加';
                        await refresh();
                    } catch (error) {
                        status.textContent = error.message === 'invalid_contact' ? '只能添加已在本站注册的其他选手。' : '添加失败，请稍后重试。';
                        button.disabled = false;
                    }
                };
                row.append(node('span', '', localName(person.name) + '（' + person.wca_id + '）'), button);
                results.append(row);
            }
        } catch {
            if (searchRequest === request) status.textContent = '搜索失败，请稍后重试。';
        }
    });

    window.addEventListener('account-identity-changed', connect);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) channel ? catchUp() : void connect();
    });
    window.addEventListener('online', () => channel ? catchUp() : void connect());
    void connect();
    return {localName, removeMessage, robot, self, avatar, renderIdentity, showProfile, send, refresh, cached, openThread};
})();
