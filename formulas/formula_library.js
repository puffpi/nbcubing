let cfopDataPromise = null;
let collDataPromise = null;
let zbllDataPromise = null;
let formulaViewerPromise = null;
function preloadCfopData() {
    if (window.CFOP_ALGORITHMS) return Promise.resolve(window.CFOP_ALGORITHMS);
    if (cfopDataPromise) return cfopDataPromise;
    cfopDataPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'formulas/cfop_data.js?v=5';
        script.onload = () => window.CFOP_ALGORITHMS ? resolve(window.CFOP_ALGORITHMS) : reject(new Error('CFOP 数据缺失'));
        script.onerror = () => reject(new Error('CFOP 数据加载失败'));
        document.body.appendChild(script);
    }).catch(error => {
        cfopDataPromise = null;
        throw error;
    });
    return cfopDataPromise;
}
function preloadCollData() {
    if (window.COLL_ALGORITHMS) return Promise.resolve(window.COLL_ALGORITHMS);
    if (collDataPromise) return collDataPromise;
    collDataPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'formulas/coll_data.js?v=2';
        script.onload = () => window.COLL_ALGORITHMS ? resolve(window.COLL_ALGORITHMS) : reject(new Error('COLL 数据缺失'));
        script.onerror = () => reject(new Error('COLL 数据加载失败'));
        document.body.appendChild(script);
    }).catch(error => { collDataPromise = null; throw error; });
    return collDataPromise;
}
function preloadZbllData() {
    zbllDataPromise ??= loadOptionalScript('formulas/zbll_data.js?v=2.2.0', () => !!window.ZBLL_ALGORITHMS)
        .then(() => window.ZBLL_ALGORITHMS)
        .catch(error => { zbllDataPromise = null; throw error; });
    return zbllDataPromise;
}
function preloadFormulaViewer() {
    if (window.FormulaViewer) return Promise.resolve(window.FormulaViewer);
    if (formulaViewerPromise) return formulaViewerPromise;
    formulaViewerPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'formulas/formula_viewer.js?v=1.49.14';
        script.onload = () => window.FormulaViewer ? resolve(window.FormulaViewer) : reject(new Error('公式图示组件缺失'));
        script.onerror = () => reject(new Error('公式图示组件加载失败'));
        document.body.appendChild(script);
    }).catch(error => { formulaViewerPromise = null; throw error; });
    return formulaViewerPromise;
}

function openFormulaLibrary() {
    navigateTo('formula-page', true);
    window.FormulaFavorites?.refresh();
}
function openCfopMethod() {
    navigateTo('formula-method-page', true);
    Promise.all([preloadCfopData(), preloadFormulaViewer()]).catch(error => console.warn('CFOP 预加载失败', error));
}
function openCollMethod() {
    navigateTo('formula-coll-page', true);
    Promise.all([preloadCollData(), preloadFormulaViewer()]).catch(error => console.warn('COLL 预加载失败', error));
}

const collCategoryTitles = {
    coll_pi: 'Pi Case', coll_sune: 'Sune Case', coll_antisune: 'Anti-Sune Case',
    coll_l: 'L Case', coll_t: 'T Case', coll_u: 'U Case', coll_h: 'H Case'
};
const zbllCategoryTitles = {
    zbll_t: 'T Case', zbll_u: 'U Case', zbll_l: 'L Case', zbll_h: 'H Case',
    zbll_pi: 'Pi Case', zbll_sune: 'Sune Case', zbll_antisune: 'Anti-Sune Case'
};
const isZbllCategory = type => Object.hasOwn(zbllCategoryTitles, type);
const isCollCategory = type => Object.hasOwn(collCategoryTitles, type);
function formatFormulaCaseName(type, name) {
    const label = (zbllCategoryTitles[type] || collCategoryTitles[type])?.replace(/ Case$/, '') ?? type.toUpperCase();
    return `${label} ${name}`;
}
const formulaDiagramType = type => isCollCategory(type) || isZbllCategory(type) ? 'coll' : type;
const formulaDiagramCache = new Map();
function formulaCaseDiagram(type, item) {
    const key = type + ':' + item.alg;
    if (!formulaDiagramCache.has(key)) formulaDiagramCache.set(key, window.FormulaViewer.diagram(item.alg, formulaDiagramType(type)));
    return formulaDiagramCache.get(key);
}
function formulaDataFor(type) {
    if (isZbllCategory(type)) return preloadZbllData();
    return isCollCategory(type) ? preloadCollData() : preloadCfopData();
}

