(() => {
    'use strict';

    const key = 'nbSiteBackground';
    const root = document.documentElement;
    const get = name => document.getElementById('site-background-' + name);
    const preset = get('preset');
    const file = get('file');
    const importButton = get('import');
    const toggle = get('enabled');
    const landscape = matchMedia('(orientation: landscape)');
    const lightInk = '#ffffff';
    const darkInk = '#334155';
    const jpeg = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
    let settings = readSettings();
    let sampledBackground;

    function readSettings() {
        let value;
        try { value = JSON.parse(localStorage.getItem(key)); } catch {}
        const image = jpeg.test(value?.image) ? value.image : '';
        // Old color choices no longer override the background. Keep imported images and their switch.
        return {image, enabled:!!image && value?.enabled === true, preset:value?.preset !== false};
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

    function wallpaper() {
        const name = landscape.matches ? 'wallpaper_pad.webp' : 'wallpaper_phone.webp';
        // Resolve relative to index.html, including on a project subpath.
        const url = new URL('image/' + name, document.baseURI);
        // The matching gradient stays behind the photo during a slow first load or rotation.
        return `url("${url.href}"), linear-gradient(#192736, #455c6b 52%, #081624)`;
    }

    function applyBackground() {
        const dark = root.dataset.theme === 'dark';
        const {image, enabled} = settings;
        const showPreset = settings.preset && !enabled;
        root.style.setProperty('--site-background-color', dark ? '#000000' : '#ffffff');
        root.style.setProperty('--site-background-layer', enabled ? `url("${image}")` : showPreset ? wallpaper() : 'none');
        // Both built-in photos have a dark sky and foreground. Only sample user images.
        root.style.setProperty('--site-divider-ink', dark || showPreset ? lightInk : darkInk);
        root.classList.toggle('dark-site-header', dark || showPreset);
        if (!enabled) {
            sampledBackground = null;
            return;
        }
        if (sampledBackground?.image !== image) {
            sampledBackground = {image, ink:imageDividerInk(image).catch(() => null)};
        }
        const selected = sampledBackground;
        selected.ink.then(ink => {
            if (!ink || selected !== sampledBackground) return;
            root.style.setProperty('--site-divider-ink', ink.divider);
            ink.sampleHeader();
        });
    }

    function apply() {
        preset.checked = settings.preset;
        toggle.checked = settings.enabled;
        toggle.disabled = !settings.image;
        applyBackground();
    }

    function save(changes) {
        const next = {...settings, ...changes};
        localStorage.setItem(key, JSON.stringify(next));
        settings = next;
        apply();
    }

    window.addEventListener('site-theme-change', applyBackground);
    window.addEventListener('resize', () => {
        const selected = sampledBackground;
        if (selected) selected.ink.then(ink => {
            if (selected === sampledBackground) ink?.sampleHeader();
        });
    });
    function rotateWallpaper() {
        if (settings.preset && !settings.enabled) applyBackground();
    }
    if (landscape.addEventListener) landscape.addEventListener('change', rotateWallpaper);
    else landscape.addListener(rotateWallpaper);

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

    for (const [input, name] of [[preset, 'preset'], [toggle, 'enabled']]) {
        input.addEventListener('change', () => {
            try { save({[name]:input.checked}); }
            catch { apply(); }
        });
    }

    window.addEventListener('storage', event => {
        if (event.key !== key && event.key !== null) return;
        settings = readSettings();
        apply();
    });
    apply();
})();
