(() => {
    'use strict';

    const storageKey = 'nbMyHomeControlsV1';
    const options = {
        movement: [['direction', '方向键'], ['joystick', '摇杆']],
        fps: [[30, '30'], [60, '60'], [120, '120']],
        avatar: [['male', '男'], ['female', '女']]
    };

    window.createMyHomeControls = (page, resetInputs, canMove, jump) => {
        let saved;
        try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch {}
        const preferences = {
            movement: saved?.movement === 'joystick' ? 'joystick' : 'direction',
            size: Number.isInteger(saved?.size) ? Math.min(76,Math.max(36,saved.size)) : null,
            swap: saved?.swap === true,
            fps: options.fps.some(([value]) => value === saved?.fps) ? saved.fps : 60,
            avatar: saved?.avatar === 'female' ? 'female' : 'male'
        };
        const dialog = page.querySelector('.my-home-settings');
        const pickers = [...dialog.querySelectorAll('[data-home-option]')];
        const swap = dialog.querySelector('[data-home-swap-option]');
        const directionPad = page.querySelector('.my-home-direction-pad');
        const jumpButton = page.querySelector('.my-home-jump');
        const pointers = new Map();
        const direction = { x: 0, z: 0 };

        function updateDirection() {
            const held = new Set(pointers.values());
            direction.x = Number(held.has('right')) - Number(held.has('left'));
            direction.z = Number(held.has('down')) - Number(held.has('up'));
        }

        function syncSettings() {
            page.dataset.movement = preferences.movement;
            page.toggleAttribute('data-jump-left', preferences.swap);
            for (const picker of pickers) {
                const key = picker.dataset.homeOption;
                picker.querySelector('span').textContent = options[key].find(([value]) => value === preferences[key])[1];
            }
            const size=preferences.size ?? (matchMedia('(max-width:540px),(max-height:540px)').matches?52:46);
            page.style.setProperty('--home-key',size+'px');
            page.querySelector('#home-size output').value=size;
            page.querySelector('#home-size-minus').disabled=size<=36;
            page.querySelector('#home-size-plus').disabled=size>=76;
            swap.checked = preferences.swap;
        }

        function change(key, value) {
            if (preferences[key] === value) return;
            preferences[key] = value;
            resetInputs();
            syncSettings();
            try { localStorage.setItem(storageKey, JSON.stringify(preferences)); } catch {}
        }

        for (const picker of pickers) {
            const key = picker.dataset.homeOption;
            picker.addEventListener('click', () => {
                toggleInlineOptions(picker, options[key], preferences[key], value => change(key, value));
            });
        }
        for(const [id,delta] of [['minus',-2],['plus',2]]) {
            const button = page.querySelector('#home-size-'+id);
            const adjust = () => change('size', Math.max(36, Math.min(76, Number(page.querySelector('#home-size output').value)+delta)));
            let timer, repeated;
            const stop = () => clearTimeout(timer);
            button.onpointerdown = event => {
                if (!event.isPrimary || event.button || button.disabled) return;
                button.setPointerCapture(event.pointerId);
                repeated = false;
                timer = setTimeout(function tick() {
                    if (!dialog.open || button.disabled || document.hidden) return;
                    repeated = true;
                    adjust();
                    timer = setTimeout(tick, 80);
                }, 360);
            };
            button.onlostpointercapture = button.onpointerup = button.onpointercancel = stop;
            dialog.addEventListener('close', stop);
            window.addEventListener('blur', stop);
            button.onclick = event => { if (!repeated || !event.detail) adjust(); };
        }
        swap.addEventListener('change', () => change('swap', swap.checked));
        // Use the panel's local coordinates even when the phone UI is rotated.
        // Make room below the trigger by scrolling only its existing panel.
        function fitMenu(trigger) {
            if (!trigger) return;
            const menu = trigger.nextElementSibling;
            if (menu.hidden) return;
            const panel = trigger.closest('[data-my-home-settings-panel]');
            const top = Math.max(0, trigger.parentElement.offsetTop - 1);
            const room = Math.max(0, panel.clientHeight - menu.offsetTop - 2);
            menu.style.maxHeight = room + 'px';
            const minScroll = top + menu.offsetHeight - room;
            panel.scrollTop = Math.min(top, Math.max(panel.scrollTop, minScroll));
        }
        new ResizeObserver(() => {
            if (dialog.open) fitMenu(dialog.querySelector('.inline-picker-trigger[aria-expanded="true"]'));
        }).observe(dialog);
        dialog.addEventListener('click', event => {
            fitMenu(event.target.closest('.inline-picker-trigger'));
            for (const picker of pickers) if (!picker.parentElement.contains(event.target)) setInlinePickerOpen(picker, false);
        });
        dialog.addEventListener('cancel', event => {
            const picker = pickers.find(button => button.getAttribute('aria-expanded') === 'true');
            if (!picker) return;
            event.preventDefault();
            setInlinePickerOpen(picker, false);
            picker.focus();
        });
        dialog.addEventListener('close', () => pickers.forEach(picker => setInlinePickerOpen(picker, false)));

        directionPad.addEventListener('pointermove', event => {
            if (!pointers.has(event.pointerId) || !preferences.swap || !canMove()) return;
            const target = document.elementFromPoint(event.clientX, event.clientY);
            const nextKey = target?.closest('[data-home-direction]');
            const previousDirection = pointers.get(event.pointerId);
            if (nextKey && directionPad.contains(nextKey)) {
                pointers.set(event.pointerId, nextKey.dataset.homeDirection);
            } else if (jumpButton.contains(target)) {
                // Jump reads the held direction to set the player's velocity in the air.
                if (previousDirection) jump();
                pointers.set(event.pointerId, null);
            } else {
                const bounds = directionPad.getBoundingClientRect();
                if (event.clientX >= bounds.left && event.clientX <= bounds.right &&
                    event.clientY >= bounds.top && event.clientY <= bounds.bottom) return;
                pointers.set(event.pointerId, null);
            }
            if (pointers.get(event.pointerId) !== previousDirection) updateDirection();
        });

        for (const button of directionPad.querySelectorAll('[data-home-direction]')) {
            button.addEventListener('pointerdown', event => {
                if (event.button !== 0 || !canMove()) return;
                event.preventDefault();
                button.setPointerCapture(event.pointerId);
                pointers.set(event.pointerId, button.dataset.homeDirection);
                updateDirection();
            });
            for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
                button.addEventListener(type, event => {
                    if (pointers.delete(event.pointerId)) updateDirection();
                });
            }
        }
        syncSettings();
        return {
            direction,
            get fps() { return preferences.fps; },
            get avatar() { return preferences.avatar; },
            clear() {
                pointers.clear();
                updateDirection();
            }
        };
    };
})();
