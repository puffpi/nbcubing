(() => {
    const timerTouchLayout = matchMedia('(max-width: 768px), (pointer: coarse) and (max-width: 1400px)');
    const desktop = matchMedia('(min-width: 769px) and (pointer: fine), (min-width: 1401px)');
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const nav = document.getElementById('mobile-site-nav');
    const chatPage = 'profile-chat-page';
    const actions = nav.querySelector('.mobile-nav-actions');
    const movingEdge = document.createElement('span');
    movingEdge.className = 'mobile-nav-moving-edge';
    movingEdge.setAttribute('aria-hidden', 'true');
    nav.append(movingEdge);
    const dockIcon = nav.querySelector('.mobile-nav-current-icon');
    const expand = nav.querySelector('.mobile-nav-expand');
    const topButton = document.getElementById('mobile-nav-top');
    const tabs = [...nav.querySelectorAll('[data-nav-section]')];
    const sectionHeader = document.getElementById('mobile-section-header');
    const sectionTabs = [...sectionHeader.querySelectorAll('[data-section]')];
    const homePage = document.getElementById('home-page');
    const homeTabs = document.getElementById('mobile-home-tabs');
    const profilePage = document.getElementById('account-page');
    const profileTabs = document.getElementById('mobile-profile-tabs');
    const profilePanel = document.getElementById('mobile-profile-panel');
    const homeSummary = document.getElementById('mobile-home-summary');
    const messages = document.getElementById('profile-messages');
    const enterHome = profilePanel.querySelector('.mobile-enter-home');
    // The browser remembers the same choice without entering fullscreen.
    // Android reads it when its runtime starts and on each subsequent change.
    const hideStatusBar = document.getElementById('hide-status-bar');
    if (hideStatusBar) {
        const key = 'nbHideStatusBar';
        try { hideStatusBar.checked = localStorage.getItem(key) === '1'; } catch {}
        hideStatusBar.addEventListener('change', () => {
            try { localStorage.setItem(key, hideStatusBar.checked ? '1' : '0'); } catch {}
            window.androidTheme?.();
        });
        window.androidTheme?.();
    }
    const profileButtons = [...profileTabs.querySelectorAll('button')];
    const profilePages = new Map(['favorites', 'settings'].map(tab => {
        const page = document.getElementById(tab === 'favorites' ? 'formula-favorites-page' : 'settings-page');
        const placeholder = document.createComment(page.id);
        page.before(placeholder);
        return [tab, { page, placeholder }];
    }));
    const hiddenPages = new Set(['timer-page', 'challenge-page', 'my-home-page', 'monthly-timer-page', 'forum-topic-page', chatPage]);
    const rootPages = {
        home: 'home-page',
        events: 'comps-page',
        results: 'ranking-page',
        tools: 'mobile-nav-tools-page',
        system: 'account-page'
    };
    const sectionPages = {
        home: ['news-page'],
        events: ['comps-page', 'cca-comps-page', 'competition-detail-page'],
        results: ['ranking-page', 'records-page', 'search-page', 'person-page', 'pk-result-page'],
        tools: ['timer-page', 'challenge-page', 'monthly-page', 'monthly-ranking-page', 'monthly-timer-page',
            'cube-explorer-page', 'insight-page', 'formula-page', 'formula-coll-page', 'formula-method-page',
            'formula-category-page', 'formula-detail-page', 'formula-zbll-page', 'mobile-nav-methods-page',
            'mobile-nav-method-yau-page', 'mobile-nav-method-redux-page', 'mobile-nav-method-ortega-page',
            'forum-page', 'forum-topic-page', 'forum-developer-page'],
        system: ['account-page', 'settings-page', 'about-page', 'formula-favorites-page', 'my-home-page', 'profile-chat-page', 'profile-chat-person-page']
    };
    const sectionByPage = new Map(Object.entries(rootPages).map(([section, page]) => [page, section]));
    for (const [section, pages] of Object.entries(sectionPages)) {
        for (const page of pages) sectionByPage.set(page, section);
    }
    const parentTabs = {
        'competition-detail-page': 'comps-page',
        'pk-result-page': 'search-page',
        'person-page': 'search-page',
        'insight-page': 'mobile-nav-tools-page',
        'cube-explorer-page': 'mobile-nav-tools-page',
        'monthly-page': 'mobile-nav-tools-page',
        'monthly-ranking-page': 'mobile-nav-tools-page',
        'formula-coll-page': 'formula-page',
        'formula-method-page': 'formula-page',
        'formula-category-page': 'formula-page',
        'formula-detail-page': 'formula-page',
        'formula-zbll-page': 'formula-page',
        'mobile-nav-method-yau-page': 'mobile-nav-methods-page',
        'mobile-nav-method-redux-page': 'mobile-nav-methods-page',
        'mobile-nav-method-ortega-page': 'mobile-nav-methods-page',
        'forum-topic-page': 'forum-page',
        'formula-favorites-page': 'formula-page'
    };
    const tabByPage = new Map();
    for (const strip of sectionTabs) {
        for (const button of strip.querySelectorAll('[data-page]')) tabByPage.set(button.dataset.page, button);
    }
    const tabFor = page => tabByPage.get(parentTabs[page] || page);
    const stripFor = page => tabFor(page)?.closest('.mobile-section-tabs');
    const settingsSubpages = new Set(['settings-page', 'about-page', 'forum-developer-page']);
    for (const page of settingsSubpages) sectionByPage.set(page, 'system');

    const floatingActions = [
        ['directory-pk-toggle', '#search-page > .player-directory'],
        ['formula-favorites-float', '.formula-library-grid, .formula-case-list, .formula-detail-top']
    ];
    for (const [id, selector] of floatingActions) {
        const button = document.getElementById(id);
        const observer = new ResizeObserver(entries => {
            const card = entries.find(({ target, contentRect }) => contentRect.width && target.closest('.page-container.active'))?.target;
            if (!card) return;
            const inset = document.documentElement.clientWidth - card.getBoundingClientRect().right;
            button.style.setProperty('--mobile-action-card-inset', inset + 'px');
        });
        document.querySelectorAll(selector).forEach(card => observer.observe(card));
    }

    let currentPage = 'home-page';
    const lastSectionPage = new Map();
    let profileTab = 'profile';
    let homeClock;
    let gesture;
    let coast;
    let continuationFrame;
    let lastScroller;
    // Only vertical displacement controls the dock. Speed is for scroll inertia.
    const sideTiming = { duration: 150, easing: 'cubic-bezier(.22,.48,.36,1)', fill: 'both' };
    let sideMotion;
    function finishSideMotion() {
        if (!sideMotion) return;
        for (const animation of sideMotion) animation.cancel();
        sideMotion = undefined;
        nav.classList.remove('is-side-moving');
    }

    function moveSide(collapsed) {
        if (sideMotion) {
            // Change the rate synchronously. reverse() can advance another frame
            // before its pending playback rate is applied by the browser.
            const shell = sideMotion[0];
            const time = shell.currentTime;
            if (shell.playState !== 'finished') {
                const rate = shell.playbackRate > 0 ? -1 : 1;
                if (time === 0 && rate < 0) {
                    finishSideMotion();
                    return;
                }
                for (const animation of sideMotion) {
                    animation.playbackRate = rate;
                    if (animation.currentTime !== time) animation.currentTime = time;
                }
                return;
            }
            finishSideMotion();
        }
        nav.classList.add('is-side-moving');
        function tween(element, open, closed) {
            return element.animate(collapsed ? [open, closed] : [closed, open], sideTiming);
        }
        const shell = tween(nav,
            {clipPath:'inset(0 0 0 0 round 999px)'},
            {clipPath:'inset(0 0 0 calc(100% - var(--mobile-nav-compact-width)) round 999px)'});
        sideMotion = [
            shell,
            tween(dockIcon, {transform:'var(--open-icon)'}, {transform:'var(--closed-icon)'}),
            tween(actions, {opacity:1}, {opacity:0}),
            tween(topButton, {opacity:0}, {opacity:1}),
            tween(movingEdge, {transform:'translate3d(0,0,0)'},
                {transform:'translate3d(calc(var(--dock-expanded-width) - var(--mobile-nav-compact-width)),0,0)'})
        ];
        shell.onfinish = () => {
            if (sideMotion?.[0] === shell && shell.playState === 'finished') finishSideMotion();
        };
    }

    function setCollapsed(collapsed, animate = true) {
        if (nav.classList.contains('is-collapsed') === collapsed) return;
        const focused = document.activeElement;
        if (animate && !reducedMotion.matches && !nav.hidden) moveSide(collapsed);
        else finishSideMotion();
        nav.classList.toggle('is-collapsed', collapsed);
        actions.inert = collapsed;
        expand.hidden = !collapsed;
        topButton.classList.toggle('is-visible', collapsed);
        topButton.tabIndex = collapsed ? 0 : -1;
        topButton.setAttribute('aria-hidden', String(!collapsed));
        if (collapsed && actions.contains(focused)) expand.focus({ preventScroll: true });
        if (!collapsed && (focused === expand || focused === topButton)) {
            nav.querySelector('[aria-current]')?.focus({ preventScroll: true });
        }
    }

    function positionSectionIndicator(strip) {
        if (strip.hidden || sectionHeader.hidden) return;
        const button = strip.querySelector('[aria-current="page"]');
        if (!button) return;
        const x = button.offsetLeft + 3, width = button.offsetWidth - 6;
        strip.style.setProperty('--mobile-section-underline-x', x + 'px');
        strip.style.setProperty('--mobile-section-underline-width', width + 'px');
    }

    const sectionResizeObserver = new ResizeObserver(entries => {
        for (const { target } of entries) positionSectionIndicator(target.closest('.mobile-section-tabs'));
    });
    for (const strip of [...sectionTabs, homeTabs, profileTabs]) {
        sectionResizeObserver.observe(strip);
        for (const button of strip.querySelectorAll('button')) sectionResizeObserver.observe(button);
    }

    const forumDock = document.getElementById('forum-comment-form');
    const chatDock = document.getElementById('profile-chat-form');
    const timerDock = document.querySelector('#timer-page .timer-bottom-bar');
    let dockRoute, arrivingDock, committingDockRoute = false;
    function animateDock(dock, opening, fadeCompact = false, sourceIcon) {
        if ((dock === chatDock || dock === forumDock)) {
            const fields = dock.querySelector('.forum-composer-fields');
            dock.style.setProperty('--chat-fields-width', fields.getBoundingClientRect().width + 'px');
        }
        if (dock === nav) finishSideMotion();
        const full = getComputedStyle(dock);
        const radius = full.borderTopLeftRadius;
        const width = dock.getBoundingClientRect().width;
        const compactWidth = getComputedStyle(nav).getPropertyValue('--mobile-nav-compact-width').trim();
        const expanded = { width: width + 'px', borderRadius: radius };
        const compact = { width: compactWidth, borderRadius: (dock === chatDock || dock === forumDock) ? "999px" : radius };
        if (dock === nav) {
            expanded.insetInlineEnd = full.insetInlineEnd;
            compact.insetInlineEnd = 'calc((100% - ' + compactWidth + ') / 2)';
        }
        const controls = dock === nav ? [nav.classList.contains('is-collapsed') ? expand : actions] : [...dock.children];
        const options = { duration: fadeCompact ? 310 : opening ? 270 : 220, easing: 'cubic-bezier(.25,.75,.3,1)', fill: 'both' };
        const sizes = opening ? [compact, expanded] : [expanded, compact];
        if (fadeCompact) {
            if (opening) sizes.splice(0, 1, { ...compact, opacity: 0 }, { ...compact, opacity: 1, offset: .32 });
            else sizes.splice(1, 1, { ...compact, opacity: 1, offset: .72 }, { ...compact, opacity: 0 });
        }
        const icons = opening ? [{ opacity: 0 }, { opacity: 0, offset: .3 }, { opacity: 1 }] :
            [{ opacity: 1 }, { opacity: 0, offset: .65 }, { opacity: 0 }];
        dock.classList.add('is-dock-morphing');
        dock.inert = true;
        const opacities = dock === timerDock ? controls.map(control => Number(getComputedStyle(control).opacity)) : [];
        const animation = dock.animate(sizes, options);
        const iconAnimations = controls.map((control, index) => {
            if (dock !== timerDock) return control.animate(icons, options);
            const opacity = opacities[index];
            return control.animate(icons.map(frame => ({...frame, opacity: frame.opacity * opacity})), options);
        });
        const temporaryIcons = [];
        const foldTop = dock===nav && !opening && nav.classList.contains('is-collapsed');
        if (foldTop) {
            const rect=topButton.getBoundingClientRect();
            const center={transform:'translateX('+((innerWidth-rect.width)/2-rect.left)+'px)'};
            topButton.style.zIndex='999';
            topButton.style.pointerEvents='none';
            iconAnimations.push(topButton.animate([{transform:'translateX(0)'}, ...(
                fadeCompact ? [{...center,offset:.72},center] : [center]
            )],options));
        }
        if (dock === nav) {
            // Anchor the grid to the centre and move each icon without resizing its slot.
            const compactOnly = nav.classList.contains('is-collapsed');
            const active = Number(nav.style.getPropertyValue('--mobile-active-slot'));
            const move = (element, from, to) => {
                const frame = x => ({transform:'translate3d('+x+'px,0,0)'});
                const frames = [frame(from), frame(to)];
                if (fadeCompact) frames.splice(1, 0, {...frame(opening ? from : to), offset:opening ? .32 : .72});
                iconAnimations.push(element.animate(frames, options));
            };
            if (!compactOnly) tabs.forEach((button, index) => {
                const dx = ((index + .5) / tabs.length - .5) * (width - 2);
                if (index === active) move(dockIcon, opening ? 0 : dx, opening ? dx : 0);
                else move(button, opening ? -dx : 0, opening ? 0 : -dx);
            });
        } else if (dock === timerDock) {
            const originalProject = dock.querySelector('#timer-bottom-event-icon');
            const project = originalProject.cloneNode(true);
            project.style.fontSize = getComputedStyle(originalProject).fontSize;
            project.removeAttribute('id');
            project.classList.add('dock-project-copy');
            dock.append(project);
            temporaryIcons.push(project);
            const projectFrames = opening
                ? [{ left: '50%', opacity: 0 }, { left: '50%', opacity: 1, offset: .25 }, { left: '30%', opacity: 1 }]
                : [{ left: '30%' }, { left: '50%' }];
            iconAnimations.push(project.animate(projectFrames, options));
            if (opening && sourceIcon) {
                sourceIcon.classList.add('dock-site-copy');
                sourceIcon.style.left = '50%';
                dock.append(sourceIcon);
                temporaryIcons.push(sourceIcon);
                iconAnimations.push(sourceIcon.animate([{ opacity: 1 }, { opacity: 0, offset: .25 }, { opacity: 0 }], options));
            }
        }
        return {
            animation,
            clear() {
                if(foldTop) {
                    topButton.style.removeProperty('z-index');
                    topButton.style.removeProperty('pointer-events');
                }
                animation.cancel();
                for (const icon of iconAnimations) icon.cancel();
                for (const icon of temporaryIcons) icon.remove();
                dock.classList.remove('is-dock-morphing');
                if ((dock === chatDock || dock === forumDock)) dock.style.removeProperty('--chat-fields-width');
                dock.inert = false;
            }
        };
    }

    let homePortrait = false;
    function homeWindowStep(command, signal, timeout) {
        return new Promise(resolve => {
            function done(event) {
                clearTimeout(timer);
                window.removeEventListener(signal, done);
                resolve(Boolean(event));
            }
            const timer = setTimeout(done, timeout);
            window.addEventListener(signal, done);
            window.NBApp.postMessage(command);
        });
    }

    async function rotateHomeCovered(entering, arrive) {
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        const covered = await homeWindowStep('home-cover', 'nb-home-covered', 1400);
        document.body.classList.add('home-rotating');
        try {
            if (entering) {
                homePortrait = innerHeight > innerWidth;
                console.log('NB_APP_THEME:' + JSON.stringify({
                    dark: document.documentElement.dataset.theme === 'dark',
                    hideStatusBar: true, darkStatusIcons: false, darkNavigationIcons: false
                }));
                await frame();
            }
            window.NBApp.postMessage(entering ? 'animal-input' : 'animal-close');
            const portrait = !entering && homePortrait;
            const deadline = performance.now() + 2700;
            let stable = performance.now(), width = innerWidth, height = innerHeight;
            while (performance.now() < deadline) {
                await frame();
                if (width !== innerWidth || height !== innerHeight) {
                    width = innerWidth;
                    height = innerHeight;
                    stable = performance.now();
                }
                if ((height > width) === portrait && performance.now() - stable >= 500) break;
            }
        } finally {
            await arrive(covered);
        }
    }

    function transitionPracticeDock(destination, commit, afterArrival) {
        const rotateHome = window.NBApp?.postMessage && Math.min(screen.width, screen.height) < 600 &&
            (destination === 'my-home-page' || currentPage === 'my-home-page');
        if (desktop.matches || committingDockRoute || (reducedMotion.matches && !rotateHome)) return false;
        if (dockRoute) return true;
        const entering = hiddenPages.has(destination) && !hiddenPages.has(currentPage);
        const leaving = hiddenPages.has(currentPage) && !hiddenPages.has(destination);
        if (!entering && !leaving) return false;
        arrivingDock?.clear();
        arrivingDock = undefined;
        const getDock = page => {
            if (page === chatPage) return chatDock;
            if (page === 'forum-topic-page') return forumDock;
            return page === 'timer-page' && timerTouchLayout.matches ? timerDock : null;
        };
        const enteringWithoutDock = entering && !getDock(destination);
        const leavingWithoutDock = leaving && !getDock(currentPage);
        const from = entering ? nav : getDock(currentPage);
        const to = entering ? getDock(destination) : nav;
        const sourceIcon = entering && to === timerDock ? dockIcon.querySelector('svg').cloneNode(true) : undefined;
        const arrive = async (covered = false) => {
            committingDockRoute = true;
            try {
                commit();
            } finally {
                committingDockRoute = false;
                if (rotateHome) {
                    if (covered) await homeWindowStep('home-reveal', 'nb-home-revealed', 1800);
                    document.body.classList.remove('home-rotating');
                }
                dockRoute = undefined;
            }
            if (enteringWithoutDock || currentPage !== destination ||
                reducedMotion.matches || !to.getClientRects().length) {
                afterArrival?.();
                return;
            }
            const arrival = animateDock(to, true, leavingWithoutDock, sourceIcon);
            arrivingDock = arrival;
            arrival.animation.finished.then(() => {
                if (arrivingDock !== arrival) return;
                arrival.clear();
                arrivingDock = undefined;
                afterArrival?.();
                const pending = arrival.pendingScroll;
                if (pending && !nav.hidden && pending.scroller.isConnected) {
                    reactToDirection(pending.direction, pending.scroller);
                }
            }, () => {});
        };
        const finishDeparture = () => {
            if (!rotateHome) return arrive();
            dockRoute = { rotating: true };
            void rotateHomeCovered(entering, arrive);
        };
        if (rotateHome || leavingWithoutDock || reducedMotion.matches) {
            finishDeparture();
            return true;
        }
        if (!from.getClientRects().length) return false;
        const departure = animateDock(from, false, enteringWithoutDock);
        dockRoute = departure;
        departure.animation.finished.then(() => {
            departure.clear();
            finishDeparture();
        }, () => {
            departure.clear();
            if (dockRoute === departure) dockRoute = undefined;
        });
        return true;
    }

    function pageChanged(page) {
        const wasChat = currentPage === chatPage;
        currentPage = page;
        if (page === homePage.id || page === rootPages.tools)
            document.getElementById(page).classList.add('nav-warm');
        if (wasChat || page === chatPage) window.ProfileChat?.pageChanged(page === chatPage);
        // A tap during expansion must not snap the shell to its final width.
        if (nav.classList.contains('is-collapsed') || hiddenPages.has(page)) finishSideMotion();
        const section = sectionByPage.get(page) || 'home';
        if (sideMotion && !nav.querySelector('[aria-current][data-nav-section="' + section + '"]')) {
            // The newly tapped icon is already in its slot. Only the shell needs to finish.
            sideMotion[1].cancel();
            sideMotion[2].cancel();
        }
        nav.hidden = desktop.matches || hiddenPages.has(page);
        {
            for (const [index, tab] of tabs.entries()) {
                if (tab.dataset.navSection === section) {
                    tab.setAttribute('aria-current', rootPages[section] === page ? 'page' : 'true');
                    nav.style.setProperty('--mobile-active-slot', index);
                } else {
                    tab.removeAttribute('aria-current');
                }
            }
            dockIcon.querySelector('use').setAttribute('href', '#mobile-nav-' + section);
            expand.setAttribute('aria-label', '展开导航 · ' + nav.querySelector('[aria-current]').getAttribute('aria-label'));
        }

        const activeStrip = stripFor(page);
        if (activeStrip?.dataset.section === section && tabByPage.has(page)) {
            lastSectionPage.set(section,page);
        }
        const showHomeTabs = page === homePage.id || page === 'news-page';
        const showProfileTabs = page === profilePage.id || settingsSubpages.has(page);
        sectionHeader.hidden = desktop.matches || (!activeStrip && !showHomeTabs && !showProfileTabs);
        homePage.dataset.homeView ||= 'home';
        homeTabs.hidden = !showHomeTabs;
        if (showHomeTabs) {
            const selected = page === 'news-page' ? 'news' : (homePage.dataset.homeView || 'home');
            for (const button of homeTabs.querySelectorAll('button')) {
                if (button.dataset.homeView === selected) button.setAttribute('aria-current', 'page');
                else button.removeAttribute('aria-current');
            }
        }
        if (!homeTabs.hidden) requestAnimationFrame(() => positionSectionIndicator(homeTabs));
        for (const strip of sectionTabs) {
            strip.hidden = strip !== activeStrip;
            if (strip.hidden) continue;
            for (const button of strip.querySelectorAll('button')) {
                if (button === tabFor(page)) button.setAttribute('aria-current', 'page');
                else button.removeAttribute('aria-current');
            }
            requestAnimationFrame(() => positionSectionIndicator(strip));
        }

        gesture = undefined;
        coast = undefined;
        lastScroller = undefined;
        stopScrollContinuation();
        setCollapsed(false, false);
        if (showProfileTabs || !profileTabs.hidden) syncProfile();
    }

    function preservesParent(from, to) {
        return from.startsWith('mobile-nav-') && !Object.values(rootPages).includes(to);
    }

    function replacesPage(from, to) {
        const strip = stripFor(from);
        return strip && tabByPage.has(from) && tabByPage.has(to) && strip === stripFor(to);
    }

    // Desktop menus still use the cards' click handlers, but have no hub page.
    function isMobileOnlyHub(page) {
        return desktop.matches && page === rootPages.tools;
    }

    function openPage(destination) {
        if (isMobileOnlyHub(destination)) destination = homePage.id;
        if (window.earlyRoute) return window.earlyRoute(destination, () => openPage(destination));
        if (destination === 'home-page') {
            goHome();
        } else if (destination === 'comps-page') openCompsPage(false);
        else if (destination === 'search-page') openSearchPage();
        else if (destination === 'formula-page') {
            navigateTo(destination);
            afterTabPaint(() => window.FormulaFavorites?.refresh());
        } else if (destination === 'account-page') openAccountPage(false);
        else navigateTo(destination);
    }

    function expandDock() {
        gesture = undefined;
        coast = undefined;
        setCollapsed(false);
    }

    function stopScrollContinuation() {
        if (continuationFrame) cancelAnimationFrame(continuationFrame);
        continuationFrame = undefined;
    }

    function continueInterruptedScroll(momentum) {
        const tappedAt = performance.now();
        if (!momentum?.speed || tappedAt - momentum.time > 120 || reducedMotion.matches) return;

        const { scroller } = momentum;
        const limit = scroller.scrollHeight - scroller.clientHeight;
        const decay = .006;
        let previousTop = scroller.scrollTop;
        let previousTime = tappedAt;
        let lastNativeMove = tappedAt;
        let speed = Math.min(8, momentum.speed) * Math.exp(-decay * (tappedAt - momentum.time));
        let position = previousTop;
        let continuing = false;

        // A new touch can cancel the compositor's fling immediately or after a few frames.
        // Give native motion priority and only fill in a gap while it still has momentum.
        function advance(now) {
            continuationFrame = undefined;
            if (nav.hidden || !scroller.isConnected) return;
            const top = scroller.scrollTop;
            if (top < previousTop || top >= limit) return;

            if (top > previousTop) {
                const measuredSpeed = (top - previousTop) / Math.max(8, now - lastNativeMove);
                speed = Math.min(8, measuredSpeed);
                lastNativeMove = now;
                position = top;
                continuing = false;
                if (now - tappedAt >= 180) return;
            } else if (continuing || (now - lastNativeMove >= 32 && speed > .12)) {
                const elapsed = Math.min(now - (continuing ? previousTime : lastNativeMove), 34);
                const remaining = Math.exp(-decay * elapsed);
                position = Math.min(limit, position + speed * (1 - remaining) / decay);
                speed *= remaining;
                continuing = true;
                if (speed < .035) return;
                scroller.scrollTo({ top: position, behavior: 'instant' });
            } else if (now - lastNativeMove >= 45) {
                return;
            }

            previousTime = now;
            previousTop = scroller.scrollTop;
            continuationFrame = requestAnimationFrame(advance);
        }
        continuationFrame = requestAnimationFrame(advance);
    }

    function expandFromTap() {
        if (!nav.classList.contains('is-collapsed')) return;
        const momentum = coast;
        expandDock();
        stopScrollContinuation();
        continueInterruptedScroll(momentum);
    }

    expand.addEventListener('click', expandFromTap);
    expand.addEventListener('pointerdown', event => {
        if (event.pointerType === 'touch' && event.isPrimary) requestAnimationFrame(expandFromTap);
    });
    expand.addEventListener('touchstart', event => {
        if (event.touches.length === 1) expandFromTap();
    }, { passive: true });
    // The compact target moves away during this touch; suppress its synthetic click.
    expand.addEventListener('touchend', event => event.preventDefault(), { passive: false });

    function scrollToTop() {
        stopScrollContinuation();
        const scroller = lastScroller;
        expandDock();
        const options = { top: 0, behavior: reducedMotion.matches ? 'instant' : 'smooth' };
        if (scroller && scroller !== document.scrollingElement) scroller.scrollTo(options);
        window.scrollTo(options);
    }
    topButton.addEventListener('click', scrollToTop);
    topButton.addEventListener('touchstart', event => {
        event.preventDefault();
        scrollToTop();
    }, { passive: false });

    for (const tab of tabs) {
        const selectTab = () => {
            const section = tab.dataset.navSection;
            const destination = lastSectionPage.get(section) || rootPages[section];
            if (destination === currentPage) {
                window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
                return;
            }
            openPage(destination);
        };
        const schedule = () => {
            if (!nav.hidden && !actions.inert) selectTab();
        };
        // Switch sections on contact. A tap on the active section still scrolls
        // to the top on release, and keyboard activation keeps the click path.
        let switchedOnPress = false;
        tab.addEventListener('pointerdown', event => {
            switchedOnPress = false;
            if (event.pointerType !== 'touch' || !event.isPrimary || event.defaultPrevented ||
                nav.hidden || actions.inert || tab.hasAttribute('aria-current')) return;
            switchedOnPress = true;
            event.preventDefault();
            stopScrollContinuation();
            schedule();
        });
        tab.addEventListener('pointercancel', () => { switchedOnPress = false; });
        tab.addEventListener('click', event => {
            const alreadyHandled = switchedOnPress && event.detail !== 0;
            switchedOnPress = false;
            if (!alreadyHandled) schedule();
        });
    }
    function selectHomeTab(selected) {
        if (!selected || selected.hasAttribute('aria-current')) return;
        if (currentPage === 'news-page') {
            homePage.dataset.homeView = 'home';
            openPage(homePage.id);
            return;
        }
        homeTabs.querySelector('[aria-current]')?.removeAttribute('aria-current');
        selected.setAttribute('aria-current', 'page');
        homePage.dataset.homeView = selected.dataset.homeView;
        if (selected.dataset.homeView === 'news') window.loadHomeNews?.();
        positionSectionIndicator(homeTabs);
        window.scrollTo({ top: 0, behavior: 'instant' });
    }
    homeTabs.addEventListener('click', event => selectHomeTab(event.target.closest('[data-home-view]')));

    // 资讯 is a view inside the home page. 全部动态 has a separate page and history entry.
    function backFromHomeNews() {
        if (desktop.matches || currentPage !== homePage.id || homePage.dataset.homeView !== 'news') return false;
        stopScrollContinuation();
        expandDock();
        selectHomeTab(homeTabs.querySelector('[data-home-view="home"]'));
        return true;
    }

    // The dock already commits on pointerdown. Do not replay a second click on release.
    for (const bar of (window.PointerEvent ? [sectionHeader] : [actions, sectionHeader])) {
        const tapSlop = bar === actions ? 14 : 10;
        let dockTap;
        bar.addEventListener('touchstart', event => {
            const button = event.target.closest('button:is([data-nav-section],[data-home-view],[data-page],[data-profile-tab])');
            const touch = event.touches[0];
            dockTap = button && event.touches.length === 1
                ? { button, id: touch.identifier, x: touch.clientX, y: touch.clientY } : undefined;
        }, { passive: true });
        bar.addEventListener('touchcancel', () => { dockTap = undefined; }, { passive: true });
        bar.addEventListener('touchmove', event => {
            if (!dockTap) return;
            const point = event.touches[0];
            if (event.touches.length !== 1 || Math.hypot(point.clientX - dockTap.x, point.clientY - dockTap.y) > tapSlop) {
                dockTap = undefined;
            }
        }, { passive: true });
        bar.addEventListener('touchend', event => {
            const tap = dockTap;
            dockTap = undefined;
            if (!tap || bar.inert || (bar === actions && nav.inert) || !event.cancelable || tap.button.closest("[hidden]") || event.touches.length) return;
            const touch = [...event.changedTouches].find(point => point.identifier === tap.id);
            if (!touch || Math.hypot(touch.clientX - tap.x, touch.clientY - tap.y) > tapSlop) return;
            event.preventDefault();
            tap.button.click();
        }, { passive: false });
    }

    sectionHeader.addEventListener('click', event => {
        const destination = event.target.closest('[data-page]')?.dataset.page;
        if (!destination || destination === currentPage) return;
        if (!window.earlyRoute && tabFor(currentPage)?.dataset.page === destination && historyStack.at(-1)?.id === destination) {
            goBack();
            return;
        }
        openPage(destination);
    });

    function getScroller(target) {
        const page = target.closest?.('.page-container.active');
        if (!page || target.closest('textarea, input, select, dialog, #ce-history, [role="dialog"], .edit-score-popup, .inline-picker-menu')) return;
        for (let element = target; element && page.contains(element); element = element.parentElement) {
            if (element.scrollHeight - element.clientHeight > 2 && /^(auto|scroll)$/.test(getComputedStyle(element).overflowY)) {
                return element === page ? page : undefined;
            }
        }
        return document.scrollingElement;
    }

    // Android can see direction changes before WebView delivers coalesced touchmoves.
    window.nbDockDirection = direction => {
        if (!gesture || gesture.onRail || nav.hidden || dockRoute) return;
        gesture.nativeDirection = direction;
        gesture.travel = 0;
        reactToDirection(direction, gesture.scroller);
    };

    function reactToDirection(direction, scroller) {
        if (dockRoute) return;
        if (arrivingDock) {
            arrivingDock.pendingScroll = { direction, scroller };
            return;
        }
        if (direction < 0) {
            setCollapsed(false);
        } else if (!nav.classList.contains('is-collapsed') && (sideMotion || scroller.scrollTop < (gesture?.scrollLimit ?? (scroller.scrollHeight - scroller.clientHeight)) - 1)) {
            lastScroller = scroller;
            setCollapsed(true);
        }
    }

    document.addEventListener('touchstart', event => {
        if (nav.contains(event.target)) return;
        stopScrollContinuation();
        gesture = undefined;
        coast = undefined;
        if (nav.hidden || event.touches.length !== 1) return;
        const onRail = !!event.target.closest?.('#home-athlete-list');
        const scroller = getScroller(event.target);
        if (!scroller) return;
        const touch = event.touches[0];
        gesture = { travel: 0, onRail, startX: touch.clientX, startY: touch.clientY, id: touch.identifier, x: touch.clientX, y: touch.clientY, direction: 0,
            time: event.timeStamp, speed: 0, scroller,
            scrollLimit: scroller.scrollHeight - scroller.clientHeight };
    }, { capture: true, passive: true });

    document.addEventListener('touchmove', event => {
        if (!gesture || event.touches.length !== 1) return;
        const touch = event.touches[0];
        if (touch.identifier !== gesture.id) return;
        if (gesture.onRail) {
            const dx = Math.abs(touch.clientX - gesture.startX);
            const dy = Math.abs(touch.clientY - gesture.startY);
            if (Math.max(dx, dy) < 4) return;
            if (dx >= dy) { gesture = undefined; return; }
            gesture.onRail = false;
        }
        const delta = gesture.y - touch.clientY;
        const sideways = Math.abs(gesture.x - touch.clientX);
        gesture.x = touch.clientX;
        gesture.y = touch.clientY;
        const elapsed = Math.max(8, event.timeStamp - gesture.time);
        gesture.time = event.timeStamp;
        if (Math.abs(delta) <= sideways) {
            gesture.direction = gesture.speed = 0;
            return;
        }
        const direction = Math.sign(delta);
        const speed = Math.abs(delta) / elapsed;
        if (direction !== gesture.direction) {
            gesture.speed = speed;
        } else {
            gesture.speed = .55 * speed + .45 * gesture.speed;
        }
        gesture.direction = direction;
        if (gesture.nativeDirection) return;
        const closing = arrivingDock?.pendingScroll ? arrivingDock.pendingScroll.direction > 0 : nav.classList.contains('is-collapsed');
        // Ignore subpixel reversals, but allow a short deliberate counter-swipe.
        const travel = gesture.travel + delta;
        gesture.travel = closing ? Math.min(0, travel) : Math.max(0, travel);
        if (Math.abs(gesture.travel) >= (sideMotion ? 2 : 3)) {
            gesture.travel = 0;
            reactToDirection(direction, gesture.scroller);
        }
    }, { capture: true, passive: true });

    function finishGesture(event) {
        if (gesture?.direction === 1 && [...event.changedTouches].some(touch => touch.identifier === gesture.id)) {
            const { scroller } = gesture;
            const time = performance.now();
            coast = {
                scroller,
                position: scroller.scrollTop,
                time,
                speed: event.timeStamp - gesture.time < 45 && gesture.speed > .65 ? gesture.speed * .75 : 0
            };
        }
        gesture = undefined;
    }
    document.addEventListener('touchend', finishGesture, { capture: true, passive: true });
    document.addEventListener('touchcancel', finishGesture, { capture: true, passive: true });

    document.addEventListener('scroll', event => {
        if (!coast || nav.hidden) return;
        const scroller = event.target === document ? document.scrollingElement : event.target;
        if (scroller !== coast.scroller) return;
        const now = performance.now();
        const elapsed = now - coast.time;
        const top = scroller.scrollTop;
        if (elapsed > 120 || top < coast.position) {
            coast = undefined;
            return;
        }
        if (top === coast.position) return;
        const speed = (top - coast.position) / Math.max(8, elapsed);
        coast.speed = coast.speed ? .7 * speed + .3 * coast.speed : speed;
        coast.position = top;
        coast.time = now;
    }, { capture: true, passive: true });

    document.addEventListener('wheel', event => {
        stopScrollContinuation();
        coast = undefined;
        if (nav.hidden || event.ctrlKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
        const direction = Math.sign(event.deltaY);
        if (!arrivingDock && nav.classList.contains('is-collapsed') === (direction > 0)) return;
        const scroller = getScroller(event.target);
        if (scroller) reactToDirection(direction, scroller);
    }, { passive: true });

    function mountToolCards() {
        const grid = document.querySelector('.mobile-tools-grid');
        const cards = ['.modern-timer', '.modern-challenge', '.modern-monthly'].map(selector => {
            const card = document.querySelector('#home-page ' + selector).cloneNode(true);
            const period = card.querySelector('[data-modern-month-period]');
            if (period) {
                period.removeAttribute('id');
                const date = new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
                period.textContent = date.slice(0,7).replace('-', ' / ');
            }
            return card;
        });
        grid.prepend(...cards);
        document.querySelector('.mobile-home-shortcuts').append(
            ...cards.map(card => card.cloneNode(true))
        );
    }

    async function renderHomeSummary() {
        if (homeSummary.hidden) return;
        try {
            await loadHomeLedger();
        } catch (error) {
            if (!homeSummary.hidden) homeSummary.querySelector('[data-home-cash]').textContent = '暂时无法载入';
            return;
        }
        if (homeSummary.hidden) return;
        const ledger = window.MyHomeFeed;
        const state = ledger.preview();
        homeSummary.querySelector('[data-home-cash]').textContent = ledger.formatMoney(state.cash);
        const {practice, monthly} = state.timerIncome;
        const income = state.animalIncome + state.cropIncome + practice + monthly;
        homeSummary.querySelector('[data-home-income]').textContent = ledger.formatMoney(income);
        homeSummary.querySelector('[data-home-feed]').textContent = ledger.formatFeed(state.feed) + ' 袋';
        function renderRows(selector, rows) {
            homeSummary.querySelector(selector).replaceChildren(...rows.map(([name, value]) => {
                const row = document.createElement('li');
                const quantity = document.createElement('strong');
                quantity.textContent = value;
                row.append(name, quantity);
                return row;
            }));
        }
        function list(selector, entries, income, empty) {
            const rows = entries.filter(([, n]) => n > 0).map(([name, n, unit]) => [name, n + unit]);
            if (!rows.length) rows.push([empty, '']);
            rows.push(['收益', ledger.formatMoney(income)]);
            renderRows(selector, rows);
        }
        list('.mobile-home-animals', ledger.animalKinds.map(id =>
            [ledger.animals[id].name, ledger.living(state, id), ' 只']), state.animalIncome, '目前没有饲养动物');
        list('.mobile-home-crops', Object.entries(ledger.crops).map(([id, crop]) =>
            [crop.name, state.plots.reduce((n, p) => n + (p?.id === id && p.dry < 3 ? p.size : 0), 0), ' 株']),
            state.cropIncome, '目前没有种植农作物');
        renderRows('.mobile-home-other', [
            ['练习', ledger.formatMoney(practice)],
            ['月赛', ledger.formatMoney(monthly)]
        ]);
    }

    function afterTabPaint(work) {
        const page = currentPage, tab = profileTab;
        requestAnimationFrame(() => setTimeout(() => {
            if (page === currentPage && tab === profileTab) work();
        }, 0));
    }

    function syncProfile() {
        const visible = currentPage === profilePage.id;
        const showSettingsParent = settingsSubpages.has(currentPage);
        profilePage.dataset.mobileProfileTab = visible ? profileTab : '';
        profileTabs.hidden = !visible && !showSettingsParent;
        for (const button of profileButtons) {
            if (button.dataset.profileTab === (showSettingsParent ? 'settings' : profileTab)) button.setAttribute('aria-current', 'page');
            else button.removeAttribute('aria-current');
        }
        profilePanel.hidden = !visible || profileTab === 'profile';
        homeSummary.hidden = !visible || profileTab !== 'home';
        messages.hidden = !visible || profileTab !== 'messages';
        enterHome.hidden = homeSummary.hidden;
        for (const [tab, { page, placeholder }] of profilePages) {
            const embedded = visible && profileTab === tab;
            if (embedded === page.classList.contains('mobile-profile-embedded')) continue;
            page.classList.toggle('mobile-profile-embedded', embedded);
            if (embedded) {
                profilePanel.append(page);
                afterTabPaint(() => {
                    if (tab === 'favorites') void window.FormulaFavorites.renderPage();
                    else if (typeof recoverAccountDeveloperAccess === 'function') void recoverAccountDeveloperAccess();
                });
            } else {
                placeholder.after(page);
            }
        }
        if (!homeSummary.hidden && !homeClock) {
            afterTabPaint(renderHomeSummary);
            homeClock = setInterval(renderHomeSummary, 60000);
        } else if (homeSummary.hidden && homeClock) {
            clearInterval(homeClock);
            homeClock = undefined;
        }
        if (!profileTabs.hidden) requestAnimationFrame(() => positionSectionIndicator(profileTabs));
    }

    function selectProfileTab(tab) {
        if (profileTab === tab) return;
        profileTab = tab;
        syncProfile();
    }

    profileTabs.addEventListener('click', event => {
        const button = event.target.closest('[data-profile-tab]');
        if (!button) return;
        const tab = button.dataset.profileTab;
        if (currentPage !== profilePage.id) {
            profileTab = tab;
            openAccountPage(false);
            return;
        }
        selectProfileTab(tab);
        window.scrollTo({ top: 0, behavior: 'instant' });
    });
    // Track the tallest visible action above the dock, including dynamically shown buttons.
    const dockObstacles = [...document.querySelectorAll('.forum-new-topic,#pk-floating-bar,#formula-favorites-float,#directory-pk-toggle')];
    function reserveActions() {
        const height = Math.max(0,...dockObstacles.map(el =>
            el.offsetHeight && getComputedStyle(el).position === 'fixed' ? el.offsetHeight : 0));
        const style = document.documentElement.style;
        if (style.getPropertyValue('--mobile-action-height') !== height+'px')
            style.setProperty('--mobile-action-height',height+'px');
    }
    if (window.ResizeObserver) {
        const observer = new ResizeObserver(reserveActions);
        dockObstacles.forEach(el => observer.observe(el));
    }
    window.addEventListener('resize',reserveActions);
    reserveActions();

    desktop.addEventListener('change', () => {
        if (isMobileOnlyHub(currentPage)) {
            homePage.dataset.homeView = 'home';
            openPage(homePage.id);
        } else {
            pageChanged(currentPage);
        }
    });
    window.MobileNavigation = { openPage, pageChanged, backFromHomeNews, isMobileOnlyHub, preservesParent, replacesPage, transitionPracticeDock };
    reducedMotion.addEventListener('change', () => {
        if (!reducedMotion.matches) return;
        finishSideMotion();
        stopScrollContinuation();
    });
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && !homeSummary.hidden) renderHomeSummary();
    });
    window.addEventListener('storage', event => {
        if (!homeSummary.hidden && (event.key === window.TimerRewards?.key || event.key === null)) renderHomeSummary();
    });
    mountToolCards();
    pageChanged(document.querySelector('.page-container.active')?.id || homePage.id);
})();
