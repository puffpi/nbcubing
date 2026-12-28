(() => {
    'use strict';
    const trigger = document.getElementById('theme-picker');
    const modal = document.getElementById('cube-appearance-modal');
    const options = document.getElementById('cube-appearance-options');
    if (!trigger || !modal || !options || !window.siteTheme) return;
    // Installed with the settings UI, outside the startup path. Only the visible view fades.
    const root = document.documentElement;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    let currentFade, fallbackTimer;
    siteTheme.transition = (commit, dark) => {
        if (document.hidden || reducedMotion.matches || root.classList.contains('site-starting')) {
            commit();
            return;
        }
        if (!document.startViewTransition) {
            // Older browsers can still fade the page and glass surfaces without animating cached fields.
            clearTimeout(fallbackTimer);
            root.classList.add('theme-color-fade');
            commit();
            fallbackTimer = setTimeout(() => root.classList.remove('theme-color-fade'), 500);
            return;
        }
        // Both snapshots should show the selected label and hex value, without overlapping text.
        render();
        window.dispatchEvent(new CustomEvent('site-theme-preview', {detail: {dark}}));
        root.classList.add('theme-switching');
        const fade = currentFade = document.startViewTransition(commit);
        // A new interaction should never have to wait for the old screenshot to disappear.
        const interrupt = () => fade.skipTransition();
        const inputs = ['pointerdown', 'keydown', 'wheel'];
        for (const event of inputs) document.addEventListener(event, interrupt, {capture:true, passive:true});
        const cleanup = () => {
            for (const event of inputs) document.removeEventListener(event, interrupt, true);
            if (currentFade !== fade) return;
            currentFade = null;
            root.classList.remove('theme-switching');
        };
        fade.ready.catch(() => {}); // Skipping a snapshot still runs the update callback.
        fade.finished.then(cleanup, cleanup);
        return fade.updateCallbackDone;
    };

    trigger.disabled = false;
    const labels = { system: '跟随系统', light: '浅色模式', dark: '深色模式' };
    const icons = {
        system: '<rect x="2" y="4" width="20" height="14" rx="2.5"/><path d="M8 21h8m-4-3v3"/><path fill="currentColor" stroke="none" d="M12 7a4 4 0 0 1 0 8z"/><circle cx="12" cy="11" r="4"/>',
        light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
        dark: '<path d="M20.8 14.2A9 9 0 0 1 9.8 3.2a9 9 0 1 0 11 11Z"/><path d="M17 3v6m-3-3h6"/>'
    };
    function render() {
        const choice = siteTheme.preference;
        document.getElementById('theme-label').textContent = labels[choice];
        for (const button of options.querySelectorAll('[data-theme-choice]')) {
            const selected = choice === button.dataset.themeChoice;
            button.classList.toggle('active', selected);
            button.setAttribute('aria-pressed', String(selected));
        }
    }
    trigger.addEventListener('click', () => {
        modal.classList.remove('timer-settings-context');
        document.getElementById('cube-appearance-title').textContent = '深色模式';
        options.replaceChildren();
        for (const [key, label] of Object.entries(labels)) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'cube-appearance-option';
            button.dataset.themeChoice = key;
            button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7">' + icons[key] + '</svg>';
            button.append(label);
            button.onclick = () => {
                closeCubeAppearanceModal();
                trigger.focus({preventScroll:true});
                siteTheme.select(key);
            };
            options.append(button);
        }
        render();
        modal.hidden = false;
        options.querySelector('.active').focus({preventScroll:true});
    });
    window.addEventListener('site-theme-change', render);
    render();
})();
