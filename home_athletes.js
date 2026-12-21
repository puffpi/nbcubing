(() => {
    const list = document.getElementById('home-athlete-list');
    const dialog = document.getElementById('home-athlete-dialog');
    const body = dialog.querySelector('.home-athlete-body');
    const portrait = body.querySelector('img');
    const details = dialog.querySelector('.home-athlete-details');
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
    let activeCard;
    let movement;
    let thumbnail;
    let thumbnailMotion;
    let closing = false;
    const athletes = [
        {
            name: 'Feliks Zemdegs', photo: 'image/feliks-zemdegs.jpg', id: '2009ZEMD01',
            bio: '魔方界公认的传奇人物，职业生涯累计打破 121 项 WCA 世界纪录（历史第一）。曾两度夺得三阶世锦赛冠军（2013、2015），并长期统治三阶至七阶等多个核心项目。',
            file: 'Feliks_Zemdegs_10000.jpg', credit: 'Lembasts · CC BY-SA 4.0 · 2024'
        },
        {
            name: 'Kevin Hays', photo: 'image/kevin-hays.jpg', id: '2009HAYS01',
            bio: '高阶魔方领域的传奇名将，生涯共创下 21 项高阶世界纪录。曾六度斩获六阶与七阶魔方世锦赛冠军，是高阶速拧时代的重要奠基人之一。',
            source: 'https://avatars.worldcubeassociation.org/uaql0d6713xt7b6m6eioglmc44mc', credit: '照片 · WCA'
        },
        {
            name: 'Max Park', photo: 'image/max-park.jpg', id: '2012PARK03',
            bio: '历史上仅有的两位两届三阶世锦赛冠军之一（2017、2023），同时手握多项高阶世锦赛金牌。曾长期统治高阶赛场，更是首位六阶单次成绩突破 1 分钟大关的选手。',
            file: 'Max_Park_WR_Average.jpg', credit: 'Just a cuber · CC0 · 2024'
        },
        {name:'Seung Hyuk Nahm', id:'2013NAHM01', photo:'image/2013NAHM01.jpg',
         bio:'韩国全能与高阶顶尖选手，曾在 2024 年打破 Max Park 对六阶平均世界纪录长达六年的统治，并长期手握多项正阶亚洲纪录。',
         source:'https://www.worldcubeassociation.org/persons/2013NAHM01',credit:'照片 · WCA'},
        {
            name: 'Tymon Kolasiński', photo: 'image/tymon-wca.png', id: '2016KOLA02',
            bio: '波兰全能名将，历史上首位在正式赛中达成三阶平均 sub5 以及五阶单次 sub30 的选手。曾夺得四阶、五阶、六阶及金字塔等多项世锦赛冠军，并屡次刷新四至六阶世界纪录。',
            source: 'https://avatars.worldcubeassociation.org/uploads/user/avatar/2016KOLA02/1728045010.png', credit: '照片 · WCA'
        },
        {
            name: 'Timofei Tarasenko', id: '2019TARA09',
            photo: 'image/timofei-competition.jpeg',
            bio: '迅速崛起的高阶与五魔方天才少年，在 2026 年迎来爆发式表现。目前已接连打破五阶、六阶、七阶及五魔方的平均世界纪录，成为高阶领域的新一代领军人物。',
            source: 'https://timacuber.ru/', credit: '照片 · Timofei Tarasenko'
        },
        {name:'Stanley Chapel', id:'2016CHAP04', photo:'image/2016CHAP04.jpg',
         bio:'高阶盲拧领域的绝对霸主，包揽四盲与五盲的单次及平均四项世界纪录，更在 2026 年将五盲单次带入 2 分钟大关（1:58.59）。',
         source:'https://www.worldcubeassociation.org/persons/2016CHAP04',credit:'照片 · WCA'},
        {name:'Tommy Cherry', id:'2015CHER07', photo:'image/tommy-cherry.webp',
         bio:'三盲领域的历史级王者，长期垄断三盲单次与平均世界纪录，2026 年已将三盲平均推进至 13.97 秒。',
         source:'https://www.tommycherrycoaching.com/team',credit:'照片 · Tommy Cherry Coaching'}
    ];

    function link(text, url) {
        const anchor = document.createElement('a');
        anchor.textContent = text;
        anchor.href = url;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        return anchor;
    }

    function boxFrame(box, clipPath = 'inset(0px)') {
        return {
            top: box.top + 'px',
            left: box.left + 'px',
            width: box.width + 'px',
            height: box.height + 'px',
            right: 'auto',
            bottom: 'auto',
            margin: '0px',
            clipPath
        };
    }

    function thumbnailFrame(card) {
        const box = card.getBoundingClientRect();
        const rail = list.getBoundingClientRect();
        const left = Math.max(0, rail.left - box.left);
        const right = Math.max(0, box.right - rail.right);
        return { ...boxFrame(box, 'inset(0px ' + right + 'px 0px ' + left + 'px)') };
    }

    function addThumbnail(card) {
        thumbnail = document.createElement('div');
        thumbnail.className = 'home-athlete-flight';
        thumbnail.setAttribute('aria-hidden', 'true');
        const [photo, name] = [...card.children].map(element => element.cloneNode(true));
        photo.loading = 'eager';
        thumbnail.append(photo, name);
        dialog.append(thumbnail);
    }

    let detailsMotion;
    let outlineMotion;
    const outlineColor = 'rgba(255, 255, 255, .82)';

    function animateCard(start, end, opacity, duration, easing, detailsFrames, outlineOpacity) {
        dialog.classList.add('is-morphing');
        const timing = { duration, easing, fill: 'both' };
        movement = dialog.animate([start, end], timing);
        thumbnailMotion = thumbnail.animate(opacity.map(value => ({ opacity: value })), timing);
        detailsMotion = details.animate(detailsFrames, { duration, fill: 'both' });
        outlineMotion = dialog.animate(outlineOpacity.map(borderColor => ({borderColor})), { duration, fill:'both' });
        return movement;
    }

    function clearMotion() {
        movement?.cancel();
        thumbnailMotion?.cancel();
        detailsMotion?.cancel();
        outlineMotion?.cancel();
        movement = thumbnailMotion = detailsMotion = outlineMotion = undefined;
        thumbnail?.remove();
        thumbnail = undefined;
        dialog.classList.remove('is-morphing');
    }

    function openAthlete(athlete, card) {
        if (dialog.open) return;
        activeCard = card;
        slide?.pause();
        portrait.src = athlete.photo;
        portrait.alt = athlete.name;
        portrait.classList.toggle('athlete-photo-upper', Boolean(athlete.portraitOnly));
        details.querySelector('h2').textContent = athlete.name;
        details.querySelector('p').textContent = athlete.bio;
        const profile = document.createElement('a');
        profile.href = '#person-page';
        profile.textContent = 'WCA 选手档案';
        profile.addEventListener('click', event => {
            event.preventDefault();
            dialog.close();
            void showPerson(athlete.id);
        });
        details.querySelector('.home-athlete-links').replaceChildren(
            profile,
            link(athlete.credit, athlete.source || 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(athlete.file))
        );
        dialog.showModal();
        dialog.scrollTop = 0;
        if (reduceMotion.matches) return;
        const destination = { ...boxFrame(dialog.getBoundingClientRect()) };
        addThumbnail(card);
        card.classList.add('is-dialog-source');
        const opening = animateCard(thumbnailFrame(card), destination, [1, 0], 280, 'cubic-bezier(.2,.72,.23,1)',
            [{ opacity: 0 }, { opacity: 0, offset: .33 }, { opacity: 1 }], ['transparent', outlineColor]);
        opening.finished.then(() => {
            if (movement === opening) clearMotion();
        }, () => {});
    }

    function closeAthlete() {
        if (!dialog.open || closing) return;
        if (reduceMotion.matches || !activeCard?.getClientRects().length) {
            dialog.close();
            return;
        }
        closing = true;
        const shade = getComputedStyle(dialog, '::backdrop').opacity;
        dialog.style.setProperty('--athlete-shade-start', shade);
        dialog.classList.add('is-closing');
        const clipPath = getComputedStyle(dialog).clipPath;
        const rendered = { ...boxFrame(dialog.getBoundingClientRect(), clipPath === 'none' ? 'inset(0px)' : clipPath) };
        const scrollOffset = dialog.scrollTop;
        const outlineStart = getComputedStyle(dialog).borderTopColor;
        const detailsOpacity = Number(getComputedStyle(details).opacity);
        const opacity = thumbnail ? Number(getComputedStyle(thumbnail).opacity) : 0;
        if (!thumbnail) addThumbnail(activeCard);
        movement?.cancel();
        thumbnailMotion?.cancel();
        detailsMotion?.cancel();
        outlineMotion?.cancel();
        if (scrollOffset) body.style.transform = 'translateY(' + -scrollOffset + 'px)';
        dialog.scrollTop = 0;
        const retreat = animateCard(rendered, thumbnailFrame(activeCard), [opacity, 1], 240, 'cubic-bezier(.32,.1,.3,1)',
            [{ opacity: detailsOpacity }, { opacity: 0, offset: .65 }, { opacity: 0 }], [outlineStart, 'transparent']);
        retreat.finished.then(() => {
            activeCard.classList.remove('is-dialog-source');
            dialog.close();
        }, () => {});
    }

    dialog.addEventListener('cancel', event => {
        event.preventDefault();
        closeAthlete();
    });
    dialog.addEventListener('close', () => {
        clearMotion();
        closing = false;
        body.style.removeProperty('transform');
        dialog.style.removeProperty('--athlete-shade-start');
        activeCard?.classList.remove('is-dialog-source');
        dialog.classList.remove('is-closing');
        activeCard?.focus({ preventScroll: true });
        activeCard = undefined;
    });

    for (const athlete of athletes) {
        const card = document.createElement('button');
        card.type = 'button';
        const photo = document.createElement('img');
        photo.src = athlete.photo;
        photo.alt = '';
        if (athlete.portraitOnly) photo.classList.add('athlete-photo-upper');
        photo.loading = 'lazy';
        photo.decoding = 'async';
        const name = document.createElement('strong');
        name.textContent = athlete.name;
        card.append(photo, name);
        card.addEventListener('click', () => openAthlete(athlete, card));
        list.append(card);
    }

    const toggle = document.getElementById('athlete-loop');
    const key = 'homeAthleteLoop';
    try { toggle.checked = localStorage.getItem(key)==='1'; } catch {}
    const originals = [...list.children];
    const track=document.createElement('div');
    track.className='athlete-track';
    track.append(...originals);
    list.append(track);
    let slide, cycle=0, visible=false, touching=false, drag=null, suppress=false;
    function resume() {
        if(!slide) return;
        if(!visible || document.hidden || activeCard || dialog.open || touching || drag) slide.pause();
        else slide.play();
    }
    function configure() {
        if(!list.clientWidth) return;
        const offset=cycle ? (list.scrollLeft + (slide.currentTime||0)*.008)%cycle : list.scrollLeft;
        slide?.cancel();
        slide=null;
        if(toggle.checked && track.children.length===originals.length) {
            for(const before of [true,false,false]) {
                const copy=originals.map((card,i)=>{
                    const clone=card.cloneNode(true);
                    clone.tabIndex=-1;
                    clone.setAttribute('aria-hidden','true');
                    clone.onclick=()=>openAthlete(athletes[i],clone);
                    return clone;
                });
                if(before) track.prepend(...copy);
                else track.append(...copy);
            }
        }
        if(!toggle.checked) list.querySelectorAll('[aria-hidden="true"]').forEach(el=>{if(el.parentNode===track)el.remove()});
        cycle=toggle.checked ? originals[0].getBoundingClientRect().left-track.firstElementChild.getBoundingClientRect().left : 0;
        list.scrollLeft=cycle+offset;
        if(cycle) {
            slide=track.animate([{transform:'translate3d(0,0,0)'},{transform:'translate3d(-'+cycle+'px,0,0)'}],
                {duration:cycle*125,iterations:Infinity,easing:'linear'});
        }
        resume();
    }
    list.addEventListener('scroll',()=>{
        if(!cycle || activeCard) return;
        if(list.scrollLeft>=cycle*2+1) list.scrollLeft-=cycle;
        else if(list.scrollLeft<cycle-1) list.scrollLeft+=cycle;
    },{passive:true});
    toggle.addEventListener('change',()=>{
        try { localStorage.setItem(key,toggle.checked?'1':'0'); } catch {}
        configure();
    });
    new ResizeObserver(()=>{if(list.clientWidth)configure()}).observe(list);
    new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;resume()}).observe(list);
    document.addEventListener('visibilitychange',resume);
    dialog.addEventListener('close',resume);
    list.addEventListener('touchstart',()=>{touching=true;resume();suppress=false},{passive:true});
    for(const type of ['touchend','touchcancel']) list.addEventListener(type,e=>{
        touching=!!e.touches.length;resume();
    },{passive:true});
    list.addEventListener('pointerdown',e=>{
        if(e.pointerType==='touch'||e.button!==0)return;
        suppress=false;
        drag={id:e.pointerId,x:e.clientX};
        resume();
    });
    list.addEventListener('pointermove',e=>{
        if(!drag||drag.id!==e.pointerId)return;
        const dx=e.clientX-drag.x;
        if(!suppress&&Math.abs(dx)<5)return;
        suppress=true;
        list.setPointerCapture(e.pointerId);
        list.classList.add('is-dragging');
        list.scrollLeft-=dx;
        drag.x=e.clientX;
    });
    for(const type of ['pointerup','pointercancel','blur']) window.addEventListener(type,e=>{
        if(!drag||type!=='blur'&&drag.id!==e.pointerId)return;
        drag=null;
        list.classList.remove('is-dragging');
        resume();
    });
    list.addEventListener('click',e=>{if(suppress&&e.detail){e.stopPropagation();suppress=false}},true);
    configure();

    dialog.addEventListener('click', event => {
        if (event.target !== dialog) return;
        const box = dialog.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closeAthlete();
    });
})();
