(() => {
    const storageKey = 'nb-profile-chat-v1';
    const page = document.getElementById('profile-chat-page');
    const log = document.getElementById('profile-chat-log');
    const form = document.getElementById('profile-chat-form');
    const input = form.querySelector('textarea');
    const tray = document.getElementById('profile-chat-emoji');
    const picker = form.querySelector('.profile-chat-emoji-toggle');
    const help = '可以试试：\n/wca 姓名或 WCA ID · 查询单次和平均\n/wcapk 选手A 选手B · 比较两位选手的成绩\n/三阶 · 生成项目打乱（可换成其他项目名）\n/帮助 或 /help · 显示指令';
    let messages = [];
    try {
        const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
        if (Array.isArray(saved)) messages = saved;
    } catch {}
    let robotEpoch = 0, queue = Promise.resolve();
    let peer = null;
    let peerSignature = null;
    const outgoing = new Map();
    let localId = 0;
    const drafts = new Map();
    let draftKey = 'robot';
    const preview = document.querySelector('#profile-robot-preview');
    function updatePreview() {
        const latest = messages.at(-1);
        ChatActions.updatePreview(preview, latest?.text || '你好，我是小方。', latest?.created_at);
    }
    updatePreview();

    function openChatProfile(id) {
        const target = document.getElementById('person-page');
        const notice = document.querySelector('#pk-lookup-loading > .account-profile-loading').cloneNode(true);
        notice.classList.add('chat-profile-loading');
        const scrollTop = log.scrollTop;
        const enter = () => {
            target.prepend(notice);
            navigateTo(target.id, true);
            returnScroll = scrollTop;
        };
        const lookup = async () => {
            try {
                const player = await resolvePlayerAsync(id, '个人主页');
                if (!notice.isConnected) return;
                if (!player) { goBack(); return; }
                addSearchHistory(player);
                notice.remove();
                await renderUnifiedPersonPage(player, false, true, true);
            } catch (error) {
                console.warn('选手档案加载失败', error);
                if (notice.isConnected) goBack();
            }
        };
        if (!window.MobileNavigation?.transitionPracticeDock(target.id, enter, lookup)) {
            enter();
            void lookup();
        }
    }

    let returnScroll;
    function bubble(message) {
        const row = document.createElement('div');
        row.className = 'profile-chat-row' + (message.user ? ' is-user' : '');
        const avatar = document.createElement('button');
        avatar.type = 'button';
        avatar.className = 'profile-message-avatar';
        const identity = message.user ? ProfileContacts.self() : (peer || ProfileContacts.robot);
        avatar.setAttribute('aria-label', '查看' + identity.nickname + '的资料');
        avatar.append(ProfileContacts.avatar(identity));
        avatar.onclick = () => ProfileContacts.showProfile(identity, peer || ProfileContacts.robot);
        const body = document.createElement('div');
        body.className = 'profile-chat-bubble';
        body.textContent = message.text;
        const contact=peer;
        if(message.id && contact) {
            ChatActions.bind(body,message,recall=>ProfileContacts.removeMessage(contact,message.id,recall));
        } else if(messages.includes(message)) {
            ChatActions.bind(body,message,()=>{
                messages=messages.filter(item=>item!==message);
                localStorage.setItem(storageKey,JSON.stringify(messages));
                updatePreview();
                renderRobot();
            });
        } else if(!contact) ChatActions.bind(body,message,null);
        row.append(avatar, body);
        if (message.profile && /^\d{4}[A-Z]{4}\d{2}$/.test(message.profile)) {
            const button = document.createElement('button');
            button.className = 'btn btn-outline profile-chat-profile-link';
            button.type = 'button';
            button.textContent = '查看站内档案';
            button.onclick = () => openChatProfile(message.profile);
            body.append(button);
        }
        return row;
    }

    function scrollToLatest() {
        if (page.classList.contains('active')) window.scrollTo({top: document.scrollingElement.scrollHeight, behavior: 'instant'});
    }

    function nearBottom() {
        const doc = document.scrollingElement;
        return doc.scrollHeight - doc.scrollTop - doc.clientHeight < 48;
    }

    function add(message, replace, follow = nearBottom()) {
        message.created_at = new Date().toISOString();
        messages.push(message);
        updatePreview();
        if (!peer) {
            renderRobot();
        }
        try { localStorage.setItem(storageKey, JSON.stringify(messages)); } catch {}
        if (follow) scrollToLatest();
        return follow;
    }

    function matchNames(rows, search) {
        const people = rows.map(row => row.person || row).filter(person => person.name && person.wca_id);
        const exact = people.filter(person => person.wca_id.toLowerCase() === search ||
            person.name.toLowerCase().split(/[（(]/).some(name => name.trim().replace(/[）)]$/, '') === search));
        return exact.length ? exact : people.filter(person => person.name.toLowerCase().includes(search));
    }

    async function lookup(search) {
        const id = search.toUpperCase();
        await ensureLocalPlayers().catch(() => {});
        const local = allCubersData.find(row => row.person?.wca_id === id);
        if (local) return [local.person];
        if (/^\d{4}[A-Z]{4}\d{2}$/.test(id)) {
            const player = await fetchWcaPerson('/' + id);
            return player?.person ? [player.person] : [];
        }
        const found = matchNames(allCubersData, search.toLowerCase());
        if (found.length) return found;
        const result = await fetchWcaPerson('?q=' + encodeURIComponent(search));
        const rows = Array.isArray(result) ? result : (result?.persons || result?.items || result?.results || []);
        return matchNames(rows, search.toLowerCase());
    }

    function displayPersonName(name) {
        const match = name.match(/^(.+?)\s*[（(]([^（）()]+)[）)]$/u);
        if (!match) return name;
        const [, outside, inside] = match;
        const hasHan = /\p{Script=Han}/u;
        return !hasHan.test(outside) && hasHan.test(inside)
            ? inside.trim() + '（' + outside.trim() + '）'
            : name;
    }

    function recordText(record, eventId, type, country) {
        if (!record || !(record.best > 0)) return '—';
        const continent = getContinentRankPrefix(country) || 'CR';
        const countryRank = Number(record.country_rank);
        const rank = Number(record.world_rank) === 1 ? 'WR'
            : Number(record.continent_rank) === 1 ? continent
            : countryRank === 1 ? 'NR'
            : countryRank > 1 && countryRank <= 200 ? 'NR ' + countryRank : '';
        return formatWcaResult(record.best, eventId, type) + (rank ? '（' + rank + '）' : '');
    }

    function loadPlayer(id) {
        const fallback = allCubersData.find(row => row.person?.wca_id === id);
        return loadCurrentWcaPlayer(id, fallback);
    }

    function pkReply(left, right) {
        const names = [left, right].map(({person}) =>
            displayPersonName(person.name).split(/[（(]/)[0].trim() + '（' + person.wca_id + '）');
        const scores = [0, 0];
        const lines = [];
        for (const {id} of eventDict) {
            const pair = [left.personal_records?.[id], right.personal_records?.[id]];
            if (!pair.some(record => record?.single?.best > 0 || record?.average?.best > 0)) continue;
            for (const type of ['single', 'average']) {
                const [a, b] = pair.map(record => record?.[type]?.best > 0 ? Number(record[type].best) : Infinity);
                const winner = a < b ? 0 : b < a ? 1 : -1;
                if (winner >= 0) scores[winner]++;
                const values = [a, b].map((value, side) => {
                    if (!Number.isFinite(value)) return '-';
                    const result = formatWcaResult(value, id, type)
                        .replace(/ 步$/, '').replace(/ （(.+)）$/, ' $1');
                    return result + (side === winner ? (side === 0 ? ' (☆)' : ' (★)') : '');
                });
                const label = type === 'single' ? id : ' '.repeat(id.length);
                lines.push(label + '  ' + values.join(' || '));
            }
        }
        const outcome = scores[0] === scores[1] ? '打成平局了呢~'
            : names[scores[0] > scores[1] ? 0 : 1] + '获得胜利！';
        return {text:[names.join(' VS '), ...lines, '最终比分 ' + scores.join(' : '), outcome].join('\n')};
    }

    async function comparePlayers(query) {
        const args = query.match(/"[^"]+"|\S+/g) || [];
        if (args.length !== 2) return {text:'用法：/wcapk 选手A 选手B。有空格的姓名请加双引号。'};
        const terms = args.map(arg => arg.replace(/^"|"$/g, ''));
        const [left, right] = await Promise.all(terms.map(lookup));
        for (const [index, matches] of [left, right].entries()) {
            if (!matches.length) return {text:'没有找到「' + terms[index] + '」，请试试完整 WCA ID。'};
            if (matches.length > 1) return {text:'「' + terms[index] + '」匹配多位选手，请使用 WCA ID。\n' +
                matches.slice(0, 8).map(person => person.name + ' · ' + person.wca_id).join('\n')};
        }
        const players = await Promise.all([loadPlayer(left[0].wca_id), loadPlayer(right[0].wca_id)]);
        if (players.some(player => !player?.person)) return {text:'暂时无法读取两位选手的成绩。'};
        return pkReply(...players);
    }

    async function reply(text) {
        const [command, rawQuery = ''] = text.trim().split(/\s+(.+)/s);
        const query = rawQuery.trim();
        const key = command.toLowerCase();
        if (['/你好', '/hi', '/hello'].includes(key)) return {text:'你好，我是小方。\n' + help};
        if (Array.from(tray.querySelectorAll('button')).some(button => button.textContent === text)) return {text};
        if (!key.startsWith('/') || key === '/help' || key === '/帮助') return {text:help};
        if (key === '/wcapk') return comparePlayers(query);
        const event = eventDict.find(item => item.id === key.slice(1) || item.name === command.slice(1));
        if (event && !query) return {text:event.name + '\n' + (await getScrambleByEvent(event.id)).replace(/<br\s*\/?>/gi, '\n')};
        if (key === '/wca') {
            if (!query) return {text:'请输入选手姓名或完整 WCA ID。'};
            const people = await lookup(query.trim());
            if (!people.length) return {text:'没有找到这位选手，可以试试完整 WCA ID。'};
            if (people.length > 1) return {text:'找到多位选手，请用 WCA ID 再查一次。\n' +
                people.slice(0,8).map(person => person.name + ' · ' + person.wca_id).join('\n')};
            const person = people[0];
            const profile = person.wca_id;
            const player = await loadPlayer(profile);
            const records = player?.personal_records || {};
            const lines = eventDict.filter(event => records[event.id]).map(({id,name}) => {
                const record = records[id];
                const single = recordText(record.single, id, 'single', person.country_iso2);
                const average = recordText(record.average, id, 'average', person.country_iso2);
                return name + ' ' + single + ' ‖ ' + average;
            });
            const gender = {m: 'Male', f: 'Female', o: 'Other'}[person.gender] || '—';
            const metadata = [profile, person.country_iso2?.toUpperCase() || '—', gender].join(', ');
            return {text:[displayPersonName(person.name), metadata,
                ...(lines.length ? ['项目 单次 ‖ 平均', ...lines] : ['暂无成绩'])].join('\n'), profile};
        }
        return {text:help};
    }

    const viewport = window.visualViewport;
    let switchTimer;
    let keyboardOffset = 0;
    let followKeyboard = false;

    function setTray(visible) {
        tray.hidden = !visible;
        page.classList.toggle('is-emoji-open', visible);
        picker.setAttribute('aria-expanded', String(visible));
        picker.setAttribute('aria-label', visible ? '键盘' : '表情');
    }

    function updateKeyboard() {
        if (!viewport || Math.abs(viewport.scale - 1) > .05 || !page.classList.contains('active')) return;
        const nextOffset = Math.max(0, document.documentElement.clientHeight - viewport.height - viewport.offsetTop);
        if (nextOffset !== keyboardOffset) {
            keyboardOffset = nextOffset;
            page.style.setProperty('--chat-keyboard', keyboardOffset + 'px');
        }
        if (keyboardOffset > 0) page.classList.remove('is-switching-keyboard');
        if (followKeyboard) scrollToLatest();
    }

    window.addEventListener('nb-ime-change', () => { if (followKeyboard) scrollToLatest(); });
    viewport?.addEventListener('resize', updateKeyboard);
    viewport?.addEventListener('scroll', updateKeyboard);
    const nativeInputSizing = CSS.supports('field-sizing', 'content');
    function resizeInput() {
        if (nativeInputSizing || !input.clientWidth) return;
        const scrollTop = input.scrollTop;
        input.style.height = '';
        input.style.height = (input.scrollHeight + input.offsetHeight - input.clientHeight) + 'px';
        input.scrollTop = scrollTop;
    }

    input.addEventListener('input', resizeInput);
    window.addEventListener('resize', resizeInput);
    let previousFormHeight = 0;
    new ResizeObserver(() => {
        const height = form.offsetHeight;
        if (!height || height === previousFormHeight) return;
        const follow = page.classList.contains('active') && nearBottom();
        previousFormHeight = height;
        page.style.setProperty('--chat-form-height', height + 'px');
        if (follow) scrollToLatest();
    }).observe(form);
    window.ProfileChat = {
        clearThread(contact) {
            if (contact.robot) {
                localStorage.removeItem(storageKey);
                robotEpoch++;
                queue = Promise.resolve();
                messages = [];
                updatePreview();
                if (!peer) renderRobot();
            } else if (peer?.peer === contact.peer) {
                peerSignature = null;
                log.replaceChildren();
            }
        },
        open(contact = null) {
            drafts.set(draftKey, input.value);
            peer = contact;
            draftKey = contact ? accountProfile?.user_id + ':' + contact.peer : 'robot';
            input.value = drafts.get(draftKey) || '';
            peerSignature = null;
            document.querySelector('[data-section="chat"] button').textContent = contact?.nickname || '小方';
            page.setAttribute('aria-label', '与' + (contact?.nickname || '小方') + '聊天');
            log.replaceChildren();
            if (!contact) renderRobot();
            else if (!ProfileContacts.cached(contact)) displayThreadStatus('');
            navigateTo(page.id, true);
        },
        closeEmoji() {
            if (!page.classList.contains('active') || tray.hidden) return false;
            setTray(false);
            return true;
        },
        searchPeople: lookup,
        currentPeer() { return page.classList.contains('active') ? peer : null; },
        failed(contact) {
            if (peerSignature === null && this.currentPeer()?.peer === contact.peer) {
                displayThreadStatus('暂时无法同步消息，稍后会自动重试。');
            }
        },
        clearPrivate() {
            outgoing.clear();
            for (const key of drafts.keys()) if (key !== 'robot') drafts.delete(key);
            if (peer) {
                peer = null;
                peerSignature = null;
                draftKey = 'robot';
                input.value = drafts.get(draftKey) || '';
                renderRobot();
                document.querySelector('[data-section="chat"] button').textContent = '小方';
                page.setAttribute('aria-label', '与小方聊天');
            }
        },
        receive(contact, rows) {
            if (!page.classList.contains('active') || peer?.peer !== contact.peer) return;
            const pending = outgoing.get(draftKey) || [];
            for (let i = 0; i < pending.length; i++) {
                const draft = pending[i];
                const match = rows.find(r => r.sender !== contact.peer && r.body === draft.body && !draft.known.has(r.id));
                if (!match) continue;
                pending.splice(i--,1);
                for (const other of pending) other.known.add(match.id);
            }
            if (!pending.length) outgoing.delete(draftKey);
            rows = rows.concat(pending);
            const signature = rows.map(row => row.id || row.temp).join(',');
            if (signature === peerSignature) return;
            const follow = peerSignature === null || nearBottom();
            peerSignature = signature;
            log.replaceChildren(ChatActions.timeline(rows.map(row => ({...row,user:row.sender !== contact.peer,text:row.body})),bubble));
            if (follow) scrollToLatest();
        },
        pageChanged(active) {
            ChatActions.close();
            if (active) {
                if (peer) void ProfileContacts.openThread(peer);
                resizeInput();
                const offset = returnScroll;
                returnScroll = undefined;
                requestAnimationFrame(() => {
                    if (offset == null) scrollToLatest();
                    else log.scrollTop = offset;
                });
                return;
            }
            input.blur();
            clearTimeout(switchTimer);
            setTray(false);
            page.classList.remove('is-switching-keyboard');
            page.style.removeProperty('--chat-keyboard');
            keyboardOffset = 0;
            followKeyboard = false;
        }
    };

    document.querySelector('.profile-message-contact').addEventListener('click', () => window.ProfileChat.open());
    picker.addEventListener('pointerdown', event => event.preventDefault());
    picker.addEventListener('click', () => {
        followKeyboard = nearBottom();
        if (tray.hidden) {
            clearTimeout(switchTimer);
            page.classList.remove('is-switching-keyboard');
            setTray(true);
            input.blur();
        } else {
            page.style.setProperty('--chat-held-height', getComputedStyle(form).bottom);
            page.classList.add('is-switching-keyboard');
            setTray(false);
            input.focus({preventScroll:true});
            switchTimer = setTimeout(() => page.classList.remove('is-switching-keyboard'), 650);
        }
        if (followKeyboard) requestAnimationFrame(scrollToLatest);
    });
    input.addEventListener('pointerdown', () => { followKeyboard = nearBottom(); });
    input.addEventListener('focus', () => {
        followKeyboard = nearBottom() || followKeyboard;
        if (!tray.hidden) {
            page.style.setProperty('--chat-held-height', getComputedStyle(form).bottom);
            page.classList.add('is-switching-keyboard');
            setTray(false);
            clearTimeout(switchTimer);
            switchTimer = setTimeout(() => page.classList.remove('is-switching-keyboard'), 650);
        }
        updateKeyboard();
    });
    log.addEventListener('touchstart', () => { followKeyboard = false; }, {passive:true});
    const forum = document.getElementById('forum-comment-form');
    const topic = document.getElementById('forum-topic-page');
    const comment = forum.querySelector('textarea');
    const toggle = picker.cloneNode(true);
    const emojis = tray.cloneNode(true);
    emojis.id = 'forum-emoji';
    toggle.setAttribute('aria-controls',emojis.id);
    const publish = forum.querySelector('[type=submit]');
    publish.before(toggle);
    publish.innerHTML = '<span>发布</span>';
    forum.after(emojis);
    function showForumEmoji(open) {
        topic.classList.toggle('is-emoji-open',open);
        emojis.hidden = !open;
        toggle.setAttribute('aria-expanded',String(open));
        toggle.setAttribute('aria-label',open?'键盘':'表情');
    }
    toggle.onpointerdown = e => e.preventDefault();
    toggle.onclick = () => {
        if (!emojis.hidden) comment.focus({preventScroll:true});
        else { comment.blur(); showForumEmoji(true); }
    };
    comment.addEventListener('focus',()=>showForumEmoji(false));
    new MutationObserver(()=>{ if (!topic.classList.contains('active') && !emojis.hidden) showForumEmoji(false); })
        .observe(topic,{attributes:true,attributeFilter:['class']});
    for (const [panel, field] of [[tray,input],[emojis,comment]]) {
        const grid = document.createElement('div');
        grid.className = 'composer-emoji-grid';
        grid.append(...panel.children);
        const undo = document.createElement('button');
        undo.className = 'composer-undo';
        undo.type = 'button';
        undo.setAttribute('aria-label','撤回表情');
        undo.innerHTML = '<svg width="25" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4H21Q23 4 23 6V18Q23 20 21 20H9L1 12Z M12 9L18 15M18 9L12 15"/></svg>';
        panel.append(grid,undo);
        const options = [...grid.children].map(b=>b.textContent);
        function last() {
            let found = null, pos = -1;
            for (const icon of options) {
                const i = field.value.lastIndexOf(icon);
                if (i > pos) { found = icon; pos = i; }
            }
            return found;
        }
        const sync = () => undo.hidden = !last();
        field.addEventListener('input',sync);
        new MutationObserver(sync).observe(panel,{attributes:true,attributeFilter:['hidden']});
        panel.onclick = event => {
            const b=event.target.closest('button');
            if (!b) return;
            if (b===undo) {
                const icon=last();
                if (icon) { const at=field.value.lastIndexOf(icon); field.value=field.value.slice(0,at)+field.value.slice(at+icon.length); }
            } else if (field.value.length+b.textContent.length<=field.maxLength) field.value+=b.textContent;
            field.dispatchEvent(new Event('input',{bubbles:true}));
            field.scrollTop=field.scrollHeight;
        };
        field.form.addEventListener('submit',()=>queueMicrotask(sync));
        sync();
    }
    form.addEventListener('submit', event => {
        event.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        if (peer) {
            const contact = peer;
            const key = draftKey;
            const rows = ProfileContacts.cached(contact) || [];
            const draft = {body:text,temp:'draft-'+(++localId),created_at:new Date().toISOString(),
                known:new Set(rows.map(r=>r.id))};
            const pending = outgoing.get(key) || [];
            pending.push(draft);
            outgoing.set(key,pending);
            input.value = '';
            drafts.delete(key);
            resizeInput();
            window.ProfileChat.receive(contact,rows);
            scrollToLatest();
            const button = form.querySelector('[type="submit"]');
            button.disabled = true;
            void ProfileContacts.send(contact,text).catch(() => {
                if (!pending.includes(draft)) return;
                pending.splice(pending.indexOf(draft),1);
                if (key === draftKey) {
                    input.value = text + (input.value ? '\n'+input.value : '');
                    resizeInput();
                    window.ProfileChat.receive(contact, ProfileContacts.cached(contact)||[]);
                } else if (outgoing.has(key)) drafts.set(key,text);
                alert('发送失败，请稍后重试。');
            }).finally(()=>{ button.disabled=false; });
            return;
        }
        input.value = '';
        resizeInput();
        add({user:true,text}, null, true);
        const epoch = robotEpoch;
        queue = queue.then(async () => {
            if (epoch !== robotEpoch) return;
            const follow = nearBottom();
            const pending = bubble({text:'思考中…'});
            pending.classList.add('is-pending');
            const content = pending.querySelector('.profile-chat-bubble');
            content.classList.add('is-thinking');
            const spinner = document.createElement('span');
            spinner.className = 'spinner';
            spinner.setAttribute('aria-hidden', 'true');
            content.prepend(spinner);
            if (!peer) log.append(pending);
            if (follow) scrollToLatest();
            const [answer] = await Promise.all([
                Promise.resolve().then(() => reply(text)).catch(() => ({text:'暂时查不到结果。请检查网络，或者试试其他指令。'})),
                new Promise(resolve => setTimeout(resolve, 1000))
            ]);
            if (epoch !== robotEpoch) return;
            add(answer, pending);
            if (!peer && !pending.isConnected && !log.lastChild) renderRobot();
        });
    });
    function displayThreadStatus(text) {
        const status = document.createElement('p');
        status.className = 'profile-chat-thread-status';
        status.setAttribute('role', 'status');
        if (text) status.textContent = text;
        else {
            status.classList.add('card', 'chat-wait');
            status.setAttribute('aria-label', '载入中');
            status.append(Object.assign(document.createElement('span'), {className:'spinner'}));
        }
        log.replaceChildren(status);
    }

    function renderRobot() {
        log.replaceChildren(ChatActions.timeline(messages.length ? messages : [{text:'你好，我是小方。\n' + help}],bubble));
    }
    renderRobot();
})();
