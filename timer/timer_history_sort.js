(() => {
    'use strict';

    const storageKey = 'nbTimerKeepHistorySort';
    const fields = { single: 'effectiveMs', stat1: 'stat1Ms', stat2: 'stat2Ms' };

    // Sort only indices. Short sessions finish during the click, while very
    // large sessions yield between sorted runs and bounded merge steps.
    function* buildOrder(records, field) {
        const n = records.length, batch = 4096;
        const values = new Float64Array(n);
        let ids = new Uint32Array(n);
        const compare = (a, b) => values[a] - values[b] || a - b;
        for (let lo = 0; lo < n; lo += batch) {
            const end = Math.min(n, lo + batch);
            for (let i = lo; i < end; i++) {
                const value = records[i][field];
                values[i] = Number.isFinite(value) ? value : Infinity;
                ids[i] = i;
            }
            ids.subarray(lo, end).sort(compare);
            if (end === n && lo === 0) return ids;
            yield;
        }
        let scratch = new Uint32Array(n);
        for (let width = batch; width < n; width *= 2) {
            for (let lo = 0; lo < n; lo += width * 2) {
                const mid = Math.min(lo + width, n), end = Math.min(mid + width, n);
                let a = lo, b = mid;
                for (let j = lo; j < end; j++) {
                    // Take the left run first on equal times, including DNF.
                    scratch[j] = b >= end || (a < mid && values[ids[a]] <= values[ids[b]]) ? ids[a++] : ids[b++];
                    if ((j + 1) % batch === 0) yield;
                }
            }
            [ids, scratch] = [scratch, ids];
        }
        return ids;
    }

    window.createTimerHistorySort = onChange => {
        const dialog = document.getElementById('timer-sort-dialog');
        const keep = dialog.querySelector('input');
        let mode = 'default';
        let group, source, version, pending;
        const orders = new Map();
        try { keep.checked = localStorage.getItem(storageKey) === 'true'; } catch {}

        keep.addEventListener('change', () => {
            try { localStorage.setItem(storageKey, String(keep.checked)); } catch {}
        });
        function select(next) {
            if (dialog.open) dialog.close();
            if (next !== mode) {
                mode = next;
                onChange();
            }
        }
        dialog.addEventListener('click', event => {
            const next = event.target.closest('button[data-sort]')?.dataset.sort;
            if (next) select(next);
        });

        return {
            get mode() { return mode; },
            // The keep option applies only to group changes within one visit.
            reset() { select('default'); },
            setGroup(key) {
                if (key !== group && !keep.checked) mode = 'default';
                group = key;
            },
            open() {
                const menu = document.getElementById('timer-more-dropdown');
                if (dialog.open) return;
                menu.style.display = 'none';
                dialog.querySelector('[data-sort="stat1"]').textContent = document.getElementById('header-stat1').textContent;
                dialog.querySelector('[data-sort="stat2"]').textContent = document.getElementById('header-stat2').textContent;
                for (const option of dialog.querySelectorAll('[data-sort]')) {
                    const selected = option.dataset.sort === mode;
                    option.classList.toggle('active', selected);
                    option.setAttribute('aria-pressed', String(selected));
                }
                dialog.showModal();
            },
            order(records, revision, ready) {
                clearTimeout(pending);
                if (records !== source || revision !== version) {
                    orders.clear();
                    source = records;
                    version = revision;
                }
                if (mode === 'default') return ready(null);
                if (orders.has(mode)) return ready(orders.get(mode));

                const task = buildOrder(records, fields[mode]);
                function run() {
                    const deadline = performance.now() + 8;
                    do {
                        const step = task.next();
                        if (step.done) {
                            orders.set(mode, step.value);
                            ready(step.value);
                            return;
                        }
                    } while (performance.now() < deadline);
                    pending = setTimeout(run, 0);
                }
                run();
            }
        };
    };
})();
