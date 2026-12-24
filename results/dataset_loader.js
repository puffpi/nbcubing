(() => {
    'use strict';

    const remoteRoot = 'https://raw.githubusercontent.com/puffpi/nbcubing/HEAD/data/';
    const cacheName = 'nb-public-datasets-v1';
    const objectDatasets = new Set(['history_data.json', 'timer_china_ranks.json']);
    const arrayDatasets = new Set([
        'wca_data.json', 'competitions_zh.json', 'persons.json', 'person_countries.json'
    ]);

    async function readDataset(response, name) {
        if (!response?.ok) throw new Error('数据不可用：' + name);
        const background = name === 'history_data.json' || name === 'timer_china_ranks.json';
        const data = background && globalThis.readProfileData
            ? await globalThis.readProfileData(response) : await response.json();
        const valid = arrayDatasets.has(name)
            ? Array.isArray(data) && data.length > 0
            : data && typeof data === 'object' && !Array.isArray(data) && Object.keys(data).length > 0;
        if (!valid || (name === 'wca_data.json' && !data.every(p => p?.person?.wca_id && p.personal_records)) || (name === 'competitions_zh.json' && !data.every(c => c?.id && c.startDate)) || (name === 'history_data.json' && !Object.values(data).every(events => events && Object.values(events).every(Array.isArray)))) throw new Error('数据格式错误：' + name);
        return data;
    }

    async function fetchDataset(url, name, timeout, save, cacheMode) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeout);
        try {
            const response = await fetch(url, { signal: controller.signal, cache: cacheMode });
            const copy = response.ok && save ? response.clone() : null;
            let data;
            try {
                data = await readDataset(response, name);
            } catch (error) {
                if (copy) void copy.body?.cancel().catch(() => {});
                throw error;
            }
            if (copy) save(copy);
            return data;
        } finally {
            clearTimeout(timer);
        }
    }

    async function load(name) {
        if (!arrayDatasets.has(name) && !objectDatasets.has(name)) throw new Error('未知数据文件：' + name);
        // A worker resolves relative URLs from results/, the page from the site root.
        const base = typeof document === 'undefined' ? '../data/' : 'data/';
        const local = new URL(base + name, globalThis.location.href);
        const cache = await Promise.resolve().then(() => globalThis.caches?.open(cacheName)).catch(() => null);
        const save = cache ? response => { void cache.put(local.href, response).catch(() => {}); } : null;

        if (['wca_data.json','history_data.json','competitions_zh.json'].includes(name)) {
            // Keep one validated snapshot per public file. Never replace it on network failure.
            const bundled = new URL(local);
            bundled.searchParams.set('nb-local', '1');
            const initial = (async () => {
                if (cache) {
                    try { return await readDataset(await cache.match(local.href), name); }
                    catch { /* cold cache */ }
                }
                return fetchDataset(bundled.href, name, 8000, null, 'default');
            })();
            let current, pending, checked = 0;
            function refresh() {
                if (pending) return pending;
                if (globalThis.navigator?.onLine === false) return Promise.reject(new Error('offline'));
                checked = Date.now();
                pending = fetchDataset(remoteRoot + name, name, 15000, save, 'no-cache')
                    .finally(() => { pending = null; });
                return pending;
            }
            const latest = refresh();
            current = await Promise.any([initial, latest]);
            const apply = data => {
                if (data === current || JSON.stringify(data) === JSON.stringify(current)) return;
                current = data;
                window.dispatchEvent(new CustomEvent('nb-public-update', {detail:{name,data}}));
            };
            latest.then(data => setTimeout(() => apply(data), 0), () => {});
            const check = () => {
                if (!document.hidden && !pending && Date.now() - checked >= 300000)
                    refresh().then(apply, () => {});
            };
            setInterval(check, 60000);
            document.addEventListener('visibilitychange', check);
            window.addEventListener('online', () => { checked = 0; check(); });
            return current;
        }
        if (globalThis.navigator?.onLine !== false) {
            try { return await fetchDataset(remoteRoot + name, name, name === 'persons.json' ? 8000 : 4500, save, 'no-store'); }
            catch { /* try offline sources */ }
        }
        if (cache) {
            try {
                return await readDataset(await cache.match(local.href), name);
            } catch {
                // A missing or unreadable cache entry is equivalent to a cache miss.
            }
        }

        // The Android asset handler skips its legacy network probe for this request.
        local.searchParams.set('nb-local', '1');
        return fetchDataset(local.href, name, 8000, save, 'default');
    }

    globalThis.NbDatasets = { load };
})();
