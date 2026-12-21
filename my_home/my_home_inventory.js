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
        async function commit(action,id,n) {
            if(busy) return;
            busy=true;
            area.inert=true;
            try {
                const message=await act(action,id,n);
                if(dialog.open) {
                    status.textContent=message;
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
                footer.append(step,sow);
                if(plot) note.textContent+=' 剩余种子 '+state.seeds[id]+' 粒。';
            }
            if(plot) {
                const crop=crops[plot.id];
                grid.textContent=crop.icon+' '+crop.name+' · '+plot.size+' / 9';
                note.textContent=plot.dry===3?'已枯死，请移除后重新播种。':!plot.mature?'明天开始灌溉并收获。':plot.watered?'今日已浇水，收获已放入背包。':'余额不足，今日未浇水。已连续缺水 '+plot.dry+' 个完整自然日。';
                const remove=button('移除',()=>commit('uproot',plot.id,index));
                if(plot.size<9 && plot.dry<3) {
                    selected=plot.id;
                    sowControls(plot.id,9-plot.size);
                }
                footer.append(remove);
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
                note.textContent=field?'每块最多 9 株同种作物，每日水费 ¥5。新种作物次日起收获。':'每天浇水后自动收获，点击作物选择出售数量。';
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
            note.textContent=({carrot:'脆甜的根菜，适合初次种植。',wheat:'成熟的金黄麦穗，产出稳定。',melon:'北岛水渠旁长出的甜瓜，单价最高。'})[selected]+' 库存 '+max+'，单价 '+formatMoney(crop.sale)+'。';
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
