(() => {
    'use strict';

    const storageKey = 'nbTimerKeepHistorySort';
    const fields = { single: 'effectiveMs', stat1: 'stat1Ms', stat2: 'stat2Ms' };

    window.createTimerHistorySort = onChange => {
        const dialog = document.getElementById('timer-sort-dialog');
        const keep = dialog.querySelector('input');
        let mode = 'default';
        let group;
        try { keep.checked = localStorage.getItem(storageKey) === 'true'; } catch {}

        keep.addEventListener('change', () => {
            try { localStorage.setItem(storageKey, String(keep.checked)); } catch {}
        });
        dialog.addEventListener('click', event => {
            const next = event.target.closest('button[data-sort]')?.dataset.sort;
            if (!next) return;
            dialog.close();
            if (next !== mode) {
                mode = next;
                onChange();
            }
        });

        return {
            get mode() { return mode; },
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
            order(records) {
                const field = fields[mode];
                const values = Float64Array.from(records, record => {
                    const value = record[field];
                    return Number.isFinite(value) ? value : Infinity;
                });
                return records.map((_, index) => index).sort((a, b) => values[a] - values[b] || a - b);
            }
        };
    };
})();
