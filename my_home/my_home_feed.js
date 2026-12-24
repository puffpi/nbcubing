(() => {
    'use strict';

    // Keep the original storage key so existing balances and animals carry over.
    const key = 'nbCubeFrontierFarmV3';
    const baseStartingCash = 1_000;
    const dayMs = 86_400_000;
    // Money and feed use integer half-yuan and half-bag units.
    const animals = {
        horse: { name: '马', price: 400, ration: 10 },
        sheep: { name: '羊', price: 200, ration: 4 },
        pig: { name: '猪', price: 160, ration: 4 },
        chicken: { name: '鸡', price: 40, ration: 1 }
    };
    // Prices are stored in half-yuan units. One harvest per watered plot per day.
    const crops = {
        carrot: { name: '胡萝卜', icon: '🥕', price: 6, sale: 2 },
        wheat: { name: '小麦', icon: '🌾', price: 14, sale: 4 },
        melon: { name: '西瓜', icon: '🍉', price: 24, sale: 6 }
    };
    const cropCounts = saved => Object.fromEntries(Object.keys(crops).map(id => [id, count(saved?.[id])]));
    const seeds = Object.fromEntries(Object.entries(crops).map(([id, crop]) => [id, { ...crop, name: crop.name + '种子' }]));
    const catalog = { ...animals, ...seeds, feed: { name: '饲料', price: 20 } };
    const rewardRules = [
        ['333', '三阶', 4], ['222', '二阶', 1], ['444', '四阶', 8], ['555', '五阶', 16],
        ['666', '六阶', 32], ['777', '七阶', 48], ['pyram', '金字塔', 4], ['skewb', '斜转', 4],
        ['minx', '五魔方', 16], ['sq1', 'SQ1', 8], ['clock', '魔表', 4], ['fto', 'FTO', 8]
    ];
    const rewards = new Map(rewardRules.map(([id, , amount]) => [id, amount]));
    const animalKinds = Object.keys(animals);
    const recorded = new WeakSet();
    const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
    const add = (a, b) => Math.min(Number.MAX_SAFE_INTEGER, a + b);
    const total = values => values.reduce(add, 0);
    const numbers = value => Object.fromEntries(animalKinds.map(id => [id, count(value?.[id])]));
    const formatMoney = value => '¥' + (value / 2).toLocaleString('zh-CN', { maximumFractionDigits: 1 });
    const formatFeed = value => (value / 2).toLocaleString('zh-CN', { maximumFractionDigits: 1 });

    function reward(project) {
        const base = project.replace(/^smart-/, '');
        return rewards.get(base.startsWith('fto-') ? 'fto' : base) ?? 0;
    }

    function isValid(record) {
        return record && Number.isFinite(record.rawMs) && record.rawMs > 0 &&
            record.penalty !== 'DNF' && record.penalty !== 'DNS' && !record.smartAborted;
    }

    function historyValue(history) {
        let balance = 0;
        for (const [project, records] of Object.entries(history ?? {})) {
            const amount = reward(project);
            if (!amount || !Array.isArray(records)) continue;
            for (const record of records) if (isValid(record)) balance = add(balance, amount);
        }
        return balance;
    }

    function localDay(time) {
        const date = new Date(time);
        return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / dayMs);
    }

    function nextDayAt(now) {
        const date = new Date(now);
        date.setHours(24, 0, 0, 0);
        return Number(date);
    }

    function read() {
        try {
            const saved = JSON.parse(localStorage.getItem(key));
            return saved?.version === 3 ? saved : null;
        } catch {
            return null;
        }
    }

    function restore(saved, startingCash) {
        return {
            version: 3,
            cash: saved ? count(saved.cash) : startingCash,
            seeds: cropCounts(saved?.seeds),
            bag: cropCounts(saved?.bag),
            plots: Array.from({ length: 12 }, (_, i) => {
                const p = saved?.plots?.[i];
                if (!saved?.plots && !i) return { id: 'carrot', size:9, mature:0, dry: 0, watered: false };
                return Object.hasOwn(crops, p?.id)
                    ? { id:p.id, size:Math.min(9,count(p.size)||9), mature:Math.min(9,count(p.size)||9,count(p.mature ?? 9)), dry: Math.min(3, count(p.dry)), watered: p.watered === true } : null;
            }),
            feed: count(saved?.feed),
            day: Number.isSafeInteger(saved?.day) && Math.abs(saved.day) < 100_000_000 ? saved.day : null,
            waiting: Object.fromEntries(animalKinds.map(id => [id, saved
                ? [0, 1, 2].map(i => count(saved.waiting?.[id]?.[i])) : [id === 'horse' ? 0 : 1, 0, 0]])),
            young: numbers(saved?.young),
            names: Object.fromEntries(animalKinds.map(id=>[id,Array.from({length:5},(_,i)=>String(saved?.names?.[id]?.[i]||'').slice(0,24))])),
            animalIncome: count(saved?.animalIncome ?? total(animalKinds.map(id => count(saved?.fed?.[id]) * animals[id].price / 5))),
            cropIncome: count(saved?.cropIncome ?? total((saved?.plots || []).map(p =>
                p?.watered && Object.hasOwn(crops,p.id) ? count(p.mature) * crops[p.id].sale : 0))),
            fed: numbers(saved?.fed),
            dead: numbers(saved?.dead)
        };
    }

    function living(state, id) {
        return add(add(total(state.waiting[id]), state.fed[id]), state.young[id]);
    }

    function feedToday(state) {
        const first = (state.day % animalKinds.length + animalKinds.length) % animalKinds.length;
        for (let missed = 2; missed >= 0; missed--) {
            for (let n = 0; n < animalKinds.length; n++) {
                const id = animalKinds[(first + n) % animalKinds.length];
                const { ration, price } = animals[id];
                const fed = Math.min(state.waiting[id][missed], Math.floor(state.feed / ration));
                state.waiting[id][missed] -= fed;
                state.feed -= fed * ration;
                state.fed[id] = add(state.fed[id], fed);
                state.animalIncome = add(state.animalIncome, fed * (price / 5));
                state.cash = add(state.cash, fed * (price / 5));
            }
        }
    }

    function irrigate(state, closeDay = false) {
        for (const plot of state.plots) {
            if (!plot || plot.dry >= 3) continue;
            if (plot.mature && !plot.watered && state.cash >= 10) {
                state.cash -= 10;
                plot.watered = true;
                plot.dry = 0;
                // Recognize produce once, at harvest, even if it is sold later.
                state.cropIncome = add(state.cropIncome, plot.mature * crops[plot.id].sale);
                state.bag[plot.id] = add(state.bag[plot.id], plot.mature);
            }
            if (closeDay) {
                if (plot.mature && !plot.watered) plot.dry++;
                plot.mature = plot.size;
                plot.watered = false;
            }
        }
    }

    function settle(state, today, migrate = false) {
        if (state.day === null || state.day > today) return;
        while (state.day < today) {
            if ((migrate || !state.plots.some(p => p && p.dry < 3)) && animalKinds.every(id => living(state, id) === 0)) {
                state.animalIncome = state.cropIncome = 0;
                state.day = today;
                break;
            }
            feedToday(state);
            if (!migrate) irrigate(state, true);
            for (const id of animalKinds) {
                const [first, second, third] = state.waiting[id];
                state.dead[id] = add(state.dead[id], third);
                for(let i=0;i<Math.min(third,5);i++) state.names[id].shift();
                state.waiting[id] = [add(state.fed[id],state.young[id]), first, second];
                state.young[id] = 0;
                state.fed[id] = 0;
            }
            state.animalIncome = state.cropIncome = 0;
            state.day++;
        }
        feedToday(state);
        irrigate(state);
    }

    let unsaved;
    function transact(history, now, change, activate = false) {
        // Read historical practice before the caller appends a newly finished solve.
        const startingCash = unsaved || read() ? 0 : add(baseStartingCash, historyValue(history));
        const today = localDay(now);
        const update = () => {
            const saved = unsaved || read();
            const state = restore(saved, startingCash);
            const before = JSON.stringify(state);
            if (activate && state.day === null) state.day = today;
            settle(state, today, !saved?.plots);
            const result = change(state);
            if (state.day === today) { feedToday(state); irrigate(state); }
            const after = JSON.stringify(state);
            if (unsaved || !saved || before !== after) {
                try {
                    localStorage.setItem(key, after);
                    unsaved = null;
                } catch {
                    unsaved = state;
                }
            }
            return { ...state, nextDayAt: nextDayAt(now), message: result };
        };
        return navigator.locks ? navigator.locks.request(key, update) : Promise.resolve(update());
    }

    function trade(state, action, id, quantity) {
        if (action === 'rename') {
            const {slot,name} = quantity;
            if (!animalKinds.includes(id) || !Number.isInteger(slot) || slot<0 || slot>=Math.min(5,living(state,id))) return '动物已离开';
            state.names[id][slot] = String(name).trim().slice(0,24);
            return '已保存';
        }
        if (action === 'plant' || action === 'uproot') {
            const i = quantity?.index ?? quantity;
            if (!Number.isInteger(i) || i < 0 || i >= state.plots.length) return '耕地不存在';
            if (action === 'uproot') {
                if (state.plots[i]?.id !== id) return '作物已变更';
                state.plots[i] = null;
                return '已移除作物';
            }
            const old = state.plots[i];
            if (old && (old.id!==id || old.dry===3 || old.size===9)) return '请先移除原作物';
            if (!Object.hasOwn(crops, id) || !state.seeds[id]) return '请先到商店购买种子';
            const amount = count(quantity?.amount ?? 1);
            if (!amount || amount>state.seeds[id] || amount+(old?.size||0)>9) return '请检查种子数量和空位';
            state.seeds[id]-=amount;
            state.plots[i] = old ? {...old,size:old.size+amount} : {id,size:amount,mature:0,dry:0,watered:false};
            return '播种成功';
        }
        if (action === 'clear-dead') {
            const removed = total(Object.values(state.dead));
            if (!removed) return '没有需要清理的动物';
            const income = total(animalKinds.map(kind => state.dead[kind] * (animals[kind].price / 10)));
            state.dead = numbers();
            state.cash = add(state.cash, income);
            return `已清理 ${removed} 只动物，收入 ${formatMoney(income)}`;
        }
        const amount = count(quantity);
        if (!amount || !Object.hasOwn(catalog, id)) return '请输入正确的数量';
        const { price, name } = catalog[id];
        if (action === 'harvest-sale' && Object.hasOwn(crops, id)) {
            if (amount > state.bag[id]) return '背包数量不足';
            state.bag[id] -= amount;
            const income = amount * crops[id].sale;
            state.cash = add(state.cash, income);
            return '已出售' + name.replace('种子','') + '，收入 ' + formatMoney(income);
        }
        if (action === 'sell' && Object.hasOwn(animals, id)) {
            if (amount > living(state, id)) return '可出售的动物数量不足';
            let remaining = amount;
            for (let missed = 2; missed >= 0; missed--) {
                const sold = Math.min(remaining, state.waiting[id][missed]);
                state.waiting[id][missed] -= sold;
                remaining -= sold;
            }
            const soldFed = Math.min(state.fed[id],remaining);
            state.fed[id] -= soldFed;
            state.young[id] -= remaining-soldFed;
            state.names[id].splice(0,amount);
            const income = amount * (price / 2);
            state.cash = add(state.cash, income);
            return `已出售 ${amount} 只${name}，收入 ${formatMoney(income)}`;
        }
        if (action !== 'buy') return '无法完成这项操作';
        if (amount > Math.floor(state.cash / price)) return '资金不足';
        state.cash -= price * amount;
        if (Object.hasOwn(crops, id)) {
            state.seeds[id] = add(state.seeds[id], amount);
            return '已购买 ' + amount + ' 粒' + name;
        }
        if (id === 'feed') {
            state.feed = add(state.feed, amount * 2);
            return `已购买 ${amount} 袋饲料`;
        }
        state.young[id] = add(state.young[id], amount);
        return `已购买 ${amount} 只${name}并送到养殖场`;
    }

    window.MyHomeFeed = {
        key, animals, crops, catalog, animalKinds, rewardRules, formatMoney, formatFeed, living,
        preview(now = Date.now()) {
            const saved = unsaved || read();
            const state = restore(saved, baseStartingCash);
            settle(state, localDay(now), !saved?.plots);
            return state;
        },
        open(history, now = Date.now()) {
            return transact(history, now, () => undefined, true);
        },
        record(history, project, record, now = Date.now()) {
            const amount = reward(project);
            if (!amount || !isValid(record) || recorded.has(record)) return;
            recorded.add(record);
            return transact(history, now, state => { state.cash = add(state.cash, amount); });
        },
        act(history, action, id, quantity, now = Date.now()) {
            return transact(history, now, state => trade(state, action, id, quantity), true);
        }
    };
})();
