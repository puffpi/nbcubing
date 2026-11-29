(() => {
    'use strict';

    window.createMyHomeRanch = (THREE, scene, site) => {
        const geometry = new THREE.BoxGeometry();
        const woolGeometry = new THREE.BoxGeometry(1, 1, 1, 20, 20, 20);
        const woolColor = woolGeometry.attributes.position;
        const woolNormals = woolGeometry.attributes.normal;
        const woolTint = [];
        const core = new THREE.Vector3(), corner = new THREE.Vector3();
        for (let i = 0; i < woolColor.count; i++) {
            corner.fromBufferAttribute(woolColor, i);
            core.copy(corner).clampScalar(-.37, .37);
            corner.sub(core).normalize();
            const fold = Math.cos(core.x * 27 + Math.sin(core.z * 17) * 2.8) *
                Math.sin(core.y * 29 + core.z * 22 + Math.cos(core.x * 12) * 2.0);
            const ripple = Math.sin(core.z * 76 - core.x * 43 + core.y * 18);
            const tone = .96 + fold * .04 + ripple * .018;
            woolTint.push(tone, tone, tone);
            woolNormals.setXYZ(i, corner.x * (1 + fold * .16), corner.y * (1 + ripple * .08), corner.z * (1 - fold * .12));
            core.addScaledVector(corner, .13 + fold * .021 + ripple * .005);
            woolColor.setXYZ(i, core.x, core.y, core.z);
        }
        woolGeometry.setAttribute('color', new THREE.Float32BufferAttribute(woolTint, 3));
        woolGeometry.computeBoundingSphere();
        const colors = new Map();
        const packed = new Map();
        const jointMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .83 });
        const material = color => {
            if (!colors.has(color)) colors.set(color, new THREE.MeshStandardMaterial({
                color: new THREE.Color(color).convertSRGBToLinear(), roughness: .83
            }));
            return colors.get(color);
        };
        const box = (parent, color, x, y, z, w, h, d) => {
            const mesh = new THREE.Mesh(geometry, material(color));
            mesh.position.set(x, y, z);
            mesh.scale.set(w, h, d);
            mesh.receiveShadow = true;
            parent.add(mesh);
            return mesh;
        };
        const woolMaterial = material('#f4e8d6').clone();
        woolMaterial.vertexColors = true;
        function shapeFleece(parent, x, y, z, width, height, depth) {
            const fleece = new THREE.Mesh(woolGeometry, woolMaterial);
            fleece.position.set(x, y, z);
            fleece.scale.set(width, height, depth);
            fleece.receiveShadow = true;
            parent.add(fleece);
        }
        const group = (parent, x = 0, y = 0, z = 0) => {
            const item = new THREE.Group();
            item.position.set(x, y, z);
            parent.add(item);
            return item;
        };
        const root = group(scene);
        const point = new THREE.Vector3(), direction = new THREE.Vector3(), normalMatrix = new THREE.Matrix3();
        function mergeJoint(parent, id) {
            const boxes = parent.children.filter(child => child.geometry === geometry);
            if (!boxes.length) return;
            if (!packed.has(id)) {
                const positions = [], normals = [], tints = [], indices = [];
                const { position, normal } = geometry.attributes;
                for (const part of boxes) {
                    part.updateMatrix();
                    normalMatrix.getNormalMatrix(part.matrix);
                    const offset = positions.length / 3;
                    const { r, g, b } = part.material.color;
                    for (let i = 0; i < position.count; i++) {
                        point.fromBufferAttribute(position, i).applyMatrix4(part.matrix);
                        direction.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize();
                        positions.push(point.x, point.y, point.z);
                        normals.push(direction.x, direction.y, direction.z);
                        tints.push(r, g, b);
                    }
                    for (const index of geometry.index.array) indices.push(index + offset);
                }
                const joint = new THREE.BufferGeometry();
                joint.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
                joint.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
                joint.setAttribute('color', new THREE.Float32BufferAttribute(tints, 3));
                joint.setIndex(indices);
                packed.set(id, joint);
            }
            parent.remove(...boxes);
            const mesh = new THREE.Mesh(packed.get(id), jointMaterial);
            mesh.receiveShadow = true;
            parent.add(mesh);
        }
        const animalTypes = {
            sheep: { wool: '#f4e8d6', flank: '#e7d4b8', skin: '#8b776a', hoof: '#63544a' },
            pig: { wool: '#e9a99e', flank: '#e29b92', skin: '#f0b4ad', hoof: '#ae726d' }
        };

        function quadruped(kind) {
            const type = animalTypes[kind];
            const sheep = kind === 'sheep';
            const body = group(root);
            if (sheep) {
                shapeFleece(body, 0, .744, -.054, .78, .60, 1.03);
            } else {
                box(body, type.flank, 0, .66, -.06, .68, .52, .94);
                box(body, type.wool, 0, .84, -.08, .72, .31, .86);
                box(body, type.skin, 0, .67, -.57, .115, .13, .16);
                box(body, type.flank, .085, .78, -.64, .16, .12, .10);
                box(body, type.skin, .16, .83, -.637, .08, .14, .10);
                box(body, type.flank, .095, .91, -.636, .14, .075, .087);
            }
            const head = group(body, 0, .78, .38);
            box(head, type.skin, 0, .04, .11, .43, .36, .43);
            if (sheep) shapeFleece(head, 0, .23, .16, .44, .17, .42);
            else box(head, '#ce8986', 0, -.06, .29, .37, .19, .19);
            for (const side of [-1, 1]) {
                const ear = box(head, type.skin, side * .25, .14, .058, .21, .12, .19);
                ear.rotation.z = side * (sheep ? -.25 : .97);
                box(head, '#3e3432', side * .123, .094, .331, .051, .065, .029);
                box(head, '#f9eddb', side * .123 - .008, .11, .347, .016, .019, .009);
                if (!sheep) box(head, '#a76965', side * .068, -.065, .395, .044, .05, .021);
            }
            const legs = [];
            for (const x of [-.218, .218]) {
                for (const z of [-.36, .25]) {
                    const leg = group(body, x, .52, z);
                    box(leg, type.skin, 0, -.22, 0, .145, .44, .15);
                    box(leg, type.hoof, 0, -.46, .015, .16, .14, .19);
                    legs.push(leg);
                }
            }
            return { body, head, legs };
        }

        function chicken() {
            const body = group(root);
            box(body, '#e5ded0', 0, .42, -.025, .41, .37, .51);
            for (let i = 0; i < 3; i++) {
                box(body, i % 2 ? '#eee4d2' : '#f4e9d8', (i - 1) * .076, .51 + i * .048, -.30 - i * .05,
                    .105, .15, .22).rotation.x = .37 + i * .1;
            }
            for (const x of [-.17, .17]) {
                box(body, '#faf0dc', x, .42, -.07, .16, .22, .33);
                box(body, '#e9d7bd', x * 1.27, .385, -.139, .078, .11, .246);
            }
            const head = group(body, 0, .58, .17);
            box(head, '#fff2db', 0, .10, .03, .26, .30, .25);
            for (let i = 0; i < 3; i++) box(head, '#d66c51', 0, .267 + (2 - i) * .022, .081 - i * .058,
                .068, .10, .061);
            box(head, '#de7561', 0, -.064, .16, .078, .15, .08);
            box(head, '#e7a84e', 0, .078, .185, .15, .082, .12);
            for (const x of [-.098, .098]) box(head, '#3e3432', x, .148, .158, .042, .045, .025);
            const legs = [-.106, .106].map(x => {
                const leg = group(body, x, .29, .025);
                box(leg, '#dba55e', 0, -.13, 0, .056, .26, .068);
                box(leg, '#e8b671', 0, -.249, .058, .095, .055, .19);
                return leg;
            });
            body.scale.setScalar(1.16);
            return { body, head, legs };
        }

        const flock = site.pens.flatMap(({ kind, animals }, speciesIndex) =>
            animals.map(([x, z], index) => ({
                kind, index, x, z, phase: speciesIndex * .26 + index * .37,
                ...(kind === 'chicken' ? chicken() : quadruped(kind))
            })));
        for (const { body, head, legs, kind } of flock) {
            body.visible = false;
            mergeJoint(body, kind + '-body');
            mergeJoint(head, kind + '-head');
            for (const leg of legs) mergeJoint(leg, kind + '-leg');
        }

        const { x, y, z } = site.feeder;
        const feeder = group(root, x, y, z);
        box(feeder, '#516e70', 0, .27, 0, 2.09, .54, 1.61);
        box(feeder, '#b88453', 0, 1.02, 0, 1.74, 1.17, 1.29);
        box(feeder, '#e0b278', 0, 1.71, 0, 1.93, .25, 1.48);
        box(feeder, '#7c9488', 0, 2.04, 0, 1.52, .44, 1.19);
        box(feeder, '#516e70', 0, 2.31, 0, 1.72, .12, 1.36);
        box(feeder, '#d2ae74', 0, 2.42, 0, 1.3, .11, 1.02);
        for (const side of [-1, 1]) {
            box(feeder, '#6f5746', side * .77, 1.06, .61, .17, 1.33, .15);
            box(feeder, '#eac183', side * .53, 1.60, .70, .13, .13, .095);
        }
        box(feeder, '#615747', 0, .54, .74, .64, .34, .34);
        box(feeder, '#af845b', 0, .16, .96, 1.18, .29, .61);
        box(feeder, '#cdb17b', 0, .32, .96, 1.04, .036, .44);
        for (const side of [-1, 1]) {
            box(feeder, '#6b7773', .58 * side, .326, .97, .072, .12, .64);
            box(feeder, '#92ada3', .71 * side, 1.875, .55, .081, .31, .074);
            for (let i = 0; i < 4; i++) box(feeder, '#86684e', .55 * side, .63 + .077 * i, .654, .22, .021, .051);
        }
        mergeJoint(feeder, 'feeder');

        const panel = document.createElement('canvas');
        panel.width = 384;
        panel.height = 192;
        const paint = panel.getContext('2d');
        const texture = new THREE.CanvasTexture(panel);
        texture.encoding = THREE.sRGBEncoding;
        texture.generateMipmaps = false;
        texture.minFilter = THREE.LinearFilter;
        const screenMaterial = new THREE.MeshBasicMaterial({ map: texture, side: THREE.FrontSide });
        const screenGeometry = new THREE.PlaneGeometry(1.46, .73);
        for (const side of [-1, 1]) {
            const screen = new THREE.Mesh(screenGeometry, screenMaterial);
            screen.position.set(0, 1.18, side * .658);
            screen.rotation.y = side === 1 ? 0 : Math.PI;
            feeder.add(screen);
        }

        function refresh(state) {
            if (!state) return;
            paint.fillStyle = '#244148';
            paint.fillRect(0, 0, 384, 192);
            paint.strokeStyle = '#bbad7a';
            paint.lineWidth = 4;
            paint.strokeRect(8, 8, 368, 176);
            paint.textAlign = 'center';
            paint.fillStyle = '#d5eadc';
            paint.font = '500 29px sans-serif';
            paint.fillText('饲料余量', 192, 58);
            const ledger = window.MyHomeFeed;
            const number = ledger.formatFeed(state.feed);
            paint.fillStyle = '#c7f2b4';
            paint.font = `700 ${Math.min(76, Math.floor(330 / (number.length * .62)))}px sans-serif`;
            paint.fillText(number, 192, 144);
            texture.needsUpdate = true;
            for (const animal of flock) {
                const alive = ledger.living(state, animal.kind);
                animal.body.visible = animal.index < alive + state.dead[animal.kind];
                animal.dead = animal.index >= alive;
            }
        }

        function animate(time) {
            if (!root.visible) return;
            for (const { body, head, legs, kind, x, z, phase, dead } of flock) {
                if (!body.visible) continue;
                if (dead) {
                    body.position.set(x, kind === 'chicken' ? 2.27 : 2.36, z);
                    body.rotation.set(0, phase * 5, Math.PI / 2);
                    head.rotation.x = .42;
                    legs.forEach((leg, index) => { leg.rotation.x = index % 2 ? .26 : -.43; });
                    continue;
                }
                const period = kind === 'sheep' ? 17 : kind === 'pig' ? 15 : 12;
                const cycle = (time / period + phase) % 1;
                const path = Math.min(cycle / .65, 1) * Math.PI * 2 + phase * 5.6;
                const walking = cycle < .65;
                body.position.set(x + Math.cos(path) * .28, 2, z + Math.sin(path) * .35);
                body.rotation.set(0, Math.atan2(-Math.sin(path) * .82, Math.cos(path) * 1.1), 0);
                const feeding = Math.sin(Math.PI * Math.max(0, (cycle - .65) / .35));
                head.rotation.x = feeding * (kind === 'chicken' ? .72 + Math.sin(time * 16) * .25 : 1.28);
                legs.forEach((leg, index) => {
                    leg.rotation.x = walking ? Math.sin(time * 8.1 + (index === 1 || index === 2 ? Math.PI : 0)) * .32 : 0;
                });
            }
        }

        return { root, refresh, animate, feeder, flock };
    };
})();
