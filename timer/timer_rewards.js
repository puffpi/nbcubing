(() => {
    'use strict';

    // Timer scores earn credit even if the 3D page is never opened. Only
    // the first solve needs the old history, before the new row is inserted.
    const key = 'nbCubeFrontierFarmV3';
    const baseStartingCash = 1_000;
    const dayMs = 86_400_000;
    const rewardRules = [
        ['333', '三阶', 4], ['222', '二阶', 1], ['444', '四阶', 8], ['555', '五阶', 16],
        ['666', '六阶', 32], ['777', '七阶', 48], ['pyram', '金字塔', 4], ['skewb', '斜转', 4],
        ['minx', '五魔方', 16], ['sq1', 'SQ1', 8], ['clock', '魔表', 4], ['fto', 'FTO', 8]
    ];
    const rewards = new Map(rewardRules.map(([id, , amount]) => [id, amount]));
    const recorded = new WeakSet();
    const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
    const add = (a, b) => Math.min(Number.MAX_SAFE_INTEGER, a + b);

    function reward(project) {
        const base = project.replace(/^smart-/, '');
        return rewards.get(base.startsWith('fto-') ? 'fto' : base) ?? 0;
    }

    function isValid(record) {
        return record && Number.isFinite(record.rawMs) && record.rawMs > 0 &&
            record.penalty !== 'DNF' && record.penalty !== 'DNS' && !record.smartAborted;
    }

    function historyValue(history) {
        let balance = 0;
        for (const [project, records] of Object.entries(history ?? {})) {
            const amount = reward(project);
            if (!amount || !Array.isArray(records)) continue;
            for (const record of records) if (isValid(record)) balance = add(balance, amount);
        }
        return balance;
    }

    function localDay(time) {
        const date = new Date(time);
        return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / dayMs);
    }

    let unsaved;
    function read() {
        if (unsaved) return unsaved;
        try {
            const saved = JSON.parse(localStorage.getItem(key));
            return saved?.version === 3 ? saved : null;
        } catch {
            return null;
        }
    }

    function write(state) {
        try {
            localStorage.setItem(key, JSON.stringify(state));
            unsaved = null;
        } catch {
            unsaved = state;
        }
    }

    function update(change) {
        return navigator.locks ? navigator.locks.request(key, change) : Promise.resolve(change());
    }

    function record(history, project, record, now = Date.now()) {
        const amount = reward(project);
        if (!amount || !isValid(record) || recorded.has(record)) return;
        recorded.add(record);
        const initial = read() ? baseStartingCash : add(baseStartingCash, historyValue(history));
        const day = localDay(now);
        return update(() => {
            const saved = read() || { version: 3, practiceBase: initial };
            // Keep one total per day for offline settlement and daily income.
            const credits = saved.practiceCredits ??= {};
            credits[day] = add(count(credits[day]), amount);
            write(saved);
        });
    }

    window.TimerRewards = {
        key, baseStartingCash, rewardRules, count, add, localDay, historyValue,
        read, write, update, record, get dirty() { return !!unsaved; }
    };
})();
