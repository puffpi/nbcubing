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
        const status = document.getElementById('timer-sort-status');
        let requested = null, displayed = null;
        let scrollRange = 0, thumbTravel = 0, rowHeight = 40;
        let drag = null, scrollFrame = 0;
        let ordered = null, renderedStart = -1, renderedEnd = -1, hasSorted = false, sortFrame = 0;
        const sort = window.createTimerHistorySort(() => {
            if (!requested) return;
            hasSorted = true;
            requested = { ...requested, mode: sort.mode };
            refreshAfterSorting();
        });

        function refreshAfterSorting() {
            if (sortFrame) cancelAnimationFrame(sortFrame);
            sortFrame = 0;
            if (requested.records.length < 1024) {
                status.hidden = true;
                list.removeAttribute('aria-busy');
                refresh();
                return;
            }
            status.hidden = false;
            list.setAttribute('aria-busy', 'true');
            // Paint feedback before rendering large sort results.
            sortFrame = requestAnimationFrame(() => {
                sortFrame = requestAnimationFrame(() => {
                    sortFrame = 0;
                    try { refresh(); }
                    finally {
                        status.hidden = true;
                        list.removeAttribute('aria-busy');
                    }
                });
            });
        }

        function renderSortedWindow(top = list.scrollTop) {
            if (!ordered) return;
            const first = Math.floor(top / rowHeight / chunkSize) * chunkSize;
            const start = Math.max(0, first - chunkSize);
            const end = Math.min(ordered.length, first + 2 * chunkSize +
                Math.ceil(list.clientHeight / rowHeight / chunkSize) * chunkSize);
            if (start === renderedStart && end === renderedEnd) return;
            renderedStart = start;
            renderedEnd = end;
            const { records } = displayed;
            const rows = [];
            for (let position = start; position < end; position++) {
                const index = ordered[position];
                rows.push(row(records[index], records.length - index));
            }
            list.innerHTML = chunk('', start) + rows.join('') + chunk('', ordered.length - end);
        }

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
            if (sortFrame || !requested || !list.clientHeight) return;
            rowHeight = parseFloat(getComputedStyle(list).getPropertyValue('--timer-history-row-height')) || 40;
            if (displayed !== requested) {
                const { records, key, mode } = requested;
                const sameView = displayed?.key === key && displayed.mode === mode;
                const top = sameView ? Math.min(list.scrollTop, Math.max(0, records.length * rowHeight - list.clientHeight)) : 0;
                displayed = requested;
                if (mode !== 'default' || (hasSorted && records.length > 3 * chunkSize)) {
                    ordered = mode === 'default' ? records.map((_, index) => index) : sort.order(records);
                    renderedStart = renderedEnd = -1;
                    renderSortedWindow(top);
                } else {
                    ordered = null;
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
                }
                list.scrollTop = top;
            } else {
                renderSortedWindow();
            }
            resizeScrollbar();
        }

        function setRecords(key, records, revision, previousRevision) {
            if (requested?.key === key && requested.records === records && requested.revision === revision) return;
            const groupChanged = key !== requested?.key;
            sort.setGroup(key);
            requested = { key, records, revision, length: records.length, mode: sort.mode };
            if (sortFrame || (hasSorted && groupChanged)) {
                refreshAfterSorting();
                return;
            }
            if (!ordered && sort.mode === 'default' && displayed?.mode === 'default' &&
                displayed.key === key && displayed.records === records && displayed.revision === previousRevision &&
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
                if (displayed === requested) renderSortedWindow();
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
        return { setRecords, refresh, openSort: sort.open };
    };
})();
