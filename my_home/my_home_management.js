(() => {
    'use strict';

    window.createMyHomeManagement = (page, act) => {
        const { catalog, crops, animals, animalKinds, animalLimit, purchaseLimit, rewardRules, formatMoney, formatFeed, living } = window.MyHomeFeed;
        const ui = selector => page.querySelector(selector);
        const fundsButton = ui('.my-home-funds-button');
        const cleanup = ui('[data-my-home-cleanup]');
        const autoFeed = ui('[data-my-home-auto-feed]');
        const shopDialog = ui('.my-home-shop');
        const make = (tag, text = '') => {
            const element = document.createElement(tag);
            element.textContent = text;
            return element;
        };
        let state;
        let shopVisit = 0;
        let hold;
        let savingAutoFeed = false;

        async function request(section, action, id, quantity, button) {
            const status = ui(`.my-home-${section} [data-management-status]`);
            const visit = shopVisit;
            let message;
            // Disabling this input also fades its whole 否 / 是 label mid-slide.
            if (button === autoFeed) savingAutoFeed = true;
            else button.disabled = true;
            try {
                message = await act(action, id, quantity);
            } catch {
                message = '操作未完成，请重试';
            }
            if (status.closest('dialog').open && (section !== 'shop' || visit === shopVisit)) {
                status.textContent = message;
                status.hidden = !message || /^(已购买|已出售|购买成功|出售成功)/.test(message);
            }
            if (button === autoFeed) {
                // Serialize saves, keeping the most recent choice on quick taps.
                if (autoFeed.checked !== quantity) return request(section, action, id, autoFeed.checked, button);
                savingAutoFeed = false;
            }
            if (state) update(state);
        }

        function stopHold() {
            if (!hold) return;
            clearTimeout(hold.timer);
            hold = null;
        }

        function bindStep(button, change) {
            let repeated = false;
            button.addEventListener('pointerdown', event => {
                if (!event.isPrimary || event.button !== 0 || hold || button.disabled) return;
                repeated = false;
                button.setPointerCapture(event.pointerId);
                const press = { button, pointer: event.pointerId, start: performance.now(), timer: 0 };
                hold = press;
                const repeat = () => {
                    if (hold !== press) return;
                    if (!shopDialog.open || document.hidden || button.disabled) {
                        stopHold();
                        return;
                    }
                    repeated = true;
                    change(performance.now() - press.start >= 950 ? 5 : 1);
                    if (button.disabled) stopHold();
                    else press.timer = setTimeout(repeat, 70);
                };
                press.timer = setTimeout(repeat, 320);
            });
            for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
                button.addEventListener(type, event => {
                    if (hold?.button === button && hold.pointer === event.pointerId) stopHold();
                });
            }
            button.addEventListener('contextmenu', event => event.preventDefault());
            button.addEventListener('click', event => {
                if (!repeated || event.detail === 0) change(1);
                repeated = false;
            });
        }

        function actionRow(container, name, action) {
            const row = make('div');
            const identity = make('div');
            const description = make('span');
            const controls = make('div');
            const button = make('button', action);
            button.type = 'button';
            button.disabled = true;
            identity.append(make('strong', name), description);
            row.className = 'my-home-management-row';
            controls.className = 'my-home-management-controls';
            controls.append(button);
            row.append(identity, controls);
            container.append(row);
            return { description, controls, button, label: identity.firstElementChild };
        }

        const pens = animalKinds.map(id => {
            const { name } = animals[id];
            const row = actionRow(ui('[data-my-home-pens]'), id === 'horse' ? '马厩' : name + '圈', '出售');
            row.button.setAttribute('aria-label', '出售 1 只' + name);
            row.button.addEventListener('click', () => void request('farm', 'sell', id, 1, row.button));
            return { id, ...row };
        });
        autoFeed.addEventListener('change', () => {
            if (!savingAutoFeed) void request('farm', 'auto-feed', null, autoFeed.checked, autoFeed);
        });
        cleanup.addEventListener('click', () => void request('farm', 'clear-dead', null, 0, cleanup));
        const list = ui('[data-my-home-shop]');
        const tiles = make('div');
        tiles.className = 'harvest-grid shop-tiles';
        list.before(tiles);
        // Opening the shop on canvas pointerup can generate a click under the finger.
        // Only accept a physical click that also began on this tile.
        let pressed;
        function browse() {
            pressed = null;
            tiles.hidden = false;
            list.hidden = true;
            shopDialog.querySelector('[data-management-status]').hidden = true;
        }
        browse();
        const icons = {horse:'🐎', sheep:'🐑', pig:'🐖', chicken:'🐓'};

        const shop = Object.entries(catalog).map(([id, { name, price }]) => {
            const tile = make('button');
            const icon = make('span', icons[id]);
            if (!icons[id]) icon.dataset.homeItem = id;
            icon.setAttribute('aria-hidden', 'true');
            tile.append(icon);
            tile.type = 'button';
            tile.title = name;
            tile.setAttribute('aria-label', name);
            tiles.append(tile);
            const detail = make('div');
            detail.className = 'harvest-body';
            const header = make('div');
            header.className = 'harvest-sale';
            const note = make('div');
            const footer = make('div');
            footer.className = 'harvest-footer';
            const back = make('button','返回');
            back.type = 'button';
            back.onclick = browse;
            const row = {button:make('button')};
            row.button.type = 'button';
            footer.append(back,row.button);
            detail.append(header,note,footer);
            list.append(detail);
            let quantity = 1;
            tile.onpointerdown = () => { pressed = tile; };
            tile.onpointercancel = () => { pressed = null; };
            tile.onclick = event => {
                if (event.detail && pressed !== tile) return;
                pressed = null;
                for (const item of list.children) item.hidden = item !== detail;
                tiles.hidden = true;
                list.hidden = false;
                quantity = 1;
                refresh();
            };
            const readout = make('output', String(quantity));
            readout.setAttribute('aria-label', name + '购买数量');
            const stepper = make('div');
            stepper.className = 'my-home-quantity';
            const minus = make('button', '−');
            const plus = make('button', '+');
            for (const [button, delta, label] of [[minus, -1, '减少'], [plus, 1, '增加']]) {
                button.type = 'button';
                button.setAttribute('aria-label', label + name + '购买数量');
                bindStep(button, amount => {
                    quantity += delta * amount;
                    refresh();
                });
            }
            stepper.append(minus, readout, plus);
            header.append(icon.cloneNode(true),stepper);
            const available = () => state && quantity > 0 && quantity <= purchaseLimit(state, id) &&
                quantity <= Math.floor(state.cash / price);
            row.button.setAttribute('aria-label', '购买' + name);
            row.button.addEventListener('click', () => {
                if (available()) void request('shop', 'buy', id, quantity, row.button);
            });
            const refresh = () => {
                const limit = state ? purchaseLimit(state, id) : Number.MAX_SAFE_INTEGER;
                quantity = Math.min(limit, Math.max(1, quantity));
                if (state) {
                    const owned = animals[id] ? living(state,id) : id === 'feed' ? formatFeed(state.feed) : state.seeds[id];
                    const unit = animals[id] ? '只' : id === 'feed' ? '袋' : '粒';
                    const cap = animals[id] ? '，上限 ' + animalLimit + ' 只' : '';
                    if (crops[id]) {
                        note.textContent = `${name}，当前拥有 ${owned} 粒，单价 ${formatMoney(price)}。\n播种后次日起，每株每天收获一份，售价 ${formatMoney(crops[id].sale)}。`;
                    } else {
                        const tip = animals[id] ? '每天需要吃 '+formatFeed(animals[id].ration)+' 袋饲料' : '用于自动投喂动物';
                        note.textContent = name+'，当前拥有 '+owned+' '+unit+cap+'。\n'+tip+'，单价 '+formatMoney(price)+'。';
                    }
                    row.button.textContent = limit ? '购买 · '+formatMoney(price*quantity) : '已达上限';
                }
                const text = String(quantity);
                if (readout.value !== text) readout.value = text;
                row.button.disabled = !available();
                minus.disabled = quantity <= 1;
                plus.disabled = quantity >= limit;
            };
            refresh();
            return {
                refresh,
                reset() {
                    quantity = 1;
                    refresh();
                }
            };
        });
        // Measure after opening, including the rotated phone layout. Keep complete
        // grid rows together and leave the arrows at a fixed height on the last page.
        function attachPager(dialog, container) {
            const items = Array.from(container.children);
            const pager = make('div');
            pager.className = 'farm-pages';
            const countLabel = make('span');
            let current = 0, size = items.length;
            function showPage(delta = 0) {
                const pages = Math.ceil(items.length / size);
                current = (current + delta + pages) % pages;
                items.forEach((item, i) => item.hidden = Math.floor(i / size) !== current);
                countLabel.textContent = (current + 1) + ' / ' + pages;
            }
            function layout() {
                if (!dialog.open) return;
                container.style.minHeight = '';
                pager.hidden = true;
                for (const item of items) item.hidden = false;
                size = items.length;
                if (dialog.scrollHeight > dialog.clientHeight + 1) {
                    pager.hidden = false;
                    const columns = getComputedStyle(container).gridTemplateColumns.split(' ').length;
                    while (size > columns && dialog.scrollHeight > dialog.clientHeight + 1) {
                        const end = Math.floor((size - 1) / columns) * columns;
                        while (size > end) items[--size].hidden = true;
                    }
                    container.style.minHeight = container.offsetHeight + 'px';
                }
                showPage();
            }
            function arrow(delta) {
                const b = make('button', delta < 0 ? '‹' : '›');
                b.type = 'button';
                b.setAttribute('aria-label', delta < 0 ? '上一页' : '下一页');
                b.onclick = () => showPage(delta);
                return b;
            }
            pager.append(arrow(-1), countLabel, arrow(1));
            dialog.append(pager);
            new MutationObserver(layout).observe(dialog, {attributes:true, attributeFilter:['open']});
            dialog.addEventListener('close', () => { current = 0; });
            window.addEventListener('resize', layout);
            return layout;
        }
        const layoutFarm = attachPager(ui('.my-home-farm'), ui('[data-my-home-pens]'));
        shopDialog.addEventListener('close', browse);
        shopDialog.addEventListener('close', () => {

            ++shopVisit;
            stopHold();
            shopDialog.querySelector('[data-management-status]').hidden = true;
            for (const item of shop) item.reset();
        });
        window.addEventListener('blur', stopHold);
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) stopHold();
        });

        const moneyRules = ui('[data-money-rules]');
        for (const [, name, amount] of rewardRules) {
            const row = make('div');
            row.append(make('dt', name), make('dd', formatMoney(amount)));
            moneyRules.append(row);
        }
        const layoutFunds = attachPager(ui('.my-home-funds'), moneyRules);

        function update(nextState) {
            state = nextState;
            const cash = formatMoney(state.cash);
            for (const balance of page.querySelectorAll('[data-my-home-cash]')) {
                balance.textContent = cash;
            }
            fundsButton.setAttribute('aria-label', `家园资金 ${cash}，查看计算规则`);
            ui('[data-feed-balance]').textContent = formatFeed(state.feed) + ' 袋';
            const count = value => value.toLocaleString('zh-CN');
            const alive = animalKinds.reduce((sum, id) => sum + living(state, id), 0);
            const dead = animalKinds.reduce((sum, id) => sum + state.dead[id], 0);
            ui('[data-feed-alive]').textContent = count(alive);
            ui('[data-feed-dead]').textContent = count(dead);
            if (!savingAutoFeed && autoFeed.checked !== state.autoFeed) autoFeed.checked = state.autoFeed;
            cleanup.disabled = dead === 0;
            cleanup.hidden = dead === 0;
            for (const { id, description, button } of pens) {
                const population = living(state, id);
                description.textContent = `${count(population)} 只 · ${formatMoney(animals[id].price / 2)} / 只`;
                button.disabled = population === 0;
            }
            for (const item of shop) item.refresh();
            layoutFarm();
            layoutFunds();
        }

        return { update, browse };
    };
})();
