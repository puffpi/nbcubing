(() => {
    'use strict';

    window.createMyHomeWorld = ({ keyOf, noise }) => {
        const blocks = new Map();
        const heights = new Map();
        const structure = new Set();
        const details = [];
        const railColliders = [];
        const fenceSegments = [];
        const furniture = [];
        const overhead = [];
        const trees = [];
        const lights = [];
        const water = new Map();
        const cascades = [];
        const roadEdges = [];
        const mounds = [
            { x: -9.45, z: 8.45, rx: 1.46, rz: 1.45, height: .56 },
            { x: 4.2, z: -8.3, rx: 2.2, rz: 1.45, height: .58 },
            { x: 31.5, z: 7.0, rx: 2.1, rz: .90, height: .49 },
            { x: 5.8, z: 29.45, rx: 1.8, rz: 1.35, height: .56 },
            { x: -34.3, z: -.82, rx: 1.6, rz: 1.28, height: .42 }
        ];
        const moundHeight = (x, z) => {
            let height = 0;
            for (const mound of mounds) {
                const dx = (x - mound.x) / mound.rx, dz = (z - mound.z) / mound.rz;
                if (Math.abs(dx) >= 1 || Math.abs(dz) >= 1) continue;
                const distance = Math.max(Math.abs(dx + .12 * dz), Math.abs(dz - .18 * dx)) * .56
                    + Math.hypot(dx, dz) * .44;
                if (distance >= 1) continue;
                const rise = (1 - distance) * 3.18;
                const tier = Math.floor(rise);
                const bevel = Math.max(0, Math.min(1, (rise - tier - .52) / .40));
                height = Math.max(height, mound.height * Math.min(1, (tier + bevel) / 3));
            }
            return height;
        };
        const put = (x, y, z, type) => blocks.set(keyOf(x, y, z), type);
        const surface = (x, z) => heights.get(`${x},${z}`);
        const detail = (x, y, z, width, height, depth, color, rotation = 0) =>
            details.push({ x, y, z, width, height, depth, color, rotation });

        function island(cx, cz, width, depth, thickness, cover) {
            for (let x = cx - width; x <= cx + width; x++) {
                for (let z = cz - depth; z <= cz + depth; z++) {
                    const distance = Math.abs((x - cx) / width) ** 2.25 + Math.abs((z - cz) / depth) ** 2.25;
                    const edge = noise(x, 1, z);
                    const contour = .94 + .075 * Math.sin(x * .46 + z * .26) +
                        .042 * Math.cos(z * .57 - x * .17);
                    if (distance > contour + edge * .086) continue;
                    const top = 1;
                    heights.set(`${x},${z}`, top);
                    const ground = Math.sin(x * .22 - z * .17) + Math.sin(z * .38) > 1.32 ? 'moss' : cover;
                    put(x, top, z, ground);
                    const depthAtCell = Math.round(2.4 + thickness * (1 - Math.min(1, distance)) ** .76 + edge * 1.6);
                    for (let d = 1; d < depthAtCell; d++) {
                        put(x, top - d, z, d === 1 ? 'soil' : (d < 5 || d === 7 && edge > .43) ? 'stone' : 'deep');
                    }
                }
            }
        }

        function levelTile(x, z, type, height = 1) {
            const old = surface(x, z);
            if (old === undefined) return false;
            for (let y = old; y > height; y--) blocks.delete(keyOf(x, y, z));
            for (let y = old + 1; y < height; y++) put(x, y, z, 'stone');
            put(x, height, z, type);
            heights.set(`${x},${z}`, height);
            return true;
        }

        function road(horizontal, start, end, lane) {
            for (let n = start; n <= end; n++) {
                for (let i = -1; i <= 1; i++) {
                    const x = horizontal ? n : lane + i;
                    const z = horizontal ? lane + i : n;
                    levelTile(x, z, 'sand');
                }
                for (const side of [-1, 1]) {
                    const x = horizontal ? n : lane + side * 2;
                    const z = horizontal ? lane + side * 2 : n;
                    const shape = noise(Math.floor(n / 2), lane, side);
                    const y = surface(x, z);
                    if (y !== 1 || shape < .54) continue;
                    if (shape > .86) levelTile(x, z, 'sand');
                    roadEdges.push({ x, z, side, shape, horizontal });
                }
            }
        }

        function waterTile(x, z) {
            if (!levelTile(x, z, noise(x, 76, z) > .63 ? 'sand' : 'stone', -1)) return;
            water.set(`${x},${z}`, { x, z, y: 1.52 });
        }

        function bridge(horizontal, start, end, lane, type = 'plank') {
            const point = (along, across) => horizontal ? [along, across] : [across, along];
            const piece = (along, y, across, length, height, width, color) => {
                const [x, z] = point(along, across);
                detail(x, y, z, horizontal ? length : width, height, horizontal ? width : length, color);
            };
            for (let n = start; n <= end; n++) {
                for (let i = -1; i <= 1; i++) {
                    const [x, z] = point(n, lane + i);
                    levelTile(x, z, type);
                    put(x, 1, z, type);
                }
            }
            for (const side of [-1, 1]) {
                const railStart = start;
                const length = end - railStart + 1;
                const rail = lane + 0.5 + side * 1.33;
                const [x, z] = point(railStart, rail - .085);
                railColliders.push({
                    x, z, maxX: x + (horizontal ? length : .17), maxZ: z + (horizontal ? .17 : length)
                });
                piece(railStart + length / 2, 1.0, rail, length, 0.26, 0.20, '#665342');
                piece(railStart + length / 2, 2.78, rail, length - 0.24, 0.14, 0.16, '#9c7150');
                piece(railStart + length / 2, 2.32, rail, length - 0.24, 0.10, 0.11, '#b58c61');
                for (let n = railStart; n <= end; n++) {
                    if ((n - railStart) % 2 !== 0 && n !== end) continue;
                    piece(n + 0.5, 2.37, rail, 0.19, 0.88, 0.20, '#745442');
                    piece(n + 0.5, 2.83, rail, 0.27, 0.11, 0.28, '#cc9b6a');
                    if ((n - railStart) % 4 === 0) {
                        const [x, z] = point(n + .5, rail);
                        lights.push({ x, y: 3.04, z, width: .22, height: .31, depth: .23, color: '#f6d18e', bridgeLight: true });
                        piece(n + 0.5, 3.23, rail, .30, .09, .30, '#745442');
                        piece(n + 0.5, .57, rail, .24, 1.1, .22, '#665342');
                    }
                }
            }
            for (let n = start; n <= end; n++) {
                const grain = noise(n, start, lane);
                piece(n + .27 + grain * .12, 2.015, lane + .5, .055, .03, 2.65 - grain * .28, '#826e53');
                for (const rim of [-.8, .8]) piece(n + .78, 2.018, lane + .5 + rim, .065, .034, .065, '#65665b');
            }
        }

        island(0, 0, 15, 13, 14, 'grass');
        island(-28, 0, 12, 14, 11, 'grass');
        island(0, -25, 12, 9, 11, 'grass');
        island(28, 1, 11, 9, 11, 'moss');
        island(0, 24, 10, 9, 11, 'grass');

        road(true, -26, 8, 4);
        road(true, 13, 27, 4);
        road(false, -22, 10, 0);
        road(false, 5, 25, -1);
        road(true, -8, 10, 6);
        road(true, 4, 13, 7);
        road(false, 4, 7, 12);
        road(true, -8, 8, -18);

        // A stream crosses the home island and spills over its southern edge.
        for (let z = -10; z <= 13; z++) {
            const bend = 9 + Math.round(Math.sin(z * .27) * 1.8 - z * .14);
            for (let x = bend; x < bend + 2; x++) waterTile(x, z);
            if (Math.abs(bend - (9 + Math.round(Math.sin((z - 1) * .27) * 1.8 - (z - 1) * .14))) > 0) {
                waterTile(bend + (z % 2 ? 2 : -1), z);
            }
        }
        for (const { x, z } of water.values()) {
            if (z < 8 || surface(x, z + 1) !== undefined) continue;
            cascades.push({ x: x + .04, z: z + .98, width: .98, y: 1.52, drop: 9.5 + noise(x, 5, z) * 2 });
        }
        bridge(true, 6, 11, 7);
        bridge(true, -21, -12, 4);
        bridge(true, 14, 21, 4);
        bridge(false, -19, -10, 0);
        bridge(false, 10, 18, -1);

        const house = { x: -6, y: 2, z: -2 };
        for (let dx = -4; dx <= 3; dx++) {
            for (let dz = -3; dz <= 4; dz++) {
                if (dz >= 3 && (dx === -4 || dx === 3)) continue;
                levelTile(house.x + dx, house.z + dz, 'plank');
                for (let y = 2; y <= 5; y++) {
                    if (dz === -3 || dz <= 2 && (dx === -4 || dx === 3) ||
                        dz === 2 && (dx < -1 || dx > 0)) structure.add(keyOf(house.x + dx, y, house.z + dz));
                }
            }
        }
        for (let dx = -2; dx <= 1; dx++) levelTile(house.x + dx, house.z + 5, 'plank');

        const collision = (x, z, width, depth, height) => furniture.push({
            x: x - width / 2, maxX: x + width / 2, z: z - depth / 2, maxZ: z + depth / 2, height
        });
        // Finite slabs follow the roof pitches without closing off the space beneath them.
        const cover = (x, y, z, width, depth, thickness, slope = 0) => overhead.push({
            x: x - width / 2, maxX: x + width / 2, z: z - depth / 2, maxZ: z + depth / 2,
            bottom: y - thickness / 2, thickness, centerZ: z, slope
        });
        for (const [x, z, width, depth, height] of [
            [2.02, -2.02, 2.79, 1.17, 2.08], [1.84, -.74, .75, .68, 1.22],
            [-.81, -2.49, 1.31, .71, 2.34], [3.02, 1.24, 1.23, 2.27, 1.29],
            [-2.47, -1.53, 1.53, 2.31, 1.16], [-3.07, 1.75, .57, .55, 2.26],
            [-2.12, 4.36, .42, .42, 2.67], [2.12, 4.36, .42, .42, 2.67]
        ]) collision(house.x + x, house.z + z, width, depth, height);
        for (const side of [-1, 1]) {
            cover(house.x, house.y + 4.14, house.z + side * 1.775, 8.52, 3.55, .25, -side * 1.80 / 3.55);
            cover(house.x, house.y + 3.23, house.z + side * 2.92, 7.98, .33, .23);
            cover(house.x, house.y + 3.20, house.z + side * 3.30, 8.66, .21, .19);
            cover(house.x + side * 2.12, house.y + 2.57, house.z + 3.63, .25, 1.76, .22);
        }
        for (const dx of [-2.66, 0, 2.66]) cover(house.x + dx, house.y + 3.19, house.z, .18, 5.93, .21);
        for (const dx of [-1.95, 1.73]) cover(house.x + dx, house.y + 2.84, house.z + .28, .45, .45, .19);
        cover(house.x, house.y + 2.99, house.z + 2.91, 2.63, .21, .47);
        cover(house.x, house.y + 2.89, house.z + 3.80, 4.71, 1.87, .163, -.192);
        cover(house.x, house.y + 2.64, house.z + 4.57, 4.80, .28, .21);

        const shop = { x: 5.65, y: 2, z: -3.2, bounds: [2.6, -5.7, 8.75, .15], top: 6.8 };
        for (let x = 2; x <= 8; x++) for (let z = -6; z <= 1; z++) levelTile(x, z, z < -1 ? 'stone' : 'sand');
        collision(shop.x, shop.z + .95, 4.99, .59, 2.4);
        collision(shop.x, shop.z - 1.92, 5.55, .26, 3.05);
        for (const side of [-1, 1]) collision(shop.x + side * 2.62, shop.z - .18, .25, 3.64, 3.05);
        for (const side of [-1, 1]) cover(shop.x, shop.y + 3.58, shop.z - .22 + side * 1.19,
            6.22, 2.38, .195, -side * .423);
        cover(shop.x, shop.y + 3.03, shop.z + 1.35, 5.48, .33, .21);
        cover(shop.x, shop.y + 2.92, shop.z + 1.90, 5.42, 1.19, .066, -.161);
        cover(shop.x, shop.y + 2.75, shop.z + 2.50, 5.40, .075, .18);
        const fountain = { x: 1.05, y: 2, z: 4.68 };
        for (let x = -2; x <= 4; x++) for (let z = 2; z <= 7; z++) {
            if (Math.hypot(x + .5 - fountain.x, z + .5 - fountain.z) < 3.1) levelTile(x, z, 'stone');
        }
        collision(fountain.x, fountain.z, 3.02, 3.02, .75);

        function tree(x, z, height, kind) {
            const top = surface(Math.floor(x), Math.floor(z));
            if (top == null) return;
            trees.push({ x, y: top + 1 + moundHeight(x, z), z, height, kind, seed: noise(Math.round(x * 10), 25, Math.round(z * 10)) });
            collision(x, z, .59, .59, top + height - 1);
        }

        function bench(x, z, facing) {
            for (const slat of [-.17, 0, .17]) detail(x, 2.48, z + slat, 1.77, .093, .154, '#ae8970');
            for (const side of [-1, 1]) {
                detail(x + side * .65, 2.21, z, .14, .42, .37, '#70584a');
                detail(x + side * .68, 2.68, z - facing * .25, .09, .62, .084, '#514c47');
            }
            for (const y of [2.68, 2.82]) detail(x, y, z - facing * .255, 1.74, .105, .08, '#ae8970');
            collision(x, z, 1.78, .62, .87);
        }

        // East island: overlook overlooking a pond.
        for (let x = 24; x <= 33; x++) for (let z = -4; z <= 5; z++) {
            const distance = Math.hypot((x - 28) * .81, (z + 1) * 1.08);
            if (distance < 2.7) waterTile(x, z);
            else if (distance < 3.8 || z >= 2) levelTile(x, z, distance < 3.8 ? 'stone' : 'sand');
        }
        bridge(true, 25, 31, -1);
        bench(24.0, 1.6, -1);
        bench(31.45, 2.5, -1);
        for (const x of [32.4, 34.7]) {
            detail(x, 2.15, .55, .73, .30, .72, '#758988');
            detail(x, 3.12, .55, .36, 2.2, .37, '#756350');
            detail(x, 4.22, .55, .52, .16, .52, '#a28464');
            collision(x, .55, .46, .46, 2.25);
        }
        detail(33.55, 4.29, .55, 3.32, .31, .59, '#9f7a58');
        detail(33.55, 4.58, .55, 3.50, .16, .77, '#788e87');

        // South island: garden and picnic pavilion.
        for (let x = -5; x <= 5; x++) for (let z = 21; z <= 27; z++) {
            if (x >= 0 || z === 22) levelTile(x, z, x >= 1 && z >= 22 && z <= 26 ? 'plank' : 'sand');
        }
        for (const x of [1.25, 5.5]) for (const z of [21.8, 26.4]) {
            detail(x, 3.31, z, .23, 2.62, .23, '#765646');
            detail(x, 2.15, z, .42, .30, .42, '#849195');
            collision(x, z, .37, .37, 2.6);
        }
        for (let row = 0; row < 7; row++) {
            const rise = (3 - Math.abs(3 - row)) * .19;
            detail(3.38, 4.65 + rise, 21.25 + .91 * row, 5.2, .18, .98, row % 2 ? '#be8169' : '#b07761');
            cover(3.38, 4.65 + rise, 21.25 + .91 * row, 5.2, .98, .18);
            detail(3.38, 4.74 + rise, 21.05 + .91 * row, 5.29, .063, .09, '#a7715d');
        }
        detail(3.38, 5.30, 23.98, 5.36, .15, .24, '#a66950');
        const pavilion = { x: 3.375, z: 23.98 };
        cover(pavilion.x, 4.55, pavilion.z, .29, .29, .14);
        collision(pavilion.x, pavilion.z, 2.50, .93, .87);
        for (const side of [-1, 1]) for (const offset of [-.84, 0, .84]) {
            collision(pavilion.x + offset, pavilion.z + side * 1.05, .62, .68, .94);
        }
        for (let x = -6; x <= -3; x++) for (let z = 23; z <= 27; z++) {
            if (Math.hypot(x + 4.8, z - 25.0) < 2.25) waterTile(x, z);
        }
        for (const [x, z] of [[-6.2, 22.6], [-2.3, 26.1], [-5.2, 27.4]]) {
            detail(x, 2.16, z, .61, .35, .62, '#84917d');
            lights.push({ x, y: 2.37, z, width: .28, height: .16, depth: .28, color: '#f4d08b' });
        }

        const ranch = {
            x: -28, z: 3.9, bounds: [-36.8, -10.8, -19.2, 9.9], top: 5.6,
            feeder: { x: -23.55, y: 2, z: 6.25 },
            pens: [
                { kind: 'horse', outline: [[-33,-10.5],[-23,-10.5],[-23,-4.3],[-33,-4.3]],
                    animals: [[-31.5,-6],[-28.1,-6],[-24.6,-6],[-29.6,-8.5],[-26.6,-8.5]] },
                { kind: 'sheep', outline: [[-35.8, -.3], [-34.4, -2.55], [-29.4, -2.35], [-27.2, -.35], [-28.2, 2.1], [-34.7, 2.65]],
                    animals: [[-32.9, -.8], [-30.7, -.6], [-29.3, .22], [-34.1, .77], [-31.1, 1.12]] },
                { kind: 'pig', outline: [[-34.6, 4.5], [-28.25, 3.7], [-26.8, 5.62], [-26.85, 8.5], [-30, 9.7], [-34.45, 8.88], [-35.05, 6.68]],
                    animals: [[-30.8, 5.49], [-28.5, 6.1], [-32.72, 6.2], [-33, 7.7], [-29.2, 8.06]] },
                { kind: 'chicken', outline: [[-26.2, -2.4], [-22.7, -3.35], [-20.1, -1.75], [-19.5, 1.04], [-21.8, 2.57], [-25.4, 2.05]],
                    animals: [[-23.9, -.21], [-21.7, -.82], [-24.98, -.56], [-23.6, 1.1], [-22.05, 1.29]] }
            ]
        };
        for (let x = -36; x <= -20; x++) for (let z = -4; z <= 10; z++) levelTile(x, z, z === 3 ? 'sand' : 'grass');
        road(true, -35, -22, 3);
        road(false, 2, 8, -24);
        collision(ranch.feeder.x, ranch.feeder.z, 1.95, 1.52, 2.5);

        function fence(x, z, ex, ez) {
            const dx = ex - x, dz = ez - z;
            const length = Math.hypot(dx, dz);
            const angle = -Math.atan2(dz, dx);
            for (const y of [2.36, 2.76]) detail((x + ex) / 2, y, (z + ez) / 2, length + .15, .105, .138, '#ac815c', angle);
            const steps = Math.ceil(length / 1.65);
            for (let i = 0; i < steps; i++) {
                const t = i / steps;
                const px = x + dx * t, pz = z + dz * t;
                detail(px, 2.48, pz, .20, .96, .21, '#7f6049', angle);
                detail(px, 2.98, pz, .275, .12, .26, '#cba176', angle);
                if (i === 0) detail(px, 2.08, pz, .30, .16, .29, '#87887b');
            }
            fenceSegments.push({ x, z, dx, dz, lengthSquared: length * length });
        }
        for (const { outline } of ranch.pens) outline.forEach(([x, z], i) => {
            fence(x, z, ...outline[(i + 1) % outline.length]);
        });

        for (const [x, z, color] of [[-32.8, .6, '#ae9066'], [-28.81, 8.25, '#9d7b55'], [-21.65, .72, '#b79665']]) {
            detail(x, 2.18, z, 1.18, .34, .6, color);
            detail(x, 2.37, z, 1.09, .045, .51, '#d6bc7b');
            for (const side of [-1, 1]) detail(x + side * .60, 2.31, z, .096, .23, .69, '#806b53');
        }
        for (const [x, z, w, d] of [[-30.9, 7.15, 2.14, 1.38], [-31.6, 7.38, 1.05, 1.08], [-30.1, 7.31, .82, .78]]) {
            detail(x, 2.012, z, w, .038, d, '#887763');
        }
        detail(-23.45, 2.55, -2.47, 1.52, .98, 1.0, '#af8a65');
        detail(-23.45, 3.06, -2.45, 1.76, .16, 1.26, '#806f5e');
        detail(-23.45, 3.18, -2.63, 1.77, .15, .84, '#92745b');
        detail(-23.45, 2.42, -1.946, .52, .61, .04, '#5f5445');
        detail(-23.45, 2.17, -1.66, .58, .068, .61, '#a48260');
        for (const [x, y, z] of [[-32.7, 2.22, -1.8], [-33.29, 2.22, -1.74], [-33.03, 2.66, -1.77], [-25.5, 2.22, 6.9]]) {
            detail(x, y, z, .57, .43, .60, '#c6a56c');
            for (const strap of [-.16, .16]) detail(x + strap, y, z + .303, .035, .42, .028, '#9d835b');
        }

        collision(-28,-10.35,10,.3,2.5);
        collision(-32,-9,1.5,1.6,1.35);
        collision(-24,-9,1.6,1,1);
        collision(0,-29.7,2.2,1.4,2);
        // A path connects the northern island's grassy clearing to the bridge.
        road(false, -24, -20, 0);

        for (const [x, z, height, kind] of [
            [-11.1, -4.4, 4.65, 'oak'], [-6.55, -8.55, 5.05, 'birch'], [6.6, -8.55, 5.20, 'pine'], [11.75, -6.0, 4.40, 'maple'],
            [-36.0, 1.15, 3.2, 'oak'], [-36.5, -4.9, 4.8, 'birch'], [-36, 5.5, 3.4, 'maple'],
            [-8.7, -29.3, 4.3, 'maple'], [-4.4, -32.3, 4.4, 'pine'], [3.5, -31.9, 3.7, 'birch'], [8.35, -26.95, 3.8, 'oak'],
            [23.1, -2.8, 4.3, 'oak'], [29.5, -5.4, 5.0, 'pine'], [35.1, -1.75, 4.5, 'maple'], [35.4, 4.05, 3.45, 'birch'],
            [-6.7, 23.2, 3.5, 'maple'], [-4, 29.4, 3.95, 'birch'], [1, 30.25, 5.13, 'pine'], [6.65, 25.8, 4.2, 'oak']
        ]) tree(x, z, height, kind);

        for (const { x, z, side, shape, horizontal } of roadEdges) {
            if (!['grass', 'moss', 'sand'].includes(blocks.get(keyOf(x, 1, z)))) continue;
            const center = .5 - side * (.15 + shape * .15);
            detail(x + (horizontal ? .5 : center), 2.018, z + (horizontal ? center : .5),
                horizontal ? .20 + shape * .5 : .25, .05, horizontal ? .25 : .20 + shape * .5, '#b2a68b');
        }

        function outcrop(x, z, scale) {
            const y = surface(Math.floor(x), Math.floor(z)) + 1;
            if (!Number.isFinite(y)) return;
            const pieces = [
                [0, .22, 0, 1.38, .48, .94, '#7b8980'], [-.35, .47, -.17, .61, .31, .64, '#8f9b87'],
                [.12, .52, -.17, .56, .43, .72, '#859485'], [.32, .29, .46, .71, .28, .38, '#6d827a'],
                [-.02, .75, -.22, .37, .095, .47, '#879367'], [.66, .13, -.38, .37, .23, .42, '#859384']
            ];
            for (const [dx, dy, dz, w, h, depth, color] of pieces) {
                detail(x + dx * scale, y + dy * scale, z + dz * scale, w * scale, h * scale, depth * scale, color);
            }
            if (y === 2) furniture.push({ x: x - .48 * scale, maxX: x + .57 * scale,
                z: z - .51 * scale, maxZ: z + .52 * scale, height: .64 * scale });
        }
        for (const [x, z, scale] of [
            [-36.4, 3.3, .85], [-33.9, 11.1, 1.37], [-8.6, 8.4, 1.11], [-9.95, 8.8, .57],
            [1.4, 9.9, .91], [5.9, 9.3, .69], [12.8, .6, .93], [7.7, -10.2, 1.26],
            [35.8, 2.7, 1.15], [24.1, -3.8, .9], [-5.2, 29.2, .8], [7.0, 21.6, 1.2],
            [-9.2, -24.7, .81], [8.75, -23.6, 1.16]
        ]) outcrop(x, z, scale);

        function streetLamp(x, z) {
            const y = surface(Math.floor(x), Math.floor(z)) + 1;
            if (!Number.isFinite(y)) return;
            detail(x, y + .12, z, .61, .24, .61, '#777e79');
            detail(x, y + .31, z, .38, .25, .38, '#656f69');
            detail(x, y + 1.44, z, .125, 2.06, .125, '#3f4e4d');
            for (const height of [.47, .62, 2.36]) detail(x, y + height, z, .20, .075, .20, '#6b6456');
            detail(x, y + 2.54, z, .32, .08, .32, '#746c58');
            detail(x, y + 2.49, z, .42, .12, .42, '#58635a');
            lights.push({ x, y: y + 2.70, z, width: .31, height: .34, depth: .31, color: '#cbb798', street: true });
            for (const dx of [-.16, .16]) for (const dz of [-.16, .16]) {
                detail(x + dx, y + 2.70, z + dz, .052, .38, .052, '#515952');
            }
            detail(x, y + 2.93, z, .46, .12, .46, '#4e5b54');
            detail(x, y + 3.026, z, .34, .09, .34, '#656459');
            detail(x, y + 3.095, z, .19, .06, .19, '#80715b');
            detail(x, y + 3.151, z, .07, .053, .07, '#58554e');
            furniture.push({ x: x - .27, maxX: x + .27, z: z - .27, maxZ: z + .27, height: y + 3 - 2 });
        }

        for (const [x, z] of [
            [-8.6, 3.6], [-3.45, 3.6], [3.8, 7.65], [12.55, 8.56], [-12.3, 6.51], [-22.9, 4.92],
            [-35.9, 4.2], [-2.1, -10.7], [2.7, -18.5], [-7.3, -18.5],
            [22.65, 5.75], [34.3, 2.25], [-3.3, 19.05], [.31, 21.29], [-.65, 27.9]
        ]) streetLamp(x, z);

        // Low plants and loose stone around the stream leave the sightlines open.
        for (const { x, z } of water.values()) {
            if (z < -10 || Math.abs(z - 4) < 2) continue;
            for (const dx of [-1, 1]) {
                const bank = x + dx;
                const y = surface(bank, z);
                const seed = noise(bank, 71, z);
                if (y !== 1 || seed < .43) continue;
                const cx = bank + .5 + (noise(x, 17, z) - .5) * .45;
                if (seed > .72) {
                    detail(cx, 2.13, z + .4, .55, .25, .52, '#788881');
                    detail(cx + .19, 2.15, z + .63, .25, .20, .25, '#899485');
                    continue;
                }
                for (let i = 0; i < 4; i++) detail(cx + i * .12, 2.20 + seed * i * .055, z + .32 + i % 2 * .23,
                    .07 + i * .017, .39 + seed * i * .14, .086, i % 2 ? '#889966' : '#607c5d');
            }
        }

        // Irregular protruding layers break up the cliff's cubic outline.
        for (const [key, top] of heights) {
            const [x, z] = key.split(',').map(Number);
            for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
                if (surface(x + dx, z + dz) !== undefined) continue;
                for (let y = top - 1; blocks.has(keyOf(x, y, z)); y--) {
                    const grain = noise(x + dz, y, z + dx);
                    if (grain < .59) continue;
                    const thickness = .22 + grain * .40;
                    const offset = grain - .5;
                    const px = x + .5 + dx * (.42 + thickness * .28) + dz * offset;
                    const pz = z + .5 + dz * (.42 + thickness * .28) + dx * offset;
                    detail(px, y + .35 + offset * .36, pz, dx ? thickness : .63 + grain * .27,
                        .29 + grain * .49, dz ? thickness : .63 + grain * .27, y === top - 1 ? '#7c785f' :
                            y > top - 5 ? '#657b80' : '#4b6370', (noise(x, y + 71, z) - .5) * .24);
                }
            }
        }

        const spawn = { x: house.x + .02, y: 2.01, z: house.z + 7.2, yaw: 0, pitch: 0, vy: 0, grounded: false };
        return {
            blocks, structure, details, railColliders, fenceSegments, furniture, overhead, lights, water: [...water.values()],
            cascades, house, spawn, ranch, shop, fountain, trees, pavilion, mounds, moundHeight
        };
    };
})();
