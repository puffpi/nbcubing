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
        const data = await response.json();
        const valid = arrayDatasets.has(name)
            ? Array.isArray(data) && data.length > 0
            : data && typeof data === 'object' && !Array.isArray(data) && Object.keys(data).length > 0;
        if (!valid) throw new Error('数据格式错误：' + name);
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
        const local = new URL('data/' + name, globalThis.location.href);
        const cache = await Promise.resolve().then(() => globalThis.caches?.open(cacheName)).catch(() => null);
        const save = cache ? response => { void cache.put(local.href, response).catch(() => {}); } : null;

        if (globalThis.navigator?.onLine !== false) {
            try {
                return await fetchDataset(remoteRoot + name, name, name === 'persons.json' ? 8000 : 4500, save, 'no-store');
            } catch {
                // A network error or an invalid response must still reach the offline sources.
            }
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
