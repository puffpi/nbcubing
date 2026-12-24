// Shared parser for the worker and WebViews without worker support.
(() => {
'use strict';
function normalizeRemotePersonHistory(personData, chineseCompsById) {
    if (!personData || !personData.results || typeof personData.results !== 'object') return null;
    const history = {};
    for (const [competitionId, events] of Object.entries(personData.results)) {
        if (!events || typeof events !== 'object') continue;
        const competition = chineseCompsById.get(competitionId);
        const year = competitionId.match(/(?:19|20)\d{2}$/)?.[0] || '';
        for (const [eventId, rounds] of Object.entries(events)) {
            if (!Array.isArray(rounds)) continue;
            for (const round of rounds) {
                const solves = Array.isArray(round.solves?.[0])
                    ? round.solves[0]
                    : Array.isArray(round.solves) && typeof round.solves[0] === 'string'
                        ? round.solves[0].trim().split(/\s+/)
                        : (Array.isArray(round.solves) ? round.solves : []);
                (history[eventId] ||= []).push({
                    date: competition?.startDate || year,
                    comp: competition?.name || competitionId,
                    round: round.round || '',
                    pos: round.position,
                    single: Number(round.best) || 0,
                    average: Number(round.average) || 0,
                    ...Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`v${i + 1}`, Number(solves[i]) || 0]))
                });
            }
        }
    }
    for (const rounds of Object.values(history)) rounds.sort((a, b) => a.date.localeCompare(b.date));
    return Object.keys(history).length ? history : null;
}


async function parse(blob, competitions) {
    const data = JSON.parse(await blob.text());
    return competitions ? normalizeRemotePersonHistory(data, competitions) : data;
}

if (typeof document === 'undefined') {
    self.onmessage = async ({data}) => {
        try {
            self.postMessage({value: await parse(data.blob, data.competitions)});
        } catch (error) {
            self.postMessage({error: error.message});
        }
    };
    return;
}

const url = document.currentScript.src;
window.readProfileData = async (response, competitions) => {
    const blob = await response.blob();
    if (!window.Worker || location.protocol === 'file:' || (!competitions && blob.size < 256 * 1024)) {
        return parse(blob, competitions);
    }
    // A Blob can be shared without detaching the fallback input.
    let worker, timer;
    try {
        worker = new Worker(url);
        const result = await new Promise(resolve => {
            timer = setTimeout(() => resolve(null), 15000);
            worker.onerror = worker.onmessageerror = () => resolve(null);
            worker.onmessage = event => resolve(event.data);
            worker.postMessage({blob, competitions});
        });
        if (result?.error) throw new SyntaxError(result.error);
        if (result) return result.value;
    } catch (error) {
        if (error instanceof SyntaxError) throw error;
    } finally {
        clearTimeout(timer);
        worker?.terminate();
    }
    return parse(blob, competitions);
};
})();
