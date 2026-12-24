// Reuse each stepper's click handler so limits and previews match single presses.
// The inventory and shop use their own repeat handlers for dynamically replaced controls.
(() => {
    const selector = '.ce-stepper button';
    let press;
    let suppressClick;

    function stop(event) {
        if (!press || (event?.pointerId != null && event.pointerId !== press.id)) return;
        clearTimeout(press.timer);
        press = null;
    }

    document.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0) return;
        stop();
        suppressClick = null;
        const button = event.target.closest(selector);
        if (!button || button.disabled) return;
        const input = button.parentElement.querySelector('input');
        const current = { id: event.pointerId, timer: 0 };
        press = current;
        button.setPointerCapture(current.id);
        function repeat() {
            if (press !== current) return;
            if (button.disabled || document.hidden || !button.getClientRects().length ||
                button.closest('[hidden], [inert], dialog:not([open])')) {
                stop();
                return;
            }
            suppressClick = button;
            const before = input.value;
            button.click();
            if (input.value === before || button.disabled) stop();
            else if (press === current) current.timer = setTimeout(repeat, 75);
        }
        current.timer = setTimeout(repeat, 330);
    }, true);

    // Suppress only the physical release click, not repeats or keyboard activation.
    document.addEventListener('click', event => {
        if (event.detail && suppressClick && suppressClick.contains(event.target)) {
            suppressClick = null;
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }, true);
    document.addEventListener('contextmenu', event => {
        if (event.target.closest(selector)) event.preventDefault();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        window.addEventListener(type, stop, true);
    }
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
})();
