// A profile shows today's Cubing China sums, independent of the historical Ningbo records.
(() => {
    'use strict';

    const cacheKey = 'nb-profile-sums-v1';
    const cache = new Map();
    const snapshots = new Map();
    let bundled;
    const pending = new Map();
    const ttl = 6 * 60 * 60 * 1000;
    const positive = n => Number.isSafeInteger(n) && n > 0;

    const complete = ranks => ['single', 'average'].every(type =>
        ['country', 'continent', 'world'].every(scope => {
            const result = ranks?.[type]?.[scope];
            return positive(result?.rank) && positive(result.sum);
        }));

    // Keep a bounded fallback for visitors outside the daily roster, including across page reloads.
    function savedRanks(id) {
        if (cache.has(id)) return cache.get(id);
        try {
            const saved = JSON.parse(localStorage.getItem(cacheKey))?.[id];
            if (complete(saved?.data)) return saved;
        } catch { /* Private browsing or a damaged cache. */ }
    }

    function remember(id, data) {
        const entry = { data, time: Date.now() };
        cache.set(id, entry);
        if (cache.size > 64) cache.delete(cache.keys().next().value);
        try {
            let entries;
            try { entries = JSON.parse(localStorage.getItem(cacheKey)); } catch { /* Rebuild. */ }
            const recent = Object.entries(entries || {}).filter(([key]) => key !== id).slice(-63);
            localStorage.setItem(cacheKey, JSON.stringify(Object.fromEntries([...recent, [id, entry]])));
        } catch { /* The in-memory copy remains available. */ }
    }

    // An older cached wca_data.json can load before the new bundled copy on first upgrade.
    async function readBundled() {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3500);
        try {
            const response = await fetch('data/wca_data.json?nb-local=1', { signal: controller.signal });
            if (!response.ok) return;
            for (const player of await response.json()) {
                const id = player.person?.wca_id;
                if (id && complete(player.sum_of_ranks) && !snapshots.has(id)) snapshots.set(id, player.sum_of_ranks);
            }
        } catch { /* Continue with the public profile endpoint. */ }
        finally { clearTimeout(timeout); }
    }

    async function fetchRanks(id) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);
        try {
            const response = await fetch('https://wca-api.cubing.com/person/' + encodeURIComponent(id), {
                credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const { person, sumOfRanks } = await response.json();
            if (person?.wcaId !== id || !complete(sumOfRanks)) throw new Error('Invalid sum of ranks');
            remember(id, sumOfRanks);
            return sumOfRanks;
        } finally {
            clearTimeout(timeout);
            pending.delete(id);
        }
    }

    function showRanks(body, ranks, iso) {
        body.replaceChildren();
        const columns = [['country', 'NR'], ['continent', getContinentRankPrefix(iso)], ['world', 'WR']];
        for (const [type, label] of [['single', '单次'], ['average', '平均']]) {
            const row = body.insertRow();
            const badge = document.createElement('span');
            badge.className = 'type-badge';
            badge.textContent = label;
            row.insertCell().append(badge);
            for (const [key, prefix] of columns) {
                const { rank, sum } = ranks[type][key];
                const total = document.createElement('span');
                total.className = 'ad-overall-sum';
                total.textContent = sum;
                const place = document.createElement('span');
                place.className = 'ad-overall-rank';
                if (rank <= 100) place.classList.add('ad-top100');
                place.textContent = prefix + ' ' + rank;
                row.insertCell().append(total, place);
            }
        }
    }

    function useSnapshot(card, data) {
        const id = card.dataset.wcaId;
        const ranks = data.find(p => p.person?.wca_id === id)?.sum_of_ranks;
        if (complete(ranks)) snapshots.set(id, ranks);
        if (!snapshots.has(id)) return false;
        showRanks(card.querySelector('tbody'), snapshots.get(id), card.dataset.iso);
        return true;
    }

    // A background dataset refresh can finish after a cached profile has already opened.
    window.addEventListener('nb-public-update', ({ detail }) => {
        if (detail?.name !== 'wca_data.json') return;
        document.querySelectorAll('.ad-overall[data-wca-id]').forEach(card => useSnapshot(card, detail.data));
    });

    window.renderProfileOverall = async (root, person, before = null) => {
        root.querySelector(':scope > .ad-overall')?.remove();
        const id = person?.wca_id;
        if (!/^\d{4}[A-Z]{4}\d{2}$/.test(id)) return;
        const card = document.createElement('section');
        card.className = 'card ad-overall';
        card.dataset.wcaId = id;
        card.dataset.iso = person.country_iso2 || '';
        card.innerHTML = `
            <h3>全项目综合排名</h3>
            <div class="table-responsive">
                <table aria-label="全项目综合排名">
                    <thead><tr>
                        <th scope="col">类型</th>
                        <th scope="col">地区<wbr>排名总和</th>
                        <th scope="col">洲际<wbr>排名总和</th>
                        <th scope="col">世界<wbr>排名总和</th>
                    </tr></thead>
                    <tbody></tbody>
                </table>
            </div>`;
        root.insertBefore(card, before);
        const body = card.querySelector('tbody');
        if (useSnapshot(card, allCubersData)) return;
        const saved = savedRanks(id);
        if (saved) {
            showRanks(body, saved.data, person.country_iso2);
            if (Date.now() - saved.time < ttl) return;
        } else {
            showTableStatus(body, '');
        }
        if (allCubersData.some(p => p.person?.wca_id === id)) {
            bundled ??= readBundled();
            await bundled;
            if (!card.isConnected || useSnapshot(card, allCubersData)) return;
        }
        if (!pending.has(id)) pending.set(id, fetchRanks(id));
        pending.get(id).then(data => {
            if (card.isConnected && !snapshots.has(id)) showRanks(body, data, person.country_iso2);
        }, () => {
            if (card.isConnected && !saved && !snapshots.has(id)) showTableStatus(body, '综合排名暂时无法读取', false);
        });
    };
})();
