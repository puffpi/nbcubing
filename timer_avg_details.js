(() => {
    const overlay = document.getElementById('avg-details-popup');
    const card = overlay.querySelector('.edit-score-content');
    const list = document.getElementById('avg-details-list');
    const items = document.getElementById('avg-details-items');
    const track = document.getElementById('avg-details-scrollbar');
    const thumb = track.firstElementChild;
    let pressedOutside = false;
    let scrollRange = 0;
    let thumbTravel = 0;
    let drag;

    function moveThumb() {
        const top = scrollRange ? list.scrollTop / scrollRange * thumbTravel : 0;
        thumb.style.transform = "translateY(" + top + "px)";
        track.setAttribute('aria-valuenow', String(Math.round(list.scrollTop)));
    }

    function refreshGeometry() {
        const height = list.clientHeight;
        scrollRange = list.scrollHeight - height;
        track.hidden = !height || scrollRange < 1;
        if (track.hidden) return;
        const thumbHeight = Math.min(height, Math.max(30, height * height / list.scrollHeight));
        thumbTravel = height - thumbHeight;
        thumb.style.height = thumbHeight + "px";
        track.setAttribute('aria-valuemax', String(scrollRange));
        moveThumb();
    }

    const resizeObserver = new ResizeObserver(refreshGeometry);
    resizeObserver.observe(list);
    resizeObserver.observe(items);
    list.addEventListener('scroll', moveThumb, { passive: true });

    track.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0 || thumbTravel <= 0) return;
        event.preventDefault();
        track.focus({ preventScroll: true });
        if (event.target !== thumb) {
            const offset = event.clientY - track.getBoundingClientRect().top - thumb.offsetHeight / 2;
            list.scrollTop = offset / thumbTravel * scrollRange;
        }
        drag = { id: event.pointerId, y: event.clientY, top: list.scrollTop };
        track.setPointerCapture(event.pointerId);
        track.classList.add('is-dragging');
    });
    track.addEventListener('pointermove', event => {
        if (drag?.id !== event.pointerId || thumbTravel <= 0) return;
        list.scrollTop = drag.top + (event.clientY - drag.y) / thumbTravel * scrollRange;
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        track.addEventListener(type, event => {
            if (drag?.id !== event.pointerId) return;
            drag = null;
            track.classList.remove('is-dragging');
        });
    }
    track.addEventListener('wheel', event => {
        event.preventDefault();
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? list.clientHeight : 1;
        list.scrollTop += event.deltaY * unit;
    }, { passive: false });
    track.addEventListener('keydown', event => {
        const step = { ArrowUp: -40, ArrowDown: 40, PageUp: -list.clientHeight, PageDown: list.clientHeight }[event.key];
        if (step === undefined && event.key !== 'Home' && event.key !== 'End') return;
        event.preventDefault();
        list.scrollTop = event.key === 'Home' ? 0 : event.key === 'End' ? scrollRange : list.scrollTop + step;
    });

    document.addEventListener('pointerdown', event => {
        pressedOutside = overlay.style.display === 'flex' && !card.contains(event.target);
    }, true);
    document.addEventListener('click', event => {
        const close = pressedOutside && overlay.style.display === 'flex' && !card.contains(event.target);
        pressedOutside = false;
        if (!close) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        closeAvgDetails();
    }, true);
    overlay.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        closeAvgDetails();
    });
})();
