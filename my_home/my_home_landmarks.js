(() => {
    'use strict';

    window.createMyHomeLandmarks = (THREE, scene, terrain, noise, climate = { value: new THREE.Vector2() }, lampPools = { value: 0 }) => {
        const cursor = new THREE.Object3D();
        const color = new THREE.Color();
        const geometry = {
            box: new THREE.BoxGeometry(),
            stem: new THREE.CylinderGeometry(.32, .5, 1, 10),
            fruit: new THREE.SphereGeometry(.5, 12, 8),
            ring: new THREE.CylinderGeometry(.5, .5, 1, 20),
            taper: new THREE.CylinderGeometry(.43, .5, 1, 48)
        };
        const outline = new THREE.Shape();
        outline.moveTo(-.46, -.46);
        outline.lineTo(.46, -.46);
        outline.lineTo(.46, .46);
        outline.lineTo(-.46, .46);
        outline.closePath();
        geometry.trim = new THREE.ExtrudeGeometry(outline, { depth: .92, bevelThickness: .04, bevelSize: .04, bevelSegments: 2, steps: 1 });
        geometry.trim.translate(0, 0, -.46);
        // Foliage is a shared, opaque mesh. Fold each blade along its midrib
        // so the two sides respond differently to sunlight from the valley.
        function makeSprig(needle) {
            const positions = [], shades = [];
            const triangle = (a, b, c, tone) => {
                positions.push(...a, ...b, ...c);
                for (let i = 0; i < 9; i++) shades.push(tone);
            };
            triangle([-.014, 0, 0], [.014, 0, 0], [0, .10, 1], .54);
            triangle([0, -.013, 0], [0, .013, 0], [0, .10, 1], .58);
            if (needle) {
                // Flattened sprays of overlapping needles, with drooping tips.
                for (let i = 0; i < 7; i++) {
                    const z = .065 + i * .102;
                    const span = .35 - i * .03;
                    for (const s of [-1, 1]) {
                        const base = [0, z * .1, z];
                        const tip = [s * span, -.15 + z * .22 + s * .06 * Math.cos(i * 2), z + .24];
                        triangle(base, [s * span * .52, .068, z + .048], tip, .80 + i * .037);
                        triangle(base, tip, [s * span * .39, .015, z + .296], .72 + i * .032);
                    }
                }
            } else {
                // Stagger the two sides of the twig and turn the last leaf forward.
                for (let i = 0; i < 9; i++) {
                    const z = .039 + i * .078;
                    const a = i === 8 ? 0 : (i % 2 ? 1 : -1) * (1.18 - .07 * i);
                    const dx = Math.sin(a), dz = Math.cos(a);
                    const length = .535 - .022 * i, side = length * .33;
                    const rise = .12 * Math.cos(i * 4);
                    const base = [0, z * .1, z];
                    const mx = dx * length * .49, mz = z + dz * length * .49;
                    const mid = [mx, z * .1 + .084 + rise * .5, mz];
                    const tip = [length * dx, z * .1 + rise, z + length * dz];
                    for (const s of [-1, 1]) {
                        const edge = [mx + s * dz * side, mid[1] - .055 + s * .044, mz - s * dx * side];
                        triangle(base, edge, mid, .75 + s * .09);
                        triangle(mid, edge, tip, .99 + s * .09);
                    }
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

        function assemble(parent, shape, pieces, material, shadow = true, order = material === leafMaterial ? 'YXZ' : 'XYZ') {
            if (!pieces.length) return null;
            const mesh = new THREE.InstancedMesh(geometry[shape], material, pieces.length);
            pieces.forEach(({ x, y, z, w, h, d, shade, yaw, pitch, roll }, index) => {
                cursor.position.set(x, y, z);
                cursor.rotation.set(pitch, yaw, roll, order);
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
            oak: { bark: '#70604a', leaves: ['#3c5c42', '#587844', '#749456', '#a5b970'], width: 3.45, crownHeight: 2.65 },
            birch: { bark: '#c3bdab', leaves: ['#727345', '#899547', '#b8b75a', '#e9ce75'], width: 2.39, crownHeight: 2.95 },
            maple: { bark: '#775c48', leaves: ['#824936', '#ab5634', '#d87b40', '#eca357'], width: 3.13, crownHeight: 2.55 },
            pine: { bark: '#76634d', leaves: ['#284840', '#375b4b', '#527863', '#799372'], width: 3.0, crownHeight: 3.8 }
        };
        const regions = new Map();
        for (const tree of terrain.trees) {
            const id = `${Math.floor((tree.x + 9) / 18)},${Math.floor((tree.z + 9) / 18)}`;
            if (!regions.has(id)) regions.set(id, []);
            regions.get(id).push(tree);
        }

        function vegetation(trees) {
            const root = new THREE.Group();
            scene.add(root);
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
            // Local +Z follows the twig. Yaw after pitch makes every fan
            // sweep outwards regardless of which way its branch faces.
            const sprig = (x, y, z, angle, rise, roll, size, shade, pine) => {
                (pine ? needles : foliage).push(piece(x, y, z, size, size, size, shade,
                    Math.PI / 2 - angle, -rise, roll));
            };
            for (const { x, y, z, height, kind, seed } of trees) {
                const { bark, leaves, width, crownHeight } = species[kind];
                const pine = kind === 'pine', birch = kind === 'birch';
                const angle = seed * Math.PI * 2;
                const key = Math.floor(seed * 65536);
                const variation = (i, j) => noise(key, i, j) - .5;
                const radius = width + .55;
                bounds.expandByPoint(point.set(x - radius, y - .18, z - radius));
                bounds.expandByPoint(point.set(x + radius, y + height + crownHeight + 1, z + radius));
                const fork = y + Math.max(2.13, height * .52);
                const top = pine ? fork + crownHeight : y + height * .94 + crownHeight * .41;
                const girth = birch ? .45 : .57;
                branch(x, y - .085, z, x, fork + .07, z, girth, bark);
                const joint = fork + (top - fork) * .41;
                branch(x, fork, z, x, joint + .04, z, girth * .65, bark);
                branch(x, joint, z, x, top - .64, z, girth * .42, bark);
                branch(x, top - .69, z, x, top, z, girth * .25, bark);
                // The root flares meet the terrain without changing the trunk collider.
                for (let i = 0; i < 6; i++) {
                    const a = angle + i * 1.047 + variation(i, 4) * .38;
                    const reach = girth * (1.02 + .71 * variation(i, 5));
                    branch(x, y + .39 + .22 * variation(i, 6), z,
                        x + Math.cos(a) * reach, y - .075, z + Math.sin(a) * reach, girth * .46, bark);
                }
                if (birch) {
                    for (let i = 0; i < 17; i++) {
                        const a = i * 2.24 + angle;
                        const h = .32 + i * (fork - y - .32) / 16;
                        const r = girth * .5 * (1 - .36 * (h + .085) / (fork - y + .155));
                        marks.push(piece(x + Math.cos(a) * r, y + h, z + Math.sin(a) * r,
                            .024, .04 + i % 3 * .014, .12 + .07 * variation(i, 9), '#686157', -a));
                    }
                }

                if (pine) {
                    const baseTier = Math.max(fork - .08, y + 2.82);
                    for (let tier = 0; tier < 8; tier++) {
                        const step = tier / 7;
                        const cy = baseTier + step * (top - baseTier - .21);
                        for (let limb = 0; limb < 5; limb++) {
                            const j = tier * 5 + limb;
                            const a = angle + limb * 1.257 + tier * .58 + .31 * variation(j, 17);
                            const dx = Math.cos(a), dz = Math.sin(a);
                            const spread = width * (.61 - .51 * step) * (1 + .25 * variation(j, 18));
                            const drop = .24 - step * .36 + variation(j, 19) * .2;
                            const base = cy + variation(j, 20) * .18;
                            branch(x, base, z, x + dx * spread, base - drop, z + dz * spread, .097 - step * .061, bark);
                            for (let fan = 0; fan < 3; fan++) {
                                const fraction = .16 + fan * .4;
                                const size = (.90 - .61 * step) * (1.18 - .07 * fan);
                                for (let side = -1; side <= 1; side++) {
                                    const tilt = -.22 + .45 * step + .36 * variation(j, 34 + fan * 3 + side);
                                    sprig(x + dx * spread * fraction, base - drop * fraction, z + dz * spread * fraction,
                                        a + side * .85, tilt, side * .48, size,
                                        leaves[fan + (variation(j, side) > .19 ? 1 : 0)], true);
                                }
                            }
                        }
                    }
                } else {
                    // Let the oak beside the cabin spread out along the gable
                    // and away from the eaves, keeping its roots and collider fixed.
                    const gable = terrain.house.x - 6.58;
                    const byEaves = x < gable && x + radius > gable &&
                        Math.abs(z - terrain.house.z + .6) < 4.45 + radius;
                    for (let limb = 0; limb < 9; limb++) {
                        const step = limb / 8;
                        const direction = angle + limb * 2.399 + variation(limb, 12) * .46;
                        const a = byEaves ? Math.PI + Math.asin(Math.sin(direction)) * .8 : direction;
                        const reach = width * (.49 + .1 * variation(limb, 13) - .28 * step * step);
                        const cy = fork + .47 + step * (top - fork - .84) + .28 * variation(limb, 14);
                        const px = x + Math.cos(a) * reach * .61, pz = z + Math.sin(a) * reach * .61;
                        branch(x, Math.max(y + 1.86, cy - .76), z, px, cy, pz, .18 - step * .08, bark);
                        for (let twig = 0; twig < 4; twig++) {
                            const j = limb * 4 + twig;
                            const sway = a + (twig - 1) * .87 + .41 * variation(j, 15);
                            const len = twig === 3 ? reach * .22 : reach * .52;
                            const tx = px + Math.cos(sway) * len, tz = pz + Math.sin(sway) * len;
                            const ty = cy + (twig === 3 ? .68 : .29) + .40 * variation(j, 16);
                            branch(px, cy, pz, tx, ty, tz, .084 - step * .038, bark);
                            for (let fan = 0; fan < 5; fan++) {
                                const yaw = sway + (fan - 2) * .88 + .35 * variation(j, fan);
                                const pitch = (fan % 2 ? .61 : birch ? -.72 : -.33) + .52 * variation(j, fan + 5);
                                const size = (.40 + width * .21) * (.97 + .38 * variation(j, fan + 10));
                                const tone = Math.min(3, Math.floor(1.56 + step + 2.6 * variation(j, fan + 20)));
                                const span = byEaves ? Math.min(size, Math.max(.20, (gable - tx) * .9)) : size;
                                sprig(tx, ty, tz, yaw, pitch, variation(j, fan + 25) * 1.78, span, leaves[tone], false);
                            }
                        }
                    }
                }
                for (let i = 0; i < 8; i++) {
                    sprig(x, top - .11, z, angle + 2.399 * i, .28 + i * .15, variation(i, 24),
                        pine ? .56 : .88, leaves[2 + i % 2], pine);
                }
            }
            assemble(root, 'stem', stems, solid);
            assemble(root, 'leaf', foliage, leafMaterial);
            assemble(root, 'needles', needles, leafMaterial);
            assemble(root, 'box', marks, solid, false);
            return { root, bounds };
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
            for (let i = 0; i < 32; i++) {
                const a = Math.PI * (i + .5) / 16;
                rim.push(piece(Math.sin(a) * 1.57, .59, Math.cos(a) * 1.57, .32, .23, .30,
                    i % 3 === 0 ? '#b3b9aa' : '#a6b1a7', a));
                rim.push(piece(Math.sin(a) * 1.61, .725, Math.cos(a) * 1.61, .342, .058, .33, '#d1cdb7', a));
            }
            for (let i = 0; i < 4; i++) {
                const a = Math.PI / 4 + i * Math.PI / 2;
                const px = Math.sin(a) * 2.11, pz = Math.cos(a) * 2.11;
                sconces.push(piece(px, .093, pz, .42, .19, .42, '#667b78', a));
                sconces.push(piece(px, .248, pz, .29, .085, .29, '#90876a', a));
                lenses.push(piece(px, .191, pz, .29, .11, .29, '#ffdc94', a));
            }
            assemble(root, 'trim', rim, solid);
            assemble(root, 'box', sconces, solid);
            assemble(root, 'box', lenses, glow, false);
            const warm = new THREE.PointLight('#ffdf9e', .29, 5.2);
            warm.position.set(x, y + .78, z);
            scene.add(warm);
            // The basin, the four continuous jets and all droplets share one clock.
            // Keep lighting live when reduced motion or an open dialog pauses it.
            const sun = scene.children.find(object => object.isDirectionalLight);
            const ambient = scene.children.find(object => object.isHemisphereLight);
            const uniforms = {
                climate, pressure: { value: 1 }, flow: { value: 0 }, light: { value: new THREE.Vector2(1, 1) },
                sunDir: { value: sun.position }, tint: { value: sun.color },
                sky: { value: scene.fog.color }, haze: { value: new THREE.Vector2() },
                heightPx: { value: 1 }
            };
            const common = `
                uniform float flow, pressure;
                uniform vec2 climate;
                uniform vec2 light;
                uniform vec3 sunDir, tint, sky;
                varying float visibility;
            `;
            const project = `
                uniform vec2 haze;
                vec4 projectWater(vec3 p) {
                    vec4 eye = modelViewMatrix * vec4(p, 1.);
                    visibility = 1. - smoothstep(haze.x, haze.y, -eye.z);
                    return projectionMatrix * eye;
                }
                vec3 eyeFrom(vec3 p) {
                    vec3 axis = vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z);
                    return mix(axis, cameraPosition - (modelMatrix * vec4(p,1.)).xyz, abs(projectionMatrix[2].w));
                }
            `;
            // Horizontal speed is constant. Vertical speed changes with gravity.
            // The impact point at t = 1 is shared by the surface and the spray.
            const nozzleAngle = .36;
            const flight = `
                float reach() { return mix(.6, 1.1, pressure); }
                float lift() { return mix(1.7, 4.108, pressure); }
                const float level = .552;
                const float turn = ${nozzleAngle};
                vec2 direction(float a) { return vec2(sin(a), cos(a)); }
                float radiusAt(float t) { return mix(.10, reach(), t); }
                float elevation(float t) { return level + (1.-t) * (.588 + lift()*t); }
            `;
            const liquid = (vertex, fragment) => new THREE.ShaderMaterial({
                uniforms, transparent: true, depthWrite: false,
                vertexShader: common + project + flight + vertex,
                fragmentShader: common + flight + fragment
            });

            const pool = new THREE.Mesh(new THREE.CircleGeometry(1.505, 64), liquid(`
                varying vec2 p;
                varying vec3 viewRay;
                void main() {
                    p = vec2(position.x, -position.y);
                    vec3 pos = vec3(p.x, level, p.y);
                    viewRay = eyeFrom(pos);
                    gl_Position = projectWater(pos);
                }`, `
                varying vec2 p;
                varying vec3 viewRay;
                // Fixed ice veins follow the joints between neighbouring crystals.
                // Both their shape and the freezing front are independent of wave time.
                float veins(vec2 q) {
                    vec2 cell = floor(q), offset = fract(q);
                    float first = 4., second = 4.;
                    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
                        vec2 k = vec2(float(i), float(j));
                        vec3 h = fract((cell + k).xyx * vec3(.1031,.1137,.1993));
                        h += dot(h, h.yzx + 19.19);
                        vec2 dv = k + .15 + .7 * fract((h.xx + h.yz)*h.zy) - offset;
                        float dist = dot(dv,dv);
                        second = min(second, max(dist,first));
                        first = min(first, dist);
                    }
                    return 1.-smoothstep(.002,.032,second-first);
                }
                void main() {
                    float r = length(p);
                    vec3 ice = vec3(0.);
                    float frozen = 0.;
                    if (climate.y > 0.) {
                        // Ice grows inwards from the stone lip, leaving the jets clear.
                        vec2 grainIce = sin(p*19.3 + p.yx*8.2 + 1.27*sin(p.yx*7.9)) + .45*cos(p.yx*55. + p*42.);
                        float rim = clamp((r-.35)*.88 + dot(grainIce,vec2(.056,.045)),0.,1.);
                        frozen = smoothstep(.82,1.,climate.y + .82*rim);
                        if (frozen > 0.) {
                            float seam = veins(p*1.93 + .035*grainIce);
                            float frost = .49*rim + .068*grainIce.x + .075*grainIce.y + .032*sin(153.*p.x + 137.*p.y);
                            ice = mix(vec3(.37,.69,.82),vec3(.93,.98,1.),clamp(frost+.31*seam,0.,1.));
                            ice *= .37 + .59*light.x;
                            ice += tint * light.y * (.065+.033*seam);
                            ice = mix(ice,sky,.14*pow(1.-abs(normalize(viewRay).y),2.));
                            if (frozen >= 1.) {
                                gl_FragColor = vec4(ice,visibility);
                                return;
                            }
                        }
                    }
                    // Fold four quadrants into one patch around the nearest impact.
                    vec2 axis = direction(turn);
                    vec2 uv = abs(vec2(dot(p,axis.yx * vec2(1.,-1.)),dot(p,axis)));
                    float d = length(vec2(min(uv.x,uv.y), max(uv.x,uv.y)-reach()));
                    float turbulence = sin(28.*p.x + 16.*p.y - flow*4.6) * cos(p.y*22. + flow*3.7);
                    float wave = d * 38. - flow * 12.3 + .54*turbulence + dot(p,vec2(2.7,1.7));
                    float swell = sin(wave) + .38 * sin(wave * 1.89 + flow*1.9);
                    float ripples = pressure * (1.-smoothstep(.08,.76,d)) * swell;
                    vec2 grain = vec2(sin(p.x*12.4 - p.y*9.8 + flow*2.1), cos(p.y*18. + p.x*7.3 - flow*2.7));
                    vec3 n = normalize(vec3(.054*grain.x + .17*ripples, 1., .053*grain.y + .08*turbulence));
                    vec3 eye = normalize(viewRay);
                    float glint = pow(max(0.,dot(n, normalize(normalize(sunDir) + eye))), 60.);
                    float fresnel = pow(1. - clamp(dot(eye,n),0.,1.), 3.);
                    vec3 depth = mix(vec3(.066,.20,.235),vec3(.15,.57,.615), light.x);
                    float shallow = smoothstep(.34, .52, r) * (1.-smoothstep(1.2,1.48,r));
                    vec3 water = depth * (.75 + .28 * shallow + .11 * turbulence + .17 * ripples);
                    float lens = grain.x + grain.y + .75*sin(p.x*18.3 + p.y*13.4 + flow*1.5 + .37*turbulence);
                    float caustic = 1.-smoothstep(.04,.42,abs(lens + .55*ripples));
                    water += vec3(.082,.14,.14) * caustic * (.51+.3*grain.x+.18*turbulence) * light.x;
                    water = mix(water, sky, .09 + .54*fresnel);
                    water += tint * light.y * glint * .62;
                    // Soft reflected light from the four warm rim lamps at night.
                    water += vec3(.33,.21,.06) * (1.-light.x) * (1.-smoothstep(.12,.46,length(abs(p)-.96))) * (.76+.24*grain.y);
                    float splash = pressure * (1.-smoothstep(.014,.15,d+.038*turbulence));
                    float crest = smoothstep(.6,1.26,ripples);
                    water += vec3(.59,.61,.54) * (.58+.42*light.x) * (splash+.29*crest);
                    gl_FragColor = vec4(mix(water,ice,frozen), (.94+.06*frozen)*visibility);
                }`));
            pool.frustumCulled = false;
            pool.renderOrder = 1;
            const size = new THREE.Vector2();
            pool.onBeforeRender = renderer => {
                renderer.getDrawingBufferSize(size);
                uniforms.heightPx.value = size.y * .5;
                uniforms.light.value.set(THREE.MathUtils.smoothstep(ambient.intensity, .39, .83), sun.intensity);
                uniforms.haze.value.set(scene.fog.near, scene.fog.far);
            };
            root.add(pool);

            // Sweep a cross section along the ballistic curve. Water bunches near
            // the apex, then thins and breaks up under acceleration on the descent.
            const arc = new THREE.CylinderGeometry(1,1,1,12,48,true);
            const streams = new THREE.InstancedMesh(arc, liquid(`
                varying vec3 viewRay, outward;
                varying vec3 trail;
                void main() {
                    float t = 1.-uv.y;
                    float speed = (lift() * (1.-2.*t) - .588) / (reach() - .10);
                    float phase = 32.*t - flow*34. + 3.*instanceMatrix[2].x;
                    vec3 tangent = normalize(vec3(0.,speed,1.));
                    vec3 n = vec3(normal.x, normal.z * tangent.z, -normal.z * tangent.y);
                    float flutter = sin(phase*1.33 + normal.x*.86)*.68 + cos(phase)*.32;
                    float width = .032 * sqrt(tangent.z * pressure) * (1.+flutter*(.12+.35*t*t));
                    vec3 pos = vec3(.014*sin(phase)*t*t, elevation(t), radiusAt(t)) + width*n;
                    pos = mat3(instanceMatrix)*pos;
                    outward = mat3(instanceMatrix) * (n + tangent*.24*flutter);
                    viewRay = eyeFrom(pos);
                    trail = vec3(t, phase, flutter);
                    gl_Position = projectWater(pos);
                }`, `
                varying vec3 viewRay, outward;
                varying vec3 trail;
                void main() {
                    vec3 n = normalize(outward), eye = normalize(viewRay);
                    float fresnel = pow(1.-clamp(dot(n,eye),0.,1.),2.);
                    float sheen = max(0., dot(n,normalize(normalize(sunDir)+eye)));
                    float streak = smoothstep(.72,1.,sin(trail.y*2.4 + 1.75*n.x + n.z*2.3));
                    vec3 shade = mix(vec3(.35,.66,.74),vec3(.92,.99,1.),.48*fresnel+.27*streak+.22*trail.z+.28);
                    shade *= .55 + .45*light.x;
                    shade += tint * light.y * .7 * pow(sheen,10.);
                    float broken = smoothstep(.53,.96,trail.x) * (.38-.32*trail.z);
                    shade += vec3(.15,.18,.19) * (.48 + .52*light.x) * smoothstep(.78,1.,abs(dot(n,eye)));
                    gl_FragColor = vec4(shade, (.57 + .27*fresnel + .19*streak)*(1.-broken)*visibility*smoothstep(0.,.35,pressure));
                }`), 4);
            const matrix = new THREE.Matrix4();
            for (let i = 0; i < 4; i++) streams.setMatrixAt(i, matrix.makeRotationY(nozzleAngle + i*Math.PI/2));
            streams.frustumCulled = false;
            streams.renderOrder = 2;
            root.add(streams);

            const spray = new THREE.BufferGeometry(), seeds = [];
            for (let i = 0; i < 216; i++) seeds.push(i, noise(i,8,21), noise(i,24,7));
            spray.setAttribute('position', new THREE.Float32BufferAttribute(seeds,3));
            const droplets = new THREE.Points(spray, liquid(`
                uniform float heightPx;
                varying float fade;
                void main() {
                    vec2 axis = direction(mod(position.x,4.)*1.57079633 + turn);
                    float seed = position.z;
                    vec3 p;
                    if (position.x < 128.) {
                        float t = fract(flow*(1.02+.14*seed) + position.y);
                        float radius = radiusAt(t)+(seed-.5)*.16*t;
                        p.xz = radius*axis + axis.yx*vec2(1.,-1.)*(position.y-.5)*.128*t;
                        p.y = elevation(t) + (seed-.5)*.20*sin(3.14159*t);
                        fade = smoothstep(.12,.52,t);
                    } else {
                        float t = fract(flow*(2.15+seed*1.44)+position.y);
                        p.xz = reach()*axis + direction(position.x*2.4)*t*(.1+.15*seed);
                        p.y = level + t*(1.-t)*(.17+.59*seed)*pressure;
                        fade = 1.-smoothstep(.66,1.,t);
                    }
                    gl_Position = projectWater(p);
                    float diameter = (.012 + .023*seed) * heightPx * projectionMatrix[1].y / max(.45,gl_Position.w);
                    gl_PointSize = clamp(diameter, 1.2, 9.);
                    fade *= pressure * visibility * smoothstep(.16,1.1,diameter);
                }`, `
                varying float fade;
                void main() {
                    vec2 uv = (gl_PointCoord - .5) * vec2(2.47,1.93);
                    float spec = 1.-smoothstep(0.,.68,length(uv+vec2(.2,.25)));
                    vec3 shade = vec3(.73,.94,.99) * (.59+.41*light.x) + .32*spec;
                    gl_FragColor = vec4(shade, fade * (1.-smoothstep(.43,1.,length(uv))));
                }`));
            droplets.frustumCulled = false;
            droplets.renderOrder = 3;
            root.add(droplets);
            return {
                root,
                setWater(time) { uniforms.flow.value = time; },
                updateIce() {
                    // Sync even when the simulation clock is paused. Fully frozen
                    // fountains skip both draw calls until the pump can run again.
                    const pressure = 1 - THREE.MathUtils.smoothstep(climate.value.y, .08, .72);
                    uniforms.pressure.value = pressure;
                    streams.visible = droplets.visible = pressure > 0;
                }
            };
        }

        function createPavilion(site) {
            const root=new THREE.Group();
            root.name='Island picnic shelter';
            root.position.set(site.x,2,site.z);
            scene.add(root);
            const frame='#434a4b', bamboo='#ce9e66', bars=[], rounds=[];
            const box=(...args)=>bars.push(piece(...args));
            const round=(...args)=>rounds.push(piece(...args));

            // Four square posts, low stone feet and a broad, nearly flat shade.
            const timber='#80543d', trim='#a96f4d', beam='#674332';
            const {postX,postZ,postHeight:h}=site;
            for (const side of [-1,1]) {
                box(0,h-.085,side*postZ,6.35,.18,.17,beam);
                box(side*postX,h-.115,0,.16,.238,6.16,timber);
                for (const end of [-1,1]) {
                    const x=side*postX, z=end*postZ;
                    box(x,h/2,z,.21,h,.21,timber);
                    box(x,.131,z,.4,.26,.4,'#807e72');
                    box(x,.286,z,.419,.054,.419,'#b6a792');
                    box(x,.364,z,.252,.108,.252,beam);
                    box(x,h-.269,z,.293,.105,.293,trim);
                    box(x-side*.36,h-.455,z,.81,.105,.114,timber,0,0,-side*.78);
                    box(x,h-.494,z-end*.357,.114,.105,.81,timber,0,end*.78);
                }
            }
            for (const [i,row] of site.roof.entries()) {
                const {y,z,width,depth,thickness}=row;
                box(0,y,z,width,thickness,depth,i%2 ? '#b67458' : '#bf8163');
                if (z) box(0,y+.089,z+Math.sign(z)*.282,width+.03,.04,.091,'#a46148');
                for (const side of [-1,1]) box(side*postX,(h+y-.08)/2,z,.15,y-.08-h,depth,beam);
            }
            box(0,3.119,0,6.64,.07,.21,'#a16145');

            // Square folding camp table. Keep the centre clear for sharing food.
            const size=site.table;
            for (let i=0;i<12;i++) {
                box(0,.751,(i-5.5)*size/12,size,.064,size/12-.007,i%3 ? bamboo:'#c7945c');
            }
            for (const side of [-1,1]) {
                box(side*.765,.685,0,.055,.083,1.742,frame);
                for (const dir of [-1,1]) {
                    box(side*.765+dir*.023,.358,0,.042,.042,1.558,frame,0,dir*.456);
                }
                box(0,.052,side*.682,1.619,.042,.043,frame);
            }
            // Each chair has its own crossed frame and canvas seat.
            site.chairs.forEach(([x,z,yaw],i)=>{
                const cloth=i%3===0 ? '#b76643' : '#e0cd9e';
                const chair=(u,y,v,w,h,d,c,angle=0)=>box(x+Math.cos(yaw)*u+Math.sin(yaw)*v,y,
                    z-Math.sin(yaw)*u+Math.cos(yaw)*v,w,h,d,c,yaw,angle);
                chair(0,.444,0,.548,.045,.493,cloth);
                chair(0,.743,-.286,.556,.294,.035,cloth,-.16);
                for (const side of [-1,1]) {
                    for (const dir of [-1,1]) chair(side*(.279+dir*.014),.225,0,.032,.034,.658,frame,dir*.704);
                    chair(side*.28,.662,-.274,.034,.543,.038,frame,-.16);
                    chair(side*.278,.46,0,.045,.048,.548,bamboo);
                }
            });
            // The glass itself belongs to the shared dusk-controlled lantern batch.
            const lamp=site.lamp, lx=lamp.x-site.x, lz=lamp.z-site.z, cy=lamp.y-2;
            const brass='#b68549', enamel='#354140';
            round(lx,cy-.175,lz,.266,.102,.266,enamel);
            round(lx,cy-.122,lz,.274,.022,.274,brass);
            round(lx,cy+.124,lz,.285,.026,.285,brass);
            round(lx,cy+.155,lz,.302,.043,.302,enamel);
            round(lx,cy+.193,lz,.194,.04,.194,enamel);
            round(lx,cy+.221,lz,.097,.019,.097,brass);
            for (const s of [-1,1]) {
                for (const t of [-1,1]) box(lx+s*.089,cy,lz+t*.089,.018,.243,.018,enamel);
                box(lx+s*.124,cy+.228,lz,.014,.152,.014,frame);
            }
            for (let i=0;i<10;i++) {
                const a=(i+.5)*Math.PI/10;
                box(lx+.124*Math.cos(a),cy+.304+.124*Math.sin(a),lz,.041,.014,.014,frame,0,0,a+Math.PI/2);
            }
            // A small, depth-tested halo around the glass, with no bloom pass.
            const halo=new THREE.Mesh(new THREE.PlaneGeometry(1.38,1.38),new THREE.ShaderMaterial({
                transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
                uniforms:{brightness:lampPools},
                vertexShader:`
                    varying vec2 radial;
                    void main() {
                        radial=uv*2.-1.;
                        vec4 centre=modelViewMatrix*vec4(0.,0.,0.,1.);
                        centre.xy+=position.xy;
                        gl_Position=projectionMatrix*centre;
                    }`,
                fragmentShader:`
                    varying vec2 radial;
                    uniform float brightness;
                    void main() {
                        float glow=pow(max(0.,1.-length(radial)),3.);
                        gl_FragColor=vec4(1.,.56,.19,brightness*.62*glow);
                    }`
            }));
            halo.position.set(lx,cy,lz);
            root.add(halo);
            for (const [x,z] of [[-.4,.08],[.46,-.25]]) {
                round(x,.844,z,.135,.122,.135,'#f1e7ce');
                round(x,.906,z,.14,.01,.14,frame);
            }
            assemble(root,'box',bars,solid,true,'YXZ');
            assemble(root,'ring',rounds,solid);
            return root;
        }

        function createShopDoor(root, shop, glazing, frame, brass) {
            const group = new THREE.Group();
            group.name = 'Shop sliding doors';
            group.position.z = 1.617;
            root.add(group);
            const width = 1.02, travel = 1.035, halfDepth = .027;
            const z = shop.z + group.position.z;
            const bottom = .035, top = 2.392, height = top - bottom;
            const leaves = [-1, 1].map(side => {
                const panel = new THREE.Group();
                panel.name = side < 0 ? 'Shop door left' : 'Shop door right';
                group.add(panel);
                const inner = -side * (width / 2 - .02);
                const bars = [
                    piece(inner,bottom+height/2,0,.04,height,.054,frame),
                    piece(-inner,bottom+height/2,0,.04,height,.054,frame),
                    piece(0,bottom+.058,0,width-.08,.116,.052,frame),
                    piece(0,top-.039,0,width-.08,.078,.052,frame),
                    piece(0,bottom+.122,0,width-.08,.012,.048,brass),
                    piece(inner+side*.026,bottom+height/2,0,.012,height-.15,.046,brass)
                ];
                assemble(panel,'box',bars,solid);
                assemble(panel,'box',[piece(0,1.235,0,width-.08,2.166,.012,'#bad7df')],glazing,false);
                const bounds = new THREE.Box3(
                    new THREE.Vector3(0,shop.y+bottom,z-halfDepth),
                    new THREE.Vector3(0,shop.y+top,z+halfDepth));
                return { side, panel, bounds };
            });
            let progress = 0, open = false;
            function position() {
                const shift = travel * progress * progress * (3 - 2 * progress);
                for (const {side,panel,bounds} of leaves) {
                    panel.position.x = side * (width / 2 + shift);
                    const x = shop.x + panel.position.x;
                    bounds.min.x = x - width / 2;
                    bounds.max.x = x + width / 2;
                }
            }
            position();
            const hit = new THREE.Vector3();
            return {
                update(player, dt, instant) {
                    const dx = Math.abs(player.x-shop.x), dz = Math.abs(player.z-z);
                    const inside = player.y < shop.y+top && player.y+1.66 > shop.y+bottom;
                    // Hysteresis on both sides keeps the door open for a person
                    // crossing the sill, while walkers past a display stay clear.
                    if (!inside || dz > 2.55 || dx > 1.42) open = false;
                    else if (dz < .26+halfDepth || (dz <= 2.2 && dx <= 1.1)) open = true;
                    // Keep the whole sweep clear, even on an instant transition.
                    if (inside && dz < .26+halfDepth && dx > 1.42 && dx < width+travel+.26) return false;
                    const goal = Number(open);
                    if (progress === goal) return false;
                    const step = instant ? 1 : dt / .7;
                    if (step <= 0) return false;
                    progress = Math.abs(goal-progress) <= step+1e-8 ? goal : progress+(open?step:-step);
                    position();
                    return true;
                },
                blocked(x,y,worldZ) {
                    if (Math.abs(worldZ-z) >= .26+halfDepth || y >= shop.y+top || y+1.66 <= shop.y+bottom) return false;
                    for (const {bounds} of leaves) {
                        if (x+.26 > bounds.min.x && x-.26 < bounds.max.x) return true;
                    }
                    return false;
                },
                occludes(ray, maxDistance) {
                    for (const {bounds} of leaves) {
                        if (ray.intersectBox(bounds,hit) && hit.distanceToSquared(ray.origin) < maxDistance*maxDistance) return true;
                    }
                    return false;
                }
            };
        }


        function createShop(shop) {
            const root = new THREE.Group();
            root.name = 'Valley provisions';
            root.position.set(shop.x, shop.y, shop.z);
            scene.add(root);
            const frame = '#303437', zinc = '#404d53', seam = '#6b787c', oak = '#bb7e50';
            const walnut = '#6e422d', brass = '#d19955', ivory = '#eadfc9', stone = '#a89e91';
            const panels = [], lamps = [], panes = [], rounds = [], produce = [];
            const box = (...args) => panels.push(piece(...args));
            const light = (...args) => lamps.push(piece(...args));
            const glass = (...args) => panes.push(piece(...args, '#bad7df'));
            const round = (...args) => rounds.push(piece(...args));
            const sides = [-1, 1];

            // Flush threshold. Continue the house's oak and standing-seam roof
            // around a tall glazed entrance, with a skylit shop floor on both sides.
            const roof = shop.roof;
            box(0, 0, roof.z, 5.96, .016, 5.22, walnut);
            for (let i = -9; i <= 9; i++) {
                box(.31*i, .012, roof.z, .305, .012, 5.1, ['#c1946b','#cc9d72','#bc895f'][(i+9)%3]);
            }
            box(0, .02, 1.69, 2, .022, .39, brass);
            box(0, 1.64, -3.32, 5.96, 3.28, .2, ivory);
            box(0, 2.90, 1.7, 5.96, .84, .232, frame);
            // Recessed top rail with a detector on each side of the lintel.
            box(0, 2.53, 1.834, 2.05, .085, .066, oak);
            light(0, 2.48, 1.78, 1.85, .018, .065, '#ffe8bc');
            box(0, 2.442, 1.595, 4.23, .096, .106, zinc);
            box(0, 2.403, 1.562, 4.22, .017, .02, brass);
            box(0, 2.408, 1.665, 2, .03, .04, frame);
            for (const s of sides) {
                const z = s > 0 ? 1.897 : 1.55;
                box(0, 2.523, z, .29, .08, .07, frame);
                box(0, 2.52, z+s*.037, .19, .038, .015, '#121819');
                light(s*.115, 2.52, z+s*.037, .012, .012, .006, '#a6e6d7');
            }
            for (const s of sides) {
                const roll = -s * Math.atan(roof.slope);
                const width = roof.half / Math.cos(roll);
                const h = roof.peak - roof.half * roof.slope / 2;
                const r = s * roof.half / 2;
                box(r, h, roof.z, width, .17, roof.depth, zinc, 0, 0, roll);
                box(r, h-.095, roof.z, width-.03, .04, roof.depth-.08, oak, 0, 0, roll);
                for (let i = -7; i <= 7; i++) {
                    box(r, h+.107, roof.z + i*.405, width, .043, .03, seam, 0, 0, roll);
                }
                for (const end of sides) {
                    box(r, h, roof.z + end*roof.depth/2, width+.04, .255, .082, frame, 0, 0, roll);
                }
                box(s*3.34, 3.03, roof.z, .135, .175, 6.02, frame);
                // Picture windows and slatted end piers.
                box(2.88*s, .39, roof.z, .20, .78, 3.66, ivory);
                box(2.88*s, 2.94, roof.z, .20, .79, 3.66, ivory);
                glass(2.88*s, 1.66, roof.z, .016, 1.78, 3.64);
                for (const yy of [.76, 2.21, 2.56]) box(2.88*s, yy, roof.z, .245, .078, 3.72, frame);
                for (const dz of [-1.78, -.593, .593, 1.78]) box(2.88*s, 1.66, roof.z+dz, .20, 1.83, .064, frame);
                for (const end of sides) {
                    const pz = roof.z+end*2.15;
                    box(2.88*s, 1.66, pz, .218, 3.32, .68, walnut);
                    for (let i=-2; i<=2; i++) box(3*s, 1.66, pz+i*.134, .053, 3.32, .115, oak);
                }
                // A 7 cm pocket behind the shopfront clears the display at z=1.58.
                const xx = s * 1.99;
                box(xx, .39, 1.735, 1.61, .78, .17, ivory);
                glass(xx, 1.64, 1.7, 1.76, 1.74, .018);
                for (const dx of [1.095, 2.885]) {
                    box(s*dx, 1.265, 1.7525, .19, 2.53, .205, walnut);
                    box(s*dx, 1.265, 1.87, .145, 2.53, .04, oak);
                }
                for (const yy of [.8,2.15,2.445]) box(xx, yy, 1.7425, 1.71, .078, .185, frame);
                box(xx, 1.66, 1.71, .048, 1.68, .11, frame);
                box(xx, .768, 1.86, 1.76, .083, .32, stone);
            }
            box(0, roof.peak+.085, roof.z, .175, .12, roof.depth+.09, frame);
            for (const zz of [1.7, -3.32]) {
                // Vertical battens terminate under the pitched eaves.
                for (let i = -22; i <= 22; i++) {
                    const xx = i*.132, top = roof.peak-.056-Math.abs(xx)*roof.slope;
                    box(xx, (3.21+top)/2, zz, .132, top-3.21, .19, walnut);
                    box(xx, (3.21+top)/2, zz+Math.sign(zz)*.095, .106, top-3.21, .05, oak);
                }
                box(0, 3.22, zz, 5.97, .16, .31, frame);
            }
            // Piped canvas awning over the full storefront.
            box(0, 2.68, 2.28, 6.04, .072, 1.06, '#963f32', 0, .27);
            box(0, 2.465, 2.78, 6.04, .16, .05, '#81362f');
            box(0, 2.404, 2.81, 6.05, .022, .012, ivory);
            for (let i=-7; i<=7; i++) {
                for (const s of sides) {
                    box(i*.398+s*.039, 2.72, 2.28, .024, .008, 1.056, '#efbc89', 0, .27);
                    box(i*.398+s*.039, 2.472, 2.808, .024, .116, .008, '#efbc89');
                }
            }
            // Three suspended pendants plus concealed lighting on every shelf.
            for (const xx of [-1.16, 0, 1.16]) {
                const ceiling = roof.peak - Math.abs(xx)*roof.slope;
                round(xx, (ceiling+2.81)/2, -.92, .022, ceiling-2.81, .022, frame);
                round(xx, 2.81, -.92, .118, .12, .118, brass);
                round(xx, 2.718, -.92, .394, .106, .394, frame);
                round(xx, 2.664, -.92, .4, .021, .4, brass);
                light(xx, 2.611, -.92, .213, .086, .213, '#fff0cb');
            }

            // Capped preserves, folded seed packets and fresh produce in slatted crates.
            function jar(x, y, z, shade, height) {
                round(x,y+height*.5,z,.208,height,.208,shade);
                round(x,y+height*.51,z,.212,.092,.212,'#f4d9a5');
                round(x,y+height+.014,z,.196,.037,.196,brass);
            }
            function packet(x, y, z, shade) {
                box(x,y+.145,z,.236,.29,.117,shade);
                box(x,y+.296,z,.24,.032,.123,walnut);
                box(x,y+.15,z+.06,.148,.126,.01,ivory);
                box(x,y+.156,z+.067,.058,.058,.011,shade,0,0,.785);
            }
            function crate(x, y, z, shade) {
                box(x,y+.031,z,.702,.062,.462,walnut);
                for (const s of sides) {
                    box(x+s*.331,y+.098,z,.04,.182,.46,oak);
                    for (const h of [.064,.148]) box(x,y+h,z+s*.217,.68,.062,.031,'#d19b61');
                }
                for (let i=0; i<9; i++) {
                    const raised = i>5;
                    const xx=x+(i%3-1)*.189, zz=z+(raised?0:(i<3?.092:-.092));
                    const yy=y+(raised?.277:.142);
                    produce.push(piece(xx,yy,zz,.19,.177,.192,shade));
                    if (raised) {
                        box(xx,yy+.092,zz,.016,.062,.019,walnut);
                        box(xx+.031,yy+.105,zz,.067,.021,.042,'#658448',0,0,.27);
                    }
                }
            }
            const [cx,cz,cw,cd] = shop.counter;
            box(cx,.494,cz,cw-.12,.96,cd-.12,walnut);
            for (const s of sides) {
                for (let i=-12; i<=12; i++) box(cx+i*.12,.505,cz+s*.366,.10,.765,.031,oak);
                box(cx,.9,cz+s*.366,cw-.105,.028,.039,brass);
            }
            box(cx,.977,cz,cw,.096,cd,ivory);
            crate(cx-1.096,1.025,cz,'#c93e29');
            crate(cx-.341,1.025,cz,'#eca631');
            for (let i=0;i<2;i++) jar(cx+.215+i*.243,1.025,cz+.091,'#b45323',.242);
            // Small till with an illuminated customer display.
            box(cx+1.054,1.108,cz,.58,.166,.441,frame);
            box(cx+1.054,1.28,cz,.092,.237,.081,brass);
            box(cx+1.054,1.414,cz,.515,.323,.071,frame,0,-.16);
            box(cx+1.054,1.42,cz+.04,.46,.262,.018,'#172021',0,-.16);
            for (let digit=0;digit<3;digit++) {
                const x=cx+1.03+digit*.096;
                for (const s of sides) {
                    light(x+s*.029,1.43,cz+.052,.011,.095,.008,'#ffe6ac',0,-.16);
                    light(x,1.43+s*.05,cz+.052-s*.008,.064,.011,.008,'#ffe6ac',0,-.16);
                }
            }
            light(cx+1.077,1.381,cz+.06,.013,.013,.009,'#ffe6ac');
            box(cx+1.054,1.115,cz+.223,.49,.081,.02,'#1d2225');
            box(cx+1.054,1.119,cz+.239,.12,.016,.016,brass);

            const [sx,sz,sw,sd,sh] = shop.shelves;
            const labels = ['#cf732e','#81944c','#ba4839','#bd893e','#527681','#a25336'];
            box(sx,sh/2,sz-.242,sw,sh,.054,walnut);
            box(sx,.333,sz,sw,.646,sd,walnut);
            for (let row=0;row<=3;row++) {
                const y=.65+row*.596;
                box(sx,y,sz,sw,.068,sd,oak);
                light(sx,y-.037,sz+.186,sw-.08,.018,.042,'#ffe3a4');
            }
            for (let i=-2; i<=2; i++) box(sx+i*1.335,sh/2,sz,.067,sh,sd+.016,frame);
            for (let bay=0;bay<4;bay++) {
                const x=sx+(bay-1.5)*1.335;
                box(x,.347,sz+.268,1.22,.531,.041,oak);
                box(x,.455,sz+.298,.227,.034,.035,brass);
                for (let row=0;row<3;row++) {
                    const y=.684+row*.596;
                    for (let i=0;i<4;i++) {
                        const xx=x+(i-1.5)*.292;
                        const shade=labels[(bay+row+(i>>1))%labels.length];
                        if ((bay+row)%2) jar(xx,y,sz+.07,shade,.31+(bay%2)*.066);
                        else packet(xx,y,sz+.08,shade);
                    }
                }
            }
            for (const [dx,dz,w,d] of shop.displays) {
                box(dx,.423,dz,w-.065,.81,d-.05,walnut);
                box(dx,.833,dz,w,.065,d,oak);
                crate(dx-.385,.866,dz,dx<0?'#a3b841':'#b63a22');
                crate(dx+.385,.866,dz,dx<0?'#e9a82a':'#97b63a');
                light(dx,2.409,dz+.24,1.55,.024,.063,'#ffe5b1');
            }
            // Both window boxes share one opaque, double-sided mesh. The same
            // folded strip makes arching leaves and the cupped petals.
            const positions = [], colors = [];
            function face(p,q,r,shade) {
                positions.push(...p,...q,...r);
                const rgb = tint(shade);
                for (let i=0;i<3;i++) colors.push(rgb.r,rgb.g,rgb.b);
            }
            function blade(base,angle,length,rise,bow,width,shade) {
                const [x,y,z]=base, u=Math.sin(angle), v=Math.cos(angle);
                const mid=[x+u*length*.58,y+rise*.61+bow,z+v*length*.58];
                const tip=[x+u*length,y+rise,z+v*length];
                for (const s of sides) {
                    const edge=[mid[0]+s*v*width,mid[1]-width*.32,mid[2]-s*u*width];
                    const end=[x+u*length*.87+s*v*width*.63,y+rise*.88+bow*.48,z+v*length*.87-s*u*width*.63];
                    face(base,edge,mid,shade);
                    face(mid,edge,end,shade);
                    face(mid,end,tip,shade);
                }
            }
            const greens=['#47754a','#77964d','#659053','#90ab64'];
            for (const [px,pz,w,d] of shop.planters) {
                box(px,.205,pz,w-.082,.388,d-.073,walnut);
                for (let i=0; i<4; i++) box(px,.074+i*.089,pz+d*.465,w-.072,.075,.05,oak);
                box(px,.41,pz,w,.068,d,frame);
                box(px,.446,pz,w-.095,.016,d-.072,'#544439');
                const seed=px<0 ? 17 : 29;
                for (let i=0;i<6;i++) {
                    const x=px+(i-2.5)*(w-.36)/5, z=pz+.045+.062*Math.sin(i*2.4+seed);
                    for (let j=0;j<15;j++) {
                        const a=j*2.4+i+seed, spread=j/15;
                        const h=.24-.204*spread+.042*noise(seed,i,j);
                        blade([x,.447,z],a,.069+.157*spread,h,.086,.036,greens[(j+i)%4]);
                    }
                    // Lower rosettes drape over the timber lip.
                    for (let j=0;j<9;j++) {
                        const t=noise(seed,i,j+18), a=j*2.4+seed;
                        const base=[x+.046*Math.cos(i*3),.447,pz+d*.305];
                        const reach=.11+.079*t;
                        const droop=reach*Math.cos(a)>d*.195 ? .14 : .075;
                        blade(base,a,reach,.105-droop*t,.068,.037,greens[(j+i+1)%4]);
                    }
                    // Heads lean toward the path and clear the projecting sill.
                    for (let k=0;k<(i%2 ? 2 : 1);k++) {
                        const dx=k ? .077 : -.028, dz=.032+.07*noise(seed,i,k+30);
                        const top=.709+.096*noise(i,seed,k)-k*.094, head=[x+dx,top,z+dz];
                        const shade=['#fff3d7','#ee805b','#ffc75e'][(i+(px<0 ? 1 : 2))%3];
                        const rim=a=>[head[0]+.021*Math.sin(a),top+.007-.01*Math.cos(a),head[2]+.021*Math.cos(a)];
                        for (let j=0;j<6;j++) {
                            const a=j*Math.PI/3+seed+i;
                            blade(head,a,.066,.019-Math.cos(a)*.03,.004,.021,shade);
                            face([head[0],top+.023,head[2]],rim(a),rim(a+Math.PI/3),'#d88b20');
                        }
                        for (const [u,v] of [[.007,0],[0,.007]]) {
                            const a=[x-u,.447,z-v], b=[head[0]+u,top,head[2]+v];
                            face(a,[x+u,.447,z+v],b,greens[0]);
                            face(a,b,[head[0]-u,top,head[2]-v],greens[0]);
                        }
                    }
                }
            }
            const garden=new THREE.BufferGeometry();
            garden.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
            garden.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
            garden.computeVertexNormals();
            root.add(new THREE.Mesh(garden,leafMaterial));
            // A shallow walnut case and a brass lip around the recessed enamel.
            const signY = 3.46, signW = 1.52, signH = .57;
            box(0,signY,1.887,signW+.156,signH+.156,.126,walnut);
            box(0,signY,1.965,signW+.098,signH+.098,.038,frame);
            for (const side of sides) {
                box(0,signY+side*(signH/2+.009),1.988,signW+.036,.018,.026,brass);
                box(side*(signW/2+.009),signY,1.988,.018,signH,.026,brass);
            }
            assemble(root,'box',panels,solid);
            assemble(root,'ring',rounds,solid);
            assemble(root,'fruit',produce,solid);
            assemble(root,'box',lamps,glow,false);
            const glazing = new THREE.MeshBasicMaterial({transparent:true,opacity:.16,depthWrite:false});
            assemble(root,'box',panes,glazing,false);
            const shopDoor = createShopDoor(root,shop,glazing,frame,brass);

            const canvas = document.createElement('canvas');
            canvas.width = 512;
            canvas.height = 192;
            const paint = canvas.getContext('2d');
            const enamel = paint.createLinearGradient(0,0,0,canvas.height);
            enamel.addColorStop(0,'#222627');
            enamel.addColorStop(.16,'#343b3d');
            enamel.addColorStop(1,'#262b2e');
            paint.fillStyle = enamel;
            paint.fillRect(0,0,canvas.width,canvas.height);
            paint.font = '600 124px "PingFang SC", "Microsoft YaHei", sans-serif';
            paint.textAlign = 'center';
            // Centre the ink itself so platform-specific ascenders don't shift the name.
            const name = '商店';
            const ink = paint.measureText(name);
            const baseline = (canvas.height + (ink.actualBoundingBoxAscent ?? 109) -
                (ink.actualBoundingBoxDescent ?? 10)) / 2;
            for (let i=0; i<name.length; i++) {
                const x = canvas.width/2 + (i-.5)*166;
                paint.fillStyle = '#121617';
                paint.fillText(name[i],x,baseline+6);
                paint.fillStyle = '#b58854';
                paint.fillText(name[i],x,baseline+3);
                paint.fillStyle = '#fff1d3';
                paint.fillText(name[i],x,baseline);
            }
            const map = new THREE.CanvasTexture(canvas);
            map.encoding = THREE.sRGBEncoding;
            const sign = new THREE.Mesh(new THREE.PlaneGeometry(signW,signH), new THREE.MeshLambertMaterial({
                map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: .38
            }));
            sign.receiveShadow = true;
            sign.position.set(0,signY,1.99);
            root.add(sign);
            return { shop: root, shopDoor };
        }

        const fountain = createFountain(terrain.fountain);
        const { shop, shopDoor } = createShop(terrain.shop);
        const pavilion=createPavilion(terrain.pavilion);
        const pavilionBounds=new THREE.Box3().setFromCenterAndSize(
            new THREE.Vector3(terrain.pavilion.x,4,terrain.pavilion.z),new THREE.Vector3(7.55,4.52,7.42));
        const [left, back, right, front] = terrain.shop.bounds;
        const shopBounds = new THREE.Box3(new THREE.Vector3(left, terrain.shop.y-.03, back),
            new THREE.Vector3(right, terrain.shop.top, front));
        const fountainBounds = new THREE.Box3().setFromCenterAndSize(
            new THREE.Vector3(terrain.fountain.x, 3.04, terrain.fountain.z), new THREE.Vector3(5.1, 2.5, 5.1));
        return {
            groves, shop, shopDoor, fountain, pavilion,
            update(frustum, shadows) {
                for (const { root, bounds } of groves) {
                    root.visible = shadows || frustum.intersectsBox(bounds);
                }
                pavilion.visible = shadows || frustum.intersectsBox(pavilionBounds);
                shop.visible = shadows || frustum.intersectsBox(shopBounds);
                fountain.root.visible = shadows || frustum.intersectsBox(fountainBounds);
                if (fountain.root.visible) fountain.updateIce();
            },
            animate(time) {
                if (fountain.root.visible) fountain.setWater(time);
            }
        };
    };
})();
