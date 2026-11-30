(() => {
    'use strict';

    const storageKey = 'nbMyHomeControlsV1';
    const options = {
        movement: [['direction', '方向键'], ['joystick', '摇杆']],
        fps: [[30, '30'], [60, '60'], [120, '120']]
    };

    window.createMyHomeControls = (page, resetInputs, canMove, jump) => {
        let saved;
        try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch {}
        const preferences = {
            movement: saved?.movement === 'joystick' ? 'joystick' : 'direction',
            swap: saved?.swap === true,
            fps: options.fps.some(([value]) => value === saved?.fps) ? saved.fps : 60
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
            for (const button of swap.querySelectorAll('button')) {
                button.setAttribute('aria-pressed', String((button.dataset.value === 'true') === preferences.swap));
            }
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
                const menu = picker.nextElementSibling;
                if (!menu.hidden) menu.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            });
        }
        swap.addEventListener('click', event => {
            const button = event.target.closest('button');
            if (button) change('swap', button.dataset.value === 'true');
        });
        dialog.addEventListener('click', event => {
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
            clear() {
                pointers.clear();
                updateDirection();
            }
        };
    };
})();
