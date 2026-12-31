// ================= 导入导出引擎 =================
let timerExportHistoryKey = '';

function openTimerExportModal() {
    document.getElementById('timer-more-dropdown').style.display = 'none';
    resetTimerExportForm();
    document.getElementById('timer-export-modal').style.display = 'flex';
}
function resetTimerExportForm() {
    timerExportHistoryKey = getTimerHistoryKey();
    const count = timerHistoryData[timerExportHistoryKey]?.length || 0;
    document.getElementById('timer-export-form').reset();
    const start = document.getElementById('timer-export-start');
    const end = document.getElementById('timer-export-end');
    start.max = end.max = count || 1;
    start.value = count ? 1 : '';
    end.value = count || '';
    updateTimerExportRange();
}
function updateTimerExportRange() {
    document.getElementById('timer-export-range').disabled = document.getElementById('timer-export-all').checked;
    document.getElementById('timer-export-status').hidden = true;
}
function closeTimerExportModal() {
    document.getElementById('timer-export-modal').style.display = 'none';
    resetTimerExportForm();
}
function confirmTimerExport(event) {
    event?.preventDefault();
    const all = document.getElementById('timer-export-all').checked;
    const status = document.getElementById('timer-export-status');
    let history;
    try {
        if (all) {
            history = Object.fromEntries(Object.entries(timerHistoryData).filter(([, rows]) => rows.length));
        } else {
            const rows = timerHistoryData[timerExportHistoryKey] || [];
            const start = document.getElementById('timer-export-start').valueAsNumber;
            const end = document.getElementById('timer-export-end').valueAsNumber;
            if (!rows.length) throw new Error('当前分组没有成绩，可开启「导出全部分组」。');
            if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > rows.length) {
                throw new Error(`请输入 1 到 ${rows.length} 之间的有效序号，结束序号不得小于起始序号。`);
            }
            history = { [timerExportHistoryKey]: rows.slice(rows.length - end, rows.length - start + 1) };
        }
        if (!Object.keys(history).length) throw new Error('没有可导出的成绩。');
        const backup = { format: 'nb-timer-results', version: 1, scope: all ? 'all' : 'group',
            groups: timerConfigForStorage(history, false).history };
        const contents = JSON.stringify(backup);
        const filename = `nb-timer-${all ? 'all' : timerExportHistoryKey}-${getNowFormatted().replace(/[: ]/g, '-')}.json`;
        if (window.saveAndroidTimerBackup) {
            window.saveAndroidTimerBackup(filename, contents);
            closeTimerExportModal();
            return;
        }
        const blob = new Blob([contents], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const download = document.createElement('a');
        download.href = url;
        download.download = filename;
        document.body.append(download);
        download.click();
        download.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        closeTimerExportModal();
    } catch (error) {
        status.textContent = error.message || '导出失败，请重试。';
        status.hidden = false;
    }
}

