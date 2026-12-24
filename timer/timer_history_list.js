(() => {
    'use strict';

    const scrollBuffer = 24;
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


    window.createTimerHistoryList = (list, track, openRecord) => {
        const thumb = track.firstElementChild;
        const status = document.getElementById('timer-sort-status');
        let requested = null, displayed = null;
        let scrollRange = 0, thumbTravel = 0, rowHeight = 40;
        let drag = null, scrollFrame = 0;
        let ordered = null, renderedStart = 0, renderedEnd = 0, viewportHeight = 0, sortFrame = 0;
        const before = document.createElement('div');
        const after = document.createElement('div');
        const rows = document.createElement('div');
        before.setAttribute('aria-hidden', 'true');
        after.setAttribute('aria-hidden', 'true');
        list.replaceChildren(before, rows, after);
        const sort = window.createTimerHistorySort(() => {
            if (!requested) return;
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

        function rowMarkup(records, start, end) {
            let markup = '';
            for (let position = start; position < end; position++) {
                const index = ordered ? ordered[position] : position;
                markup += row(records[index], records.length - index);
            }
            return markup;
        }

        function renderWindow(top = list.scrollTop, reset = false) {
            if (!displayed) return;
            const { records } = displayed;
            const first = Math.floor(top / rowHeight);
            const last = Math.min(records.length, Math.ceil((top + viewportHeight) / rowHeight));
            if (!reset && first >= renderedStart && last <= renderedEnd &&
                (renderedStart === 0 || first - renderedStart >= scrollBuffer / 2) &&
                (renderedEnd === records.length || renderedEnd - last >= scrollBuffer / 2)) return;

            const start = Math.max(0, first - scrollBuffer);
            const end = Math.min(records.length, last + scrollBuffer);
            if (reset || start >= renderedEnd || end <= renderedStart) {
                rows.innerHTML = rowMarkup(records, start, end);
            } else {
                for (let i = renderedStart; i < start; i++) rows.firstElementChild.remove();
                for (let i = renderedEnd; i > end; i--) rows.lastElementChild.remove();
                if (start < renderedStart) rows.insertAdjacentHTML('afterbegin', rowMarkup(records, start, renderedStart));
                if (end > renderedEnd) rows.insertAdjacentHTML('beforeend', rowMarkup(records, renderedEnd, end));
            }
            before.style.height = (start * rowHeight) + 'px';
            after.style.height = ((records.length - end) * rowHeight) + 'px';
            renderedStart = start;
            renderedEnd = end;
        }

        function moveThumb() {
            const top = list.scrollTop;
            track.setAttribute('aria-valuenow', String(Math.round(top)));
            if (!track.hidden) thumb.style.transform = `translateY(${top / scrollRange * thumbTravel}px)`;
        }

        function scrollTo(top) {
            const target = Math.max(0, Math.min(scrollRange, top));
            if (displayed === requested) renderWindow(target);
            list.scrollTop = target;
            moveThumb();
        }

        function resizeScrollbar() {
            const height = viewportHeight;
            scrollRange = Math.max(0, (displayed?.length ?? 0) * rowHeight - height);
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
            if (sortFrame || !requested) return;
            const height = list.clientHeight;
            if (!height) return;

            const nextRowHeight = parseFloat(getComputedStyle(list).getPropertyValue('--timer-history-row-height')) || 40;
            const resized = viewportHeight !== height || rowHeight !== nextRowHeight;
            const rowHeightChanged = rowHeight !== nextRowHeight;
            const currentRow = list.scrollTop / rowHeight;
            viewportHeight = height;
            rowHeight = nextRowHeight;

            if (displayed !== requested || resized) {
                const { records, key, mode } = requested;
                const sameView = displayed?.key === key && displayed.mode === mode;
                const top = sameView ? Math.min(currentRow * rowHeight, Math.max(0, records.length * rowHeight - height)) : 0;
                const dataChanged = displayed !== requested;
                if (dataChanged) ordered = mode === 'default' ? null : sort.order(records);
                displayed = requested;
                renderWindow(top, dataChanged || rowHeightChanged);
                if (list.scrollTop !== top) list.scrollTop = top;
            }
            resizeScrollbar();
        }

        function setRecords(key, records, revision, previousRevision) {
            if (requested?.key === key && requested.records === records && requested.revision === revision) return;
            const groupChanged = key !== requested?.key;
            sort.setGroup(key);
            requested = { key, records, revision, length: records.length, mode: sort.mode };
            if (sortFrame || (sort.mode !== 'default' && groupChanged)) {
                refreshAfterSorting();
                return;
            }

            if (previousRevision && sort.mode === 'default' && displayed?.key === key &&
                displayed.mode === 'default' && displayed.records === records &&
                displayed.revision === previousRevision && records.length === displayed.length + 1 &&
                list.clientHeight === viewportHeight && viewportHeight > 0) {
                const top = list.scrollTop;
                renderedEnd++;
                if (renderedStart === 0) {
                    rows.insertAdjacentHTML('afterbegin', rowMarkup(records, 0, 1));
                } else {
                    renderedStart++;
                    before.style.height = (renderedStart * rowHeight) + 'px';
                }
                displayed = requested;
                // Keep an older solve in place when a new result arrives.
                const target = top ? top + rowHeight : 0;
                if (!target && renderedEnd > Math.ceil(viewportHeight / rowHeight) + scrollBuffer) {
                    rows.lastElementChild.remove();
                    renderedEnd--;
                    after.style.height = ((records.length - renderedEnd) * rowHeight) + 'px';
                }
                list.scrollTop = target;
                resizeScrollbar();
                return;
            }

            refresh();
        }

        list.tabIndex = 0;
        list.setAttribute('aria-label', '成绩列表，可上下滚动');
        list.addEventListener('scroll', () => {
            if (displayed === requested) renderWindow();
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
                scrollTo(offset / thumbTravel * scrollRange);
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
            scrollTo(drag.top + (event.clientY - drag.y) / thumbTravel * scrollRange);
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
            scrollTo(list.scrollTop + event.deltaY * (event.deltaMode === 1 ? rowHeight : event.deltaMode === 2 ? list.clientHeight : 1));
        }, { passive: false });
        track.addEventListener('keydown', event => {
            const delta = { ArrowDown: rowHeight, ArrowUp: -rowHeight, PageDown: list.clientHeight,
                PageUp: -list.clientHeight, ' ': (event.shiftKey ? -1 : 1) * list.clientHeight }[event.key];
            if (delta === undefined && !['Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            event.stopPropagation();
            scrollTo(event.key === 'Home' ? 0 : event.key === 'End' ? scrollRange : list.scrollTop + delta);
        });

        if (typeof ResizeObserver === 'function') new ResizeObserver(refresh).observe(list);
        else window.addEventListener('resize', refresh);
        return { setRecords, refresh, openSort: sort.open };
    };
})();
