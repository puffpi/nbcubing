const ChallengeTimerSync = (() => {
    const choices = [
        ['top', '同步上屏玩家'],
        ['bottom', '同步下屏玩家'],
        ['none', '不同步']
    ];

    function selectedSide() {
        const value = uiSettings.chalTimerSyncSide;
        return choices.some(([side]) => side === value) ? value : 'bottom';
    }

    function renderSettings(title, body, confirm) {
        title.textContent = '同步成绩到 Timer 列表';
        const selected = selectedSide();
        body.innerHTML = `
            <div class="chal-handicap-choices chal-sync-choices" role="radiogroup" aria-labelledby="chal-settings-title">
                ${choices.map(([side, label]) => `<label><input type="radio" name="chal-timer-sync-side" value="${side}" ${side === selected ? 'checked' : ''}>${label}</label>`).join('')}
            </div>`;
        confirm.onclick = () => {
            uiSettings.chalTimerSyncSide = body.querySelector('input:checked')?.value ?? selected;
            saveTimerOptionsOnly();
            closeChalSettings();
        };
    }

    function record(event, tokens, result, smart = false) {
        if (!result || !Number.isFinite(result.rawMs) || result.rawMs < 0) return;
        loadTimerData();
        if (!timerDataLoaded) return;
        addNbTimerSolve({
            rawMs: result.rawMs,
            penalty: result.penalty ?? '',
            ...(smart && { smartAborted: result.penalty === 'DNF', smartCubeBrand: result.brand }),
            timestamp: getNowFormatted(),
            scramble: tokens.join(' '),
            challengeSource: true
        }, smart ? 'smart-' + event : event);
        saveTimerData();
    }

    return { selectedSide, renderSettings, record };
})();
