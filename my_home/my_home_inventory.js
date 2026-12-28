(() => {
    'use strict';

    window.createMyHomeInventory = (dialog,act) => {
        const { crops, catalog, formatMoney } = window.MyHomeFeed;
        const descriptions = {
            carrot: '脆甜的根菜，适合初次种植。',
            wheat: '成熟的金黄麦穗，产出稳定。',
            rice: '沉甸甸的稻穗，谷粒饱满。',
            melon: '北边水渠旁长出的西瓜，单价最高。'
        };
        const area=dialog.querySelector('.harvest-body'), heading=dialog.querySelector('h2');
        const status=dialog.querySelector('output');
        let state, index, selected, amount, busy=false;
        function button(text,fn) {
            const node=document.createElement('button');
            node.type='button';
            node.textContent=text;
            node.onclick=fn;
            return node;
        }
        function itemIcon(id, seed) {
            const icon = document.createElement('span');
            icon.dataset.homeItem = id;
            if (!seed) icon.dataset.homeHarvest = '';
            icon.setAttribute('aria-hidden', 'true');
            return icon;
        }
        function stepper(max) {
            amount = Math.min(max, Math.max(1, amount));
            const step = document.createElement('div');
            step.className = 'my-home-quantity';
            const value = document.createElement('output');
            value.textContent = amount;
            const minus = button('−', () => { amount--; render(); });
            const plus = button('+', () => { amount++; render(); });
            minus.disabled = amount <= 1;
            plus.disabled = amount >= max;
            minus.setAttribute('aria-label', '减少数量');
            plus.setAttribute('aria-label', '增加数量');
            step.append(minus, value, plus);
            return step;
        }
        // Re-rendering replaces the controls. Capture on the persistent dialog.
        let repeat, held;
        function stopRepeat() {
            clearTimeout(repeat);
            held = null;
        }
        dialog.addEventListener('pointerdown', e => {
            const b = e.target.closest('.my-home-quantity button');
            if (!b || !e.isPrimary || e.button || b.disabled) return;
            const index = b.textContent === '+' ? 1 : 0;
            held = e.pointerId;
            repeat = setTimeout(function tick() {
                const current = dialog.querySelectorAll('.my-home-quantity button')[index];
                if (held == null || document.hidden || !dialog.open || !current || current.disabled || busy) return stopRepeat();
                current.click();
                repeat = setTimeout(tick, 80);
            }, 360);
        });
        for (const type of ['pointerup','pointercancel']) window.addEventListener(type, e => {
            if (held === e.pointerId) stopRepeat();
        }, true);
        dialog.addEventListener('close',stopRepeat);
        window.addEventListener('blur',stopRepeat);
        document.addEventListener('visibilitychange', () => { if (document.hidden) stopRepeat(); });
        async function commit(action,id,n) {
            if(busy) return;
            busy=true;
            area.inert=true;
            try {
                const message=await act(action,id,n);
                if(dialog.open) {
                    status.textContent=/^(已出售|播种成功|已移除作物)/.test(message) ? '' : message;
                    selected=null;
                    amount=1;
                    render();
                }
            } catch { status.textContent='操作未完成，请重试'; }
            finally { busy=false; area.inert=false; }
        }
        function render() {
            if(!state) return;
            const field=Number.isInteger(index), plot=field && state.plots[index];
            heading.textContent=field?'耕地 '+(index+1):'背包';
            dialog.classList.toggle('is-bag',!field);
            dialog.classList.toggle('is-field',field);
            area.replaceChildren();
            const grid=document.createElement('div');
            grid.className='harvest-grid';
            const note=document.createElement('div');
            const footer=document.createElement('div');
            footer.className='harvest-footer';
            area.append(grid,note,footer);
            function sowControls(id,space) {
                const max=Math.min(space,state.seeds[id]||0);
                const step = stepper(max);
                const sow=button('播种',()=>commit('plant',id,{index,amount}));
                sow.disabled=!max;
                if (plot) grid.append(step);
                else footer.append(step);
                footer.append(sow);
                if(plot) note.textContent+=' 剩余种子 '+state.seeds[id]+' 粒。';
            }
            if(plot) {
                const crop=crops[plot.id];
                grid.className='harvest-sale';
                grid.append(itemIcon(plot.id, false));
                note.textContent=plot.dry===3?'已枯死，请移除后重新播种。':plot.watered?'今日收获已放入背包。':'明天开始自动收获。';
                note.textContent=crop.name+' ['+plot.size+'/9]，'+note.textContent;
                const remove=button('移除',()=>commit('uproot',plot.id,index));
                if(plot.size<9 && plot.dry<3) {
                    sowControls(plot.id,9-plot.size);
                }
                footer.prepend(remove);
                return;
            }
            if (field || !selected) {
                // The same crop id identifies its seed packet and harvested produce.
                // Keep the stock type with the selection, even across live refreshes.
                for (const seed of field ? [true] : [true, false]) {
                    const stock = seed ? state.seeds : state.bag;
                    for (const id of Object.keys(crops)) {
                        const entry = seed ? catalog[id] : crops[id];
                        const item = button('', () => {
                            selected = { id, seed };
                            amount = 1;
                            status.textContent = '';
                            render();
                        });
                        item.disabled = !stock[id];
                        item.title = entry.name;
                        if (field) item.setAttribute('aria-pressed', String(id === selected?.id));
                        const count = document.createElement('b'), label = document.createElement('small');
                        label.textContent = entry.name;
                        count.textContent = stock[id];
                        item.append(itemIcon(id, seed), label, count);
                        grid.append(item);
                    }
                }
                if (field) sowControls(selected?.id, 9);
                return;
            }
            const { id, seed } = selected;
            const item = seed ? catalog[id] : crops[id];
            const max = seed ? state.seeds[id] : state.bag[id];
            heading.textContent = item.name;
            grid.className = 'harvest-sale';
            grid.append(itemIcon(id, seed), stepper(max));
            const description = seed ? '可在耕地播种，也可按买价的 50% 出售。' : descriptions[id];
            note.textContent = `${description} 库存 ${max} ${seed ? '粒' : '份'}，出售单价为 ${formatMoney(item.sale)}。`;
            const sell = button('出售 · ' + formatMoney(amount * item.sale), () =>
                commit(seed ? 'seed-sale' : 'harvest-sale', id, amount));
            sell.disabled = !max;
            footer.append(button('返回', () => open()), sell);
        }
        function open(i) {
            index=i;
            selected=null;
            amount=1;
            status.textContent='';
            render();
        }
        return {open,update(next){state=next;if(dialog.open) render();}};
    };
})();