let timerImportMode = 'native', timerImportFile = null, timerImportTask = null;
let timerImportHistoryKey = '', timerImportComplete = false;
function setTimerImportStatus(message, kind = '') {
    const status = document.getElementById('timer-import-status');
    status.hidden = !message;
    status.dataset.kind = kind;
    document.getElementById('timer-import-status-text').textContent = message;
    status.querySelector('.timer-import-spinner').hidden = kind !== 'loading';
}
function renderTimerImportMode() {
    const dc = timerImportMode === 'dc';
    const input = document.getElementById('timer-import-file-input');
    input.value = '';
    input.accept = dc ? '.txt,.db,text/plain,application/vnd.sqlite3,application/x-sqlite3' : '.json,application/json';
    document.getElementById('timer-import-file-name').textContent = dc ? '将 DC Timer 文件拖到这里' : '将 NB Timer 文件拖到这里';
    document.getElementById('timer-import-file-hint').textContent = dc ? '选择 .txt/.db 文件' : '选择 .json 文件';
    document.getElementById('timer-import-native-help').hidden = dc;
    document.getElementById('timer-import-dc-help').hidden = !dc;
    const toggle = document.getElementById('timer-import-mode-toggle');
    toggle.checked = dc;
    document.getElementById('timer-import-external-row').dataset.external = String(dc);
}
function setTimerImportBusy(busy) {
    document.getElementById('timer-import-modal').setAttribute('aria-busy', String(busy));
    for (const id of ['timer-import-dropzone', 'timer-import-file-input', 'timer-import-mode-toggle']) {
        document.getElementById(id).disabled = busy || timerImportComplete;
    }
    const confirm = document.getElementById('timer-import-confirm');
    confirm.disabled = busy;
    confirm.textContent = busy ? '载入中...' : timerImportComplete ? '完成' : '确定导入';
    document.getElementById('timer-import-cancel').hidden = timerImportComplete;
}
function openTimerImportModal() {
    if (timerImportTask) timerImportTask.cancelled = true;
    timerImportTask = null;
    timerImportMode = 'native'; timerImportFile = null; timerImportComplete = false;
    timerImportHistoryKey = getTimerHistoryKey();
    document.getElementById('timer-more-dropdown').style.display = 'none';
    document.getElementById('timer-import-dropzone').classList.remove('is-dragging');
    setTimerImportStatus(''); renderTimerImportMode(); setTimerImportBusy(false);
    document.getElementById('timer-import-modal').style.display = 'flex';
}
function closeTimerImportModal() {
    if (timerImportTask) timerImportTask.cancelled = true;
    timerImportTask = null;
    document.getElementById('timer-import-modal').style.display = 'none';
}
function toggleTimerImportMode(enabled) {
    if (timerImportTask || timerImportComplete) return;
    timerImportMode = (typeof enabled === 'boolean' ? enabled : timerImportMode === 'native') ? 'dc' : 'native';
    timerImportFile = null;
    setTimerImportStatus(''); renderTimerImportMode();
}
function chooseTimerImportFile() {
    if (timerImportTask || timerImportComplete) return;
    document.getElementById('timer-import-file-input').value = '';
    document.getElementById('timer-import-file-input').click();
}
function selectTimerImportFiles(files) {
    if (timerImportTask || timerImportComplete || !files?.length) return;
    if (files.length !== 1) { setTimerImportStatus('请一次选择一个成绩文件。', 'error'); return; }
    timerImportFile = files[0];
    document.getElementById('timer-import-file-name').textContent = timerImportFile.name;
    document.getElementById('timer-import-file-hint').textContent = '已选择文件，点击“确定导入”开始识别；点击此处可更换';
    setTimerImportStatus('');
}
function dragOverTimerImport(event) {
    event.preventDefault(); event.stopPropagation();
    if (timerImportTask || timerImportComplete) return;
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    event.currentTarget.classList.add('is-dragging');
}
function leaveTimerImportDropzone(event) {
    if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.classList.remove('is-dragging');
}
function dropTimerImportFile(event) {
    event.preventDefault(); event.stopPropagation();
    event.currentTarget.classList.remove('is-dragging');
    selectTimerImportFiles(event.dataTransfer?.files);
}
async function confirmTimerImport() {
    if (timerImportTask) return;
    if (timerImportComplete) { closeTimerImportModal(); return; }
    const dc = timerImportMode === 'dc';
    if (!timerImportFile) {
        setTimerImportStatus(dc ? '请先拖入或选择一个 DC Timer .txt 或 .db 文件。' : '请先拖入或选择一个 NB Timer .json 文件。', 'error'); return;
    }
    const task = { cancelled: false, key: timerImportHistoryKey };
    timerImportTask = task; setTimerImportBusy(true); setTimerImportStatus('载入中...', 'loading');
    try {
        // Let the busy state paint before reading or parsing. The DC parser also yields between batches.
        await new Promise(resolve => setTimeout(resolve, 32));
        if (task.cancelled) return;
        let groups;
        if (dc) {
            if (!window.DcTimerImport) throw new Error('导入组件尚未加载，请刷新页面后重试。');
            if (await DcTimerImport.isDatabase(timerImportFile)) {
                const excluded = new Set(['magic','mmagic','333ft','mbf','333mbf','333fm']);
                const allowedEvents = [...eventDict, ...timerOtherEvents].map(e=>e.id).filter(id=>!excluded.has(id));
                setTimerImportStatus('正在后台读取数据库并识别项目…', 'loading');
                const result = await DcTimerImport.readDatabase(timerImportFile,{allowedEvents,isCancelled:()=>task.cancelled});
                if(task.cancelled)return;
                const history={...timerHistoryData};
                for(const [key,rows] of Object.entries(result.groups)) {
                    history[key]=[...(history[key]||[]),...rows];
                    history[key].sort((a,b)=>(b.timestamp||'').localeCompare(a.timestamp||''));
                }
                if(result.imported) {
                    setTimerImportStatus('正在保存导入的成绩…','loading');
                    const encoded=await DcTimerImport.encodeConfig(timerConfigForStorage(history,false),{isCancelled:()=>task.cancelled});
                    if(task.cancelled)return;
                    try{localStorage.setItem('nbTimerConfig',encoded);localStorage.removeItem('nbTimerOptions');}catch{throw new Error('本机存储空间不足，成绩未导入。请先导出备份并释放空间后重试。');}
                    timerHistoryData=history;
                    if(document.getElementById('timer-page').classList.contains('active'))recalculateSessionStats();
                }
                closeTimerImportModal();
                showTimerDatabaseImportResult(result);
                return;
            }
            const imported = await DcTimerImport.readDcTimerFile(timerImportFile, { isCancelled: () => task.cancelled });
            // DC numbers run oldest to newest; NB Timer stores newest first.
            groups = { [task.key]: imported.reverse() };
        } else {
            const text = await timerImportFile.text();
            if (task.cancelled) return;
            groups = parseTimerResultsFile(text, task.key);
        }
        if (task.cancelled) return;
        const history = { ...timerHistoryData };
        let imported = 0;
        for (const [key, rows] of Object.entries(groups)) {
            history[key] = [...(history[key] || []), ...rows];
            imported += rows.length;
        }
        if (!imported) throw new Error('文件中没有可导入的成绩。');
        // Write successfully before replacing the live list, so a full disk cannot report a false success.
        try { localStorage.setItem('nbTimerConfig', JSON.stringify(timerConfigForStorage(history)));localStorage.removeItem('nbTimerOptions'); }
        catch { throw new Error('本机存储空间不足，成绩未导入。请先导出备份并释放空间后重试。'); }
        ++timerStorageRevision;
        timerStoragePending = false;
        timerHistoryData = history;
        recalculateSessionStats();
        closeTimerImportModal();
        showTimerDatabaseImportResult({imported,groups,skipped:[]});
    } catch (error) {
        if (!task.cancelled) setTimerImportStatus(error.message || '导入失败，请检查数据后重试。', 'error');
    } finally {
        if (timerImportTask === task) { timerImportTask = null; setTimerImportBusy(false); }
    }
}

