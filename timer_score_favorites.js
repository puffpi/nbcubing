(() => {
    'use strict';

    const storageKey = 'nbTimerScoreFavorites';
    const list = document.getElementById('timer-favorites-list');
    const dialog = document.getElementById('favorite-solve-dialog');
    const star = document.getElementById('edit-favorite-solve');
    const editor = document.getElementById('edit-score-popup');
    const panel = editor.querySelector('.edit-score-content');
    const analysis = document.getElementById('edit-smart-analysis');
    const analyzeHistory = analysis.onclick;
    const penalty = panel.querySelector('.edit-penalty-choice');
    const close = document.getElementById('favorite-solve-close');
    let listChanged = false;
    let active = null;

    function read() {
        try {
            const entries = JSON.parse(localStorage.getItem(storageKey) || '[]');
            if (Array.isArray(entries)) return entries.filter(entry => entry?.id && entry.record);
        } catch (error) {
            console.warn('无法读取单次成绩收藏', error);
        }
        return [];
    }

    function write(entries) {
        try {
            localStorage.setItem(storageKey, JSON.stringify(entries));
            return true;
        } catch (error) {
            console.warn('无法保存单次成绩收藏', error);
            return false;
        }
    }

    function paint(saved) {
        const label = saved ? '取消收藏' : '收藏成绩';
        star.setAttribute('aria-pressed', String(saved));
        star.setAttribute('aria-label', label);
        star.title = label;
    }

    function showDetails(entry) {
        const { record } = entry;
        panel.querySelector('.edit-actions-save').hidden = true;
        panel.querySelector('.edit-actions-cancel').hidden = true;
        document.getElementById('timer-edit-delete').hidden = true;
        close.hidden = false;
        penalty.classList.remove('smart-penalty-locked');
        penalty.querySelector('.smart-penalty-chain')?.remove();
        penalty.inert = true;
        analysis.hidden = !record.smartTrace || Boolean(record.smartAborted);
        analysis.disabled = false;
        analysis.textContent = '数据分析';
        analysis.onclick = () => {
            dialog.close();
            openTimerSmartAnalysis(record);
        };
        clearTimeout(star.feedbackTimer);
        delete star.dataset.feedback;
        active = entry;
        paint(true);
        paintEditPenalty(record.penalty || '');
        dialog.append(panel);
        dialog.showModal();
        renderTimerSingleScore(record, entry.key, entry.number);
    }

    function render() {
        const entries = read();
        const rows = document.createDocumentFragment();
        if (!entries.length) {
            list.textContent = '还没有收藏的单次成绩。';
            return;
        }
        for (const entry of entries) {
            const row = document.createElement('div');
            row.className = 'card favorite-solve-row';
            const open = document.createElement('button');
            open.type = 'button';
            open.className = 'favorite-solve-open';
            const title = document.createElement('strong');
            const date = document.createElement('span');
            const time = document.createElement('strong');
            title.textContent = entry.heading;
            date.textContent = timerRecordDateLabel(entry.record);
            time.textContent = entry.record.displayTime;
            open.append(title, date, time);
            open.onclick = () => showDetails(entry);
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'score-favorite-star';
            remove.setAttribute('aria-pressed', 'true');
            remove.setAttribute('aria-label', '取消收藏 ' + entry.heading);
            remove.title = '取消收藏';
            remove.append(star.firstElementChild.cloneNode(true));
            remove.onclick = () => {
                if (write(read().filter(item => item.id !== entry.id))) render();
                else editActionFeedback(remove, false);
            };
            row.append(open, remove);
            rows.append(row);
        }
        list.replaceChildren(rows);
    }

    star.addEventListener('click', () => {
        if (!active) return;
        const { record, id: savedId, ...details } = active;
        const entries = read();
        const index = entries.findIndex(entry => entry.id === (savedId || record.favoriteId));
        if (index >= 0) entries.splice(index, 1);
        else {
            const id = savedId || record.favoriteId || crypto.randomUUID?.() ||
                Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16)).join('-');
            entries.unshift({ ...details, id, record: { ...record } });
        }
        if (!write(entries)) {
            editActionFeedback(star, false);
            return;
        }
        if (dialog.open) listChanged = true;
        if (index < 0 && !savedId && !record.favoriteId) {
            record.favoriteId = entries[0].id;
            saveTimerData();
        }
        paint(index < 0);
    });

    dialog.addEventListener('close', () => {
        cancelEditScramblePreview(panel.querySelector('.edit-scramble-preview'));
        active = null;
        penalty.inert = false;
        analysis.onclick = analyzeHistory;
        panel.querySelector('.edit-actions-save').hidden = false;
        panel.querySelector('.edit-actions-cancel').hidden = false;
        document.getElementById('timer-edit-delete').hidden = false;
        close.hidden = true;
        editor.append(panel);
        if (listChanged) {
            listChanged = false;
            render();
        }
    });
    window.addEventListener('storage', event => {
        if (event.key !== storageKey) return;
        if (list.closest('.page-container').matches('.active, .mobile-profile-embedded')) render();
        if (active) paint(read().some(entry => entry.id === (active.id || active.record.favoriteId)));
    });

    window.TimerScoreFavorites = {
        render,
        setActive(record, key, number, stat1, stat2) {
            clearTimeout(star.feedbackTimer);
            delete star.dataset.feedback;
            active = record ? { record, key, number, stat1, stat2,
                heading: document.querySelector('#edit-index span:last-child').textContent } : null;
            if (active) paint(read().some(entry => entry.id === record.favoriteId));
        },
        update(record, stat1, stat2) {
            if (!record.favoriteId) return;
            const entries = read();
            const saved = entries.find(entry => entry.id === record.favoriteId);
            if (!saved) return;
            Object.assign(saved, { record: { ...record }, stat1, stat2 });
            write(entries);
        }
    };
})();
