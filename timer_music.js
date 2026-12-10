(() => {
    const page = document.getElementById('timer-page');
    const triggers = page.querySelectorAll('[aria-controls="timer-music-dialog"]');
    const dialog = document.getElementById('timer-music-dialog');
    let pressedOutside = false;

    function isOutside(event) {
        const { left, right, top, bottom } = dialog.getBoundingClientRect();
        return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
    }

    function openMusicDialog() {
        if (timerState !== 'IDLE' || dialog.open) return;
        if (currentTimerMode === 'smart' && ['INSPECTION', 'SOLVING'].includes(timerSmartAttempt.phase)) return;
        dialog.showModal();
    }
    for (const trigger of triggers) trigger.addEventListener('click', openMusicDialog);
    dialog.addEventListener('pointerdown', event => {
        pressedOutside = event.target === dialog && isOutside(event);
    });
    dialog.addEventListener('click', event => {
        const link = event.target.closest('a[data-music-platform]');
        if (link && !event.defaultPrevented && window.nbOpenMusicPlatform?.(link.dataset.musicPlatform)) event.preventDefault();
        if (link || (pressedOutside && event.target === dialog && isOutside(event))) dialog.close();
        pressedOutside = false;
    });
})();
