/* Read-only adapters for the analysis page. NB Timer arrays run newest first,
   while analysis, plain text and the PB workbook all run oldest first. */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.AnalysisSources = api;
})(globalThis, function () {
    'use strict';

    function records(rows, core, newestFirst) {
        if (!Array.isArray(rows)) throw Error('成绩分组的记录格式无效。');
        const result = rows.map((row, index) => {
            const record = core.record(row);
            if (!record || row.penalty && !['+2', 'DNF', 'DNS'].includes(row.penalty)) {
                throw Error('第 ' + (index + 1) + ' 条成绩无效，请检查成绩数值与判罚。');
            }
            return record;
        });
        return newestFirst ? result.reverse() : result;
    }

    function fromHistory(history, core) {
        if (!history || typeof history !== 'object' || Array.isArray(history)) throw Error('无法读取成绩分组。');
        return Object.entries(history).map(([key, rows]) => {
            if (!key.trim()) throw Error('文件中的项目名称为空。');
            return { key, records: records(rows, core, true) };
        }).filter(group => group.records.length);
    }

    function single(rows) {
        return { assignable: true, groups: [{key: '', records: rows}] };
    }

    function fromJSON(text, core) {
        let data;
        try { data = JSON.parse(text); }
        catch { throw Error('JSON 格式无法读取，请检查文件是否完整。'); }
        if (Array.isArray(data) || Array.isArray(data?.records)) {
            // Keep the previous chronological format. Legacy NB exports may
            // contain a newest-first array without the NB Timer envelope.
            const rows = records(Array.isArray(data) ? data : data.records, core, false);
            const first = core.parseDate(rows[0]?.timestamp), last = core.parseDate(rows.at(-1)?.timestamp);
            if (first && last && first > last) rows.reverse();
            return single(rows);
        }
        if (data?.format !== 'nb-timer-results' || data.version !== 1 || !['all','group'].includes(data.scope)) {
            throw Error('请选择 NB Timer 导出的 JSON 成绩文件。');
        }
        const groups = fromHistory(data.groups, core);
        if (data.scope === 'group' && Object.keys(data.groups).length !== 1) throw Error('单组成绩文件的分组信息无效。');
        return {groups};
    }

    async function readFile(file, core, dc, isCancelled = () => false) {
        let data;
        const database = dc && await dc.isDatabase(file);
        if (isCancelled()) return;
        if (database) {
            const result = await dc.readDatabase(file, {isCancelled});
            if (isCancelled()) return;
            data = {groups: fromHistory(result.groups, core), skipped: result.skipped.length};
        } else {
            const header = (await file.slice(0, 1024).text()).trimStart();
            if (isCancelled()) return;
            if (/\.json$/i.test(file.name) || header.startsWith('{') || header.startsWith('[')) {
                const text = await file.text();
                if (isCancelled()) return;
                data = fromJSON(text.trimStart(), core);
            } else if (dc && (/DCTimer/i.test(header) || header.includes('\u0000'))) {
                data = single(records(await dc.readDcTimerFile(file, {isCancelled}), core, false));
            } else {
                data = single(core.parseTimes(await file.text()));
            }
        }
        if (!data.groups[0]?.records.length) throw Error(data.skipped ? '数据库中没有支持的项目。' : '文件内没有成绩。');
        return {...data, filename:file.name};
    }

    return {fromHistory, readFile, single};
});
