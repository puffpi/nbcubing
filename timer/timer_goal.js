(() => {
    const page = document.getElementById('timer-page');
    const triggers = page.querySelectorAll('.timer-goal-trigger');
    const dialog = document.getElementById('timer-goal-dialog');
    const announcement = document.getElementById('timer-goal-announcement');
    const project = document.getElementById('timer-goal-project');
    const form = document.getElementById('timer-goal-form');
    const input = document.getElementById('timer-goal-count');
    const status = document.getElementById('timer-goal-status');
    const progress = document.querySelector('#timer-goal-progress progress');
    const start = document.getElementById('timer-goal-start');
    const clear = document.getElementById('timer-goal-clear');
    const storageKey = 'nbTimerTrainingGoals';
    const presets = form.querySelectorAll('[data-goal-preset]');
    const steps = form.querySelectorAll('[data-goal-step]');

    function loadGoals() {
        try {
            return new Map(Object.entries(JSON.parse(localStorage.getItem(storageKey)) || {}).filter(([, goal]) =>
                goal && Number.isInteger(goal.target) && goal.target >= 1 && goal.target <= Number(input.max) &&
                Number.isInteger(goal.count) && goal.count >= 0 && goal.count <= goal.target));
        } catch {
            return new Map();
        }
    }

    let goals = loadGoals();
    let renderedKey;
    let renderedGoal;

    function persist() {
        try {
            localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(goals)));
        } catch {
            // Keep the current goal usable when browser storage is unavailable.
        }
    }

    function render() {
        const key = getTimerHistoryKey();
        const goal = goals.get(key);
        if (renderedKey === key && renderedGoal === goal) return;
        renderedKey = key;
        renderedGoal = goal;

        const complete = goal && goal.count === goal.target;
        const fraction = goal ? `${goal.count}/${goal.target}` : '';
        for (const trigger of triggers) {
            const icon = trigger.querySelector('svg');
            const badge = trigger.querySelector('.timer-goal-badge');
            icon.toggleAttribute('hidden', Boolean(goal));
            badge.hidden = !goal;
            badge.classList.toggle('is-stacked', fraction.length > 5);
            badge.classList.toggle('is-complete', Boolean(complete));
            badge.querySelector('[data-goal-count]').textContent = goal?.count ?? '';
            badge.querySelector('[data-goal-target]').textContent = goal?.target ?? '';
            trigger.setAttribute('aria-label', goal ? `训练目标，${complete ? '已达成，' : ''}${goal.count} / ${goal.target} 把` : '训练目标');
        }
        clear.hidden = !goal;
        start.textContent = goal ? '开始新目标' : '开始目标';
        if (goal) {
            status.textContent = `${complete ? '目标已达成' : '当前进度'} ${goal.count}/${goal.target}`;
            progress.max = goal.target;
            progress.value = goal.count;
        } else {
            status.textContent = '等待设定目标';
            progress.max = 1;
            progress.value = 0;
        }
    }

    function open() {
        if (!page.classList.contains('active') || timerState !== 'IDLE' ||
            (currentTimerMode === 'smart' && ['INSPECTION', 'SOLVING'].includes(timerSmartAttempt.phase))) return;
        render();
        const projectIcon = document.getElementById('timer-bottom-event-icon').cloneNode(true);
        projectIcon.removeAttribute('id');
        projectIcon.removeAttribute('style');
        projectIcon.setAttribute('aria-hidden', 'true');
        const projectName = document.createElement('span');
        projectName.textContent = document.getElementById('timer-event-name').textContent.trim();
        project.replaceChildren(projectIcon, projectName);
        input.value = goals.get(getTimerHistoryKey())?.target ?? 12;
        syncControls();
        dialog.showModal();
    }
    for (const trigger of triggers) trigger.addEventListener('click', open);

    form.addEventListener('submit', event => {
        event.preventDefault();
        const target = input.valueAsNumber;
        if (!Number.isInteger(target) || !input.checkValidity()) return;
        goals.set(getTimerHistoryKey(), { target, count: 0 });
        persist();
        render();
        announcement.textContent = '';
        dialog.close();
    });

    clear.addEventListener('click', () => {
        goals.delete(getTimerHistoryKey());
        persist();
        render();
        announcement.textContent = '';
        dialog.close();
    });

    function syncControls() {
        for (const button of steps) {
            button.disabled = Number(button.dataset.goalStep) < 0
                ? input.valueAsNumber <= Number(input.min)
                : input.valueAsNumber >= Number(input.max);
        }
        for (const preset of presets) {
            preset.setAttribute('aria-pressed', String(input.valueAsNumber === Number(preset.dataset.goalPreset)));
        }
    }
    input.addEventListener('input', syncControls);
    for (const button of steps) {
        button.addEventListener('click', () => {
            if (Number(button.dataset.goalStep) < 0) input.stepDown();
            else input.stepUp();
            syncControls();
        });
    }
    for (const preset of presets) {
        preset.addEventListener('click', () => {
            input.value = preset.dataset.goalPreset;
            syncControls();
        });
    }
    dialog.querySelector('[data-goal-close]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('pointerdown', event => {
        dialog.dataset.dismiss = String(event.target === dialog);
    });
    dialog.addEventListener('click', event => {
        if (event.target === dialog && dialog.dataset.dismiss === 'true') dialog.close();
    });
    for (const type of ['keydown', 'keyup']) dialog.addEventListener(type, event => event.stopPropagation());

    function closeOutsideTimer() {
        if (dialog.open && !page.classList.contains('active')) dialog.close();
        if (page.classList.contains('active')) render();
    }
    new MutationObserver(closeOutsideTimer).observe(page, { attributes: true, attributeFilter: ['class'] });
    addEventListener('storage', event => {
        if (event.key !== storageKey && event.key !== null) return;
        goals = loadGoals();
        render();
    });

    window.NbTimerGoal = {
        render,
        record(key) {
            const goal = goals.get(key);
            if (!goal || goal.count >= goal.target) return;
            const count = goal.count + 1;
            goals.set(key, { target: goal.target, count });
            persist();
            render();
            if (key === getTimerHistoryKey() && count === goal.target) {
                announcement.textContent = `训练目标已达成：${count} 把`;
            }
        }
    };

    render();
})();
