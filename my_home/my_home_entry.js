(() => {
    'use strict';

    // Keep navigation and audio activation in the click path. The WebGL
    // controller is downloaded only when the 3D page actually becomes active.
    const page = document.getElementById('my-home-page');
    const ui = selector => page.querySelector(selector);
    const rotateLandscape = () => page.toggleAttribute('data-rotated',
        matchMedia('(pointer: coarse) and (orientation: portrait)').matches);
    const isOpen = () => page.classList.contains('active');
    const showLoading = (text = '载入中...', retry = false) => {
        page.removeAttribute('data-scene-ready');
        ui('.my-home-load-cover').inert = false;
        const panel = ui('.my-home-loading');
        panel.querySelector('[data-my-home-load-status]').textContent = text;
        panel.querySelector('.timer-import-spinner').hidden = retry;
        panel.querySelector('button').hidden = !retry;
    };

    const entry = window.MyHomeEntry = { isOpen, showLoading, rotateLandscape };
    let visit = 0;
    let wasOpen = false;

    const musicButton = ui('.my-home-music');
    const musicTrack = 'music/lofi_study.mp3';
    const musicPreferenceKey = 'nb-my-home-music-enabled';
    let activeMusic = null;
    let musicStartTimer;
    let musicEnabled = true;
    try {
        musicEnabled = localStorage.getItem(musicPreferenceKey) !== 'false';
    } catch {}
    function stopMusic() {
        const player = activeMusic;
        activeMusic = null;
        clearTimeout(musicStartTimer);
        musicButton.removeAttribute('aria-busy');
        musicButton.setAttribute('aria-pressed', 'false');
        if (!player) return;
        player.pause();
        player.removeAttribute('src');
        player.load();
    }
    function startMusic(fromButton = false) {
        if (activeMusic) return;
        const player = new Audio();
        activeMusic = player;
        player.loop = true;
        player.volume = .38;
        musicButton.setAttribute('aria-busy', 'true');
        const onFailure = () => {
            if (player !== activeMusic) return;
            stopMusic();
            if (fromButton) entry.scene?.notify('音乐暂时无法播放，点音乐按钮可重试');
        };
        player.addEventListener('error', onFailure, { once: true });
        player.addEventListener('pause', () => {
            if (player === activeMusic && player.paused) stopMusic();
        });
        musicStartTimer = setTimeout(onFailure, 10000);
        player.src = musicTrack;
        player.play().then(() => {
            if (player !== activeMusic) return;
            clearTimeout(musicStartTimer);
            musicButton.removeAttribute('aria-busy');
            musicButton.setAttribute('aria-pressed', 'true');
        }, onFailure);
    }
    musicButton.addEventListener('click', () => {
        if (activeMusic?.paused && !musicButton.hasAttribute('aria-busy')) stopMusic();
        musicEnabled = !activeMusic;
        try { localStorage.setItem(musicPreferenceKey, String(musicEnabled)); } catch {}
        if (musicEnabled) startMusic(true);
        else stopMusic();
    });

    async function enter() {
        const current = ++visit;
        rotateLandscape();
        if (!entry.scene) {
            showLoading();
            try {
                await loadOptionalScript('my_home/my_home.js?v=2.42.0-rewards1', () => !!entry.scene);
            } catch (error) {
                if (current === visit && isOpen()) {
                    showLoading('暂时无法载入 3D 场景', true);
                    console.warn('家园脚本加载失败', error);
                }
                return;
            }
        }
        // The user can exit or re-enter while the first download is pending.
        if (current === visit && isOpen()) void entry.scene.enter();
    }

    ui('.my-home-loading button').addEventListener('click', () => {
        if (entry.scene) entry.scene.retry();
        else void enter();
    });
    function syncPage() {
        const open = isOpen();
        if (open === wasOpen) return;
        wasOpen = open;
        document.body.classList.toggle('my-home-open', open);
        if (open) {
            if (musicEnabled) startMusic();
            void enter();
        } else {
            visit++;
            stopMusic();
            entry.scene?.pause();
            for (const dialog of page.querySelectorAll('dialog[open]')) dialog.close();
        }
    }
    new MutationObserver(syncPage).observe(page, { attributes: true, attributeFilter: ['class'] });
    entry.open = () => {
        if (isOpen()) return;
        navigateTo(page.id, true);
        syncPage();
    };
    syncPage();
})();
