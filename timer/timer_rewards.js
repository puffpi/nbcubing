(() => {
    'use strict';

    // Timer and the home summary share this wallet without loading the 3D scene.
    const key = 'nbCubeFrontierFarmV3';
    const receiptKey = key + ':expandedRewardsSettled';
    const baseStartingCash = 1_000;
    const dayMs = 86_400_000;
    const rewardRules = [
        ['333', '三阶', 4], ['222', '二阶', 1], ['444', '四阶', 8], ['555', '五阶', 16],
        ['666', '六阶', 32], ['777', '七阶', 48], ['333bf', '三盲', 16], ['333oh', '单手', 6],
        ['clock', '魔表', 4], ['minx', '五魔方', 16], ['pyram', '金字塔', 4], ['skewb', '斜转', 4],
        ['sq1', 'SQ1', 8], ['fto', 'FTO', 8], ['444bf', '四盲', 80], ['555bf', '五盲', 160]
    ];
    // These events had no price in the original V3 wallet.
    const expandedProjects = new Set(['333oh', '333bf', '444bf', '555bf']);
    const monthlyMultiplier = 3;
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

    function historyValue(history, saved, rounds = new Set()) {
        const paid = new Set(saved?.paidMonthlyRounds ?? []);
        let balance = 0;
        for (const [project, records] of Object.entries(history ?? {})) {
            // A new wallet starts with all history. Existing balances already
            // include the old events, even if the user spent the money.
            if (saved && !expandedProjects.has(project.replace(/^smart-/, ''))) continue;
            const amount = reward(project);
            if (!amount || !Array.isArray(records)) continue;
            for (const record of records) {
                if (!isValid(record)) continue;
                const id = record.monthlyRoundId;
                if (id) {
                    if (paid.has(id) || String(id).startsWith('test-')) continue;
                    // Only completed rounds are copied to Timer. Count each
                    // valid attempt, then remember the round once for retries.
                    rounds.add(id);
                }
                balance = add(balance, id ? amount * monthlyMultiplier : amount);
            }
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

    // A still-open older build can reserialize the farm without new fields.
    // Keep a local fallback separate from both the farm and Timer history.
    function hasReceipt() {
        try { return localStorage.getItem(receiptKey) === '1'; }
        catch { return false; }
    }

    function write(state) {
        try {
            localStorage.setItem(key, JSON.stringify(state));
            unsaved = null;
        } catch {
            unsaved = state;
            return;
        }
        // The primary marker and the balance were saved atomically above.
        if (state.expandedRewardsSettled && !hasReceipt()) {
            try { localStorage.setItem(receiptKey, '1'); }
            catch { /* The wallet itself still records the settlement. */ }
        }
    }

    function update(change) {
        return navigator.locks ? navigator.locks.request(key, change) : Promise.resolve(change());
    }

    // Unredeemed V3 credits predating the split were all practice income.
    // Keep today's breakdown even after the farm has consumed the cash queue.
    function incomeForDay(saved, day) {
        const income = saved?.timerIncome;
        if (!income) return { day, practice:count(saved?.practiceCredits?.[day]), monthly:0 };
        return income.day === day
            ? { day, practice:count(income.practice), monthly:count(income.monthly) }
            : { day, practice:0, monthly:0 };
    }

    function enqueue(saved, day, amount) {
        const credits = saved.practiceCredits ??= {};
        credits[day] = add(count(credits[day]), amount);
    }

    // Snapshot before Timer can append or clear rows. Recheck the marker
    // under the same lock as farm transactions, including other tabs.
    function settleHistory(history, now = Date.now(), change) {
        const prior = read();
        if (!change && prior?.expandedRewardsSettled && !unsaved) return;
        const rounds = new Set();
        const pending = !prior?.expandedRewardsSettled && !hasReceipt()
            ? historyValue(history, prior, rounds) : 0;
        if (!change && !prior && !pending) return;
        return update(() => {
            let saved = read();
            const migrated = !saved?.expandedRewardsSettled;
            if (migrated) {
                const amount = pending && !hasReceipt() ? pending : 0;
                if (!saved) {
                    saved = { version: 3, practiceBase: add(baseStartingCash, amount) };
                } else if (amount) {
                    // Settle offline days first. This back payment is historical,
                    // so it must not inflate today's practice or monthly totals.
                    const day = localDay(now);
                    saved.timerIncome = incomeForDay(saved, day);
                    enqueue(saved, day, amount);
                }
                if (amount && rounds.size) (saved.paidMonthlyRounds ??= []).push(...rounds);
                saved.expandedRewardsSettled = true;
            }
            if (change) return change(saved, migrated);
            if (migrated || unsaved) write(saved);
        });
    }

    function credit(history, amount, now, roundId) {
        const day = localDay(now);
        return settleHistory(history, now, (saved, migrated) => {
            if (roundId) {
                // Cross-tab sync and a delayed Timer save can replay the same round.
                const paid = saved.paidMonthlyRounds ??= [];
                if (paid.includes(roundId)) {
                    if (migrated) write(saved);
                    return;
                }
                paid.push(roundId);
            }
            const source = roundId ? 'monthly' : 'practice';
            const income = incomeForDay(saved, day);
            income[source] = add(income[source], amount);
            saved.timerIncome = income;
            enqueue(saved, day, amount);
            write(saved);
        });
    }

    function record(history, project, record, now = Date.now()) {
        const amount = reward(project);
        if (!amount || !isValid(record) || record.monthlyRoundId || recorded.has(record)) return;
        recorded.add(record);
        return credit(history, amount, now);
    }

    function recordMonthly(history, row, attempts, now = Date.now()) {
        if (!row.id || row.id.startsWith('test-') || attempts.length !== row.attempt_count ||
            attempts.some(a => a.penalty === 'DNS')) return;
        const amount = attempts.filter(isValid).length * reward(row.event_id) * monthlyMultiplier;
        if (amount) return credit(history, amount, now, row.id);
    }

    window.TimerRewards = {
        key, receiptKey, baseStartingCash, rewardRules, count, add, localDay, historyValue,
        read, write, update, settleHistory, record, recordMonthly, incomeForDay, get dirty() { return !!unsaved; }
    };
})();
