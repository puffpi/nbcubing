(() => {
    'use strict';

    const scrollBuffer = 5;

    function fillCell(cell, column, value, highlight, stat) {
        const text = String(value ?? '-');
        const action = stat !== undefined && (stat === 0 || text !== '-');
        const name = column + (action ? ' clickable-time' : '') +
            (highlight ? (stat === 0 ? ' timer-pb-single' : ' timer-pb-avg') : '');
        if (cell.className !== name) cell.className = name;
        if (action && cell.dataset.stat !== String(stat)) cell.dataset.stat = stat;
        if (!action && cell.hasAttribute('data-stat')) cell.removeAttribute('data-stat');
        if (cell.firstChild.data !== text) {
            cell.title = text;
            cell.firstChild.data = text;
        }
    }

    function createRow() {
        const row = document.createElement('div');
        row.className = 'timer-history-item';
        for (let i = 0; i < 4; i++) {
            const cell = document.createElement('span');
            cell.appendChild(document.createTextNode(''));
            row.appendChild(cell);
        }
        return row;
    }

    window.createTimerHistoryList = (list, track, openRecord) => {
        const thumb = track.firstElementChild;
        const status = document.getElementById('timer-sort-status');
        let requested = null, displayed = null;
        let scrollRange = 0, thumbTravel = 0, rowHeight = 40;
        let drag = null;
        let sorting = false, feedback;
        const pool = [];
        let ordered = null, renderedStart = 0, renderedEnd = 0, viewportHeight = 0;
        // The outer block gives the browser a native scroll range. Its sticky,
        // clipped child always has exactly one viewport to paint, even while
        // the compositor is coasting ahead of the next main-thread frame.
        const range = document.createElement('div');
        const viewport = document.createElement('div');
        const rows = document.createElement('div');
        viewport.className = 'timer-history-viewport';
        viewport.append(rows);
        range.append(viewport);
        list.replaceChildren(range);
        const sort = window.createTimerHistorySort(() => {
            if (!requested) return;
            requested = { ...requested, mode: sort.mode };
            refreshAfterSorting();
        });

        function refreshAfterSorting() {
            clearTimeout(feedback);
            sorting = true;
            const { records, revision } = requested;
            sort.order(records, revision, result => {
                sorting = false;
                clearTimeout(feedback);
                ordered = result;
                status.hidden = true;
                list.removeAttribute('aria-busy');
                refresh();
            });
            if (sorting) {
                list.setAttribute('aria-busy', 'true');
                feedback = setTimeout(() => { status.hidden = false; }, 80);
            }
        }

        function release(row) {
            row.remove();
            if (pool.length < 64) pool.push(row);
        }

        function insertRows(records, start, end, anchor) {
            if (start >= end) return;
            const fragment = document.createDocumentFragment();
            for (let position = start; position < end; position++) {
                const index = ordered ? ordered[position] : position;
                const record = records[index], number = records.length - index;
                const row = pool.pop() || createRow();
                row.dataset.number = number;
                const cells = row.children;
                fillCell(cells[0], 'col-id', number);
                fillCell(cells[1], 'col-time', record.displayTime, record.isPb, 0);
                fillCell(cells[2], 'col-stat', record.stat1Str, record.isStat1Pb, 1);
                fillCell(cells[3], 'col-stat', record.stat2Str, record.isStat2Pb, 2);
                fragment.appendChild(row);
            }
            rows.insertBefore(fragment, anchor);
        }

        function renderWindow(top, reset = false) {
            const { records, length } = displayed;
            top = Math.max(0, Math.min(top, scrollRange));
            const first = Math.floor(top / rowHeight);
            const last = Math.min(length, Math.ceil((top + viewportHeight) / rowHeight));
            if (reset || first < renderedStart || last > renderedEnd) {
                const start = Math.max(0, first - scrollBuffer);
                const end = Math.min(length, last + scrollBuffer);
                if (reset || start >= renderedEnd || end <= renderedStart) {
                    while (rows.firstChild) release(rows.firstChild);
                    insertRows(records, start, end, null);
                } else {
                    for (let i = renderedStart; i < start; i++) release(rows.firstChild);
                    for (let i = renderedEnd; i > end; i--) release(rows.lastChild);
                    insertRows(records, start, renderedStart, rows.firstChild);
                    insertRows(records, renderedEnd, end, null);
                }
                renderedStart = start;
                renderedEnd = end;
            }
            // Bind the rows and their offset in the same paint. A delayed
            // scroll event leaves the last complete frame visible, with no
            // empty leading/trailing spacer for a fast fling to uncover.
            rows.style.transform = `translate3d(0,${renderedStart * rowHeight - top}px,0)`;
        }

        function moveThumb(top = list.scrollTop) {
            track.setAttribute('aria-valuenow', String(Math.round(top)));
            if (!track.hidden) thumb.style.transform = `translateY(${top / scrollRange * thumbTravel}px)`;
        }

        function scrollTo(top) {
            const target = Math.max(0, Math.min(scrollRange, top));
            if (displayed && displayed === requested) renderWindow(target);
            list.scrollTop = target;
            moveThumb(target);
        }

        function resizeScrollbar() {
            const height = viewportHeight;
            const contentHeight = displayed.length * rowHeight;
            viewport.style.height = height + 'px';
            range.style.height = contentHeight + 'px';
            scrollRange = Math.max(0, contentHeight - height);
            track.hidden = !height || scrollRange <= 1;
            track.setAttribute('aria-valuemax', String(Math.round(scrollRange)));
            if (!track.hidden) {
                const thumbHeight = Math.min(height, Math.max(30, height * height / (scrollRange + height)));
                thumbTravel = height - thumbHeight;
                thumb.style.height = `${thumbHeight}px`;
            }
        }

        function refresh() {
            if (sorting || !requested) return;
            const height = list.clientHeight;
            if (!height) return;

            const nextRowHeight = parseFloat(getComputedStyle(list).getPropertyValue('--timer-history-row-height')) || 40;
            const resized = viewportHeight !== height || rowHeight !== nextRowHeight;
            const currentRow = list.scrollTop / rowHeight;
            viewportHeight = height;
            rowHeight = nextRowHeight;

            if (displayed !== requested || resized) {
                const { records, key, mode } = requested;
                const sameView = displayed?.key === key && displayed.mode === mode;
                const top = sameView ? Math.min(currentRow * rowHeight, Math.max(0, records.length * rowHeight - height)) : 0;
                displayed = requested;
                resizeScrollbar();
                renderWindow(top, true);
                list.scrollTop = top;
                moveThumb(top);
            }
        }

        function setRecords(key, records, revision, previousRevision) {
            if (requested?.key === key && requested.records === records && requested.revision === revision) return;
            sort.setGroup(key);
            requested = { key, records, revision, length: records.length, mode: sort.mode };

            if (!sorting && previousRevision && sort.mode === 'default' && displayed?.key === key &&
                displayed.mode === 'default' && displayed.records === records &&
                displayed.revision === previousRevision && records.length === displayed.length + 1 &&
                list.clientHeight === viewportHeight && viewportHeight > 0) {
                const top = list.scrollTop;
                // All existing rows move down one index; their solve numbers
                // stay the same. Preserve the old viewport away from the top.
                renderedStart++;
                renderedEnd++;
                displayed = requested;
                resizeScrollbar();
                scrollTo(top ? top + rowHeight : 0);
                return;
            }

            refreshAfterSorting();
        }

        list.tabIndex = 0;
        list.setAttribute('aria-label', '成绩列表，可上下滚动');
        list.addEventListener('scroll', () => {
            const top = list.scrollTop;
            if (displayed && displayed === requested) renderWindow(top);
            moveThumb(top);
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
        return { setRecords, refresh, openSort: sort.open, resetSort: sort.reset };
    };
})();
