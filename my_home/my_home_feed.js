(() => {
    'use strict';

    const rewards = window.TimerRewards;
    const { key, baseStartingCash, rewardRules, count, add, localDay, read } = rewards;
    // Money and feed use integer half-yuan and half-bag units.
    const animals = {
        horse: { name: '马', price: 400, ration: 10 },
        sheep: { name: '羊', price: 200, ration: 4 },
        pig: { name: '猪', price: 160, ration: 4 },
        chicken: { name: '鸡', price: 40, ration: 1 }
    };
    // Prices are stored in half-yuan units. One harvest per watered plot per day.
    const crops = {
        carrot: { name: '胡萝卜', price: 6, sale: 8 },
        wheat: { name: '小麦', price: 14, sale: 16 },
        rice: { name: '水稻', price: 18, sale: 21 },
        melon: { name: '西瓜', price: 24, sale: 28 }
    };
    const cropCounts = saved => Object.fromEntries(Object.keys(crops).map(id => [id, count(saved?.[id])]));
    const seeds = Object.fromEntries(Object.entries(crops).map(([id, crop]) => [
        id, { name: crop.name + '种子', price: crop.price, sale: crop.price / 2 }
    ]));
    const catalog = { ...animals, ...seeds, feed: { name: '饲料', price: 20 } };
    const animalKinds = Object.keys(animals);
    const animalLimit = 100;
    const visibleAnimalLimit = 8;
    const visibleDeadLimit = 4;
    const total = values => values.reduce(add, 0);
    const numbers = value => Object.fromEntries(animalKinds.map(id => [id, count(value?.[id])]));
    const formatMoney = value => '¥' + (value / 2).toLocaleString('zh-CN', { maximumFractionDigits: 1 });
    const formatFeed = value => (value / 2).toLocaleString('zh-CN', { maximumFractionDigits: 1 });

    function nextDayAt(now) {
        const date = new Date(now);
        date.setHours(24, 0, 0, 0);
        return Number(date);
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
            autoFeed: saved?.autoFeed === true,
            autoFeedDay: Number.isSafeInteger(saved?.autoFeedDay) ? saved.autoFeedDay : null,
            day: Number.isSafeInteger(saved?.day) && Math.abs(saved.day) < 100_000_000 ? saved.day : null,
            waiting: Object.fromEntries(animalKinds.map(id => [id, saved
                ? [0, 1, 2].map(i => count(saved.waiting?.[id]?.[i])) : [id === 'horse' ? 0 : 1, 0, 0]])),
            young: numbers(saved?.young),
            names: Object.fromEntries(animalKinds.map(id=>[id,Array.from({length:visibleAnimalLimit},(_,i)=>String(saved?.names?.[id]?.[i]||'').slice(0,24))])),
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

    // Preserve any larger legacy herd. Sales and deaths open up places for later purchases.
    function purchaseLimit(state, id) {
        return Object.hasOwn(animals, id) ? Math.max(0, animalLimit - living(state, id)) : Number.MAX_SAFE_INTEGER;
    }

    // Only the unfed cohorts are due. A whole bag supplies two half-rations.
    // Keep today's payout available for the player, not another automatic
    // purchase when a card is reopened or a practice credit is replayed.
    function restock(state) {
        if (!state.autoFeed || state.autoFeedDay === state.day) return;
        const need = total(animalKinds.map(id => total(state.waiting[id]) * animals[id].ration));
        if (need <= state.feed) return;
        const price = catalog.feed.price;
        const bags = Math.min(Math.ceil((need - state.feed) / 2), Math.floor(state.cash / price));
        state.autoFeedDay = state.day;
        state.cash -= bags * price;
        state.feed = add(state.feed, bags * 2);
    }

    function feedToday(state) {
        restock(state);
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

    // Irrigation no longer depends on cash. Batch completed days and keep
    // today's income separate. Already harvested plots in old saves stay paid.
    function irrigate(state, elapsed) {
        for (const plot of state.plots) {
            if (!plot || plot.dry >= 3) continue;
            if (elapsed > 0) {
                const pending = plot.watered ? 0 : plot.mature;
                state.bag[plot.id] = add(state.bag[plot.id], pending + (elapsed - 1) * plot.size);
                plot.mature = plot.size;
                plot.watered = false;
            }
            if (plot.mature && !plot.watered) {
                plot.watered = true;
                plot.dry = 0;
                // Recognize produce once, at harvest, even if it is sold later.
                state.cropIncome = add(state.cropIncome, plot.mature * crops[plot.id].sale);
                state.bag[plot.id] = add(state.bag[plot.id], plot.mature);
            }
        }
    }

    function settle(state, today, migrate = false) {
        if (state.day === null || state.day > today) return;
        const elapsed = migrate ? 0 : today - state.day;
        while (state.day < today) {
            if (animalKinds.every(id => living(state, id) === 0)) {
                state.animalIncome = state.cropIncome = 0;
                state.day = today;
                break;
            }
            feedToday(state);
            for (const id of animalKinds) {
                const [first, second, third] = state.waiting[id];
                state.dead[id] = add(state.dead[id], third);
                if (third) state.names[id].splice(0, third);
                state.waiting[id] = [add(state.fed[id],state.young[id]), first, second];
                state.young[id] = 0;
                state.fed[id] = 0;
            }
            state.animalIncome = state.cropIncome = 0;
            state.day++;
        }
        feedToday(state);
        irrigate(state, elapsed);
    }

    // Replay credits after settling each preceding day. A preview never
    // consumes them, while a committed update saves the new balance atomically.
    function withPractice(saved, startingCash, today) {
        const state = saved?.practiceBase == null
            ? restore(saved, startingCash) : restore(null, count(saved.practiceBase));
        let migrate = !saved?.plots;
        for (const [date, amount] of Object.entries(saved?.practiceCredits ?? {})) {
            const day = Number(date);
            if (!Number.isSafeInteger(day)) continue;
            settle(state, day, migrate);
            migrate = false;
            state.cash = add(state.cash, count(amount));
        }
        // A death shifts name slots. Refill them just as a saved farm
        // would be restored on the next visit.
        const result = saved?.practiceCredits ? restore(state, 0) : state;
        // The first Timer credit can precede the first day of animal husbandry.
        result.timerIncome = rewards.incomeForDay(saved, today);
        result.paidMonthlyRounds = saved?.paidMonthlyRounds ?? [];
        result.expandedRewardsSettled = saved?.expandedRewardsSettled === true;
        return result;
    }

    function transact(history, now, change, activate = false) {
        const today = localDay(now);
        return rewards.settleHistory(history, now, (saved, migrated) => {
            const state = withPractice(saved, baseStartingCash, today);
            const before = JSON.stringify(state);
            if (activate && state.day === null) state.day = today;
            settle(state, today, !saved?.plots && !saved?.practiceCredits);
            const result = change(state);
            if (state.day === today) feedToday(state);
            if (rewards.dirty || migrated || saved.practiceCredits || before !== JSON.stringify(state)) {
                rewards.write(state);
            }
            return { ...state, nextDayAt: nextDayAt(now), message: result };
        });
    }

    function trade(state, action, id, quantity) {
        if (action === 'auto-feed') {
            state.autoFeed = quantity === true;
            return '';
        }
        if (action === 'rename') {
            const {slot,name} = quantity;
            if (!animalKinds.includes(id) || !Number.isInteger(slot) || slot<0 || slot >= Math.min(visibleAnimalLimit, living(state, id))) return '动物已离开';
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
        if ((action === 'seed-sale' || action === 'harvest-sale') && Object.hasOwn(crops, id)) {
            // The bag displays both stocks, but sowing only uses unsold seeds.
            const isSeed = action === 'seed-sale';
            const stock = isSeed ? state.seeds : state.bag;
            const item = isSeed ? seeds[id] : crops[id];
            if (amount > stock[id]) return '背包数量不足';
            stock[id] -= amount;
            const income = amount * item.sale;
            state.cash = add(state.cash, income);
            return '已出售' + item.name + '，收入 ' + formatMoney(income);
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
        if (amount > purchaseLimit(state, id)) return '每种动物最多饲养 ' + animalLimit + ' 只';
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
        key, animals, crops, catalog, animalKinds, animalLimit, visibleAnimalLimit, visibleDeadLimit, purchaseLimit, rewardRules, formatMoney, formatFeed, living,
        preview(now = Date.now()) {
            const saved = read();
            const today = localDay(now);
            const state = withPractice(saved, baseStartingCash, today);
            settle(state, today, !saved?.plots && !saved?.practiceCredits);
            return state;
        },
        open(history, now = Date.now()) {
            return transact(history, now, () => undefined, true);
        },
        record: rewards.record,
        act(history, action, id, quantity, now = Date.now()) {
            return transact(history, now, state => trade(state, action, id, quantity), true);
        }
    };
})();
