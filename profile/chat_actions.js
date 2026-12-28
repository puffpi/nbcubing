const ChatActions = (() => {
    let active, selection, pending, consumeClick=false;
    const el=(tag,cls,text)=>{
        const n=document.createElement(tag);
        n.className=cls;
        if(text)n.textContent=text;
        return n;
    };
    function close(){
        active?.classList.remove('revealed');
        active=null;
        selection?.remove();
        selection=null;
        clearTimeout(pending);
    }
    document.addEventListener('click',e=>{
        if(consumeClick){
            consumeClick=false;
            e.preventDefault();
            e.stopImmediatePropagation();
            return;
        }
        if(e.target.closest('.chat-menu,.swipe-buttons'))return;
        if(selection && e.target.closest('.profile-chat-bubble')){e.preventDefault();e.stopImmediatePropagation();return}
        if(active?.isConnected || selection){
            e.preventDefault();e.stopImmediatePropagation();
            close();
        }
    },true);
    document.addEventListener('pointerdown',e=>{
        if(selection && !selection.contains(e.target))close();
        if(active && !active.isConnected)close();
        // Only consume the dismissal gesture, never the next independent tap.
        consumeClick=false;
        if(active && !active.contains(e.target)){
            close();
            consumeClick=true;
            e.stopImmediatePropagation();
        }
    },true);
    document.addEventListener('scroll',()=>{if(selection)close();clearTimeout(pending)},true);
    window.addEventListener('resize',close);
    document.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
    function swipe(button,action){
        const wrap=el('div','swipe-contact'),buttons=el('div','swipe-buttons');
        let armed=null;
        wrap.resetConfirmation=()=>{
            if(!armed)return;
            buttons.classList.remove('confirming');
            armed.classList.remove('chosen');
            armed.setAttribute('aria-label',armed.dataset.action);
            for(const item of buttons.children)item.disabled=false;
            armed=null;
        };
        for(const label of ['隐藏','删除']){
            const b=el('button','');
            const path=label==='隐藏'
                ? 'M3 3l18 18 M9 5.5Q16 3 22 12q-1 2-3.5 4 M6 6.5Q3 9 2 12q6 10 15 6 M10 10a3 3 0 0 0 4 4'
                : 'M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7m4-7v7';
            b.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+path+'"/></svg>';
            b.append(el('span','action-label',label),el('span','confirm-label','确认'+label));
            b.setAttribute('aria-label',label);
            b.type='button';
            b.dataset.action=label;
            b.onclick=async()=>{
                if(active!==wrap)return;
                if(armed!==b){
                    wrap.resetConfirmation();
                    armed=b;
                    b.setAttribute('aria-label','确认'+label);
                    b.classList.add('chosen');
                    buttons.classList.add('confirming');
                    for(const item of buttons.children)item.disabled=item!==b;
                    return;
                }
                close();
                try{await action(label==='删除')}catch{alert('操作失败，请稍后重试。')}
            };
            buttons.append(b);
        }
        button.classList.remove('card');
        wrap.append(button,buttons);
        let start;
        wrap.addEventListener('pointerdown',e=>{
            if(!e.isPrimary || e.button!==0)return;
            if(active && active!==wrap){start=e;return;}
            start=e;
            e.target.setPointerCapture(e.pointerId);
        });
        wrap.addEventListener('pointermove',e=>{
            if(!start || active && active!==wrap)return;
            const dx=e.clientX-start.clientX,dy=e.clientY-start.clientY;
            if(Math.abs(dy)>Math.abs(dx) && Math.abs(dy)>8){start=null;return}
            if(Math.abs(dx)<18)return;
            start=null;
            close();
            if(dx<0){
                if(armed){
                    wrap.resetConfirmation();
                    // Finish only the hidden controls' reset before fading them back in.
                    for(const motion of buttons.getAnimations({subtree:true})){
                        if(motion.effect.target!==buttons || motion.effect.pseudoElement) motion.finish();
                    }
                }
                active=wrap;
                wrap.classList.add('revealed');
            }
            consumeClick=true;
        });
        let tap;
        wrap.onpointerup=e=>{
            if(!start) consumeClick=true;
            tap=start && e.pointerType==='touch' && buttons.contains(e.target) &&
                Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)<10 ? e.target : null;
            start=null;
        };
        wrap.onpointercancel=()=>{start=tap=null};
        buttons.addEventListener('touchend',e=>{
            if(!tap || e.touches.length || !e.cancelable)return;
            e.preventDefault();
            consumeClick=false;
            tap.click();
            tap=null;
        },{passive:false});
        return wrap;
    }
    function stamp(ms){
        const date=new Date(ms),now=new Date(),yesterday=new Date();
        yesterday.setDate(now.getDate()-1);
        const day=date.toDateString();
        const prefix=day===now.toDateString()?'':day===yesterday.toDateString()?'昨天 ':(date.getMonth()+1)+'月'+date.getDate()+'日 ';
        const hours=date.getHours();
        return prefix+(hours<12?'上午 ':'下午 ')+(hours%12 || 12)+':'+String(date.getMinutes()).padStart(2,'0');
    }
    function updatePreview(preview,text,createdAt){
        preview.textContent=text.replace(/\s+/g,' ');
        preview.parentElement.querySelector('.contact-time')?.remove();
        const ms=Date.parse(createdAt);
        if(!Number.isFinite(ms))return;
        const label=el('small','contact-time');
        const time=el('time','',stamp(ms));
        time.dateTime=createdAt;
        label.append(time);
        preview.before(label);
    }
    function timeline(items,bubble){
        let previous,last;
        const frag=document.createDocumentFragment();
        for(const item of items){
            const ms=Date.parse(item.created_at);
            if(Number.isFinite(ms)){
                if(last==null || ms-previous>180000 || ms-last>1200000 || new Date(ms).toDateString()!==new Date(previous).toDateString()){
                    const time=el('time','chat-time',stamp(ms));
                    time.dateTime=item.created_at;
                    frag.append(time);
                    last=ms;
                }
                previous=ms;
            }
            frag.append(bubble(item));
        }
        return frag;
    }
    const refreshDates=()=>document.querySelectorAll('time.chat-time, .contact-time time').forEach(n=>n.textContent=stamp(Date.parse(n.dateTime)));
    document.addEventListener('visibilitychange',refreshDates);
    function midnight(){
        const next=new Date();next.setHours(24,0,0,0);
        setTimeout(()=>{refreshDates();midnight()},Math.max(100,next-Date.now()));
    }
    midnight();
    async function copy(text){
        try{await navigator.clipboard.writeText(text)}catch{
            const input=el('textarea','');input.value=text;input.style.position='fixed';
            document.body.append(input);input.select();
            try{if(!document.execCommand('copy'))throw Error()}finally{input.remove()}
        }
    }
    function select(body,message,remove){
        close();
        const range=document.createRange();
        range.selectNodeContents(body.firstChild);
        const rects=[...range.getClientRects()].filter(r=>r.width);
        if(!rects.length)return;
        selection=el('div','chat-selection');
        for(const r of rects){
            const mark=el('i','');
            mark.style.cssText='left:'+r.x+'px;top:'+r.y+'px;width:'+r.width+'px;height:'+r.height+'px';
            selection.append(mark);
        }
        const menu=el('div','chat-menu');
        const icons=['M8 8h12v13H8z M5 16H3V3h12v2','M9 5 3 11l6 6 M3 11h11q7 0 7 9','M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7'];
        ['复制','撤回','删除'].forEach((label,i)=>{
            if(i===1&&!message.user || i>0&&!remove)return;
            const b=el('button','');
            b.innerHTML='<svg viewBox="0 0 24 24"><path d="'+icons[i]+'"/></svg>'+label;
            b.onclick=async()=>{
                close();
                try{if(i===0)await copy(message.text);else await remove(i===1)}
                catch{alert(label+'失败，请稍后重试。')}
            };
            menu.append(b);
        });
        selection.append(menu);document.body.append(selection);
        const box=body.getBoundingClientRect();
        menu.style.left=Math.max(8,Math.min(innerWidth-menu.offsetWidth-8,box.left+(box.width-menu.offsetWidth)/2))+'px';
        menu.style.top=Math.max(8,box.top-menu.offsetHeight-9)+'px';
    }
    function bind(body,message,remove){
        let start;
        body.oncontextmenu=e=>e.preventDefault();
        body.onpointerdown=e=>{
            if(e.target.closest('button') || !e.isPrimary || e.button!==0)return;
            start=e;
            clearTimeout(pending);
            pending=setTimeout(()=>{if(body.isConnected)select(body,message,remove)},600);
        };
        body.onpointermove=e=>{if(start&&Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)>9)clearTimeout(pending)};
        body.onpointerup=body.onpointercancel=body.onpointerleave=()=>{start=null;clearTimeout(pending)};
    }
    return {bind,swipe,timeline,updatePreview,close};
})();