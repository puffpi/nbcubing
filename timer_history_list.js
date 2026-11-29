(() => {
    'use strict';

    const chunkSize = 64;
    const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
    const escape = value => String(value ?? '-').replace(/[&<>"]/g, character => entities[character]);

    function cell(column, value, highlight, stat) {
        const text = escape(value);
        const action = stat !== undefined && (stat === 0 || text !== '-') ? ` data-stat="${stat}"` : '';
        const classes = column + (action ? ' clickable-time' : '') +
            (highlight ? (stat === 0 ? ' timer-pb-single' : ' timer-pb-avg') : '');
        return `<span class="${classes}" title="${text}"${action}>${text}</span>`;
    }

    function row(record, number) {
        return `<div class="timer-history-item" data-number="${number}">` +
            cell('col-id', number) + cell('col-time', record.displayTime, record.isPb, 0) +
            cell('col-stat', record.stat1Str, record.isStat1Pb, 1) +
            cell('col-stat', record.stat2Str, record.isStat2Pb, 2) + '</div>';
    }

    function chunk(rows, size) {
        return `<div class="timer-history-chunk" style="--timer-history-rows:${size}">${rows}</div>`;
    }

    window.createTimerHistoryList = (list, track, openRecord) => {
        const thumb = track.firstElementChild;
        let requested = null, displayed = null;
        let scrollRange = 0, thumbTravel = 0, rowHeight = 40;
        let drag = null, scrollFrame = 0;

        function moveThumb() {
            const top = list.scrollTop;
            track.setAttribute('aria-valuenow', String(Math.round(top)));
            if (!track.hidden) thumb.style.transform = `translateY(${top / scrollRange * thumbTravel}px)`;
        }

        function resizeScrollbar() {
            const height = list.clientHeight;
            scrollRange = Math.max(0, list.scrollHeight - height);
            track.hidden = !height || scrollRange <= 1;
            track.setAttribute('aria-valuemax', String(Math.round(scrollRange)));
            if (!track.hidden) {
                const thumbHeight = Math.min(height, Math.max(30, height * height / (scrollRange + height)));
                thumbTravel = height - thumbHeight;
                thumb.style.height = `${thumbHeight}px`;
            }
            moveThumb();
        }

        function refresh() {
            if (!requested || !list.clientHeight) return;
            if (displayed !== requested) {
                const { records, key } = requested;
                const top = displayed?.key === key ? list.scrollTop : 0;
                const blocks = [];
                let start = 0;
                let size = records.length % chunkSize || chunkSize;
                while (start < records.length) {
                    const end = start + size;
                    const rows = [];
                    for (let index = start; index < end; index++) rows.push(row(records[index], records.length - index));
                    blocks.push(chunk(rows.join(''), size));
                    start = end;
                    size = chunkSize;
                }
                list.innerHTML = blocks.join('');
                list.scrollTop = top;
                displayed = requested;
            }
            rowHeight = parseFloat(getComputedStyle(list).getPropertyValue('--timer-history-row-height')) || 40;
            resizeScrollbar();
        }

        function setRecords(key, records, revision, previousRevision) {
            if (requested?.key === key && requested.records === records && requested.revision === revision) return;
            requested = { key, records, revision, length: records.length };
            if (displayed?.key === key && displayed.records === records && displayed.revision === previousRevision &&
                records.length === displayed.length + 1) {
                const markup = row(records[0], records.length);
                const size = records.length % chunkSize || chunkSize;
                if (size === 1 || !list.firstElementChild) {
                    list.insertAdjacentHTML('afterbegin', chunk(markup, 1));
                } else {
                    list.firstElementChild.insertAdjacentHTML('afterbegin', markup);
                    list.firstElementChild.style.setProperty('--timer-history-rows', size);
                }
                displayed = requested;
                if (list.clientHeight) resizeScrollbar();
                return;
            }
            refresh();
        }

        list.tabIndex = 0;
        list.setAttribute('aria-label', '成绩列表，可上下滚动');
        list.addEventListener('scroll', () => {
            if (scrollFrame) return;
            scrollFrame = requestAnimationFrame(() => {
                scrollFrame = 0;
                moveThumb();
            });
        }, { passive: true });
        list.addEventListener('click', event => {
            const cell = event.target.closest('.clickable-time[data-stat]');
            if (!cell || displayed !== requested) return;
            const number = Number(cell.closest('.timer-history-item').dataset.number);
            openRecord(displayed.length - number, Number(cell.dataset.stat));
        });

        track.addEventListener('pointerdown', event => {
            if (event.isPrimary === false || event.button !== 0 || !thumbTravel || track.hidden) return;
            event.preventDefault();
            event.stopPropagation();
            if (event.target !== thumb) {
                const offset = event.clientY - track.getBoundingClientRect().top - thumb.offsetHeight / 2;
                list.scrollTop = offset / thumbTravel * scrollRange;
            }
            drag = { id: event.pointerId, y: event.clientY, top: list.scrollTop };
            track.setPointerCapture(event.pointerId);
            track.classList.add('is-dragging');
            moveThumb();
        });
        track.addEventListener('pointermove', event => {
            if (drag?.id !== event.pointerId || !thumbTravel || track.hidden) return;
            event.preventDefault();
            event.stopPropagation();
            list.scrollTop = drag.top + (event.clientY - drag.y) / thumbTravel * scrollRange;
            moveThumb();
        });
        const endDrag = event => {
            if (drag?.id !== event.pointerId) return;
            event.stopPropagation();
            drag = null;
            track.classList.remove('is-dragging');
        };
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) track.addEventListener(type, endDrag);
        track.addEventListener('click', event => event.stopPropagation());
        track.addEventListener('wheel', event => {
            event.preventDefault();
            event.stopPropagation();
            list.scrollTop += event.deltaY * (event.deltaMode === 1 ? rowHeight : event.deltaMode === 2 ? list.clientHeight : 1);
        }, { passive: false });
        track.addEventListener('keydown', event => {
            const delta = { ArrowDown: rowHeight, ArrowUp: -rowHeight, PageDown: list.clientHeight,
                PageUp: -list.clientHeight, ' ': (event.shiftKey ? -1 : 1) * list.clientHeight }[event.key];
            if (delta === undefined && !['Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            event.stopPropagation();
            list.scrollTop = event.key === 'Home' ? 0 : event.key === 'End' ? scrollRange : list.scrollTop + delta;
            moveThumb();
        });

        if (typeof ResizeObserver === 'function') new ResizeObserver(refresh).observe(list);
        else window.addEventListener('resize', refresh);
        return { setRecords, refresh };
    };
})();
