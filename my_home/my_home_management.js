(() => {
    'use strict';

    window.createMyHomeManagement = (page, act) => {
        const { catalog, animals, animalKinds, rewardRules, formatMoney, formatFeed, living } = window.MyHomeFeed;
        const ui = selector => page.querySelector(selector);
        const fundsButton = ui('.my-home-funds-button');
        const cleanup = ui('[data-my-home-cleanup]');
        const shopDialog = ui('.my-home-shop');
        const make = (tag, text = '') => {
            const element = document.createElement(tag);
            element.textContent = text;
            return element;
        };
        let state;
        let shopVisit = 0;
        let hold;

        async function request(section, action, id, quantity, button) {
            const status = ui(`.my-home-${section} [data-management-status]`);
            const visit = shopVisit;
            let message;
            button.disabled = true;
            try {
                message = await act(action, id, quantity);
            } catch {
                message = '操作未完成，请重试';
            }
            if (status.closest('dialog').open && (section !== 'shop' || visit === shopVisit)) {
                status.textContent = message;
                status.hidden = false;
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
            return { description, controls, button };
        }

        const pens = animalKinds.map(id => {
            const { name } = animals[id];
            const row = actionRow(ui('[data-my-home-pens]'), id === 'horse' ? '马厩' : name + '圈', '出售');
            row.button.setAttribute('aria-label', '出售 1 只' + name);
            row.button.addEventListener('click', () => void request('farm', 'sell', id, 1, row.button));
            return { id, ...row };
        });
        cleanup.addEventListener('click', () => void request('farm', 'clear-dead', null, 0, cleanup));
        const shop = Object.entries(catalog).map(([id, { name, price }]) => {
            const row = actionRow(ui('[data-my-home-shop]'), name, '购买');
            let quantity = 1;
            const readout = make('output', String(quantity));
            readout.setAttribute('aria-label', name + '购买数量');
            row.description.textContent = formatMoney(price) + (id === 'feed' ? ' / 袋' : animals[id] ? ' / 只' : ' / 粒');
            const stepper = make('div');
            stepper.className = 'my-home-quantity';
            const minus = make('button', '−');
            const plus = make('button', '+');
            for (const [button, delta, label] of [[minus, -1, '减少'], [plus, 1, '增加']]) {
                button.type = 'button';
                button.setAttribute('aria-label', label + name + '购买数量');
                bindStep(button, amount => {
                    quantity = Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, quantity + delta * amount));
                    refresh();
                });
            }
            stepper.append(minus, readout, plus);
            row.controls.prepend(stepper);
            const available = () => Boolean(state) && quantity <= Math.floor(state.cash / price);
            row.button.setAttribute('aria-label', '购买' + name);
            row.button.addEventListener('click', () => {
                if (available()) void request('shop', 'buy', id, quantity, row.button);
            });
            const refresh = () => {
                const text = String(quantity);
                if (readout.value !== text) readout.value = text;
                row.button.disabled = !available();
                minus.disabled = quantity === 1;
                plus.disabled = quantity === Number.MAX_SAFE_INTEGER;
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
        // Keep the balance and purchase controls visible on short screens.
        const items = [...shopDialog.querySelectorAll('.my-home-management-row')];
        const pager = make('button');
        pager.type = 'button';
        pager.className = 'shop-next';
        shopDialog.querySelector('.my-home-feeder-balance').append(pager);
        let shopPage = 0;
        function pageItems() {
            if (!shopDialog.open) return;
            const height = page.hasAttribute('data-rotated') ? innerWidth : innerHeight;
            const size = height < 310 ? 2 : height < 555 ? 4 : 8;
            const pages = Math.ceil(items.length / size);
            shopPage %= pages;
            items.forEach((row,i)=>row.hidden = Math.floor(i/size)!==shopPage);
            pager.hidden = pages===1;
            pager.textContent = (shopPage+1)+' / '+pages+'  ›';
            pager.setAttribute('aria-label','切换商品页，当前第'+(shopPage+1)+'页');
        }
        pager.onclick = () => {
            shopPage++;
            shopDialog.querySelector('[data-management-status]').hidden = true;
            pageItems();
        };
        new MutationObserver(pageItems).observe(shopDialog,{attributes:true,attributeFilter:['open']});
        window.addEventListener('resize', pageItems);
        shopDialog.addEventListener('close', () => {
            shopPage = 0;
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
            cleanup.disabled = dead === 0;
            cleanup.hidden = dead === 0;
            for (const { id, description, button } of pens) {
                const population = living(state, id);
                description.textContent = `${count(population)} 只 · ${formatMoney(animals[id].price / 2)} / 只`;
                button.disabled = population === 0;
            }
            for (const item of shop) item.refresh();
        }

        return { update };
    };
})();
