(() => {
    'use strict';

    window.createMyHomeManagement = (page, act) => {
        const { catalog, animals, animalKinds, rewardRules, formatMoney, formatFeed, living } = window.MyHomeFeed;
        const ui = selector => page.querySelector(selector);
        const fundsButton = ui('.my-home-funds-button');
        const cleanup = ui('[data-my-home-cleanup]');
        const make = (tag, text = '') => {
            const element = document.createElement(tag);
            element.textContent = text;
            return element;
        };
        let state;

        async function request(section, action, id, quantity, button) {
            const status = ui(`.my-home-${section} [data-management-status]`);
            button.disabled = true;
            try {
                status.textContent = await act(action, id, quantity);
            } catch {
                status.textContent = '操作未完成，请重试';
            }
            status.hidden = false;
            if (state) update(state);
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
            const row = actionRow(ui('[data-my-home-pens]'), name + '圈', '出售');
            row.button.setAttribute('aria-label', '出售 1 只' + name);
            row.button.addEventListener('click', () => void request('farm', 'sell', id, 1, row.button));
            return { id, ...row };
        });
        cleanup.addEventListener('click', () => void request('farm', 'clear-dead', null, 0, cleanup));
        const shop = Object.entries(catalog).map(([id, { name, price }]) => {
            const row = actionRow(ui('[data-my-home-shop]'), name, '购买');
            const quantity = make('input');
            quantity.type = 'number';
            quantity.inputMode = 'numeric';
            quantity.min = '1';
            quantity.step = '1';
            quantity.value = '1';
            quantity.setAttribute('aria-label', name + '购买数量');
            row.description.textContent = formatMoney(price) + (id === 'feed' ? ' / 袋' : ' / 只');
            const stepper = make('div');
            stepper.className = 'my-home-quantity';
            const minus = make('button', '−');
            const plus = make('button', '+');
            for (const [button, delta, label] of [[minus, -1, '减少'], [plus, 1, '增加']]) {
                button.type = 'button';
                button.setAttribute('aria-label', label + name + '购买数量');
                button.addEventListener('click', () => {
                    const current = Number.isSafeInteger(quantity.valueAsNumber) ? quantity.valueAsNumber : 1;
                    quantity.value = Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, current + delta));
                    refresh();
                });
            }
            stepper.append(minus, quantity, plus);
            row.controls.prepend(stepper);
            const available = () => Boolean(state) && quantity.validity.valid &&
                Number.isSafeInteger(quantity.valueAsNumber) && quantity.valueAsNumber <= Math.floor(state.cash / price);
            row.button.setAttribute('aria-label', '购买' + name);
            row.button.addEventListener('click', () => {
                if (available()) void request('shop', 'buy', id, quantity.valueAsNumber, row.button);
            });
            const refresh = () => {
                row.button.disabled = !available();
                minus.disabled = !Number.isSafeInteger(quantity.valueAsNumber) || quantity.valueAsNumber <= 1;
                plus.disabled = quantity.valueAsNumber >= Number.MAX_SAFE_INTEGER;
            };
            quantity.addEventListener('input', refresh);
            refresh();
            return refresh;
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
            for (const refresh of shop) refresh();
        }

        return { update };
    };
})();
