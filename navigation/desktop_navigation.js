// Share the mobile destinations, but expose individual tools directly on desktop.
(() => {
    const header = document.getElementById('desktop-navigation');
    const menu = header.querySelector('.nav-right');
    const home = document.getElementById('home-page');
    const form = header.querySelector('.nav-search');
    const input = form.querySelector('input');
    const desktop = matchMedia('(min-width: 769px) and (pointer: fine), (min-width: 1401px)');
    const shortcuts = home.querySelector('.mobile-home-shortcuts');
    const island = home.querySelector('.modern-space');
    const features = island.parentElement;
    const formula = document.getElementById('formula-page');
    const methods = document.querySelector('#mobile-nav-methods-page .formula-library-grid');
    const divider = document.createElement('hr');
    divider.className = 'section-divider';
    let desktopMethods;

    function updateLayout() {
        if (desktop.matches) {
            shortcuts.append(island);
            // Keep the original methods page available for mobile history and resizing.
            desktopMethods ??= methods.cloneNode(true);
            formula.append(divider, desktopMethods);
        } else {
            divider.remove();
            desktopMethods?.remove();
            if (island.parentElement !== features) features.append(island);
        }
    }

    function loadBoard() {
        if (!desktop.matches) return;
        loadHomeNews();
        ensureCompetitionList().catch(() => {
            document.getElementById('recent-comps-grid').textContent = '赛事暂时无法读取，请稍后重试';
        });
    }

    updateLayout();
    desktop.addEventListener('change', updateLayout);

    function profileLabel() {
        if (typeof accountProfile === 'undefined' || !accountProfile) return '登录';
        return accountProfile.wca_id?.startsWith('GST_') ? '已登录' : '我的主页';
    }

    function tabs(selector, labels = {}) {
        return Array.from(document.querySelectorAll(selector + ' button'), tab => ({
            label: labels[tab.dataset.profileTab] || tab.firstChild.textContent,
            unread: tab.querySelector('[data-chat-unread]'),
            page: tab.dataset.page || 'account-page',
            open: () => tab.dataset.profileTab ? tab.click() : MobileNavigation.openPage(tab.dataset.page)
        }));
    }

    function tool(label, page, selector) {
        // Reuse the card's initialization, including clicks queued during cold start.
        return { label, page, open: () => document.querySelector('#mobile-nav-tools-page ' + selector).click() };
    }

    const groups = {
        events: tabs('[data-section="events"]'),
        results: tabs('[data-section="results"]'),
        tools: [
            tool('NB Timer', 'timer-page', '.modern-timer'),
            tool('NB Challenge', 'challenge-page', '.modern-challenge'),
            tool('巅峰月赛', 'monthly-page', '.modern-monthly'),
            tool('Cube Explorer', 'cube-explorer-page', '.mobile-tool-explorer')
        ],
        other: [
            { label: '社区', page: 'forum-page', open: () => MobileNavigation.openPage('forum-page') },
            { label: '公式 · 方法', page: formula.id, open: () => MobileNavigation.openPage(formula.id) },
            tool('成绩分析', 'insight-page', '.mobile-tool-analysis')
        ],
        system: tabs('#mobile-profile-tabs', { profile: profileLabel, home: '我的家园', favorites: '我的收藏' })
    };
    const headings = { other: '其他', system: '系统' };
    // Share the existing back-to-top control across desktop pages.
    const backTop = document.getElementById('person-back-top');
    function syncBackTop() {
        backTop.toggleAttribute('data-scrolled', desktop.matches && window.scrollY > 100);
    }
    function watchScroll() {
        window.removeEventListener('scroll', syncBackTop);
        if (desktop.matches) window.addEventListener('scroll', syncBackTop, { passive: true });
        syncBackTop();
    }
    desktop.addEventListener('change', watchScroll);
    watchScroll();

    let opened;

    function close() {
        if (!opened) return;
        opened.classList.remove('dropdown-open');
        opened.querySelector('button').setAttribute('aria-expanded', 'false');
        opened.querySelector('.dropdown-content').inert = true;
        opened = null;
    }

    for (const [section, entries] of Object.entries(groups)) {
        const source = document.querySelector('#mobile-site-nav [data-nav-section="' + section + '"]');
        const group = document.createElement('div');
        group.className = 'nav-menu-item has-dropdown';
        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.textContent = headings[section] || source.getAttribute('aria-label');
        if (section === 'system') trigger.append(source.querySelector('[data-chat-unread]').cloneNode(true));
        trigger.insertAdjacentHTML('beforeend', '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>');
        const list = document.createElement('div');
        list.id = 'desktop-menu-' + section;
        list.className = 'dropdown-content';
        list.inert = true;
        trigger.setAttribute('aria-expanded', 'false');
        trigger.setAttribute('aria-controls', list.id);
        for (const entry of entries) {
            const link = document.createElement('a');
            link.href = '#' + entry.page;
            if (typeof entry.label === 'function') {
                const updateLabel = () => { link.textContent = entry.label(); };
                updateLabel();
                window.addEventListener('account-identity-changed', updateLabel);
                window.addEventListener('site-ready', updateLabel, { once: true });
            } else {
                link.textContent = entry.label;
            }
            if (entry.unread) link.append(entry.unread.cloneNode(true));
            link.addEventListener('click', event => {
                event.preventDefault();
                close();
                entry.open();
            });
            list.append(link);
        }
        group.append(trigger, list);
        menu.append(group);
        trigger.addEventListener('click', () => {
            const toggleOff = opened === group;
            close();
            if (toggleOff) return;
            opened = group;
            list.inert = false;
            trigger.setAttribute('aria-expanded', 'true');
            group.classList.add('dropdown-open');
            list.style.translate = '0px';
            const box = list.getBoundingClientRect();
            const right = document.documentElement.clientWidth - 8;
            list.style.translate = Math.min(0, right - box.right) + 'px';
        });
    }

    document.addEventListener('click', e => { if (!opened?.contains(e.target)) close(); });
    document.addEventListener('focusin', e => { if (opened && !opened.contains(e.target)) close(); });
    document.addEventListener('keydown', e => {
        if (opened && e.key === 'Escape') {
            opened.querySelector('button').focus();
            close();
        }
    });
    window.addEventListener('resize', close);
    header.querySelector('.nav-logo').onclick = () => {
        home.dataset.homeView = 'home';
        MobileNavigation.openPage(home.id);
    };
    header.querySelector('.nav-back-button').onclick = () => {
        if (window.earlyRoute) MobileNavigation.openPage(home.id);
        else goBack();
    };

    // The restored header must respect the same active-solve locks as the exit buttons.
    function guardTiming(event) {
        const timer = document.getElementById('timer-page').classList.contains('active');
        const challenge = document.getElementById('challenge-page').classList.contains('active');
        if ((timer && (timerState !== 'IDLE' ||
            (currentTimerMode === 'smart' && ['INSPECTION', 'SOLVING'].includes(timerSmartAttempt.phase)))) ||
            (challenge && chalState === 'RUNNING')) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }
    header.addEventListener('click', guardTiming, true);
    header.addEventListener('submit', guardTiming, true);
    // Keep typing in the search field from triggering timer and challenge shortcuts.
    for (const type of ['keydown', 'keyup']) {
        form.addEventListener(type, event => {
            if (event.key !== 'Escape' && document.querySelector('#timer-page.active, #challenge-page.active')) {
                event.stopPropagation();
            }
        });
    }

    form.addEventListener('submit', event => {
        event.preventDefault();
        const value = input.value.trim();
        if (!value) return;
        const search = () => {
            document.getElementById('autocomplete-home').style.display = 'none';
            openSearchPage();
            document.getElementById('search-input').value = value;
            input.value = '';
            performSearch();
        };
        if (window.earlyRoute) window.earlyRoute('search-page', search);
        else search();
    });
    window.addEventListener('site-ready', () => {
        desktop.addEventListener('change', loadBoard);
        loadBoard();
        setupAutocomplete(input.id, 'autocomplete-home', id => {
            input.value = '';
            showPerson(id);
        });
    }, {once: true});
})();
