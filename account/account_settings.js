// The optional email is a device setting. Only the nickname belongs to account_profiles.
function syncAccountSettings() {
    const id = accountProfile?.wca_id || uiSettings.wcaId;
    document.getElementById('setting-wcaid').textContent = id?.startsWith('GST_') ? '游客' : id || '未登录';
    document.getElementById('setting-username').textContent = accountProfile?.nickname || uiSettings.username || '未设置';
    document.getElementById('setting-email').textContent = uiSettings.optionalEmail || '未设置';
}

(() => {
    const page = document.getElementById('settings-page');
    const dialog = document.getElementById('setting-edit-dialog');
    const title = document.getElementById('setting-edit-title');
    const input = document.getElementById('setting-edit-value');
    const error = document.getElementById('setting-edit-error');
    const buttons = dialog.querySelectorAll('button');
    let edit = null;

    function setBusy(busy) {
        input.readOnly = busy;
        for (const button of buttons) button.disabled = busy;
        dialog.setAttribute('aria-busy', String(busy));
    }
    function close() {
        edit = null;
        input.value = '';
        dialog.close();
    }

    // The profile card is rebuilt when a nickname or avatar changes.
    page.addEventListener('click', event => {
        const trigger = event.target.closest('[data-edit-setting]');
        if (!trigger || dialog.open) return;
        const email = trigger.dataset.editSetting === 'email';
        const label = email ? '邮箱' : '用户名';
        edit = {email, owner:accountProfile?.user_id};
        title.textContent = '修改' + label;
        input.setAttribute('aria-label', label);
        input.type = email ? 'email' : 'text';
        input.autocomplete = email ? 'email' : 'nickname';
        input.maxLength = email ? 254 : 48; // A Unicode character can take two UTF-16 units.
        input.placeholder = '请输入' + label;
        input.value = email ? uiSettings.optionalEmail || '' : accountProfile?.nickname || uiSettings.username || '';
        setBusy(false);
        error.textContent = '';
        dialog.showModal();
        if (email) input.select();
        else input.setSelectionRange(input.value.length, input.value.length);
    });
    dialog.querySelectorAll('[data-cancel]').forEach(button => button.addEventListener('click', close));
    dialog.addEventListener('cancel', event => {
        event.preventDefault();
        if (!input.readOnly) close();
    });
    input.addEventListener('input', () => { error.textContent = ''; });
    dialog.querySelector('form').addEventListener('submit', async event => {
        event.preventDefault();
        if (!edit || input.readOnly) return;
        const draft = edit;
        if (draft.owner !== accountProfile?.user_id) return close();
        const value = input.value.trim();
        if (draft.email && !input.validity.valid) {
            error.textContent = '请输入有效的邮箱地址。';
        } else if (!draft.email && (Array.from(value).length > 24 || /[<>]/.test(value))) {
            error.textContent = '用户名最多 24 个字，不能包含 < 或 >。';
        } else {
            setBusy(true);
            try {
                if (draft.email) saveOptionalEmail(value);
                else await saveUsername(value);
                if (edit === draft) close();
            } catch {
                if (edit !== draft) return;
                setBusy(false);
                error.textContent = '保存失败，请检查网络后重试。';
            }
        }
        if (edit === draft) input.focus();
    });
    window.addEventListener('account-identity-changed', () => {
        if (edit && edit.owner !== accountProfile?.user_id) close();
    });
    syncAccountSettings();
})();
