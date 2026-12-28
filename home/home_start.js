// Navigation and home cards are usable before the remaining controllers arrive.
(() => {
    const home = document.getElementById('home-page');
    const tools = document.getElementById('mobile-nav-tools-page');
    const pending = document.createElement('section');
    pending.id = 'startup-pending';
    pending.className = 'page-container';
    pending.innerHTML = '<div role="status"><span class="loading-text"><span class="spinner" aria-hidden="true"></span>载入中...</span></div>';
    home.after(pending);
    let resume;
    function show(page, id) {
        document.querySelector('.page-container.active')?.classList.remove('active');
        page.classList.add('active');
        window.MobileNavigation?.pageChanged(id);
        if (window.scrollY) window.scrollTo(0, 0);
    }
    function select(id, action) {
        resume = null;
        if (id === home.id || id === tools.id) return show(document.getElementById(id), id);
        resume = action;
        pending.setAttribute('aria-busy', 'true');
        show(pending, id);
    }
    function hold(e) {
        const el = e.target.closest('[onclick],.home-athlete-links a[href="#person-page"],[data-profile-tab]');
        if (!el || el.closest('#mobile-site-nav')) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (el.matches('.profile-chat-top-back')) {
            home.dataset.homeView = 'home';
            select(home.id);
            return;
        }
        resume = () => el.click();
        pending.setAttribute('aria-busy','true');
        if (!el.closest('dialog')) {
            document.querySelector('.page-container.active')?.classList.remove('active');
            pending.classList.add('active');
        }
    }
    document.addEventListener('click',hold,true);
    window.earlyRoute = select;
    window.addEventListener('site-ready', () => {
        document.removeEventListener('click',hold,true);
        delete window.earlyRoute;
        if (pending.classList.contains('active')) {
            pending.classList.remove('active');
            home.classList.add('active');
        }
        pending.remove();
        resume?.();
    }, {once:true});
    home.classList.add('active');
    // A cached document may predate the theme controller.
    Promise.resolve(window.siteTheme?.ready).then(window.finishBootMeter, window.finishBootMeter);

    // Start feature downloads after the browser has had a chance to paint the homepage.
    function loadFeatures() {
        const template = document.getElementById('site-features');
        const critical = document.getElementById('home-critical');
        const navStyle = document.querySelector('link[href^="navigation/mobile_navigation.css"]');
        // Request the large controller alongside its small dependencies while retaining script execution order.
        const controller = template.content.querySelector('script[src^="main.js"]');
        const preload = document.createElement('link');
        preload.rel = 'preload';
        preload.as = 'script';
        preload.href = controller.getAttribute('src');
        preload.fetchPriority = 'high';
        document.head.append(preload);
        const assets = [];
        let failed = false;
        for (const source of template.content.children) {
            const style = source.tagName === 'LINK';
            const node = document.createElement(style ? 'link' : 'script');
            assets.push(new Promise(resolve => {
                node.onload = () => {
                    resolve();
                };
                node.onerror = () => {
                    if (source.hasAttribute("data-required") || source === controller || source.getAttribute('href')?.startsWith('style.css')) failed = true;
                    console.warn('资源加载失败', source.getAttribute(style ? 'href' : 'src'));
                    resolve();
                };
            }));
            if (style) {
                node.rel = 'stylesheet';
                node.href = source.getAttribute('href');
                navStyle.before(node);
            } else {
                node.async = false;
                if (source === controller) node.fetchPriority = 'high';
                node.src = source.getAttribute('src');
                document.body.append(node);
            }
        }
        template.remove();
        Promise.all(assets).then(() => {
            if (failed) {
                const status = document.querySelector('#startup-pending [role="status"]');
                status.innerHTML = '部分页面未能加载，<a href="">重新加载</a>';
                status.parentElement.setAttribute('aria-busy', 'false');
                return;
            }
            critical.remove();
            document.dispatchEvent(new Event('nb-feature-ready'));
        });
    }
    requestAnimationFrame(() => setTimeout(loadFeatures, 0));
})();