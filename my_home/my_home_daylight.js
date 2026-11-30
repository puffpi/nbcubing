(() => {
    'use strict';

    const storageKey = 'nbMyHomeDaylight';
    const presets = { morning: 6.5, noon: 12, evening: 17.5, night: 0 };
    const timeLabels = new Map([['morning', '清晨'], ['noon', '正午'], ['evening', '傍晚'], ['night', '夜晚']]);
    const celestialLabels = new Map([['earth', '日地月'], ['gargantua', '黑洞'], ['three', '三体']]);
    const minutesPerHour = 60000;
    const wrapHour = value => (value % 24 + 24) % 24;

    window.createMyHomeDaylight = ({ THREE, page, scene, sun, ambient, lamps, clouds, lanterns, streetLights, skyRenderer, water, lampPools, reducedMotion, invalidateShadows, repaint }) => {
        let saved;
        try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch {}
        const settings = {
            cycle: saved?.cycle === true,
            realTime: saved?.realTime === true,
            fixed: Object.hasOwn(presets, saved?.fixed) ? saved.fixed : 'noon',
            celestial: celestialLabels.has(saved?.celestial) ? saved.celestial : 'earth',
            start: Number.isFinite(saved?.start) ? saved.start : Date.now() - 12 * minutesPerHour
        };
        const night = ['#13213d', '#435477', '#909bc9', '#364768', '#8496c2', '#5579a0', '#857b75'];
        const morning = ['#556990', '#ebae86', '#ffdd9e', '#c3a9a6', '#ffe2bc', '#c2d4ed', '#b79d8d'];
        const noon = ['#3e7d91', '#b6dcd2', '#fff2bb', '#c1ddd2', '#fff1da', '#eaf7fb', '#9b8c79'];
        const evening = ['#62547a', '#e9a782', '#ffbc78', '#b794a5', '#ffd0a0', '#c2cced', '#a98b81'];
        const frames = [[0, night], [5, night], [6.25, morning], [9, noon], [15, noon],
            [17.75, evening], [20, night], [24, night]]
            .map(([hour, colors]) => ({ hour, colors: colors.map(value => new THREE.Color(value)) }));
        const colors = frames[0].colors.map(value => value.clone());
        const otherSkies = {
            gargantua: ['#06070a', '#101014', '#fff1dd', '#111114', '#fff1db', '#555360', '#302b29'],
            three: ['#477894', '#d7c4ae', '#fff1b5', '#aabbc1', '#fff0cc', '#cedefb', '#bd9d7d']
        };
        const daylightGroups = [...page.querySelectorAll('[data-daylight-option]')];
        const loading = page.querySelector('.my-home-time-loading');
        const fixedPicker = page.querySelector('[data-my-home-time]');
        const celestialPicker = page.querySelector('[data-my-home-celestial]');
        const pickers = [[fixedPicker, timeLabels, 'fixed'], [celestialPicker, celestialLabels, 'celestial']];
        const dialog = fixedPicker.closest('dialog');
        const direction = new THREE.Vector3();
        let nextUpdate = 0;
        let shadowHour = NaN, displayHour = NaN, timeShift;

        function hourAt(now) {
            if (!settings.cycle) return presets[settings.fixed];
            if (!settings.realTime) return wrapHour((now - settings.start) / minutesPerHour);
            const date = new Date(now);
            return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
        }

        function syncControls() {
            const fixedSky = settings.celestial !== 'earth';
            page.dataset.celestial = settings.celestial;
            for (const group of daylightGroups) {
                const option = group.dataset.daylightOption;
                for (const button of group.querySelectorAll('button')) {
                    button.setAttribute('aria-pressed', String(settings[option] === (button.dataset.value === 'true')));
                    button.disabled = fixedSky || (option === 'realTime' && (!settings.cycle || Boolean(timeShift)));
                }
            }
            for (const [trigger, labels, option] of pickers) trigger.querySelector('span').textContent = labels.get(settings[option]);
            fixedPicker.disabled = fixedSky || settings.cycle;
            if (fixedPicker.disabled) setInlinePickerOpen(fixedPicker, false);
        }

        function lightIsland({ direct, fill, ground, fog, horizon, direction, twilight, daylight, nightLight, intensity }) {
            sun.intensity = intensity;
            sun.color.copy(direct);
            ambient.intensity = .39 + twilight * .44;
            ambient.color.copy(fill);
            ambient.groundColor.copy(ground);
            scene.fog.color.copy(fog);
            lamps.forEach((lamp, index) => lamp.intensity = (index ? .34 : .58) * (1 - daylight * .72));
            lanterns.material.emissiveIntensity = nightLight * .85;
            for (const light of streetLights) light.intensity = nightLight * .88;
            lampPools.value = nightLight;
            water.setLight(horizon, direction, 1 - twilight);
            clouds.setLight(fill, twilight, settings.celestial, skyRenderer.suns, direction);
        }

        function update(force = false, frameTime = performance.now()) {
            if (settings.celestial !== 'earth') {
                if (!force) return;
                const [sky, horizon, glow, fog, direct, fill, ground] = otherSkies[settings.celestial].map(value => new THREE.Color(value));
                const primary = skyRenderer.setMode(settings.celestial);
                const dark = settings.celestial === 'gargantua';
                lightIsland({ direct, fill, ground, fog, horizon, direction: primary, twilight: dark ? .045 : 1,
                    daylight: dark ? .06 : .92, nightLight: dark ? 1 : 0, intensity: dark ? .38 : 1.13 });
                skyRenderer.setLight(sky, horizon, glow, primary, dark ? .225 : 0, false, 0);
                sun.position.copy(primary).multiplyScalar(85);
                invalidateShadows();
                return;
            }
            const now = Date.now();
            if (!force && !timeShift && (!settings.cycle || now < nextUpdate)) return;
            if (force) skyRenderer.setMode('earth');
            nextUpdate = now + 300;
            const target = hourAt(now);
            let hour = target;
            if (timeShift) {
                // Give the loading indicator a paint before applying the new lighting.
                if (frameTime < timeShift.start) return;
                const duration = reducedMotion.matches ? 1 : timeShift.duration;
                const progress = Math.min(1, (frameTime - timeShift.start) / duration);
                if (progress < 1) {
                    const ease = progress * progress * (3 - 2 * progress);
                    hour = wrapHour(timeShift.from + timeShift.delta * ease);
                } else {
                    timeShift = null;
                    loading.hidden = true;
                    syncControls();
                    force = true;
                }
            }
            displayHour = hour;
            const end = frames.findIndex(frame => frame.hour > hour);
            const a = frames[end - 1], b = frames[end];
            const blend = (hour - a.hour) / (b.hour - a.hour);
            colors.forEach((color, index) => color.copy(a.colors[index]).lerp(b.colors[index], blend));
            const [sky, horizon, glow, fog, direct, fill, ground] = colors;
            const angle = (hour - 6) * Math.PI / 12;
            const elevation = Math.sin(angle);
            const day = Math.max(0, elevation);
            const twilight = Math.min(1, Math.max(0, (elevation + .20) / .55));
            const daylight = day ** .65;
            const moon = hour < 6 || hour >= 18;
            const nightLight = Math.min(1, Math.max(0, (-elevation + .025) / .15));
            const azimuth = moon ? angle + Math.PI : angle;
            direction.set(-Math.cos(azimuth) * .83, Math.max(.035, Math.abs(elevation)) * .83, .55).normalize();
            const intensity = moon ? .13 * nightLight : .035 + daylight * 1.14;
            lightIsland({ direct, fill, ground, fog, horizon, direction, twilight, daylight, nightLight, intensity });
            if (moon) sun.color.set('#a3b9e4');
            const darkness = Math.min(1, Math.max(0, (hour >= 12 ? hour - 17.5 : 6.5 - hour) / 2.1));
            skyRenderer.setLight(sky, horizon, glow, direction, darkness * darkness * (3 - 2 * darkness), moon,
                .26 + .74 * Math.min(1, Math.abs(elevation) * 6.5));

            // Keep the same GPU program through sunrise and sunset. Move the shadow map once
            // the time transition has settled, rather than rebuilding it at every intermediate hour.
            const elapsed = Math.abs(wrapHour(hour - shadowHour + 12) - 12);
            if (!timeShift && (force || !Number.isFinite(shadowHour) || elapsed >= .12)) {
                sun.position.copy(direction).multiplyScalar(85);
                invalidateShadows();
                shadowHour = hour;
            }
        }

        function change(option, value) {
            if (settings[option] === value) return;
            const now = Date.now(), current = Number.isFinite(displayHour) ? displayHour : hourAt(now);
            settings[option] = value;
            if (settings.cycle && !settings.realTime && (option === 'cycle' || option === 'realTime')) {
                settings.start = now - current * minutesPerHour;
            }
            try { localStorage.setItem(storageKey, JSON.stringify(settings)); } catch {}
            if (option === 'realTime' || (option === 'cycle' && settings.cycle && settings.realTime)) {
                const delta = wrapHour(hourAt(now) - current + 12) - 12;
                if (Math.abs(delta) >= .25) {
                    timeShift = { from: current, delta, start: performance.now() + 36,
                        duration: 430 + Math.min(240, Math.abs(delta) * 20) };
                    loading.hidden = false;
                }
            } else {
                timeShift = null;
                loading.hidden = true;
            }
            syncControls();
            if (!timeShift) update(true);
            repaint();
        }
        for (const group of daylightGroups) {
            group.addEventListener('click', event => {
                const button = event.target.closest('button');
                if (button && !button.disabled) change(group.dataset.daylightOption, button.dataset.value === 'true');
            });
        }
        for (const [trigger, labels, option] of pickers) {
            trigger.addEventListener('click', () => {
                toggleInlineOptions(trigger, labels, settings[option], value => change(option, value));
                const menu = trigger.nextElementSibling;
                if (!menu.hidden) menu.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            });
        }
        dialog.addEventListener('click', event => {
            for (const [trigger] of pickers) {
                if (!trigger.parentElement.contains(event.target)) setInlinePickerOpen(trigger, false);
            }
        });
        dialog.addEventListener('cancel', event => {
            const [trigger] = pickers.find(([picker]) => picker.getAttribute('aria-expanded') === 'true') ?? [];
            if (!trigger) return;
            event.preventDefault();
            setInlinePickerOpen(trigger, false);
            trigger.focus();
        });
        dialog.addEventListener('close', () => {
            for (const [trigger] of pickers) setInlinePickerOpen(trigger, false);
        });
        syncControls();
        update(true);
        return { update, isTransitioning: () => Boolean(timeShift) };
    };
})();
