(() => {
    'use strict';

    window.createMyHomeLandmarks = (THREE, scene, terrain, noise) => {
        const cursor = new THREE.Object3D();
        const color = new THREE.Color();
        const geometry = {
            box: new THREE.BoxGeometry(),
            stem: new THREE.CylinderGeometry(.32, .5, 1, 10),
            ring: new THREE.CylinderGeometry(.5, .5, 1, 12),
            taper: new THREE.CylinderGeometry(.43, .5, 1, 12)
        };
        const outline = new THREE.Shape();
        outline.moveTo(-.46, -.46);
        outline.lineTo(.46, -.46);
        outline.lineTo(.46, .46);
        outline.lineTo(-.46, .46);
        outline.closePath();
        geometry.trim = new THREE.ExtrudeGeometry(outline, { depth: .92, bevelThickness: .04, bevelSize: .04, bevelSegments: 2, steps: 1 });
        geometry.trim.translate(0, 0, -.46);
        function makeSprig(needle) {
            const positions = [], shades = [];
            const triangle = (a, b, c, tone = 1) => {
                positions.push(...a, ...b, ...c);
                for (let i = 0; i < 9; i++) shades.push(tone);
            };
            const count = 6;
            // Each shape starts at the twig attachment point and includes the central rib.
            triangle([-.026, 0, 0], [.026, 0, 0], [0, .10, 1], .53);
            triangle([0, -.025, 0], [0, .025, 0], [0, .10, 1], .58);
            for (let i = 0; i < count; i++) {
                const z = .14 + i * (.58 / (count - 1));
                const span = (1 - i * (.43 / count)) * (needle ? .29 : .40);
                for (const side of [-1, 1]) {
                    const base = [0, z * .10, z];
                    const rise = (i % 2 ? side : -side) * (needle ? .095 : .15);
                    const tip = [side * span, .050 + z * .12 + rise, z + .22];
                    const edge = [side * span * .44, .118 + rise * .35, z + (needle ? .137 : .075)];
                    triangle(base, edge, tip, .90 + i * .012);
                    triangle(base, tip, [side * span * .46, .019, z + .248], .82);
                }
            }
            const sprig = new THREE.BufferGeometry();
            sprig.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
            sprig.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
            sprig.computeVertexNormals();
            return sprig;
        }
        geometry.leaf = makeSprig(false);
        geometry.needles = makeSprig(true);
        const solid = new THREE.MeshLambertMaterial();
        const leafMaterial = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, vertexColors: true });
        const glow = new THREE.MeshBasicMaterial();
        const tint = (value) => color.set(value).convertSRGBToLinear();
        const piece = (x, y, z, w, h, d, shade, yaw = 0, pitch = 0, roll = 0) =>
            ({ x, y, z, w, h, d, shade, yaw, pitch, roll });

        function assemble(parent, shape, pieces, material, shadow = true) {
            if (!pieces.length) return null;
            const mesh = new THREE.InstancedMesh(geometry[shape], material, pieces.length);
            pieces.forEach(({ x, y, z, w, h, d, shade, yaw, pitch, roll }, index) => {
                cursor.position.set(x, y, z);
                cursor.rotation.set(pitch, yaw, roll);
                cursor.scale.set(w, h, d);
                cursor.updateMatrix();
                mesh.setMatrixAt(index, cursor.matrix);
                mesh.setColorAt(index, tint(shade));
            });
            mesh.frustumCulled = false;
            mesh.castShadow = shadow;
            mesh.receiveShadow = shadow;
            parent.add(mesh);
            return mesh;
        }

        const species = {
            oak: { bark: '#70604a', leaves: ['#54654b', '#647957', '#819064', '#a4a879'], width: 3.45, crownHeight: 2.65 },
            birch: { bark: '#c3bdab', leaves: ['#79764d', '#94885d', '#a5a069', '#c3b785'], width: 2.39, crownHeight: 2.95 },
            maple: { bark: '#775c48', leaves: ['#87564e', '#a87559', '#bd8f6e', '#cbac7e'], width: 3.13, crownHeight: 2.55 },
            pine: { bark: '#76634d', leaves: ['#3c5a54', '#4e6a62', '#698375', '#83917d'], width: 3.0, crownHeight: 3.8 }
        };
        const regions = new Map();
        for (const tree of terrain.trees) {
            const id = `${Math.floor((tree.x + 9) / 18)},${Math.floor((tree.z + 9) / 18)}`;
            if (!regions.has(id)) regions.set(id, []);
            regions.get(id).push(tree);
        }

        function vegetation(trees) {
            const root = new THREE.Group(), near = new THREE.Group();
            scene.add(root);
            root.add(near);
            const stems = [], foliage = [], needles = [], marks = [];
            const bounds = new THREE.Box3(), point = new THREE.Vector3();
            const branchAxis = new THREE.Vector3(0, 1, 0), branchVector = new THREE.Vector3();
            const branchRotation = new THREE.Quaternion(), branchEuler = new THREE.Euler();
            const branch = (x, y, z, endX, endY, endZ, girth, bark) => {
                branchVector.set(endX - x, endY - y, endZ - z);
                const length = branchVector.length();
                branchRotation.setFromUnitVectors(branchAxis, branchVector.normalize());
                branchEuler.setFromQuaternion(branchRotation);
                stems.push(piece((x + endX) / 2, (y + endY) / 2, (z + endZ) / 2, girth, length, girth, bark,
                    branchEuler.y, branchEuler.x, branchEuler.z));
            };
            const leavesAt = (x, y, z, angle, width, colors, seed, pine) => {
                const leaves = pine ? needles : foliage;
                const count = pine ? 3 : 5;
                for (let i = 0; i < count; i++) {
                    const a = angle + (i - (count - 1) * .5) * (pine ? .69 : .56);
                    const jitter = noise(i, seed, 21);
                    const scale = width * (.54 + jitter * .31);
                    leaves.push(piece(x, y, z, scale, scale, scale * 1.68, colors[(i + seed) % colors.length],
                        Math.PI / 2 - a, (jitter - .43) * .76, (noise(i, seed, 4) - .5) * 1.12));
                }
            };
            for (const { x, y, z, height, kind, seed } of trees) {
                const { bark, leaves, width, crownHeight } = species[kind];
                const pine = kind === 'pine', angle = seed * Math.PI * 2;
                bounds.expandByPoint(point.set(x - 3, y, z - 3));
                bounds.expandByPoint(point.set(x + 3, y + height + crownHeight + 1, z + 3));
                stems.push(piece(x, y + height * .34, z, .58, height * .70, .56, bark, angle));
                const crownTop = pine ? height * .51 + crownHeight * .86 + .25 :
                    height * .866 + crownHeight * .43 + .26;
                branch(x, y + height * .59, z, x, y + crownTop, z, .36, bark);
                for (let i = 0; i < 4; i++) {
                    const a = angle + i * Math.PI / 2;
                    stems.push(piece(x + Math.cos(a) * .25, y + .24, z + Math.sin(a) * .25,
                        .3, .65, .3, bark, -a, 0, 1.02));
                }
                if (kind === 'birch') {
                    for (let i = 0; i < 8; i++) {
                        const a = i * 2.24 + angle;
                        marks.push(piece(x + Math.cos(a) * (.25 - i * .008), y + .42 + i * .37, z + Math.sin(a) * (.25 - i * .008),
                            .043, .057 + i % 3 * .018, .14, '#77726a', -a));
                    }
                }

                if (pine) {
                    for (let tier = 0; tier < 7; tier++) {
                        const step = tier / 6, spread = width * (1 - step * .82);
                        const cy = y + height * .51 + step * crownHeight * .86;
                        for (let limb = 0; limb < 5; limb++) {
                            const a = angle + limb * 1.257 + tier * .58;
                            const dx = Math.cos(a), dz = Math.sin(a);
                            const tipX = x + dx * spread * .57, tipZ = z + dz * spread * .57;
                            branch(x, cy + .14, z, tipX, cy - .16, tipZ, .095 - step * .039, bark);
                            for (let fan = 0; fan < 3; fan++) {
                                const fraction = .44 + fan * .23;
                                const px = x + (tipX - x) * fraction, pz = z + (tipZ - z) * fraction;
                                leavesAt(px, cy + .14 - .30 * fraction, pz, a, spread * .46, leaves, tier * 7 + limb + fan, true);
                            }
                        }
                    }
                } else {
                    for (let limb = 0; limb < 8; limb++) {
                        const a = angle + limb * 2.399, n = noise(Math.round(x * 13), limb * 3, Math.round(z * 13));
                        const spread = width * (.40 + n * .18) * (limb < 5 ? 1 : .66);
                        const cy = y + height * (.71 + (limb % 4) * .052) + crownHeight * (limb < 5 ? .12 : .43);
                        const px = x + Math.cos(a) * spread * .63, pz = z + Math.sin(a) * spread * .63;
                        branch(x, cy - .96, z, px, cy, pz, .18, bark);
                        for (let twig = 0; twig < 3; twig++) {
                            const sway = a + (twig - 1) * .67;
                            const tx = px + Math.cos(sway) * spread * .47, tz = pz + Math.sin(sway) * spread * .47;
                            const ty = cy + .22 + twig * .13;
                            branch(px, cy, pz, tx, ty, tz, .073, bark);
                            leavesAt(tx, ty, tz, sway, width * (.29 + n * .13), leaves, limb * 3 + twig, false);
                        }
                    }
                }
            }
            assemble(root, 'stem', stems, solid);
            assemble(root, 'leaf', foliage, leafMaterial);
            assemble(root, 'needles', needles, leafMaterial);
            assemble(near, 'box', marks, solid, false);
            return { root, near, bounds, center: bounds.getCenter(new THREE.Vector3()) };
        }
        const groves = [...regions.values()].map(vegetation);

        function createFountain({ x, y, z }) {
            const root = new THREE.Group();
            root.position.set(x, y, z);
            scene.add(root);
            assemble(root, 'taper', [
                piece(0, .115, 0, 3.67, .23, 3.67, '#7a8989'),
                piece(0, .33, 0, 3.32, .36, 3.32, '#9eaaa3'),
                piece(0, .61, 0, .69, .82, .69, '#879a95'),
                piece(0, .98, 0, .76, .10, .76, '#adb7a8'),
                piece(0, 1.08, 0, .35, .14, .35, '#8a7755')
            ], solid);
            const rim = [], lenses = [], sconces = [];
            for (let i = 0; i < 12; i++) {
                const a = Math.PI * (i + .5) / 6;
                rim.push(piece(Math.sin(a) * 1.57, .59, Math.cos(a) * 1.57, .85, .23, .30,
                    i % 3 === 0 ? '#b3b9aa' : '#a6b1a7', a));
                rim.push(piece(Math.sin(a) * 1.61, .725, Math.cos(a) * 1.61, .88, .058, .33, '#d1cdb7', a));
            }
            for (let i = 0; i < 4; i++) {
                const a = Math.PI / 4 + i * Math.PI / 2;
                const px = Math.sin(a) * 2.11, pz = Math.cos(a) * 2.11;
                sconces.push(piece(px, .093, pz, .42, .19, .42, '#667b78', a));
                sconces.push(piece(px, .248, pz, .29, .085, .29, '#90876a', a));
                lenses.push(piece(px, .191, pz, .29, .11, .29, '#ffdc94', a));
            }
            assemble(root, 'box', [...rim, ...sconces], solid);
            assemble(root, 'box', lenses, glow, false);
            const warm = new THREE.PointLight('#ffdf9e', .29, 5.2);
            warm.position.set(x, y + .78, z);
            scene.add(warm);
            assemble(root, 'ring', [piece(0, .519, 0, 3.04, .018, 3.04, '#82cbd0')],
                new THREE.MeshLambertMaterial({ transparent: true, opacity: .87, depthWrite: false }), false).renderOrder = 1;
            const jetMaterial = new THREE.MeshBasicMaterial({ color: '#c6f5f2', transparent: true, opacity: .62, depthWrite: false });
            for (let i = 0; i < 4; i++) {
                const a = Math.PI * (i + .23) / 2;
                const point = (r, height) => new THREE.Vector3(Math.sin(a) * r, height, Math.cos(a) * r);
                const arc = new THREE.QuadraticBezierCurve3(point(.10, 1.14), point(.55, 2.60), point(1.24, .54));
                const stream = new THREE.Mesh(new THREE.TubeGeometry(arc, 20, .013, 5, false), jetMaterial);
                stream.renderOrder = 3;
                root.add(stream);
            }
            const sprayGeometry = new THREE.BufferGeometry();
            const seeds = [];
            for (let i = 0; i < 48; i++) {
                const jet = (i % 4) * Math.PI / 2 + .36 + (noise(i, 7, 40) - .5) * .30;
                seeds.push(jet, noise(i, 8, 21), .97 + noise(i, 24, 7) * .38);
            }
            sprayGeometry.setAttribute('position', new THREE.Float32BufferAttribute(seeds, 3));
            const sprayTime = { value: 0 }, pixelHeight = { value: 1 };
            const size = new THREE.Vector2();
            const droplets = new THREE.Points(sprayGeometry, new THREE.ShaderMaterial({
                uniforms: { sprayTime, pixelHeight }, transparent: true, depthWrite: false,
                vertexShader: `
                    uniform float sprayTime, pixelHeight;
                    varying float fade;
                    void main() {
                        float t = fract(sprayTime * position.z + position.y);
                        float r = .095 + t * (1.23 + position.y * .12);
                        vec3 p = vec3(sin(position.x) * r, 1.15 + 3.58 * t - 4.20 * t * t, cos(position.x) * r);
                        vec4 eye = modelViewMatrix * vec4(p, 1.);
                        gl_Position = projectionMatrix * eye;
                        float scale = mix(1., max(.50, -eye.z), abs(projectionMatrix[2][3]));
                        gl_PointSize = clamp(.031 * pixelHeight * projectionMatrix[1][1] / scale, 1.1, 6.);
                        fade = smoothstep(0., .09, t) * (1. - smoothstep(.85, 1., t)) * (.46 + position.y * .34);
                    }`,
                fragmentShader: `
                    varying float fade;
                    void main() {
                        float radius = length((gl_PointCoord - .5) * vec2(2.35, 1.8));
                        gl_FragColor = vec4(.82, .94, .94, fade * (1. - smoothstep(.30, .98, radius)));
                    }`
            }));
            droplets.onBeforeRender = renderer => {
                renderer.getDrawingBufferSize(size);
                pixelHeight.value = size.y * .5;
            };
            droplets.frustumCulled = false;
            droplets.renderOrder = 3;
            root.add(droplets);
            const ring = new THREE.Mesh(new THREE.RingGeometry(.58, .61, 40),
                new THREE.MeshBasicMaterial({ color: '#bcefe7', side: THREE.DoubleSide, transparent: true, depthWrite: false }));
            ring.position.y = .535;
            ring.rotation.x = -Math.PI / 2;
            ring.renderOrder = 2;
            root.add(ring);
            const setWater = time => {
                sprayTime.value = time;
                const ripple = (time * .60 + .28) % 1;
                ring.scale.setScalar(1 + ripple * 1.36);
                ring.material.opacity = .51 * (1 - ripple);
            };
            setWater(0);
            return { root, setWater };
        }

        function createPavilion({ x, z }) {
            const root = new THREE.Group();
            root.position.set(x, 2, z);
            scene.add(root);
            const oak = '#ab886a', darkOak = '#795e4b', frame = '#44464b', fabric = '#c0ae96';
            const pieces = [
                piece(0, .81, 0, 2.50, .10, .93, oak),
                piece(0, .734, 0, 2.28, .074, .75, darkOak),
                piece(0, .26, 0, 1.88, .047, .07, frame),
                piece(0, 2.91, 0, .30, .12, .30, frame)
            ];
            for (const side of [-1, 1]) {
                const xx = side * .95;
                pieces.push(piece(xx, .36, 0, .078, .71, .54, frame));
                pieces.push(piece(xx, .045, 0, .19, .075, .68, frame));
                for (const x of [-.84, 0, .84]) {
                    const z = side * 1.05, back = z + side * .25;
                    pieces.push(piece(x, .47, z, .60, .073, .54, darkOak));
                    pieces.push(piece(x, .518, z - side * .024, .53, .047, .47, fabric));
                    pieces.push(piece(x, .76, back, .59, .28, .064, oak, 0, side * .13));
                    for (const dx of [-.24, .24]) {
                        pieces.push(piece(x + dx, .47, back, .049, .90, .057, frame, 0, side * .12));
                        pieces.push(piece(x + dx, .235, z - side * .21, .049, .47, .052, frame));
                        pieces.push(piece(x + dx, .21, z, .045, .048, .44, frame));
                    }
                }
            }
            pieces.push(piece(0, .88, 0, .29, .035, .24, '#c2a781'));
            pieces.push(piece(0, .96, -.022, .10, .13, .10, '#667d83'));
            pieces.push(piece(0, 2.74, 0, .024, .25, .024, frame));
            pieces.push(piece(0, 2.55, 0, .29, .14, .29, frame));
            assemble(root, 'trim', pieces, solid);
            assemble(root, 'ring', [piece(0, 2.48, 0, .22, .04, .22, '#edd1a0')], glow, false);
        }

        function createShop({ x, y, z }) {
            const root = new THREE.Group();
            root.position.set(x, y, z);
            scene.add(root);
            const wood = '#7c6756', wall = '#dfd4b9', teal = '#587f79';
            const mesh = [
                piece(0, .14, -.14, 5.78, .28, 4.42, '#89918b'),
                piece(0, .29, -.14, 5.63, .10, 4.23, '#b7ac8d'),
                piece(0, 1.70, -1.98, 5.55, 2.77, .22, wall),
                piece(-2.63, 1.69, -.18, .21, 2.76, 3.64, wall),
                piece(2.63, 1.69, -.18, .21, 2.76, 3.64, wall),
                piece(0, .74, .90, 4.72, .92, .29, '#849697'),
                piece(0, 1.25, 1.01, 4.99, .13, .59, '#ac9174'),
                piece(-1.28, 1.31, -1.70, 2.12, .045, .20, '#705d4d'),
                piece(1.22, 1.31, -1.70, 2.22, .045, .20, '#705d4d'),
                piece(0, .48, 1.79, 4.91, .30, .46, '#a6a69a'),
                piece(0, .24, 2.05, 5.18, .18, .53, '#877e6f'),
                piece(0, 3.03, 1.35, 5.48, .21, .33, wood)
            ];
            for (const side of [-1, 1]) {
                for (const zz of [-1.98, 1.30]) mesh.push(piece(side * 2.59, 1.78, zz, .27, 3.10, .29, wood));
                for (let i = 0; i < 11; i++) mesh.push(piece(side * 2.75, .47 + i * .226, -.33, .069, .037, 3.04, '#c3b699'));
                for (let i = 0; i < 5; i++) {
                    const rise = i * .205;
                    mesh.push(piece(side * 2.56, 3.15 + rise, -.22, .20, .24, 4.02 - i * .88, '#c2b79b'));
                }
                mesh.push(piece(0, 3.58, -.22 + side * 1.175, 6.22, .18, 2.60, '#526f65', 0, side * .40));
                for (let i = 0; i < 5; i++) {
                    for (let j = 0; j < 8; j++) {
                        const t = (i + .5) / 5;
                        mesh.push(piece((j - 3.5) * .76, 4.22 - t * .99 + (i % 2) * .026 + (j % 2) * .013,
                            -.22 + side * t * 2.35, .755, .12, .56,
                            ['#486e6c', '#587e78', '#517673'][Math.floor(noise(i, side, j) * 3)], 0, side * .40));
                    }
                }
                mesh.push(piece(0, 3.17, -.22 + side * 2.34, 6.25, .16, .21, '#6f6559'));
            }
            mesh.push(piece(0, 4.27, -.22, 6.34, .17, .28, '#6b8f85'));
            for (let i = 0; i < 9; i++) {
                const shade = i % 2 ? '#c78d72' : '#eee1c3';
                mesh.push(piece((i - 4) * .60, 2.92, 1.90, .62, .065, 1.21, shade, 0, .16));
                mesh.push(piece((i - 4) * .60, 2.75, 2.50, .60, .18, .075, shade));
            }
            const jars = [], fruit = [];
            for (const [index, xx] of [-1.78, -.89, 1.36].entries()) {
                mesh.push(piece(xx, 1.36, 1.0, .73, .10, .46, '#846b53'));
                for (const side of [-1, 1]) {
                    mesh.push(piece(xx + side * .35, 1.43, 1.0, .04, .15, .47, '#a58a67'));
                    mesh.push(piece(xx, 1.43, 1.0 + side * .22, .72, .15, .041, '#a58a67'));
                }
                for (let i = 0; i < 7; i++) fruit.push(piece(xx + (i % 4 - 1.5) * .135, 1.51 + (i % 3) * .025, 1.09 - Math.floor(i / 4) * .16,
                    .16, .16, .15, ['#bc7252','#bf9b58','#7c8d61'][index]));
            }
            for (const side of [-1, 1]) for (let row = 0; row < 2; row++) {
                const yy = 1.68 + row * .57;
                mesh.push(piece(side * 1.28, yy, -1.67, 2.16, .073, .60, '#9c8061'));
                mesh.push(piece(side * 1.28, yy + .048, -1.363, 2.15, .069, .039, '#80684f'));
                for (let i = 0; i < 4; i++) {
                    const bx = side * 1.28 + (i - 1.5) * .40;
                    const height = .23 + (i + row) % 3 * .10;
                    const shade = ['#bcb496','#966d64','#97a3a6','#d3b484'][(i + row) % 4];
                    if (side === -1) {
                        mesh.push(piece(bx, yy + .04 + height / 2, -1.55, .26, height, .24, shade));
                        mesh.push(piece(bx, yy + height * .54, -1.426, .18, .09, .01, '#e7dac1'));
                    } else {
                        jars.push(piece(bx, yy + .04 + height / 2, -1.57, .21, height, .21, shade));
                        jars.push(piece(bx, yy + .053 + height, -1.57, .22, .035, .22, '#666b66'));
                    }
                }
            }
            for (let i = 0; i < 19; i++) mesh.push(piece((i - 9) * .231, .74, 1.057, .025, .81, .038, '#667a7e'));
            mesh.push(piece(2.03, 1.43, 1.02, .48, .23, .29, '#4e5356'));
            mesh.push(piece(2.03, 1.43, 1.17, .32, .103, .017, '#9caea2'));
            mesh.push(piece(.29, 1.35, 1.15, .48, .057, .25, '#5c554e'));
            mesh.push(piece(.31, 1.387, 1.15, .31, .017, .17, '#e7dbbd'));
            for (const zz of [-1.70, -.37]) {
                mesh.push(piece(-2.752, 1.86, zz, .10, 1.04, .97, wood));
                mesh.push(piece(-2.812, 1.86, zz, .035, .80, .78, '#91a9a3'));
                mesh.push(piece(-2.84, 1.86, zz, .053, .82, .053, teal));
                mesh.push(piece(-2.84, 1.86, zz, .053, .060, .81, teal));
            }
            mesh.push(piece(0, 3.45, 1.985, 2.35, .56, .15, wood));
            assemble(root, 'box', mesh, solid);
            assemble(root, 'ring', jars, solid);
            assemble(root, 'crown', fruit, solid);
            assemble(root, 'box', [-2.54, 2.54].map(xx => piece(xx, 2.402, 1.56, .22, .35, .22, '#f8d99a')), glow, false);

            const canvas = document.createElement('canvas');
            canvas.width = 512;
            canvas.height = 128;
            const paint = canvas.getContext('2d');
            paint.fillStyle = '#486960';
            paint.fillRect(0, 0, 512, 128);
            paint.strokeStyle = '#d6c39b';
            paint.lineWidth = 3;
            paint.strokeRect(13, 13, 486, 102);
            paint.fillStyle = '#faead0';
            paint.font = '600 52px "Microsoft YaHei", sans-serif';
            paint.textAlign = 'center';
            paint.textBaseline = 'middle';
            paint.fillText('商店', 256, 67);
            const map = new THREE.CanvasTexture(canvas);
            map.encoding = THREE.sRGBEncoding;
            const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.24, .48), new THREE.MeshBasicMaterial({ map }));
            sign.position.set(0, 3.45, 2.063);
            root.add(sign);
            return root;
        }

        const fountain = createFountain(terrain.fountain);
        const shop = createShop(terrain.shop);
        createPavilion(terrain.pavilion);
        const shopBounds = new THREE.Box3().setFromCenterAndSize(
            new THREE.Vector3(terrain.shop.x, 4.17, terrain.shop.z), new THREE.Vector3(6.6, 4.5, 5.8));
        const fountainBounds = new THREE.Box3().setFromCenterAndSize(
            new THREE.Vector3(terrain.fountain.x, 3.04, terrain.fountain.z), new THREE.Vector3(5.1, 2.5, 5.1));
        return {
            groves, shop, fountain,
            update(camera, frustum, walking, zoom, shadows) {
                for (const { root, near, bounds, center } of groves) {
                    root.visible = shadows || frustum.intersectsBox(bounds);
                    near.visible = root.visible && (walking ? center.distanceToSquared(camera.position) < 19 ** 2 : zoom >= 1.8);
                }
                shop.visible = shadows || frustum.intersectsBox(shopBounds);
                fountain.root.visible = shadows || frustum.intersectsBox(fountainBounds);
            },
            animate(time) {
                if (fountain.root.visible) fountain.setWater(time);
            }
        };
    };
})();
