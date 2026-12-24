// Vertical scroll thumbs use the same pointer capture model as NB Timer.
(() => {
    // Explicit internal scroll areas. Never infer opt-in from overflow:auto.
    // Page pickers, the document and the timer history (its own thumb) stay out.
    const candidates = [
        '.autocomplete-list', '.inline-picker-menu', '.directory-filter-options',
        '.directory-pk-suggestions', '#pk-modal-list', '#pk-confirm-modal > .pk-confirm-card',
        '.competition-detail-people-list', '.monthly-entry-loading',
        '.discovery-page .d-dialog', '#d-lab-input',
        '.avg-scroll-container', '.dist-chart-container',
        '.timer-daily-card', '#timer-sort-dialog',
        '#timer-practice-panel', '#timer-goal-dialog', '#timer-db-skipped',
        ':is(#timer-clear-modal,#timer-export-modal,#timer-import-modal,#timer-db-result-modal) > .pk-confirm-card',
        ':is(#favorite-solve-dialog,#timer-group-stats-popup) .edit-score-content',
        '.solve-confirm-card', '.manual-score-card', '#timer-page.active .scramble-container',
        '#cube-appearance-modal > .cube-appearance-card', '.timer-bluetooth-card',
        '#timer-page.active #timer-smart-result > .smart-result-card',
        '.smart-analysis-card', '.smart-analysis-table-scroll', '.smart-analysis-content', '.smart-analysis-footer',
        '#chal-settings-modal.challenge-font-preview .edit-score-content',
        '#challenge-page.challenge-smart .challenge-scramble:not(.challenge-scramble-after)',
        '#challenge-bluetooth-dialog .cube-appearance-card', '#challenge-bluetooth-dialog .timer-bluetooth-devices',
        '.forum-modal-card', '#forum-modal textarea', '#forum-comment-body', '#profile-chat-form textarea', '#ce-algorithm',
        '.profile-chat-emoji', '.composer-emoji-grid',
        '.my-home-settings-layout [data-my-home-settings-panel]', '#my-home-page dialog.my-home-funds[open]'
    ].join(',');
    const settingsPanel = '[data-my-home-settings-panel]';
    const tracks = new Map();
    let frame, discovery;
    const dirty = new Set();
    const queue = (root = null) => {
        if (!root) {
            if (!frame) frame = requestAnimationFrame(layout);
            return;
        }
        dirty.add(root);
        // Let navigation paint first. Scrolling existing tracks still runs every frame.
        if (!discovery) discovery = requestAnimationFrame(() => setTimeout(discover, 0));
    };
    const resize = new ResizeObserver(()=>queue());
    function attach(el, host) {
        const track = document.createElement('div');
        const thumb = document.createElement('i');
        track.className = 'vertical-scroll-track';
        track.setAttribute('aria-hidden','true');
        track.append(thumb);
        host.append(track);
        const item = {track,thumb,host};
        tracks.set(el,item);
        el.classList.add('custom-scroll-y');
        let drag;
        const axis = e => item.rotated ? -e.clientX : e.clientY;
        track.onpointerdown = e => {
            if (!e.isPrimary || e.button || !item.travel) return;
            e.preventDefault();
            e.stopPropagation();
            track.setPointerCapture(e.pointerId);
            drag = {id:e.pointerId, start:axis(e), top:el.scrollTop, ratio:item.range/item.travel};
            track.classList.add('dragging');
        };
        track.onpointermove = e => {
            if (drag?.id !== e.pointerId) return;
            e.stopPropagation();
            el.scrollTop = drag.top + (axis(e)-drag.start)*drag.ratio;
            queue();
        };
        track.onpointerup = track.onpointercancel = track.onlostpointercapture = e => {
            if (drag?.id !== e.pointerId) return;
            drag = null;
            track.classList.remove('dragging');
        };
        track.onclick = e => e.stopPropagation();
        track.onwheel = e => {
            if (e.ctrlKey) return;
            e.preventDefault();
            el.scrollTop += e.deltaY;
        };
        return item;
    }
    const watched = new Set();
    function watch(el) {
        if (watched.has(el) || el.matches('html,body,.page-container,#ce-history')) return;
        // Reserve the same text width even on the first paint after a tab switch.
        if (el.matches(settingsPanel)) el.classList.add('custom-scroll-y');
        resize.observe(el);
        watched.add(el);
    }
    function discover() {
        discovery = 0;
        for (const el of watched) {
            if (el.isConnected && el.matches(candidates)) continue;
            el.classList.remove('scroll-lane','custom-scroll-y');
            resize.unobserve(el);
            watched.delete(el);
        }
        for (const root of dirty) {
            if (root !== document) {
                if (!root.isConnected || root.closest('.page-container:not(.active)')) continue;
                const page = root.closest('.page-container');
                if (dirty.has(document) || (page && page !== root && dirty.has(page))) continue;
                if (root.matches(candidates)) watch(root);
            }
            root.querySelectorAll(candidates).forEach(watch);
        }
        dirty.clear();
        queue();
    }
    function layout() {
        frame = 0;
        const visible = new Set();
        for (const el of watched) {
            if (el.closest('.page-container:not(.active)')) continue;
            const height = el.clientHeight;
            if (!height || el.closest('[inert]')) continue;
            const style = getComputedStyle(el);
            if (style.visibility !== 'visible' || style.scrollbarWidth === 'none' || !/^(auto|scroll|overlay)$/.test(style.overflowY)) continue;
            // Reserve a lane only after overflow is detected.
            if (el.scrollHeight > height + 1 && !el.classList.contains('scroll-lane') &&
                !el.matches('#home-athlete-dialog,.directory-table-wrap,.competition-table-scroll,.table-responsive') &&
                parseFloat(style.paddingRight)<16 && /auto|scroll/.test(style.overflowY)) {
                const bar = getComputedStyle(el,'::-webkit-scrollbar');
                if (bar.display === 'none' || bar.width === '0px') continue;
                el.classList.add('scroll-lane');
            }
            if (el.scrollHeight <= height+1) continue;
            if (!tracks.has(el) && !el.matches(settingsPanel)) {
                const bar = getComputedStyle(el,'::-webkit-scrollbar');
                if (bar.display === 'none' || bar.width === '0px') continue;
            }
            const host = el.closest('dialog[open]') || document.body;
            const modal = host !== document.body;
            const rotated = modal && !!host.closest('#my-home-page[data-rotated]');
            const rect = el.getBoundingClientRect();
            const base = modal && host.getBoundingClientRect();
            const y = modal ? (rotated ? base.right-rect.right : rect.top-base.top) + host.scrollTop-host.clientTop : rect.top;
            const x = modal ? (rotated ? rect.bottom-base.top : rect.right-base.left)-host.clientLeft : rect.right;
            if (!modal && (y+height<0 || y>innerHeight)) continue;
            const item = tracks.get(el) || attach(el,host);
            visible.add(el);
            const size = Math.max(24,(height-8)*height/el.scrollHeight);
            item.range = el.scrollHeight-height;
            item.travel = Math.max(0,height-8-size);
            item.rotated = rotated;
            const offset = Math.max(0,Math.min(1,el.scrollTop/item.range))*item.travel;
            Object.assign(item.track.style,{position:modal?'absolute':'fixed',left:(x-16)+'px',top:(y+4+offset)+'px',height:size+'px'});
        }
        for (const [el,item] of tracks) if (!visible.has(el)) {
            item.track.remove();
            if (!el.matches(settingsPanel)) el.classList.remove('custom-scroll-y');
            tracks.delete(el);
        }
    }
    new MutationObserver(records=>{
        let settingsChanged = false;
        for (const change of records) {
            const target = change.target;
            if (target.closest?.('.vertical-scroll-track')) continue;
            // 'hidden' changes on both panels in one task. Measure the new one before paint,
            // without waiting for the deferred discovery pass or a second ResizeObserver frame.
            if (change.attributeName === 'hidden' && target.matches(settingsPanel)) {
                watch(target);
                settingsChanged = true;
                continue;
            }
            if (change.type === 'childList') {
                // Ignore timer ticks and the scrollbar elements themselves.
                const elements = [...change.addedNodes,...change.removedNodes].filter(
                    node=>node.nodeType===1 && !node.classList.contains('vertical-scroll-track'));
                if (elements.length) queue(target);
                if (target.closest?.('dialog') || watched.has(target)) queue();
            } else if (change.attributeName !== 'class' || target.matches('.page-container,dialog,body,html')) {
                queue(target);
            } else if (watched.has(target)) queue();
        }
        if (settingsChanged) {
            cancelAnimationFrame(frame);
            layout();
        }
    }).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open','hidden','class']});
    document.addEventListener('scroll',()=>queue(),true);
    document.addEventListener('input',()=>queue(),true);
    window.addEventListener('resize',()=>queue(document));
    queue(document);
})();