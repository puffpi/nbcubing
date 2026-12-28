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
    const defaultColor = '#F1F5F9';
    const defaultDarkColor = '#000000';
    const isDark = () => root.dataset.theme === 'dark';
    const activeColor = (dark = isDark()) => dark ? settings.darkColor : settings.color;
    const lightInk = '#ffffff';
    const darkInk = '#334155';
    const colors = [
        ['#FFFFFF','纯白'], ['#F1F5F9','浅灰'], ['#DBEAFE','淡蓝'], ['#DCFCE7','薄荷绿'],
        ['#FEF3C7','浅黄'], ['#FCE7F3','浅粉'], ['#EDE9FE','淡紫'], ['#A8B6C7','蓝灰'], ['#D6EEE9','海盐绿'], ['#F2DDD0','暖陶色']];
    const hexColor = /^#[0-9A-F]{6}$/i;
    const jpeg = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
    let settings = readSettings();
    let sampledBackground;

    function readSettings() {
        try {
            const value = JSON.parse(localStorage.getItem(key));
            const storedColor = value?.color;
            const color = typeof storedColor === 'string' && hexColor.test(storedColor)
                ? storedColor.toUpperCase() : defaultColor;
            const image = jpeg.test(value?.image) ? value.image : '';
            const darkColor = hexColor.test(value?.darkColor) ? value.darkColor.toUpperCase() : defaultDarkColor;
            return {color, darkColor, image, enabled:Boolean(image && value?.enabled === true)};
        } catch {
            return {color:defaultColor, darkColor:defaultDarkColor, image:'', enabled:false};
        }
    }

    function paintSwatch(element, color) {
        element.dataset.color = color;
        element.style.backgroundColor = color;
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
        const divider = dividerInk(total / (pixels.length / 4));
        function sampleHeader() {
            const scale = Math.max(innerWidth / image.width, innerHeight / image.height);
            const w = innerWidth / scale, h = innerHeight / scale;
            context.drawImage(image,(image.width-w)/2,(image.height-h)/2,w,Math.min(h,64/scale),0,0,16,8);
            const top = context.getImageData(0,0,16,8).data;
            let sum = 0;
            for (let i=0;i<top.length;i+=4) sum += luminance(top[i],top[i+1],top[i+2]);
            root.classList.toggle('dark-site-header',sum / 128 < .21);
        }
        return {divider,sampleHeader};
    }

    window.addEventListener('resize', () => {
        if (settings.enabled && sampledBackground?.image === settings.image)
            sampledBackground.ink.then(value => { if (settings.enabled && sampledBackground.image === settings.image && value) value.sampleHeader(); });
    });
    function applyDividerInk(color, image) {
        root.style.setProperty('--site-divider-ink', dividerInk(hexLuminance(color)));
        root.classList.toggle('dark-site-header',hexLuminance(color)<.21);
        if (!image) return;
        if (sampledBackground?.image !== image) {
            sampledBackground = {image, ink:imageDividerInk(image).catch(() => null)};
        }
        sampledBackground.ink.then(ink => {
            if (ink && settings.enabled && settings.image === image) {
                root.style.setProperty('--site-divider-ink', ink.divider);
                ink.sampleHeader();
            }
        });
    }

    window.addEventListener('site-theme-preview', event => {
        hex.value = activeColor(event.detail.dark);
    });
    window.addEventListener('site-theme-change', apply);
    function apply() {
        const {image, enabled} = settings;
        const color = activeColor();
        root.style.setProperty('--site-background-color', color);
        root.style.setProperty('--site-background-layer', enabled ? `url("${image}")` : 'none');
        applyDividerInk(color, enabled ? image : '');
        paintSwatch(swatch, color);
        hex.value = color;
        toggle.checked = enabled;
        toggle.disabled = !image;
        nativePicker.value = color;
        preview.value = color;
        const reset = get('reset');
        reset.title = isDark() ? '恢复默认纯黑' : '恢复默认浅灰';
        reset.setAttribute('aria-label', reset.title);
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
            save(isDark() ? {darkColor:color} : {color});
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
    get('reset').addEventListener('click', () => chooseColor(isDark() ? defaultDarkColor : defaultColor));
    nativePicker.addEventListener('input', () => { preview.value = nativePicker.value.toUpperCase(); });
    nativePicker.addEventListener('change', () => chooseColor(nativePicker.value.toUpperCase()));
    dialog.addEventListener('close', () => { preview.value = activeColor(); });
    hex.addEventListener('change', () => {
        const input = hex.value.trim();
        const color = (input.startsWith('#') ? input : '#' + input).toUpperCase();
        if (hexColor.test(color)) chooseColor(color);
        else hex.value = activeColor();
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
