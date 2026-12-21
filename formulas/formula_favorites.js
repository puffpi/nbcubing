/* Account-scoped favorites. Stars respond immediately; persistence is serialized per formula. */
(() => {
    const storageKey = 'nb-formula-favorites';
    const key = (type, name) => type + ':' + name;
    const star='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.8 5.7 6.3.9-4.55 4.45 1.07 6.28L12 17.37l-5.62 2.96 1.07-6.28L2.9 9.6l6.3-.9Z"/></svg>';
    const variantName = (name, index) => index ? String(name) + '::v' + (index + 1) : String(name);
    function decode(name) {
        const match = String(name).match(/^(.*)::v(\d+)$/);
        return match ? {name:match[1], index:Number(match[2])-1} : {name:String(name), index:0};
    }
    function readFavorites() {
        try {
            const rows = JSON.parse(localStorage.getItem(storageKey) || '[]');
            return new Map(rows.map(row => [key(row.category, row.case_name), row]));
        } catch { return new Map(); }
    }
    let favorites = readFavorites();
    const changed = new Set();
    let migration;
    function saveFavorites() {
        localStorage.setItem(storageKey, JSON.stringify([...favorites.values()]));
    }
    function message(text) {
        document.querySelectorAll('.formula-favorite-status').forEach(status => { status.textContent = text; });
    }
    function paint() {
        for (const button of document.querySelectorAll('[data-favorite-key]')) {
            const selected = favorites.has(button.dataset.favoriteKey);
            button.setAttribute('aria-pressed', String(selected));
            button.setAttribute('aria-label', selected ? '取消收藏' : '收藏公式');
            button.title = button.getAttribute('aria-label');
        }
    }
    async function importPreviousFavorites() {
        const owner = accountProfile?.user_id;
        if (!owner || localStorage.getItem(storageKey + ':imported:' + owner)) return;
        if (migration) return migration;
        migration = (async () => {
            const client = await accountClient();
            const {data, error} = await client.from('formula_favorites').select('category,case_name,created_at').eq('user_id', owner);
            if (error || accountProfile?.user_id !== owner) return;
            favorites = readFavorites();
            for (const row of data || []) {
                const id = key(row.category, row.case_name);
                if (!favorites.has(id) && !changed.has(id)) favorites.set(id, row);
            }
            saveFavorites();
            localStorage.setItem(storageKey + ':imported:' + owner, '1');
        })().catch(() => {}).finally(() => { migration = undefined; });
        return migration;
    }
    function toggle(type, name) {
        favorites = readFavorites();
        const id = key(type, name);
        const selected = favorites.has(id);
        changed.add(id);
        if (selected) favorites.delete(id);
        else favorites.set(id, {category:type, case_name:name, created_at:new Date().toISOString()});
        try {
            saveFavorites();
            message(selected ? '已取消收藏' : '已收藏到此设备');
        } catch {
            favorites = readFavorites();
            message('设备存储不可用，请稍后重试。');
        }
        paint();
        if (isVisiblePage()) void renderList();
    }
    function makeButton(type,name){const b=document.createElement('button');b.type='button';b.className='formula-favorite-star';b.dataset.favoriteKey=key(type,String(name));b.innerHTML=star;b.setAttribute('aria-label','收藏公式');b.setAttribute('aria-pressed','false');b.onclick=e=>{e.stopPropagation();toggle(type,String(name));};return b;}
    const starRows=new Set();let starCleanup=0;
    const starResize=new ResizeObserver(entries=>{for(const entry of entries)entry.target.style.setProperty('--favorite-center',entry.target.getBoundingClientRect().height/2+'px');});
    function watchStar(row){starRows.add(row);starResize.observe(row);if(!starCleanup)starCleanup=requestAnimationFrame(()=>{starCleanup=0;for(const old of starRows)if(!old.isConnected){starResize.unobserve(old);starRows.delete(old);}});}
    function decorate(card,type,name){const wrap=document.createElement('div');wrap.className='formula-favorite-row';wrap.append(card,makeButton(type,name));watchStar(wrap);return wrap;}
    function variant(card,type,name,index){const wrap=document.createElement('div');wrap.className='formula-variant-shell';wrap.append(card,makeButton(type,variantName(name,index)));watchStar(wrap);paint();return wrap;}
    let renderSequence = 0;
    async function renderList() {
        const sequence = ++renderSequence;
        const list = document.getElementById('formula-favorites-list');
        const rows = [...favorites.values()].sort((a,b) => b.created_at.localeCompare(a.created_at));
        const categories = [...new Set(rows.map(row => row.category))];
        const datasets = await Promise.all(categories.map(formulaDataFor));
        if (rows.length) await preloadFormulaViewer();
        if (sequence !== renderSequence) return;
        const data = new Map(categories.map((category,index) => [category,datasets[index]]));
        const fragment = document.createDocumentFragment();
        let count = 0;
        for (const row of rows) {
            const decoded = decode(row.case_name);
            const item = data.get(row.category)?.[row.category]?.find(entry => String(entry.name) === decoded.name);
            if (!item) continue;
            const alg = (item.algs?.length ? item.algs : [item.alg])[decoded.index];
            if (!alg) continue;
            count++;
            const card=document.createElement('button');card.type='button';card.className='formula-case-card';card.onclick=async()=>{await openFormulaCase(row.category,item.name);document.querySelectorAll('#formula-variants .formula-variant')[decoded.index]?.click();};
            const label=document.createElement('div');label.className='formula-case-label';label.textContent=formatFormulaCaseName(row.category,item.name);
            const image=document.createElement('div');image.className='formula-case-diagram';image.innerHTML=formulaCaseDiagram(row.category,item);
            const moves=document.createElement('div');moves.className='formula-case-alg';const caption=document.createElement('small');caption.className='formula-favorite-variant';caption.textContent='公式 '+(decoded.index+1);moves.append(caption,document.createTextNode(alg));card.append(label,image,moves);fragment.append(decorate(card,row.category,row.case_name));}
        if(!count)list.textContent='还没有收藏。点击公式卡片内的黄色五角星即可收藏。';else list.replaceChildren(fragment);paint();
    }
    const isVisiblePage = () => document.getElementById('formula-favorites-page').matches('.active, .mobile-profile-embedded');
    function open(){if(!document.getElementById('formula-favorites-page').classList.contains('active'))navigateTo('formula-favorites-page',true);return renderPage();}
    async function renderPage() {
        window.TimerScoreFavorites.render();
        void window.TimerMusic?.refreshFavorites();
        const list = document.getElementById('formula-favorites-list');
        showLoadingStatus(list);
        message('');
        await importPreviousFavorites();
        try { await renderList(); }
        catch { list.textContent = '公式收藏暂时无法显示，请稍后重试。'; }
    }
    async function refresh() {
        paint();
        await importPreviousFavorites();
        paint();
    }
    window.addEventListener('account-identity-changed', () => {
        if (isVisiblePage()) void renderPage();
    });
    window.addEventListener('storage', event => {
        if (event.key !== storageKey && event.key !== null) return;
        favorites = readFavorites();
        paint();
        if (isVisiblePage()) void renderList();
    });
    window.FormulaFavorites = { variant, decorate, open, renderPage, refresh };
})();