async function openFormulaCategory(type) {
    const titles = { cross: 'Cross', f2l: 'F2L', oll: 'OLL', pll: 'PLL', ...collCategoryTitles, ...zbllCategoryTitles };
    if (!titles[type]) return;
    const request = ++formulaCategoryRequest;
    resumeFormulaCategory = null;
    const list = document.getElementById('formula-case-list');
    const page = document.getElementById('formula-category-page');
    const status = document.getElementById('formula-case-status');
    const message = status.querySelector('.formula-loading-message');
    const spinner = status.querySelector('.spinner');
    list.setAttribute('aria-label', titles[type]);
    list.setAttribute('aria-busy', 'true');
    list.replaceChildren();
    message.textContent = '载入中...';
    spinner.hidden = false;
    status.hidden = false;
    navigateTo('formula-category-page', true);
    const finish = () => {
        resumeFormulaCategory = null;
        list.removeAttribute('aria-busy');
        status.hidden = true;
    };
    const showError = error => {
        if (request !== formulaCategoryRequest) return;
        console.warn('公式加载失败', error);
        finish();
        spinner.hidden = true;
        message.textContent = '公式加载失败，请稍后重试';
        status.hidden = false;
    };
    let frame = 0;
    let waitingForEntry;
    const startRendering = render => {
        const resume = () => {
            if (request !== formulaCategoryRequest || !page.classList.contains('active') || frame) return;
            frame = requestAnimationFrame(() => {
                frame = 0;
                if (request !== formulaCategoryRequest || !page.classList.contains('active')) return;
                const entrance = page.getAnimations().find(animation =>
                    animation.animationName === 'glassPageEnter' && animation.playState !== 'finished');
                if (!entrance) {
                    render();
                    return;
                }
                if (waitingForEntry === entrance) return;
                waitingForEntry = entrance;
                const afterEntry = () => {
                    if (waitingForEntry !== entrance) return;
                    waitingForEntry = null;
                    resume();
                };
                entrance.finished.then(afterEntry, afterEntry);
            });
        };
        resumeFormulaCategory = resume;
        resume();
    };
    if (type === 'cross') {
        startRendering(() => {
            list.innerHTML = `<article class="formula-method-intro card">
                <h3>底层十字怎么练</h3>
                <p>Cross 是根据每次打乱观察四个底层棱块的位置，规划移动顺序，而不是背一套固定公式。先练习在观察阶段找齐四个白色棱块，再尝试完整规划并在底面完成十字；每个棱块的侧面颜色还要与相邻中心块对齐。</p>
                <p>可以从一次只规划两个棱块开始，逐渐增加到四个。完成十字前就寻找第一组 F2L 配对，有助于衔接下一步。</p>
                <a href="https://cubecoach.app/learn/cfop/cross" target="_blank" rel="noopener noreferrer">查看开源 Cross 教程 ↗</a>
            </article>`;
            finish();
        });
        return;
    }
    try {
        const [data] = await Promise.all([formulaDataFor(type), preloadFormulaViewer()]);
        if (request !== formulaCategoryRequest) return;
        const items = data[type];
        const cards = [];
        const makeCard = item => {
            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'formula-case-card';
            card.onclick = () => openFormulaCase(type, item.name);
            const label = document.createElement('div');
            label.className = 'formula-case-label';
            label.textContent = formatFormulaCaseName(type, item.name);
            const diagram = document.createElement('div');
            diagram.className = 'formula-case-diagram';
            diagram.innerHTML = formulaCaseDiagram(type, item);
            const alg = document.createElement('div');
            alg.className = 'formula-case-alg';
            alg.textContent = item.alg;
            card.append(label, diagram, alg);
            return card;
        };
        const renderBatch = () => {
            const deadline = performance.now() + 6;
            const limit = Math.min(cards.length + 5, items.length);
            try {
                while (cards.length < limit) {
                    cards.push(makeCard(items[cards.length]));
                    if (performance.now() >= deadline) break;
                }
                if (cards.length < items.length) {
                    resumeFormulaCategory();
                    return;
                }
                // Expose the full list at once so scrolling never reaches a moving bottom edge.
                const favorites = window.FormulaFavorites;
                list.replaceChildren(...(favorites ? cards.map((card, index) => favorites.decorate(card, type, items[index].name)) : cards));
                finish();
                favorites?.refresh();
            } catch (error) {
                showError(error);
            }
        };
        startRendering(renderBatch);
    } catch (error) {
        showError(error);
    }
}

