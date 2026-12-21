(() => {
    const keys = new Map([['删除上一次成绩','left'], ['切换打乱','right'], ['编辑惩罚','up'],
        ['输入成绩','down'], ['选择项目','project'], ['统计信息','stats'], ['终止还原','abort']]);
    const enabled = new Map();
    window.nbGestureEnabled = id => enabled.get(id) !== false;
    for (const row of document.querySelectorAll('#sidebar-view-settings .custom-ui-group')) {
        const action = row.lastElementChild;
        const key = keys.get(action?.textContent.trim());
        if (!key || row.children.length !== 2 || action.tagName !== 'SPAN') continue;
        const storage = 'nbGesture.' + key;
        try { enabled.set(key, localStorage.getItem(storage) !== 'off'); } catch {}
        const label = document.createElement('label');
        label.className = 'cs-switch';
        label.innerHTML = '<input type="checkbox"><span class="cs-slider"></span>';
        const input = label.firstChild;
        input.dataset.gesture = key;
        input.setAttribute('aria-label', row.textContent.trim());
        input.checked = nbGestureEnabled(key);
        input.addEventListener('change', () => {
            enabled.set(key, input.checked);
            for (const other of document.querySelectorAll('[data-gesture]')) {
                if (other.dataset.gesture === key) other.checked = input.checked;
            }
            try { localStorage.setItem(storage, input.checked ? 'on' : 'off'); } catch {}
        });
        row.classList.add('gesture-row');
        row.append(label);
    }
})();