function parseTimerResultsFile(text, targetKey) {
    let parsed;
    try { parsed = JSON.parse(text); }
    catch { throw new Error('无法读取成绩文件，请检查 .json 文件是否完整。'); }
    const legacy = Array.isArray(parsed);
    if (!legacy && (parsed?.format !== 'nb-timer-results' || parsed.version !== 1 ||
        !['group', 'all'].includes(parsed.scope) || !parsed.groups ||
        typeof parsed.groups !== 'object' || Array.isArray(parsed.groups))) {
        throw new Error('无法识别此文件，请选择 NB Timer 导出的成绩文件。');
    }
    const entries = legacy ? [[targetKey, parsed]] : Object.entries(parsed.groups);
    const projects = new Map(timerClearProjects().map(project => [project.key, project.name]));
    if (!legacy && entries.some(([key]) => !projects.has(key))) throw new Error('文件包含无法识别的成绩分组。');
    if (!legacy && parsed.scope === 'group') {
        if (entries.length !== 1) throw new Error('单组成绩文件的分组信息无效。');
        const [key] = entries[0];
        if (key !== targetKey) throw new Error(`此文件属于「${projects.get(key)}」，请切换到对应分组后导入。`);
    }
    return Object.fromEntries(entries.map(([key, rows]) => {
        if (!Array.isArray(rows)) throw new Error('成绩文件中的记录格式无效。');
        const valid = rows.filter(record => Number.isFinite(record?.rawMs) && record.rawMs >= 0);
        if (!legacy && valid.length !== rows.length) throw new Error('成绩文件中包含无效记录，请重新导出。');
        return [key, valid.map(record => ({
            ...record,
            penalty: ['+2', 'DNF'].includes(record.penalty) ? record.penalty : '',
            scramble: typeof record.scramble === 'string' ? record.scramble : '',
            timestamp: typeof record.timestamp === 'string' ? record.timestamp :
                (record.importSource === 'dc-timer' && Number.isFinite(record.timestamp)
                    ? window.DcTimerImport?.solveDate?.(record)?.toISOString() || '' : '')
        }))];
    }));
}

function showTimerDatabaseImportResult(result) {
    let modal=document.getElementById('timer-db-result-modal');
    if(!modal){
        modal=document.createElement('div');modal.id='timer-db-result-modal';modal.className='edit-score-popup';modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-labelledby','timer-db-result-title');
        modal.innerHTML='<div class="card pk-confirm-card"><h3 id="timer-db-result-title"></h3><p id="timer-db-result-summary"></p><div id="timer-db-skipped"></div><div class="edit-popup-actions"><button type="button" class="edit-btn-confirm">完成</button></div></div>';
        modal.querySelector('button').onclick=()=>{modal.style.display='none';document.getElementById('timer-display')?.focus({preventScroll:true});};document.body.append(modal);
    }
    const title=result.skipped.length?(result.imported?'部分数据导入成功':'未导入任何成绩'):'导入成功';
    document.getElementById('timer-db-result-title').textContent=title;
    document.getElementById('timer-db-result-summary').textContent='已导入 '+result.imported+' 条成绩，自动归入 '+Object.keys(result.groups).length+' 个项目。';
    const list=document.getElementById('timer-db-skipped');list.replaceChildren();
    if(result.skipped.length){const label=document.createElement('p');label.textContent='以下分组未导入：';list.append(label);for(const group of result.skipped){const item=document.createElement('p');item.textContent=group.name+' · '+group.count+' 条（'+group.reason+'）';list.append(item);}}
    modal.style.display='flex';modal.querySelector('button').focus({preventScroll:true});
}