async function openFormulaCase(type, name) {
    const destination = ++routeRevision;
    const request = ++formulaCaseRequest;
    const [data, viewer] = await Promise.all([formulaDataFor(type), preloadFormulaViewer()]);
    if (destination !== routeRevision) return;
    const item = data[type]?.find(entry => String(entry.name) === String(name));
    if (!item) return;
    document.getElementById('formula-detail-title').textContent = formatFormulaCaseName(type, item.name);
    document.getElementById('formula-detail-image').innerHTML = viewer.diagram(item.alg, formulaDiagramType(type));
    const variants = document.getElementById('formula-variants');
    variants.replaceChildren();
    const algorithms = item.algs?.length ? item.algs : [item.alg];
    const speeds = [1, 1.25, 1.5, 2, 0.5, 0.75];
    const speedLabels = ['1.0×', '1.25×', '1.5×', '2.0×', '0.5×', '0.75×'];
    let savedSpeed = 1;
    try { savedSpeed = Number(localStorage.getItem('formulaPlaybackSpeed')) || 1; } catch {}
    let speedIndex = Math.max(0, speeds.indexOf(savedSpeed));
    let currentAlgorithm = algorithms[0];
    const speedButton = document.getElementById('formula-speed');
    speedButton.textContent = speedLabels[speedIndex];
    document.getElementById('formula-replay').onclick = () => formulaDetailCube?.play(currentAlgorithm, speeds[speedIndex]);
    speedButton.onclick = () => {
        speedIndex = (speedIndex + 1) % speeds.length;
        try { localStorage.setItem('formulaPlaybackSpeed', String(speeds[speedIndex])); } catch {}
        speedButton.textContent = speedLabels[speedIndex];
        formulaDetailCube?.play(currentAlgorithm, speeds[speedIndex]);
    };
    algorithms.forEach((algorithm, index) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'formula-variant';
        const label = document.createElement('strong');
        label.textContent = String.fromCodePoint(0x2460 + index);
        label.setAttribute('aria-label', `公式 ${index + 1}`);
        const moves = document.createElement('span');
        moves.textContent = algorithm;
        row.append(label, moves);
        row.onclick = () => {
            variants.querySelectorAll('.formula-variant').forEach(button => button.classList.remove('active'));
            row.classList.add('active');
            currentAlgorithm = algorithm;
            document.getElementById('formula-detail-image').innerHTML = viewer.diagram(algorithm, formulaDiagramType(type));
            formulaDetailCube?.play(algorithm, speeds[speedIndex]);
        };
        if (window.FormulaFavorites) {
            variants.appendChild(FormulaFavorites.variant(row, type, name, index));
        } else {
            const shell = document.createElement('div');
            shell.className = 'formula-variant-shell';
            shell.appendChild(row);
            variants.appendChild(shell);
        }
    });
    navigateTo('formula-detail-page', true);
    const cubeContainer = document.getElementById('formula-detail-cube');
    formulaDetailCube?.dispose();
    formulaDetailCube = null;
    showLoadingStatus(cubeContainer, '正在加载魔方模型…');
    variants.querySelector('.formula-variant')?.click();
    window.FormulaFavorites?.refresh();
    try {
        await ensureThreeCore();
        if (request !== formulaCaseRequest || !document.getElementById('formula-detail-page').classList.contains('active')) return;
        formulaDetailCube = viewer.mountCube(cubeContainer, uiSettings.virtualCubeAppearance);
        variants.querySelector('.formula-variant.active')?.click();
    } catch (error) {
        console.warn('公式魔方模型加载失败', error);
        if (request === formulaCaseRequest) cubeContainer.textContent = '魔方模型加载失败，请检查网络后重试';
    }
}
let formulaDetailCube = null;
let formulaCaseRequest = 0;
let formulaCategoryRequest = 0;
let resumeFormulaCategory = null;
