/* Private chat portraits. Images stay in memory only for the active account. */
window.ProfileAvatar = (() => {
    'use strict';
    const bucket = 'profile-avatars';
    const placeholder = 'image/chat_default_avatar.svg';
    const page = document.getElementById('settings-page');
    const card = document.getElementById('settings-profile-identity');
    const button = document.getElementById('profile-avatar-import');
    const input = document.getElementById('profile-avatar-file');
    const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
    const cache = new Map();
    const checked = new Map();
    let owner = accountProfile?.user_id, picking, generation = 0;
    let scheduled, checking = false, again = false, refreshTimer;

    function replace(id, photo) {
        const previous = cache.get(id);
        if (photo) cache.set(id, photo);
        else cache.delete(id);
        for (const image of document.querySelectorAll('img[data-profile-avatar="' + id + '"]')) {
            image.src = photo?.url || placeholder;
        }
        if (previous?.url) URL.revokeObjectURL(previous.url);
    }

    // Only visible portraits need a version check. A conversation can contain
    // hundreds of rows for the same two people, so group requests by user ID.
    function schedule() {
        clearTimeout(scheduled);
        scheduled = setTimeout(checkVisible, 35);
    }
    const observer = new IntersectionObserver(entries => {
        for (const entry of entries) entry.target.toggleAttribute('data-avatar-visible', entry.isIntersecting);
        if (entries.some(entry => entry.isIntersecting)) schedule();
    });
    function bind(image, id) {
        if (!uuid.test(id)) return;
        image.dataset.profileAvatar = id;
        const photo = cache.get(id);
        if (photo) image.src = photo.url;
        observer.observe(image);
    }

    async function refreshOne(client, id, version, serial) {
        if (serial !== generation) return;
        const previous = cache.get(id);
        if (!version) {
            if (previous) replace(id, null);
            return;
        }
        if (previous?.version === version) return;
        const {data, error} = await client.storage.from(bucket).download(id + '.webp?v=' + encodeURIComponent(version));
        if (error || !data || data.size > 32768 || data.type !== 'image/webp') return;
        const header = String.fromCharCode(...new Uint8Array(await data.slice(0, 12).arrayBuffer()));
        if (header.slice(0, 4) !== 'RIFF' || header.slice(8, 12) !== 'WEBP') return;
        if (serial === generation && cache.get(id) === previous) {
            replace(id, {version, url:URL.createObjectURL(data)});
        }
    }

    async function checkVisible() {
        clearTimeout(refreshTimer);
        if (checking) { again = true; return; }
        if (document.hidden || !uuid.test(owner)) return;
        const ids = new Set();
        for (const image of document.querySelectorAll('img[data-avatar-visible]')) ids.add(image.dataset.profileAvatar);
        if (!ids.size) return;
        const serial = generation;
        checking = true;
        try {
            const client = await accountClient();
            // Scrolling a long chat repeatedly exposes the same authors.
            const queue = Array.from(ids).filter(id => Date.now() - (checked.get(id) || 0) > 10000);
            while (queue.length && serial === generation) {
                const batch = queue.splice(0, 100);
                const {data, error} = await client.rpc('chat_avatar_versions', {user_ids:batch});
                if (serial !== generation || error || !Array.isArray(data)) return;
                for (const id of batch) checked.set(id, Date.now());
                const versions = new Map(data.map(row => [row.user_id, row.version]));
                await Promise.allSettled(batch.map(id => refreshOne(client, id, versions.get(id), serial)));
            }
        } catch { /* Keep the last good photo, or the default, while offline. */ }
        finally {
            checking = false;
            if (again) { again = false; schedule(); }
            else if (owner && !document.hidden) refreshTimer = setTimeout(checkVisible, 60000);
        }
    }

    async function thumbnail(file) {
        const image = new Image();
        const url = URL.createObjectURL(file);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 256;
        try {
            image.src = url;
            await image.decode();
            const w = image.naturalWidth, h = image.naturalHeight;
            const side = Math.min(w, h);
            if (!side) throw new Error('Empty image');
            const context = canvas.getContext('2d');
            context.imageSmoothingQuality = 'high';
            context.drawImage(image, (w-side)/2, (h-side)/2, side, side, 0, 0, 256, 256);
        } finally { URL.revokeObjectURL(url); }
        for (const quality of [.85, .75, .6, .45, .3]) {
            const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', quality));
            if (blob?.type !== 'image/webp') throw new Error('WebP unavailable');
            if (blob.size <= 32768) return blob;
        }
        throw new Error('Thumbnail too large');
    }

    button.onclick = () => {
        if (!uuid.test(owner)) return alert('请先登录再导入头像。');
        picking = owner;
        input.click();
    };
    input.onchange = async () => {
        const file = input.files[0], id = picking;
        input.value = '';
        if (!file || !id || id !== owner || button.disabled) return;
        const serial = generation;
        button.disabled = true;
        button.textContent = '上传中…';
        let photo;
        try {
            photo = await thumbnail(file);
            const client = await accountClient();
            const {data} = await client.auth.getSession();
            if (serial !== generation) return;
            if (data.session?.user?.id !== id) throw new Error('Session changed');
            const {error} = await client.storage.from(bucket).upload(id + '.webp', photo, {
                upsert:true, contentType:'image/webp', cacheControl:'0'
            });
            if (error) throw error;
            if (serial !== generation) return;
            // Invalidate any outstanding read of the previous version.
            generation++;
            checked.delete(id);
            replace(id, {url:URL.createObjectURL(photo)});
            schedule();
        } catch {
            if (serial === generation) alert(photo ? '头像上传失败，请检查登录状态和网络后重试。' : '无法处理这张图片，请换一张图片或使用支持 WebP 的浏览器。');
        } finally {
            if (id === owner) resetButton();
        }
    };
    function resetButton() {
        picking = null;
        button.disabled = false;
        button.textContent = '导入图片';
    }

    function renderSettings() {
        if (!page.matches('.active, .mobile-profile-embedded')) return;
        const person = ProfileContacts.self();
        if (!person.user_id) person.nickname = uiSettings.username || '未登录';
        ProfileContacts.renderIdentity(card, person);
        // Only the settings copy of the profile card edits the current user.
        const name = card.querySelector('strong');
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.dataset.editSetting = 'username';
        edit.setAttribute('aria-label', '修改用户名，' + person.nickname);
        edit.setAttribute('aria-haspopup', 'dialog');
        edit.setAttribute('aria-controls', 'setting-edit-dialog');
        name.replaceWith(edit);
        edit.append(name);
    }
    function accountChanged() {
        if (owner !== accountProfile?.user_id) {
            generation++;
            checked.clear();
            for (const id of cache.keys()) replace(id, null);
            owner = accountProfile?.user_id;
            card.replaceChildren();
            resetButton();
        }
        renderSettings();
        schedule();
    }
    new MutationObserver(renderSettings).observe(page, {attributes:true, attributeFilter:['class']});
    window.addEventListener('account-identity-changed', accountChanged);
    window.addEventListener('account-nickname-changed', renderSettings);
    function resume() {
        checked.clear();
        schedule();
    }
    window.addEventListener('online', resume);
    document.addEventListener('visibilitychange', resume);
    // The first render may already be in settings when restoring navigation.
    queueMicrotask(renderSettings);
    return {bind};
})();
