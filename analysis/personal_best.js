/* PERSONAL BEST is built entirely from the active analysis source, never from an account. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(() => require('./analysis.js'));
    else root.PersonalBest = factory(() => root.DiscoveryCore);
})(globalThis, function (core) {
    'use strict';

    const order = [
        '222', '333', '333oh', '444', '555', '666', '777', '888', '999', '101010', '111111',
        '121212', '131313', 'clock', 'minx', 'pyram', 'skewb', 'sq1', 'fto', '333fm',
        'smart-333', '333ft', 'relay2-4', 'relay2-5', 'relay2-6', 'relay2-7',
        '333bf', '444bf', '555bf'
    ];
    const byProject = ({key}) => order.includes(key) ? order.indexOf(key) : order.length;
    const digits = n => String(n).padStart(2, '0');
    const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const sequenceKey = 'nbPersonalBestExport';
    let lastExport, busy = false;

    function displayTime(ms) {
        const seconds = Math.floor(ms / 1000);
        const prefix = seconds >= 60 ? Math.floor(seconds / 60) + ':' + digits(seconds % 60) : String(seconds);
        return prefix + '.' + String(ms % 1000).padStart(3, '0');
    }

    function projectName({key, name}) {
        if (/^relay2-[4-7]$/.test(key)) return '2-' + key.at(-1) + '阶连拧';
        if (key === 'smart-333') return '三阶（智能）';
        return name || key || '未指定项目';
    }

    // Records are supplied oldest first. A PB belongs to the solve that completed the window.
    // NB Timer truncates averages to integer milliseconds; ties keep the first achievement.
    function progression(records, values, count) {
        let best = Infinity;
        const history = [];
        for (let i = count - 1; i < records.length; i++) {
            const ms = Math.floor(values[i]);
            if (!Number.isFinite(ms) || ms <= 0 || ms >= best) continue;
            best = ms;
            const date = core().parseDate(records[i].timestamp);
            const day = date ? Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000 + 25569 : null;
            let cube = records[i].cube || '';
            for (let j = i - count + 1; cube && j < i; j++) {
                if (records[j].cube !== cube) cube = '';
            }
            history.push({time:displayTime(ms), cube, day});
        }
        return history.reverse();
    }

    function tables(groups) {
        const current = [], previous = [];
        const {effective, rolling} = core();
        for (const group of [...groups].sort((a,b) => byProject(a) - byProject(b))) {
            const {records, key = ''} = group;
            if (!records?.length) continue;
            const name = projectName(group);
            const id = key.replace(/^smart-/, '');
            const long = /^(666|777|888|999|101010|111111|121212|131313|relay2-[4-7])$/.test(id)
                || /^(六|七|八|九|十|十一|十二|十三)阶|连拧/.test(name);
            const mean = long || ['333bf','444bf','555bf','333fm'].includes(id);
            const single = progression(records, records.map(effective), 1);
            if (!single.length) continue;
            const row = (project, kind, result, isSingle) => [
                project, kind, isSingle ? result?.time : '', isSingle ? '' : result?.time, result?.cube, result?.day
            ];
            const average = n => records.length < n ? [] : progression(records,
                rolling(records, {type:n === 3 ? 'mo' : 'ao', count:n}), n);
            const primary = average(mean ? 3 : 5);
            const label = mean ? '平均（mo3）' : '平均';
            current.push(row(name, '单次', single[0], true), row('', label, primary[0], false));

            // The overview owns the current records. For long events the template also
            // tracks ao5 solely on the history sheet, so retain its most recent entry.
            let first = true;
            const append = (kind, list, isSingle = false) => {
                if (!list.length) return;
                if (previous.length) previous.push([]);
                list.forEach((result, i) => {
                    previous.push(row(first ? name : '', i ? '' : kind, result, isSingle));
                    first = false;
                });
            };
            append('单次', single.slice(1), true);
            append(label, primary.slice(1));
            if (long) append('平均（ao5）', average(5));
        }
        if (!current.length) throw new Error('请先载入包含有效成绩的数据。');
        return [current, previous];
    }

    // Minimal XLSX package. All imported labels use inline strings, never formulas.
    const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const types = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
    const escape = text => String(text).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'')
        .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

    function sheet(rows, history) {
        if (rows.length > 1048574) throw new Error('历史纪录超过 Excel 单页上限，请按分组导出。');
        const data = [[history ? 'Personal Best 历史记录' : 'Personal Best'],
            ['项目','类别','复原时间','复原时间','使用魔方','日期'], ...rows];
        const widths = [15.78,15.78,history ? 20.78 : 15.78,history ? 20.78 : 15.78,30.78,15.78];
        const cols = widths.map((width, i) =>
            `<col min="${i+1}" max="${i+1}" width="${width}" customWidth="1"/>`).join('');
        const body = data.map((row, i) => {
            const cells = row.map((value, col) => {
                if (value == null || value === '') return '';
                const ref = 'ABCDEF'[col] + (i+1);
                if (col === 5 && i > 1) return `<c r="${ref}" s="3"><v>${value}</v></c>`;
                const style = i === 0 ? 1 : col === 2 || col === 3 ? 2 : 0;
                return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
            }).join('');
            return `<row r="${i+1}">${cells}</row>`;
        }).join('');
        return `<worksheet xmlns="${ns}"><dimension ref="A1:F${data.length}"/><sheetViews><sheetView workbookViewId="0"/></sheetViews>
            <sheetFormatPr defaultRowHeight="19.2"/><cols>${cols}</cols><sheetData>${body}</sheetData>
            <mergeCells count="1"><mergeCell ref="A1:F1"/></mergeCells></worksheet>`;
    }

    const styles = `<styleSheet xmlns="${ns}">
        <numFmts count="1"><numFmt numFmtId="176" formatCode="yyyy/m/d;@"/></numFmts>
        <fonts count="2"><font><sz val="11"/><name val="宋体"/><charset val="134"/></font><font><sz val="14"/><name val="华文仿宋"/><charset val="134"/></font></fonts>
        <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
        <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
        <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
        <cellXfs count="4">${[0,0,49,176].map((id,i) =>
            `<xf numFmtId="${id}" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1" applyNumberFormat="1"><alignment horizontal="${i===1?'center':'left'}" vertical="center"/></xf>`).join('')}</cellXfs>
        <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

    function workbook(groups) {
        const [overview, history] = tables(groups);
        const relationships = entries => '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
            entries.map(([type, target],i) => `<Relationship Id="rId${i+1}" Type="${rel}/${type}" Target="${target}"/>`).join('') +
            '</Relationships>';
        return pack({
            '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
                <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
                <Default Extension="xml" ContentType="application/xml"/>
                <Override PartName="/xl/workbook.xml" ContentType="${types}sheet.main+xml"/>
                <Override PartName="/xl/worksheets/sheet1.xml" ContentType="${types}worksheet+xml"/>
                <Override PartName="/xl/worksheets/sheet2.xml" ContentType="${types}worksheet+xml"/>
                <Override PartName="/xl/styles.xml" ContentType="${types}styles+xml"/></Types>`,
            '_rels/.rels': relationships([['officeDocument','xl/workbook.xml']]),
            'xl/workbook.xml': `<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets>
                <sheet name="总览" sheetId="1" r:id="rId1"/><sheet name="前PB详情" sheetId="2" r:id="rId2"/>
                </sheets></workbook>`,
            'xl/_rels/workbook.xml.rels': relationships([
                ['worksheet','worksheets/sheet1.xml'], ['worksheet','worksheets/sheet2.xml'], ['styles','styles.xml']
            ]),
            'xl/styles.xml': styles,
            'xl/worksheets/sheet1.xml': sheet(overview, false),
            'xl/worksheets/sheet2.xml': sheet(history, true)
        });
    }

    // ZIP stored entries keep XLSX generation offline and work without CompressionStream.
    // Filenames are fixed ASCII paths. The XML content itself is UTF-8.
    function pack(parts) {
        const utf8 = new TextEncoder();
        const crcTable = Uint32Array.from({length:256}, (_,n) => {
            for (let i=0; i<8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
            return n;
        });
        const files = [], directory = [];
        let offset = 0, size = 0;
        for (const [name, text] of Object.entries(parts)) {
            const path = utf8.encode(name), data = utf8.encode(xml + text);
            let crc = 0xffffffff;
            for (const byte of data) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
            const header = new DataView(new ArrayBuffer(30));
            header.setUint32(0, 0x04034b50, true);
            header.setUint16(4, 20, true);
            header.setUint16(12, 33, true); // 1980-01-01 (DOS date)
            header.setUint32(14, ~crc, true);
            header.setUint32(18, data.length, true);
            header.setUint32(22, data.length, true);
            header.setUint16(26, path.length, true);
            files.push(header, path, data);

            const entry = new DataView(new ArrayBuffer(46));
            entry.setUint32(0, 0x02014b50, true);
            entry.setUint16(4, 20, true);
            new Uint8Array(entry.buffer, 6, 26).set(new Uint8Array(header.buffer, 4));
            entry.setUint32(42, offset, true);
            directory.push(entry, path);
            size += entry.byteLength + path.length;
            offset += header.byteLength + path.length + data.length;
        }
        const end = new DataView(new ArrayBuffer(22));
        end.setUint32(0, 0x06054b50, true);
        end.setUint16(8, directory.length / 2, true);
        end.setUint16(10, directory.length / 2, true);
        end.setUint32(12, size, true);
        end.setUint32(16, offset, true);
        return new Blob([...files, ...directory, end], {type:mime});
    }

    function nextExport(now) {
        const day = now.getFullYear() + digits(now.getMonth()+1) + digits(now.getDate());
        let previous = lastExport;
        try { previous = JSON.parse(localStorage.getItem(sequenceKey)) || previous; } catch {}
        const count = previous?.day === day && Number.isSafeInteger(previous.count) ? previous.count + 1 : 1;
        return {day, count, name:'PERSONAL BEST_' + day + (count > 1 ? '-' + count : '') + '.xlsx'};
    }

    async function exportFile(groups, notice) {
        if (busy) return;
        if (!groups.some(group => group.records.some(row => Number.isFinite(core().effective(row))))) {
            notice('请先载入包含有效成绩的数据。', true);
            return;
        }
        busy = true;
        const button = document.querySelector('#insight-page [data-action="pb"]');
        button.disabled = true;
        const next = nextExport(new Date());
        try {
            // Request the destination in the click task, before doing any async work.
            const handle = typeof window.showSaveFilePicker === 'function' ? await window.showSaveFilePicker({
                suggestedName: next.name,
                types: [{description:'Excel 工作簿', accept:{[mime]:['.xlsx']}}]
            }) : null;
            const file = workbook(groups);
            if (handle) {
                const stream = await handle.createWritable();
                try {
                    await stream.write(file);
                    await stream.close();
                } catch (error) {
                    try { await stream.abort(); } catch {}
                    throw error;
                }
            } else {
                const link = document.createElement('a');
                const url = URL.createObjectURL(file);
                link.download = next.name;
                link.href = url;
                document.body.append(link);
                link.click();
                link.remove();
                setTimeout(() => URL.revokeObjectURL(url), 60000);
            }
            lastExport = next;
            try { localStorage.setItem(sequenceKey, JSON.stringify(next)); } catch {}
            notice(handle ? '已保存 ' + handle.name : '已发起下载 ' + next.name);
        } catch (error) {
            if (error.name === 'AbortError') notice('已取消保存。');
            else notice('无法保存 PB 文件，请检查可用空间和保存权限后重试。', true);
        } finally {
            busy = false;
            button.disabled = false;
        }
    }

    return {exportFile, tables, workbook};
});
