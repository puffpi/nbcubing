(() => {
    window.createMyHomeInventory = (dialog,act) => {
        const {crops,formatMoney} = window.MyHomeFeed;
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
                if (held == null || !dialog.open || !current || current.disabled || busy) return stopRepeat();
                current.click();
                repeat = setTimeout(tick, 80);
            }, 360);
        });
        for (const type of ['pointerup','pointercancel']) window.addEventListener(type, e => {
            if (held === e.pointerId) stopRepeat();
        }, true);
        dialog.addEventListener('close',stopRepeat);
        window.addEventListener('blur',stopRepeat);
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
            const sale=!field && selected;
            const panel=area;
            if(sale) heading.textContent=crops[selected].name;
            panel.replaceChildren();
            const grid=document.createElement('div');
            grid.className='harvest-grid';
            const note=document.createElement('div');
            const footer=document.createElement('div');
            footer.className='harvest-footer';
            panel.append(grid,note,footer);
            function sowControls(id,space) {
                const max=Math.min(space,state.seeds[id]||0);
                amount=Math.max(1,Math.min(amount,max));
                const step=document.createElement('div');
                step.className='my-home-quantity';
                const value=document.createElement('output');
                value.textContent=max?amount:0;
                const minus=button('−',()=>{amount--;render()}), plus=button('+',()=>{amount++;render()});
                minus.disabled=amount<=1;
                plus.disabled=amount>=max;
                step.append(minus,value,plus);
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
                const icon=document.createElement('span');
                icon.textContent=crop.icon;
                grid.append(icon);
                note.textContent=plot.dry===3?'已枯死，请移除后重新播种。':!plot.mature?'明天开始灌溉并收获。':plot.watered?'今日已浇水，收获已放入背包。':'余额不足，今日未浇水。已连续缺水 '+plot.dry+' 个完整自然日。';
                note.textContent=crop.name+' ['+plot.size+'/9]，'+note.textContent;
                const remove=button('移除',()=>commit('uproot',plot.id,index));
                if(plot.size<9 && plot.dry<3) {
                    selected=plot.id;
                    sowControls(plot.id,9-plot.size);
                }
                footer.prepend(remove);
                return;
            }
            if(field || !selected) {
                const stock=field?state.seeds:state.bag;
                for(const [id,crop] of Object.entries(crops)) {
                    const item=button(crop.icon,()=>{
                        selected=id;
                        amount=1;
                        status.textContent='';
                        render();
                    });
                    item.disabled=!stock[id];
                    item.setAttribute('aria-pressed',String(id===selected));
                    const count=document.createElement('b'), label=document.createElement('small');
                    label.textContent=crop.name+(field?'种子':'');
                    count.textContent=stock[id];
                    item.append(label,count);
                    grid.append(item);
                }

                if(field) {
                    sowControls(selected,9);
                }
                return;
            }
            const crop=crops[selected], max=state.bag[selected];
            amount=Math.max(1,Math.min(max,amount));
            const icon=document.createElement('span');
            icon.textContent=crop.icon;
            const step=document.createElement('div');
            step.className='my-home-quantity';
            const value=document.createElement('output');
            value.textContent=amount;
            const minus=button('−',()=>{amount--;render();}), plus=button('+',()=>{amount++;render();});
            minus.disabled=amount<=1;
            plus.disabled=amount>=max;
            minus.setAttribute('aria-label','减少数量');
            plus.setAttribute('aria-label','增加数量');
            step.append(minus,value,plus);
            grid.append(icon,step);
            grid.className='harvest-sale';
            note.textContent=({carrot:'脆甜的根菜，适合初次种植。',wheat:'成熟的金黄麦穗，产出稳定。',melon:'北岛水渠旁长出的甜瓜，单价最高。'})[selected]+' 库存 '+max+'，出售单价为 '+formatMoney(crop.sale)+'。';
            const sell=button('出售 · '+formatMoney(amount*crop.sale),()=>commit('harvest-sale',selected,amount));
            sell.disabled=!max;
            footer.append(button('返回',()=>open()),sell);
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
