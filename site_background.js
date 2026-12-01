(() => {
    'use strict';

    const key = 'nbSiteBackground';
    const root = document.documentElement;
    const get = name => document.getElementById('site-background-' + name);
    const dialog = get('palette');
    const swatch = get('swatch');
    const hex = get('hex');
    const file = get('file');
    const importButton = get('import');
    const nativePicker = get('native');
    const preview = get('preview');
    const toggle = get('enabled');
    const defaultColor = 'vivid';
    const lightInk = '#ffffff';
    const darkInk = '#334155';
    const presets = new Map([
        [defaultColor, {name:'炫彩', layer:'var(--site-background-vivid)', ink:lightInk}],
        ['dream', {name:'梦幻', layer:'var(--site-background-dream)', ink:darkInk}]
    ]);
    const colors = [...Array.from(presets, ([id, preset]) => [id, preset.name]),
        ['#FFFFFF','纯白'], ['#F1F5F9','浅灰'], ['#DBEAFE','淡蓝'], ['#DCFCE7','薄荷绿'],
        ['#FEF3C7','浅黄'], ['#FCE7F3','浅粉'], ['#EDE9FE','淡紫'], ['#A8B6C7','蓝灰']];
    const hexColor = /^#[0-9A-F]{6}$/i;
    const jpeg = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
    const label = color => presets.get(color)?.name ?? color;
    let settings = readSettings();
    let sampledBackground;

    function readSettings() {
        try {
            const value = JSON.parse(localStorage.getItem(key));
            // The original gradient was saved as an empty color.
            const storedColor = value?.color === '' ? 'dream' : value?.color;
            const color = presets.has(storedColor) ? storedColor
                : typeof storedColor === 'string' && hexColor.test(storedColor) ? storedColor.toUpperCase()
                : defaultColor;
            const image = jpeg.test(value?.image) ? value.image : '';
            return {color, image, enabled:Boolean(image && value?.enabled === true)};
        } catch {
            return {color:defaultColor, image:'', enabled:false};
        }
    }

    function paintSwatch(element, color) {
        element.dataset.color = color;
        element.style.backgroundColor = presets.has(color) ? '' : color;
    }

    function luminance(red, green, blue) {
        const linear = value => {
            const channel = value / 255;
            return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
        };
        return .2126 * linear(red) + .7152 * linear(green) + .0722 * linear(blue);
    }

    function hexLuminance(color) {
        return luminance(...[1, 3, 5].map(start => parseInt(color.slice(start, start + 2), 16)));
    }

    function dividerInk(backgroundLuminance) {
        return (backgroundLuminance + .05) ** 2 >= 1.05 * (hexLuminance(darkInk) + .05) ? darkInk : lightInk;
    }

    async function imageDividerInk(url) {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 8;
        const context = canvas.getContext('2d');
        // The footers normally sit over the lower half of the fixed background.
        const lowerHalf = image.naturalHeight / 2;
        context.drawImage(image, 0, lowerHalf, image.naturalWidth, lowerHalf, 0, 0, canvas.width, canvas.height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let total = 0;
        for (let i = 0; i < pixels.length; i += 4) total += luminance(pixels[i], pixels[i + 1], pixels[i + 2]);
        return dividerInk(total / (pixels.length / 4));
    }

    function applyDividerInk(color, image) {
        root.style.setProperty('--site-divider-ink', presets.get(color)?.ink ?? dividerInk(hexLuminance(color)));
        if (!image) return;
        if (sampledBackground?.image !== image) {
            sampledBackground = {image, ink:imageDividerInk(image).catch(() => null)};
        }
        sampledBackground.ink.then(ink => {
            if (ink && settings.enabled && settings.image === image) root.style.setProperty('--site-divider-ink', ink);
        });
    }

    function apply() {
        const {color, image, enabled} = settings;
        const preset = presets.get(color);
        root.style.setProperty('--site-background-color', preset ? '' : color);
        root.style.setProperty('--site-background-layer', enabled ? `url("${image}")` : preset?.layer ?? 'none');
        applyDividerInk(color, enabled ? image : '');
        paintSwatch(swatch, color);
        hex.value = label(color);
        toggle.checked = enabled;
        toggle.disabled = !image;
        nativePicker.value = preset ? '#ffffff' : color;
        preview.value = label(color);
        for (const button of dialog.querySelectorAll('[data-color]')) {
            button.setAttribute('aria-pressed', String(button.dataset.color === color));
        }
    }

    function save(changes) {
        const next = {...settings, ...changes};
        localStorage.setItem(key, JSON.stringify(next));
        settings = next;
        apply();
    }

    function chooseColor(color) {
        try {
            save({color});
            dialog.close();
        } catch {
            apply();
            alert('无法保存背景颜色，请检查浏览器的存储空间。');
        }
    }

    for (const [color, name] of colors) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'color-swatch';
        paintSwatch(button, color);
        button.title = name;
        button.setAttribute('aria-label', name);
        button.addEventListener('click', () => chooseColor(color));
        dialog.querySelector('.color-swatch-grid').append(button);
    }

    swatch.addEventListener('click', () => dialog.showModal());
    get('reset').addEventListener('click', () => chooseColor(defaultColor));
    nativePicker.addEventListener('input', () => { preview.value = nativePicker.value.toUpperCase(); });
    nativePicker.addEventListener('change', () => chooseColor(nativePicker.value.toUpperCase()));
    dialog.addEventListener('close', () => { preview.value = label(settings.color); });
    hex.addEventListener('change', () => {
        const input = hex.value.trim();
        const color = (input.startsWith('#') ? input : '#' + input).toUpperCase();
        if (hexColor.test(color)) chooseColor(color);
        else hex.value = label(settings.color);
    });
    hex.addEventListener('keydown', event => { if (event.key === 'Enter') hex.blur(); });

    importButton.addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
        const image = file.files[0];
        file.value = '';
        if (!image) return;
        importButton.disabled = true;
        try {
            save({image:await prepareBackgroundImage(image), enabled:true});
        } catch (error) {
            alert('背景图片导入失败：' + error.message);
        } finally {
            importButton.disabled = false;
        }
    });

    toggle.addEventListener('change', () => {
        try {
            save({enabled:toggle.checked});
        } catch {
            apply();
            alert('无法保存背景设置，请检查浏览器的存储空间。');
        }
    });

    window.addEventListener('storage', event => {
        if (event.key !== key && event.key !== null) return;
        settings = readSettings();
        apply();
    });
    apply();
})();
