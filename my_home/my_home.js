(() => {
    'use strict';

    const page = document.getElementById('my-home-page');
    const ui = (selector) => page.querySelector(selector);
    const assetVersion = '1.75.38';
    const directory = new URL('.', document.currentScript.src);
    const assetUrl = (file, version = assetVersion) => new URL(`${file}?v=${version}`, directory).href;
    const gpuWarmupFrames = 8;
    const overviewDistance = 188;
    const minimumZoom = .82;
    const overviewPose = { x: -.25, y: .15, z: -.3, angle: .51, tilt: .49 };
    const palette = {
        sand: ['#cbb38a', '#d5bd93', '#c9af86'],
        stone: ['#677d84', '#71878c', '#5d737d', '#587580'],
        plank: ['#bc8c58', '#c69b5d', '#b68651']
    };
    const tileStyles = {
        grass: 'turf', sand: 'sand', stone: 'rock', plank: 'boards'
    };
    const faceVectors = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    const turfLighting = [0.76, 0.71, 1, 0.54, 0.81, 0.76];
    const keyOf = (x, y, z) => `${x},${y},${z}`;
    const coordinates = (key) => key.split(',').map(Number);
    const limit = (value, min, max) => Math.max(min, Math.min(max, value));
    const hasDialog = () => Boolean(ui('dialog[open]'));
    const { rotateLandscape, isOpen, showLoading } = window.MyHomeEntry;
    const noise = (x, y, z) => {
        const hash = Math.imul(x + 307, 73856093) ^ Math.imul(y + 191, 19349663) ^ Math.imul(z + 89, 83492791);
        return ((hash ^ Math.imul(hash, 2246822519)) >>> 0) / 4294967296;
    };
    function loadModel(THREE, buffer) {
        const model = new THREE.Group();
        const data = new DataView(buffer);
        if (!data.byteLength) throw new Error('家园模型为空');
        let offset = 0;
        for (const surface of ['opaque', 'unlit', 'glass', 'polished']) {
            if (offset >= data.byteLength) break;
            const count = data.getUint32(offset, true);
            const faces = data.getUint32(offset + 4, true);
            offset += 8;
            const IndexArray = count <= 65536 ? Uint16Array : Uint32Array;
            const bytes = faces * IndexArray.BYTES_PER_ELEMENT;
            if (offset + count * 12 + bytes > data.byteLength) throw new Error('家园模型不完整');
            const vertices = new Float32Array(count * 9);
            for (let index = 0; index < count; index++, offset += 12) {
                for (let axis = 0; axis < 3; axis++) {
                    vertices[index * 9 + axis] = data.getInt16(offset + axis * 2, true) / 2048;
                    vertices[index * 9 + 3 + axis] = data.getInt8(offset + 6 + axis) / 127;
                    vertices[index * 9 + 6 + axis] = data.getUint8(offset + 9 + axis) / 255;
                }
            }
            const interleaved = new THREE.InterleavedBuffer(vertices, 9);
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(interleaved, 3, 0));
            geometry.setAttribute('normal', new THREE.InterleavedBufferAttribute(interleaved, 3, 3));
            geometry.setAttribute('color', new THREE.InterleavedBufferAttribute(interleaved, 3, 6));
            // A preceding 16-bit index group can leave the next group unaligned.
            geometry.setIndex(new THREE.BufferAttribute(new IndexArray(buffer.slice(offset, offset + bytes)), 1));
            offset += bytes;
            const materials = {
                opaque: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .54, metalness: .14 }),
                polished: () => polishedShell(THREE),
                unlit: () => new THREE.MeshBasicMaterial({ vertexColors: true }),
                glass: () => new THREE.MeshBasicMaterial({
                    vertexColors: true, transparent: true, opacity: .24, depthWrite: false, side: THREE.DoubleSide
                })
            };
            const material = materials[surface]();
            const mesh = new THREE.Mesh(geometry, material);
            mesh.castShadow = mesh.receiveShadow = surface === 'opaque' || surface === 'polished';
            if (surface === 'glass') mesh.renderOrder = 4;
            model.add(mesh);
        }
        return model;
    }

    function polishedShell(THREE) {
        const material = new THREE.MeshPhongMaterial({
            vertexColors: true, color: 0xdadada, specular: 0x0b0b0b, shininess: 74
        });
        // A soft reflection of the cabin windows. Reuse the room lighting so it
        // fades at night, without a capture pass or an environment texture.
        material.onBeforeCompile = shader => {
            shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', `
                #include <aomap_fragment>
                vec3 eye = normalize(vViewPosition);
                vec3 ray = inverseTransformDirection(reflect(-eye, normal), viewMatrix);
                float rim = pow(1.0 - saturate(dot(eye, normal)), 4.0);
                // Window light above the desk and a softer bounce off its surface.
                float pane = 1.0 - smoothstep(0.12, 0.28, abs(abs(ray.x) - 0.40));
                float sky = 1.0 - smoothstep(0.045, 0.155, abs(ray.y - 0.42));
                float bounce = 1.0 - smoothstep(0.018, 0.14, abs(ray.y + 0.38 - ray.x * 0.12));
                float sheen = (0.060 + rim * 0.13) * sky * pane + 0.03 * bounce;
                reflectedLight.indirectSpecular += irradiance * RECIPROCAL_PI * (0.003 + 0.08 * rim + sheen);
            `);
        };
        return material;
    }

    function addMonitorReflection(THREE, house) {
        // Approximate the side window in the glass with one surface and no second scene render.
        const material = new THREE.ShaderMaterial({
            uniforms: { houseOrigin: { value: house.position } },
            transparent: true,
            depthWrite: false,
            vertexShader: `
                varying vec3 roomPoint;
                varying vec2 panelUv;
                uniform vec3 houseOrigin;
                void main() {
                    vec4 worldPoint = modelMatrix * vec4(position, 1.0);
                    roomPoint = worldPoint.xyz - houseOrigin;
                    panelUv = uv;
                    gl_Position = projectionMatrix * viewMatrix * worldPoint;
                }
            `,
            fragmentShader: `
                varying vec3 roomPoint;
                varying vec2 panelUv;
                uniform vec3 houseOrigin;
                void main() {
                    vec3 eye = normalize(cameraPosition - houseOrigin - roomPoint);
                    vec3 ray = reflect(-eye, vec3(0.0, 0.0, 1.0));
                    vec3 hit = roomPoint + ray * ((3.87 - roomPoint.x) / max(ray.x, 0.02));
                    vec2 pane = hit.yz - vec2(1.77, -1.56);
                    float windowMask = (1.0 - smoothstep(0.54, 0.71, abs(pane.x)))
                        * (1.0 - smoothstep(0.51, 0.67, abs(pane.y))) * smoothstep(0.02, 0.12, ray.x);
                    float rails = 0.55 + 0.45 * smoothstep(0.015, 0.07, min(abs(pane.x - 0.07), abs(pane.y)));
                    float sheen = smoothstep(0.19, 1.1, panelUv.y + 0.57 * panelUv.x + 0.25 * eye.x);
                    float fresnel = pow(1.0 - clamp(eye.z, 0.0, 1.0), 3.0);
                    float opacity = (0.07 + 0.11 * fresnel) * sheen + (0.15 + 0.19 * fresnel) * windowMask * rails;
                    gl_FragColor = vec4(0.76, 0.88, 0.94, opacity);
                }
            `
        });
        const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.706, .878), material);
        glass.name = 'Monitor glass reflection';
        glass.position.set(2.06, 1.786, -3.556);
        house.add(glass);
    }

    class MyHome {
        constructor(THREE, renderer, houseOverview) {
            const viewport = ui('.my-home-viewport');
            this.THREE = THREE;
            this.terrain = window.createMyHomeWorld({ keyOf, noise });
            this.blocks = this.terrain.blocks;
            try { localStorage.removeItem('nbCubeFrontierV1'); } catch {}
            this.view = 'free';
            this.angle = overviewPose.angle;
            this.tilt = overviewPose.tilt;
            this.zoom = 1;
            this.orbitTarget = new THREE.Vector3(overviewPose.x, overviewPose.y, overviewPose.z);
            this.player = { ...this.terrain.spawn };
            this.safeGround = { x: this.player.x, y: this.player.y, z: this.player.z };
            this.keys = new Set();
            this.pointers = new Map();
            this.siteRay = new THREE.Raycaster();
            this.sitePoint = new THREE.Vector2();
            this.siteHit = new THREE.Vector3();
            this.siteBounds = ['ranch', 'shop'].map(name => {
                const { bounds: [x, z, maxX, maxZ], top } = this.terrain[name];
                return [name, new THREE.Box3(new THREE.Vector3(x, 1.99, z),
                    new THREE.Vector3(maxX, top, maxZ))];
            });
            const shop = this.terrain.shop, feeder = this.terrain.ranch.feeder;
            const hitBox = (x, y, z, w, h, d) => new THREE.Box3(
                new THREE.Vector3(x - w / 2, y, z - d / 2), new THREE.Vector3(x + w / 2, y + h, z + d / 2));
            const shopBox = ([dx, dz, width, depth, height]) =>
                hitBox(shop.x + dx, shop.y, shop.z + dz, width, height, depth);
            this.walkTargets = [
                ...window.myHomePlots.map(({x,z},i)=>['plot-'+i,hitBox(x,2,z,2.92,.53,2.1)]),
                ['shop', shopBox(shop.counter)],
                ['ranch', hitBox(feeder.x, feeder.y, feeder.z - .17, 2.14, 2.5, 1.98)]
            ];
            this.shopOccluders = shop.walls.map(shopBox);
            this.tileBatches = [];
            this.tileFrustum = new THREE.Frustum();
            this.tileProjection = new THREE.Matrix4();
            this.walkInput = { x: 0, z: 0 };
            this.meshCursor = new THREE.Object3D();
            this.color = new THREE.Color();
            this.frame = 0;
            this.gpuFrames = [];
            this.gpuWarmupRemaining = gpuWarmupFrames;
            this.lastFrame = 0;
            this.sceneTime = 0;
            this.flowTime = 0;
            this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
            this.coarsePointer = matchMedia('(pointer: coarse)');

            const scene = this.scene = new THREE.Scene();
            scene.fog = new THREE.Fog('#c1ddd2', 22, 112);
            this.overview = new THREE.OrthographicCamera(-30, 30, 26, -26, 0.1, 540);
            this.walkCamera = new THREE.PerspectiveCamera(67, 1, 0.09, 330);
            const basin = window.createMyHomeBasin(THREE, this.terrain.river);
            this.weather = window.createMyHomeWeather(THREE, scene, this.terrain, this.coarsePointer.matches, basin);
            this.sky = window.createMyHomeSky(THREE, scene, this.weather.state);
            this.walkCamera.rotation.order = 'YXZ';
            this.tileGeometry = new THREE.BoxGeometry();
            this.tileMaterials = Object.fromEntries([...new Set(Object.values(tileStyles))]
                .map(style => [style, new THREE.MeshLambertMaterial({
                    map: this.createTileTexture(style), vertexColors: true
                })]));
            this.solidMaterial = new THREE.MeshLambertMaterial({ map: this.createTileTexture('plain') });
            this.worldTiles = new THREE.Group();
            scene.add(this.worldTiles);
            const light = new THREE.HemisphereLight('#eaf7fb', '#9b8c79', 1.04);
            scene.add(light);
            const sun = new THREE.DirectionalLight('#fff1da', 0.91);
            sun.position.set(-22, 48, 21);
            sun.castShadow = true;
            const shadowSize = Math.min(renderer.capabilities.maxTextureSize, this.coarsePointer.matches ? 1024 : 1536);
            sun.shadow.mapSize.set(shadowSize, shadowSize);
            Object.assign(sun.shadow.camera, { left: -56, right: 65, top: 54, bottom: -46, near: 1, far: 138 });
            sun.shadow.normalBias = 0.018;
            sun.shadow.bias = -0.00018;
            scene.add(sun);

            const position = this.terrain.house;
            this.houseFar = houseOverview || this.createHouseShell();
            this.hasHouseOverview = Boolean(houseOverview);
            this.houseFar.position.set(position.x, position.y, position.z);
            scene.add(this.houseFar);
            const lamp = new THREE.PointLight('#ffd699', .62, 6.4);
            lamp.position.set(this.terrain.house.x + 3.36, 3.91, this.terrain.house.z - .44);
            scene.add(lamp);
            const pendants = [[-2.02, -.92], [1.56, 1.2]].map(([x, z]) => {
                const pendant = new THREE.PointLight('#ffe6c5', .34, 5.4);
                pendant.position.set(position.x + x, position.y + 2.36, position.z + z);
                scene.add(pendant);
                return pendant;
            });
            const paths = window.createMyHomePaths(THREE, this.terrain);
            scene.add(paths.streetLamps);
            this.weather.coat(paths.streetLamps, true);
            const railway = window.createMyHomeRailway(THREE, scene, this.terrain);
            const station = window.createMyHomeStation(THREE, scene, this.terrain, railway.platformHalf);
            this.doors = window.createMyHomeDoors(THREE, scene, position, station.userData.ticketDoor);
            this.train = window.createMyHomeTrain(THREE, scene, this.terrain, railway);
            this.createArchitecture();
            this.createMounds();
            this.landmarks = window.createMyHomeLandmarks(THREE, scene, this.terrain, noise, this.weather.climate, this.lampPools);
            this.clouds = window.createMyHomeClouds(THREE, scene, noise);
            this.ranch = window.createMyHomeRanch(THREE, scene, this.terrain.ranch);
            this.ranch.animate(0);
            this.fields = window.createMyHomeFields(THREE,scene);
            this.fieldBounds = new THREE.Box3(new THREE.Vector3(-10, 1, -32), new THREE.Vector3(10, 7, -19));
            this.ranchBounds = new THREE.Box3(new THREE.Vector3(-43, 1, -18), new THREE.Vector3(-15, 10, 16));
            this.inventory = window.createMyHomeInventory(ui('.my-home-harvest'), (...args)=>this.manage(...args));
            this.management = window.createMyHomeManagement(page, (action, id, quantity) => this.manage(action, id, quantity));
            this.renderer = renderer;
            this.gl = renderer.getContext();
            renderer.outputEncoding = THREE.sRGBEncoding;
            renderer.setClearColor(0x000000, 0);
            renderer.shadowMap.enabled = true;
            renderer.shadowMap.type = THREE.PCFSoftShadowMap;
            renderer.shadowMap.autoUpdate = false;
            this.canvas = renderer.domElement;
            this.cameraPath = window.createMyHomeCamera(this, overviewDistance);
            this.canvas.setAttribute('aria-label', '我的家园三维场景');
            this.canvas.tabIndex = 0;
            viewport.append(this.canvas);
            this.refreshTiles();
            this.valley = window.createMyHomeValley(THREE, scene, this.terrain, sun, light, this.coarsePointer.matches, paths, this.weather.surface, this.weather.climate, railway, this.train, basin);
            this.water = window.createMyHomeWater(THREE, scene, this.terrain, noise, this.coarsePointer.matches, this.weather.climate, this.weather.state, this.valley, basin);
            this.heat = window.createMyHomeHeat(THREE, scene, this.terrain, this.valley, basin, this.coarsePointer.matches);
            this.weather.coat(this.houseFar, true);
            for (const root of [this.landmarks.shop, this.ranch.root]) this.weather.coat(root);
            for (const root of [this.fields.root, this.worldTiles, this.landmarks.fountain.root, this.landmarks.pavilion, station, railway.root, this.train.root]) this.weather.coat(root, true);
            for (const { root } of this.landmarks.groves) this.weather.coat(root, true);
            this.daylight = window.createMyHomeDaylight({
                setStationHour: station.userData.setHour,
                THREE, page, scene, sun, ambient: light, lamps: [lamp, ...pendants],
                clouds: this.clouds, lanterns: this.lanterns, streetLights: this.streetLights,
                skyRenderer: this.sky, water: this.water, weather: this.weather, lampPools: this.lampPools, reducedMotion: this.reducedMotion,
                invalidateShadows: () => { this.shadowPending = true; },
                repaint: () => { this.environmentDirty = true; }
            });
            this.controls = window.createMyHomeControls(page, () => this.clearInputs(), () => this.canWalk(), () => this.jump());
            this.bindEvents();
        }

        createHouseShell() {
            const { THREE } = this;
            const house = new THREE.Group();
            const wall = new THREE.MeshLambertMaterial({color:'#cbb594'});
            const roof = new THREE.MeshLambertMaterial({color:'#343c42'});
            const add = (material, x, y, z, w, h, d, tilt = 0) => {
                const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
                mesh.position.set(x, y, z);
                mesh.rotation.z = tilt;
                mesh.castShadow = mesh.receiveShadow = true;
                house.add(mesh);
            };
            for (const x of [-5.9, 3.9]) add(wall, x, 2.1, -.75, .2, 4.2, 7.5);
            add(wall, -1, 2.4, -4.4, 9.8, 4.8, .2);
            add(wall, -3.46, 2.55, 2.9, 5.08, 5.1, .2);
            add(wall, 2.46, 1.54, 2.9, 3.08, 3.08, .2);
            for (const [x,y,z,w,d,h] of this.terrain.house.slabs) add(wall, x, y, z, w, h, d);
            add(roof, -4.25, 6.29, -.6, 4.83, .18, 8.9, .346);
            add(roof, 1.25, 5.54, -.6, 7.22, .18, 8.9, -.448);
            return house;
        }

        installHouse(house, near) {
            const { x, y, z } = this.terrain.house;
            house.position.set(x, y, z);
            if (near) {
                addMonitorReflection(this.THREE, house);
                const lcd=window.createMyHomeDisplay(this.THREE);
                lcd.set('25°C');
                const width=.44, height=.104, map=lcd.material.map;
                // Keep the digits at their original aspect. Clamp the black margins
                // across the unused ends of the wider display.
                map.repeat.x=width*map.image.height/(height*map.image.width);
                map.offset.x=(1-map.repeat.x)/2;
                const panel=new this.THREE.Mesh(new this.THREE.PlaneGeometry(width,height),lcd.material);
                panel.name='Air conditioner setpoint';
                panel.position.set(-5.10,4.39,2.14483);
                panel.rotation.y=5*Math.PI/6;
                house.add(panel);
                house.visible = false;
                this.houseNear = house;
            } else {
                this.scene.remove(this.houseFar);
                this.houseFar.traverse(piece => {
                    piece.geometry?.dispose();
                    piece.material?.dispose();
                });
                this.houseFar = house;
                this.hasHouseOverview = true;
            }
            this.weather.coat(house, true);
            if (near) this.updateMirror = window.createMyHomeMirror(this.THREE, this.scene, house, this.coarsePointer.matches);
            this.scene.add(house);
            this.shadowPending = true;
            this.environmentDirty = true;
        }

        loadHouseDetails() {
            const current = visit;
            if (!isCurrent(current) || current.details || (this.houseNear && this.hasHouseOverview)) return;
            const files = [];
            if (!this.hasHouseOverview) files.push(['my_home_house_overview.bin', false]);
            if (!this.houseNear) files.push(['my_home_house.bin', true]);
            current.details = Promise.allSettled(files.map(async ([file, near]) => {
                const house = await retryHomeResource(async retry => {
                    const data = await fetchHouseData(file, 12000, retry);
                    if (isCurrent(current)) return loadModel(window.THREE, data);
                });
                if (house && isCurrent(current)) this.installHouse(house, near);
            })).finally(() => { current.details = null; });
        }

        createTileTexture(style) {
            const { THREE } = this;
            // Sample different windows of a single grain map per material.
            const size = style === 'plain' ? 32 : 128;
            const grain = {
                plain: (x, y, speck) => 235 + 20 * speck,
                turf: (x, y, speck) => {
                    const tuft = noise(x >> 2, 73, y >> 2);
                    const patch = Math.sin(x * .17 + Math.sin(y * .13)) * Math.cos(y * .21);
                    const blade = noise((x + (y >> 1)), 51, y >> 1);
                    return 213 + 13 * patch + 17 * tuft + 19 * speck + 22 * blade - (blade < .18 ? 16 : 0);
                },
                sand: (x, y, speck) => 223 + 22 * speck + 16 * noise(x >> 1, 72, y >> 1) +
                    ((y + Math.floor(1.8 * Math.sin(x / 6))) % 8 === 0 ? -18 : 0),
                rock: (x, y, speck) => {
                    const row = y >> 3;
                    const split = (x + row * 5) % 13;
                    const grain = noise(Math.floor((x + row * 5) / 13), 47, row);
                    const fracture = y % 8 === 0 && split > 2 || split === 0 && y % 8 < 5;
                    return 225 + 20 * grain + speck * 12 - (fracture ? 26 : 0);
                },
                boards: (x, y, speck) => {
                    const board = Math.floor(y / 8);
                    const split = (x + board * 11) % 23;
                    const line = (y + Math.floor(Math.sin(x / 5))) % 4 === 1;
                    return 247 + speck * 8 - (y % 8 === 0 || split === 0 ? 34 : line ? 16 : 0);
                }
            }[style];
            const pixels = new Uint8Array(size * size * 4);
            for (let i = 0; i < size * size; i++) {
                const x = i % size;
                const y = Math.floor(i / size);
                const brightness = limit(Math.round(grain(x, y, noise(x, 34, y))), 0, 255);
                pixels.set([brightness, brightness, brightness, 255], i * 4);
            }
            const texture = new THREE.DataTexture(pixels, size, size);
            texture.magFilter = style === 'turf' ? THREE.LinearFilter : THREE.NearestFilter;
            texture.minFilter = THREE.LinearMipmapLinearFilter;
            texture.generateMipmaps = true;
            texture.needsUpdate = true;
            return texture;
        }

        buildTileMesh(tiles, style) {
            const { THREE } = this;
            const { position, uv } = this.tileGeometry.attributes;
            const positions = [], normals = [], colors = [], uvs = [], indices = [];
            const terrain = style === 'sand';
            for (const [x, y, z, type, visibleFaces] of tiles) {
                const shades = palette[type];
                this.color.set(shades[Math.floor(noise(x, y, z) * shades.length)]).convertSRGBToLinear();
                const grain = noise(z, y + 83, x);
                for (const face of visibleFaces) {
                    const normal = faceVectors[face];
                    const light = terrain ? turfLighting[face] : 1;
                    const index = positions.length / 3;
                    const span = 36;
                    const startU = Math.floor(noise(x, y + face * 31, z) * (128-span));
                    const startV = Math.floor(noise(z, y + face * 17 + 52, x) * (128-span));
                    const first = face * 4;
                    for (let corner = first; corner < first + 4; corner++) {
                        positions.push(x + .5 + position.getX(corner), y + .5 + position.getY(corner),
                            z + .5 + position.getZ(corner));
                        normals.push(...normal);
                        colors.push(this.color.r * light, this.color.g * light, this.color.b * light);
                        const u = uv.getX(corner), v = uv.getY(corner);
                        if (style === 'plain') uvs.push(u,v);
                        else uvs.push((startU + (grain < .5 ? 1-u : u)*span)/128,
                            (startV + (grain > .65 ? 1-v : v)*span)/128);
                    }
                    indices.push(index, index + 2, index + 1, index + 2, index + 3, index + 1);
                }
            }
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
            geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
            geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
            geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
            geometry.setIndex(indices);
            const mesh = new THREE.Mesh(geometry, this.tileMaterials[style]);
            mesh.frustumCulled = false;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            return mesh;
        }

        refreshTiles() {
            const chunks = new Map();
            for (const [key, type] of this.blocks) {
                const [x, y, z] = coordinates(key);
                // Draw only exposed faces. Covered cells remain in the collision grid.
                const visible = [];
                for (const [face, [dx, dy, dz]] of faceVectors.entries()) {
                    if (dy >= 0 && !this.blocks.has(keyOf(x + dx, y + dy, z + dz))) visible.push(face);
                }
                if (!visible.length) continue;
                const id = keyOf(Math.floor(x / 16), 0, Math.floor(z / 16));
                if (!chunks.has(id)) chunks.set(id, { groups: new Map(), box: new this.THREE.Box3() });
                const { groups, box } = chunks.get(id);
                const style = tileStyles[type];
                if (!groups.has(style)) groups.set(style, []);
                groups.get(style).push([x, y, z, type, visible]);
                box.expandByPoint(this.meshCursor.position.set(x, y, z));
                box.expandByPoint(this.meshCursor.position.set(x + 1, y + 1.4, z + 1));
            }
            for (const { groups, box } of chunks.values()) {
                const chunk = new this.THREE.Group();
                for (const [style, tiles] of groups) {
                    chunk.add(this.buildTileMesh(tiles, style));
                }
                const flecks=[];
                for(const style of ['sand','rock']) for(const [x,y,z] of groups.get(style) || []) {
                    if(y<1 || this.blocks.has(keyOf(x,y+1,z)) || this.terrain.structure.has(keyOf(x,y+1,z))) continue;
                    // Sparse clusters of fine relief, with the tile grain showing between them.
                    const u=noise(x,71,z),v=noise(x,83,z);
                    if(noise(x,67,z)>.65) continue;
                    const color=style==='sand'?'#ceb886':'#89877f';
                    for(let k=0;k<2;k++) {
                        const t=noise(x,95+k,z);
                        flecks.push({x:x+.11+.74*u+k*.048,y:y+1.002,z:z+.12+.76*v+k*.023,
                            width:.028+.031*t,height:.012+.016*t,depth:.027+.018*u,color});
                    }
                }
                if(flecks.length) chunk.add(this.pieceMesh(flecks,this.solidMaterial));
                this.worldTiles.add(chunk);
                this.tileBatches.push({ chunk, box });
            }
            this.shadowPending = true;
        }

        pieceMesh(pieces, material, castShadow = false, geometry = this.tileGeometry) {
            const mesh = new this.THREE.InstancedMesh(geometry, material, pieces.length);
            const cursor = this.meshCursor;
            pieces.forEach(({ x, y, z, width, height, depth, color, rotation = 0, tilt = 0 }, index) => {
                cursor.position.set(x, y, z);
                cursor.scale.set(width, height, depth);
                cursor.rotation.set(0, rotation, tilt);
                cursor.updateMatrix();
                mesh.setMatrixAt(index, cursor.matrix);
                mesh.setColorAt(index, this.color.set(color).convertSRGBToLinear());
            });
            cursor.scale.setScalar(1);
            cursor.rotation.set(0, 0, 0);
            mesh.frustumCulled = false;
            mesh.castShadow = castShadow;
            mesh.receiveShadow = castShadow;
            this.scene.add(mesh);
            return mesh;
        }

        createArchitecture() {
            const { THREE } = this;
            const areas = new Map();
            const point = new THREE.Vector3();
            for (const piece of this.terrain.details) {
                const { x, y, z, width, height, depth, rotation = 0, tilt = 0 } = piece;
                const key = keyOf(Math.floor(x / 24), 0, Math.floor(z / 24));
                if (!areas.has(key)) areas.set(key, { pieces: [], box: new THREE.Box3() });
                const area = areas.get(key);
                area.pieces.push(piece);
                const sin = Math.abs(Math.sin(rotation)), cos = Math.abs(Math.cos(rotation));
                const span = width * Math.abs(Math.cos(tilt)) + height * Math.abs(Math.sin(tilt));
                const halfY = (width * Math.abs(Math.sin(tilt)) + height * Math.abs(Math.cos(tilt))) / 2;
                const halfX = (span * cos + depth * sin) / 2, halfZ = (span * sin + depth * cos) / 2;
                area.box.expandByPoint(point.set(x - halfX, y - halfY, z - halfZ));
                area.box.expandByPoint(point.set(x + halfX, y + halfY, z + halfZ));
            }
            for (const { pieces, box } of areas.values()) {
                this.tileBatches.push({ chunk: this.pieceMesh(pieces, this.solidMaterial, true), box });
            }
            const glass = new this.THREE.MeshStandardMaterial({ color: '#fff2d3', roughness: .44, emissive: '#ffd79e' });
            this.lanterns = this.pieceMesh(this.terrain.lights, glass);
            this.lightSites = this.terrain.lights.filter(light => light.street);
            // Share the same nearby light budget among streets, shop and picnic table.
            this.streetLights = Array.from({ length: this.coarsePointer.matches ? 2 : 4 }, () => {
                const light = new THREE.PointLight('#ffcd87', 0, 6.8, 2);
                this.scene.add(light);
                return light;
            });
            this.lampPools = { value: 0 };
            const footprints = this.lightSites.map(({ x, y, z }) => ({
                x, y: y - 2.685, z, width: 4.2, height: 1, depth: 4.2, color: '#ffd293'
            }));
            // Keep the pool on the tabletop even outside the nearby point-light range.
            const {lamp,table}=this.terrain.pavilion;
            footprints.push({x:lamp.x,y:2.788,z:lamp.z,width:table,height:1,depth:table,color:'#ffd293'});
            const pools = this.pieceMesh(footprints, new THREE.ShaderMaterial({
                uniforms: { brightness: this.lampPools }, transparent: true, depthWrite: false,
                vertexShader: `
                    varying vec2 uvOnGround;
                    void main() {
                        uvOnGround = uv;
                        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
                    }`,
                fragmentShader: `
                    varying vec2 uvOnGround;
                    uniform float brightness;
                    void main() {
                        float distanceToLamp = length(uvOnGround - .5) * 2.;
                        gl_FragColor = vec4(.99, .70, .38, brightness * .32 * pow(max(0., 1.- distanceToLamp), 1.65));
                    }`
            }), false, new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
            pools.renderOrder = 0;
            const shop = this.terrain.shop;
            this.lightSites.push({ x: shop.x, y: shop.y + 2.68, z: shop.z - .37 });
            this.lightSites.push(lamp);
        }

        createMounds() {
            const { THREE } = this;
            const material = this.tileMaterials.turf;
            const base = new THREE.Color('#879669').convertSRGBToLinear();
            const crest = new THREE.Color('#a4ab77').convertSRGBToLinear();
            for (const mound of this.terrain.mounds) {
                const geometry = new THREE.PlaneGeometry(mound.rx * 2, mound.rz * 2, 24, 24);
                geometry.rotateX(-Math.PI / 2);
                const position = geometry.attributes.position;
                const colors = [];
                for (let i = 0; i < position.count; i++) {
                    const x = mound.x + position.getX(i), z = mound.z + position.getZ(i);
                    const rise = this.terrain.moundHeight(x, z);
                    position.setY(i, 1.995 + rise);
                    this.color.copy(base).lerp(crest, rise / mound.height).multiplyScalar(.94 + .10 * noise(i, 51, 12));
                    colors.push(this.color.r, this.color.g, this.color.b);
                }
                geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
                geometry.computeVertexNormals();
                const mesh = new THREE.Mesh(geometry, material);
                mesh.position.set(mound.x, 0, mound.z);
                mesh.castShadow = mesh.receiveShadow = true;
                this.scene.add(mesh);
            }
        }

        notify(text) {
            const message = ui('.my-home-message');
            clearTimeout(this.messageTimer);
            message.textContent = text;
            message.hidden = false;
            this.messageTimer = setTimeout(() => { message.hidden = true; }, 3000);
        }

        blocked(x, y, z) {
            if (this.valley.blocked(x, y, z) || this.train.blocked(x, y, z)) return true;
            if (this.doors.blocked(x, y, z) || this.landmarks.shopDoor.blocked(x, y, z) || y < this.water.floorAt(x,z)) return true;
            const hill = this.terrain.moundHeight(x, z);
            if ((hill > 0 && y < 2 + hill) || y < this.terrain.stairHeight(x, z, y)) return true;
            const head = y + 1.66;
            if (head > 4.1 && this.terrain.overhead.some(slab => {
                if (x + .26 <= slab.x || x - .26 >= slab.maxX || z + .26 <= slab.z || z - .26 >= slab.maxZ) return false;
                const near = slab.bottom + (Math.max(z - .26, slab.z) - slab.centerZ) * slab.slope;
                const far = slab.bottom + (Math.min(z + .26, slab.maxZ) - slab.centerZ) * slab.slope;
                const left = slab.slopeX ? (Math.max(x - .26, slab.x) - slab.centerX) * slab.slopeX : 0;
                const right = slab.slopeX ? (Math.min(x + .26, slab.maxX) - slab.centerX) * slab.slopeX : 0;
                return head > Math.min(near, far) + Math.min(left, right) &&
                    y < Math.max(near, far) + Math.max(left, right) + slab.thickness;
            })) return true;
            if (head > 2 && this.terrain.furniture.some(item => y < 2 + item.height &&
                x + .26 > item.x && x - .26 < item.maxX && z + .26 > item.z && z - .26 < item.maxZ)) return true;
            if (this.terrain.railColliders.some(rail =>
                x + .26 > rail.x && x - .26 < rail.maxX && z + .26 > rail.z && z - .26 < rail.maxZ &&
                y < rail.deck(x) + .94 && head > rail.deck(x))) {
                return true;
            }
            if (y < 2.97 && head > 2.13 && Math.abs(x - this.terrain.ranch.x) < 13 && Math.abs(z - this.terrain.ranch.z) < 16 &&
                this.terrain.fenceSegments.some(rail => {
                    const t = limit(((x - rail.x) * rail.dx + (z - rail.z) * rail.dz) / rail.lengthSquared, 0, 1);
                    return (x - rail.x - rail.dx * t) ** 2 + (z - rail.z - rail.dz * t) ** 2 < .35 ** 2;
                })) return true;
            for (let ix = Math.floor(x - 0.26); ix <= Math.floor(x + 0.26); ix++) {
                for (let iz = Math.floor(z - 0.26); iz <= Math.floor(z + 0.26); iz++) {
                    for (let iy = Math.floor(y + 0.001); iy <= Math.floor(head); iy++) {
                        const key = keyOf(ix, iy, iz);
                        if (this.blocks.has(key) || this.terrain.structure.has(key)) return true;
                    }
                }
            }
            return false;
        }

        jump() {
            if (this.player.grounded && this.view === 'walk' && !this.cameraMove) {
                this.airVelocity = this.walkVelocity();
                this.player.vy = 7.5;
                this.player.grounded = false;
                this.player.jumping = true;
            }
        }

        home() {
            this.player = { ...this.terrain.spawn };
            this.orbitTarget.set(overviewPose.x, overviewPose.y, overviewPose.z);
            this.angle = overviewPose.angle;
            this.tilt = overviewPose.tilt;
            this.zoom = 1;
        }

        rememberGround() {
            const { x, y, z, grounded } = this.player;
            if (!grounded || y < 1.99 || y > 2.85) return;
            if (Math.abs(y - this.safeGround.y) < .015 &&
                (x - this.safeGround.x) ** 2 + (z - this.safeGround.z) ** 2 < .12 ** 2) return;
            for (const dx of [-.41, .41]) for (const dz of [-.41, .41]) {
                if (!Number.isFinite(this.valley.heightAt(x + dx, z + dz))) return;
            }
            this.safeGround = { x, y, z };
        }

        move(dt) {
            const player = this.player;
            // A player already wading when the surface freezes must not be
            // trapped inside it. Thawing releases support through normal gravity.
            const support = this.water.floorAt(player.x,player.z);
            if (player.y < support && !this.blocked(player.x,support+.002,player.z)) {
                player.y = support+.002;
                player.vy = 0;
                player.grounded = true;
                player.jumping = false;
            }
            this.moveHorizontally(dt, player.jumping ? this.airVelocity : this.walkVelocity());
            if (!player.vy && player.grounded && this.blocked(player.x, player.y - .02, player.z)) {
                this.rememberGround();
                return;
            }
            player.vy = Math.max(-17, player.vy - 21.5 * dt);
            const nextY = player.y + player.vy * dt;
            if (this.blocked(player.x, nextY, player.z)) {
                // Resolve contact at the ceiling or floor before clearing vertical velocity.
                let solid = nextY;
                let clear = player.y;
                for (let i = 0; i < 7; i++) {
                    const middle = (solid + clear) / 2;
                    if (this.blocked(player.x, middle, player.z)) solid = middle;
                    else clear = middle;
                }
                player.y = clear;
                player.grounded = player.vy <= 0;
                if (player.grounded) player.jumping = false;
                player.vy = 0;
            } else {
                player.y = nextY;
                player.grounded = false;
            }
            if (player.y < -5) {
                Object.assign(player, this.safeGround, { vy: 0, jumping: false, grounded: false });
                this.clearInputs();
                this.notify('已回到最近的安全落脚点');
            }
        }

        walkVelocity() {
            const { yaw } = this.player;
            const direction = this.controls.direction;
            const x = Number(this.keys.has('KeyD') || this.keys.has('ArrowRight')) -
                Number(this.keys.has('KeyA') || this.keys.has('ArrowLeft')) + this.walkInput.x + direction.x;
            const z = Number(this.keys.has('KeyS') || this.keys.has('ArrowDown')) -
                Number(this.keys.has('KeyW') || this.keys.has('ArrowUp')) + this.walkInput.z + direction.z;
            const speed = 7 / Math.max(1, Math.hypot(x, z));
            return [(x * Math.cos(yaw) + z * Math.sin(yaw)) * speed,
                (z * Math.cos(yaw) - x * Math.sin(yaw)) * speed];
        }

        moveHorizontally(dt, [vx, vz]) {
            const player = this.player;
            const nextX = player.x + vx * dt, nextZ = player.z + vz * dt;
            const stepTo = (x, z) => {
                const rise = this.terrain.moundHeight(x, z);
                const floor = this.valley.heightAt(x, z, player.y);
                const stairs = this.terrain.stairHeight(x, z, player.y);
                const water = this.water.floorAt(x,z);
                const slopeY = Math.max(rise ? 2 + rise : -Infinity, floor, stairs, water);
                // Maintain foot contact on the descent and at both ends of a deck.
                const onBridge = floor === slopeY && (this.terrain.boardwalk.contains(x,z,.18) ||
                    this.terrain.bridges.some(b => x >= b.start-.18 && x <= b.end+.18 && Math.abs(z-b.z) <= b.halfWidth));
                const y = player.grounded && (slopeY > player.y || stairs === slopeY || onBridge || water === slopeY || player.y <= 2.01 && slopeY < 2) && Math.abs(slopeY - player.y) <= .24
                    ? slopeY + .002 : player.y;
                if (!this.blocked(x, y, z)) {
                    player.x = x;
                    player.y = y;
                    player.z = z;
                }
            };
            if (nextX !== player.x) stepTo(nextX, player.z);
            if (nextZ !== player.z) stepTo(player.x, nextZ);
        }

        updateCamera(time = performance.now(), prepare = false) {
            if (this.view === 'walk' || prepare || this.cameraMove) {
                const { x, y, z, yaw, pitch } = this.player;
                this.walkCamera.position.set(x, y + 1.52, z);
                this.walkCamera.rotation.set(pitch, yaw, 0);
            }
            if (this.view === 'free' || prepare || this.cameraMove) {
                const aspect = this.aspect || 1;
                // Bound both portrait and ultrawide footprints, including the low-angle
                // view. The near corners stay above the ground even at full pan.
                const span = Math.min(61, 88 / aspect, Math.max(29.8, 46 / aspect) / this.zoom);
                const tilt = Math.max(this.tilt, .32, Math.asin(span / 96));
                this.cameraUnitsPerPixel = span * 2 / this.viewportHeight;
                Object.assign(this.overview, {
                    left: -span * aspect, right: span * aspect,
                    top: span, bottom: -span
                });
                this.overview.updateProjectionMatrix();
                const radius = overviewDistance * Math.cos(tilt);
                this.overview.position.set(
                    this.orbitTarget.x + Math.sin(this.angle) * radius,
                    this.orbitTarget.y + Math.sin(tilt) * overviewDistance,
                    this.orbitTarget.z + Math.cos(this.angle) * radius
                );
                this.overview.lookAt(this.orbitTarget);
            }
            const target = this.view === 'walk' ? this.walkCamera : this.overview;
            target.updateMatrixWorld();
            let camera = target;
            if (this.cameraMove) {
                const move = this.cameraMove;
                const phase = Math.max(0, (time - move.start) / move.duration);
                if (phase >= 1 || this.reducedMotion.matches) {
                    this.finishCameraMove();
                } else {
                    camera = this.cameraPath.camera(move, phase);
                    if (camera !== target) camera.updateMatrixWorld();
                }
            }
            const headings = ['北', '西北', '西', '西南', '南', '东南', '东', '东北'];
            const rotation = camera.matrixWorld.elements;
            const direction = (Math.round(Math.atan2(rotation[8], rotation[10]) / (Math.PI / 4)) % 8 + 8) % 8;
            const label = ui('[data-bearing]');
            if (label.textContent !== headings[direction]) {
                label.textContent = headings[direction];
                label.parentElement.firstElementChild.textContent = headings[(direction + 2) % 8];
                label.parentElement.lastElementChild.textContent = headings[(direction + 6) % 8];
            }
            return camera;
        }

        resize() {
            const wasRotated = page.hasAttribute('data-rotated');
            rotateLandscape();
            if (wasRotated !== page.hasAttribute('data-rotated')) this.clearInputs();
            const viewport = ui('.my-home-viewport');
            const { clientWidth, clientHeight } = viewport;
            if (!clientWidth || !clientHeight) return;
            this.viewportHeight = clientHeight;
            this.aspect = clientWidth / clientHeight;
            const ratioLimit = this.coarsePointer.matches ? 1.65 : this.view === 'walk' ? 1.5 : 1.55;
            const pixels = this.coarsePointer.matches ? 1360000 : 1920000;
            const pixelBudget = Math.sqrt(pixels / (clientWidth * clientHeight));
            this.renderRatio = Math.min(window.devicePixelRatio || 1, ratioLimit, pixelBudget);
            this.viewportWidth = clientWidth;
            this.walkCamera.aspect = this.aspect;
            this.walkCamera.updateProjectionMatrix();
        }

        updateDrawingBuffer() {
            const width = this.viewportWidth, height = this.viewportHeight;
            const ratio = this.renderRatio * (this.safeGraphics ? .7 : 1);
            if (!width || !height) return false;
            if (width !== this.bufferWidth || height !== this.bufferHeight || ratio !== this.bufferRatio) {
                if (this.gpuFrames.length && this.bufferRatio !== undefined) return true;
                this.renderer.setDrawingBufferSize(width, height, ratio);
                this.bufferWidth = width;
                this.bufferHeight = height;
                this.bufferRatio = ratio;
            }
            return true;
        }

        updateLampPositions(time) {
            if (!this.lampPools.value || time < (this.nextLampPositions || 0)) return;
            this.nextLampPositions = time + 180;
            const center = this.view === 'walk' ? this.player : this.orbitTarget;
            const distance = site => (center.x - site.x) ** 2 + (center.z - site.z) ** 2;
            const nearby = this.lightSites.slice().sort((a, b) => distance(a) - distance(b));
            this.streetLights.forEach((light, i) => {
                const site = nearby[i];
                const drop = site === this.terrain.pavilion.lamp ? 0 : .22;
                light.position.set(site.x, site.y - drop, site.z);
            });
        }

        finishCameraMove() {
            this.cameraMove = null;
            delete page.dataset.cameraTransition;
        }

        setView(view) {
            if (this.view === view || this.cameraMove) return;
            if (!this.reducedMotion.matches) {
                const time = performance.now();
                this.updateCamera(time, true);
                this.cameraMove = this.cameraPath.begin(time);
                page.dataset.cameraTransition = 'true';
            }
            this.releaseMouse();
            this.view = view;
            page.dataset.view = view;
            this.canvas.removeAttribute('data-manage-site');
            this.resize();
            if (view === 'walk' && this.canvas.requestPointerLock) page.dataset.lockAvailable = 'true';
            this.clearInputs();
            const toggle = ui('.my-home-view-toggle');
            toggle.setAttribute('aria-pressed', String(view === 'walk'));
            toggle.title = view === 'walk' ? '切换到自由视角' : '切换到探索视角';
        }

        captureMouse() {
            if (this.view !== 'walk' || !page.classList.contains('active') || document.hidden || hasDialog() ||
                this.contextLost || this.renderStopped || !this.canvas.requestPointerLock) return false;
            if (document.pointerLockElement === this.canvas || this.mouseLockPending) return true;
            const attempt = {};
            this.mouseLockPending = attempt;
            attempt.timeout = setTimeout(() => this.cancelMouseLock(attempt), 750);
            try {
                const request = this.canvas.requestPointerLock();
                request?.catch(() => this.cancelMouseLock(attempt));
                return true;
            } catch {
                this.cancelMouseLock(attempt);
                return false;
            }
        }

        cancelMouseLock(attempt = this.mouseLockPending) {
            if (!attempt || attempt !== this.mouseLockPending) return;
            clearTimeout(attempt.timeout);
            this.mouseLockPending = null;
        }

        stopMouseLook() {
            this.mouseLooking = false;
            this.lookPending = this.lookReady = null;
            this.lookAfter = 0;
        }

        releaseMouse() {
            this.cancelMouseLock();
            this.stopMouseLook();
            this.keys.clear();
            page.removeAttribute('data-pointer-locked');
            if (document.pointerLockElement === this.canvas) document.exitPointerLock();
        }

        look(dx, dy) {
            this.player.yaw -= dx * 0.004;
            this.player.pitch = limit(this.player.pitch - dy * 0.0036, -1.43, 1.43);
        }

        canWalk() {
            return this.view === 'walk' && !this.cameraMove && !hasDialog() &&
                (this.coarsePointer.matches || !page.hasAttribute('data-lock-available') ||
                    this.mouseLooking && document.pointerLockElement === this.canvas);
        }

        presentFarmState(state) {
            if (document.hidden || !page.classList.contains('active')) return;
            this.ranch.refresh(state);
            this.fields.refresh(state);
            this.inventory.update(state);
            this.ranch.animate(this.sceneTime);
            this.management.update(state);
            clearTimeout(this.feedAlarm);
            this.feedAlarm = setTimeout(() => void this.syncFeed(), Math.max(0, state.nextDayAt - Date.now()) + 50);
        }

        async manage(action, id, quantity) {
            if (!timerDataLoaded) throw new Error('成绩尚未载入');
            const state = await window.MyHomeFeed.act(timerHistoryData, action, id, quantity);
            this.presentFarmState(state);
            return state.message;
        }

        async syncFeed() {
            if (document.hidden || !page.classList.contains('active') || this.feedTask) return;
            const feed = window.MyHomeFeed;
            if (!feed || !timerDataLoaded) return;
            this.feedTask = feed.open(timerHistoryData);
            try {
                this.presentFarmState(await this.feedTask);
            } catch (error) {
                console.warn('养殖场结算失败', error);
            } finally {
                this.feedTask = null;
            }
        }

        clearInputs() {
            this.keys.clear();
            this.pointers.clear();
            this.controls?.clear();
            this.pinch = null;
            this.walkInput = { x: 0, z: 0 };
            this.stickPointer = null;
            ui('.my-home-stick span').style.transform = '';
        }

        requestFrame() {
            this.frame = requestAnimationFrame(time => {
                try {
                    this.animate(time);
                } catch (error) {
                    console.warn('家园渲染已暂停', error);
                    this.stopRendering();
                }
            });
        }

        // Allow one overlapping frame without letting pending GPU work grow unbounded.
        gpuReady() {
            const gl = this.gl;
            while (this.gpuFrames.length) {
                const { fence, submittedAt } = this.gpuFrames[0];
                const result = gl.clientWaitSync(fence, 0, 0);
                if (result === gl.TIMEOUT_EXPIRED) {
                    // Wait for the first shaders before queuing more frames.
                    // Count completed frames because reduced motion may keep sceneTime at zero.
                    const warmingUp = this.gpuWarmupRemaining > 0;
                    if (performance.now() - submittedAt > (warmingUp ? 8500 : 2000)) {
                        this.stopRendering();
                        return false;
                    }
                    return !warmingUp && this.gpuFrames.length < (this.safeGraphics ? 1 : 3);
                }
                gl.deleteSync(fence);
                this.gpuFrames.shift();
                if (result === gl.WAIT_FAILED) {
                    this.stopRendering();
                    return false;
                }
                if (this.gpuWarmupRemaining > 0) this.gpuWarmupRemaining--;
            }
            return true;
        }

        stopRendering() {
            this.pause();
            this.safeGraphics = true;
            this.renderStopped = true;
            page.setAttribute('data-render-paused', '');
            if (page.classList.contains('active')) showLoading('3D 渲染已暂停', true);
        }

        animate(time) {
            if (document.hidden || !page.classList.contains('active') || this.contextLost || this.renderStopped) {
                this.pause();
                return;
            }
            const dialogOpen = hasDialog();
            if (dialogOpen && !this.environmentDirty && !this.daylight.isTransitioning()) {
                this.lastFrame = 0;
                this.nextFrameAt = 0;
                this.requestFrame();
                return;
            }
            const elapsed = this.lastFrame ? time - this.lastFrame : 0;
            const rate = this.safeGraphics || !this.renderer.capabilities.isWebGL2 ? 30 : this.controls.fps;
            const interval = 1000 / rate;
            if (this.renderRate !== rate) {
                this.renderRate = rate;
                this.nextFrameAt = 0;
            }
            if (time + 1.2 < (this.nextFrameAt || 0) || !this.gpuReady()) {
                if (!this.renderStopped) this.requestFrame();
                return;
            }
            const dt = dialogOpen ? 0 : Math.min(elapsed / 1000, .042);
            const touchCameraMoving = [...this.pointers.values()].some(pointer => pointer.touch && pointer.dragged);
            const usingGpu = this.gpuFrames.length > 0;
            const roomForEffects = !dialogOpen && !touchCameraMoving && !usingGpu &&
                (!this.coarsePointer.matches || elapsed <= Math.max(42, interval * 1.35));
            if (!this.updateDrawingBuffer()) {
                this.requestFrame();
                return;
            }
            this.nextFrameAt = Math.max((this.nextFrameAt || time) + interval, time + interval * .65);
            this.lastFrame = time;
            this.updatePinch();
            if (this.mouseLooking && document.pointerLockElement === this.canvas) {
                // Keep one frame pending so an unlock warp cannot affect the camera pose.
                if (this.lookReady && !this.cameraMove) this.look(limit(this.lookReady.x, -76, 76), limit(this.lookReady.y, -64, 64));
                this.lookReady = this.lookPending;
                this.lookPending = null;
            }
            const doorDt = dialogOpen ? 0 : elapsed / 1000;
            if (this.doors.update(this.player, doorDt, this.reducedMotion.matches, time)) this.shadowPending = true;
            if (this.landmarks.shopDoor.update(this.player, doorDt, this.reducedMotion.matches)) this.shadowPending = true;
            if (this.train.updateDoor(this.player, dt, this.reducedMotion.matches, time)) this.shadowPending = true;
            if (this.canWalk()) {
                const steps = Math.max(1, Math.ceil(dt / .02));
                for (let i = 0; i < steps; i++) this.move(dt / steps);
            }
            const camera = this.cameraForFrame = (dialogOpen && !this.cameraMove && this.cameraForFrame) || this.updateCamera(time);
            // Use the complete exterior throughout exploration and while changing
            // cameras. The small model is only needed for the distant map.
            const detailed = !!this.houseNear && (this.view === 'walk' || this.cameraMove ||
                this.zoom >= (this.houseNear.visible ? 1.32 : 1.54));
            if (this.houseNear) this.houseNear.visible = Boolean(detailed);
            this.houseFar.visible = !detailed;
            this.daylight.update(false, time, this.sceneTime, Math.min(elapsed / 1000, .25));
            this.updateLampPositions(time);
            const overhead = camera.userData.overhead ?? Number(camera === this.overview);
            this.scene.fog.near = 22 + overhead * (overviewDistance + 16);
            this.scene.fog.far = 112 + overhead * (overviewDistance + 24) -
                37 * this.weather.state.value.x * (1 - overhead);
            this.clouds.setOverview(overhead);
            this.sky.align(camera, this.aspect, overhead, this.sceneTime);
            this.tileProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
            this.tileFrustum.setFromProjectionMatrix(this.tileProjection);
            this.valley.update(overhead > 0 || this.cameraMove ? null : this.tileFrustum,
                camera.userData.focusOffset || 0);
            const shadowMap = this.renderer.shadowMap;
            // Panning must not freeze the shadow of an orbiting sun. Pace the
            // depth pass by actual frame pressure, independently of reflections.
            const shadowAge = time - (this.lastShadowRefresh ?? -Infinity);
            const busy = usingGpu || elapsed > Math.max(42, interval * 1.35);
            const orbitInterval = busy ? Math.min(90, Math.max(1000 / 30, elapsed * 1.45)) : 1000 / 60;
            const shadowRefresh = shadowMap.enabled && this.shadowPending && !dialogOpen &&
                (!this.coarsePointer.matches || page.hasAttribute('data-scene-ready')) &&
                (this.daylight.movingSuns ? shadowAge + 1.2 >= orbitInterval : roomForEffects && shadowAge >= 850);
            shadowMap.needsUpdate = shadowRefresh;
            if (shadowRefresh) {
                this.shadowPending = false;
                this.lastShadowRefresh = time;
            }
            for (const { chunk, box } of this.tileBatches) chunk.visible = shadowRefresh || this.tileFrustum.intersectsBox(box);
            this.landmarks.update(this.tileFrustum, shadowRefresh);
            for (const animal of this.ranch.flock) if (animal.label) animal.label.visible = this.view === 'walk';
            // Cull only when the entire site has left the frame, including roofs,
            // fence posts and labels. Atmospheric perspective handles distance.
            this.train.root.visible = shadowRefresh || this.tileFrustum.intersectsBox(this.train.bounds);
            this.fields.root.visible = shadowRefresh || this.tileFrustum.intersectsBox(this.fieldBounds);
            this.ranch.root.visible = shadowRefresh || this.tileFrustum.intersectsBox(this.ranchBounds);
            if (!dialogOpen && !this.reducedMotion.matches) {
                this.sceneTime += dt;
                // Integrate flow instead of rescaling the current phase. This also
                // lets the wheel restart at the same angle after a drought or thaw.
                this.flowTime += dt * (1 - this.weather.climate.value.y) * this.weather.basin.spring;
                if (!this.lastAnimation || this.sceneTime - this.lastAnimation >= 1 / 30) {
                    this.lastAnimation = this.sceneTime;
                    if (this.ranch.root.visible) this.ranch.animate(this.sceneTime);
                    if (this.fields.root.visible) this.fields.animate(this.flowTime);
                    this.landmarks.animate(this.sceneTime);
                    this.clouds.update(this.sceneTime);
                }
            }
            this.heat.update(this.sceneTime, overhead, this.safeGraphics);
            this.weather.update(this.sceneTime, overhead, camera, this.orbitTarget, this.safeGraphics);
            this.water.update(this.renderer, camera, this.tileFrustum, time, this.flowTime,
                overhead, !roomForEffects || this.safeGraphics);
            if (camera === this.walkCamera && !dialogOpen && !this.cameraMove) {
                this.updateMirror?.(this.renderer, camera, this.tileFrustum, time, usingGpu || this.safeGraphics);
            }
            this.renderer.render(this.scene, camera);
            this.environmentDirty = false;
            if (this.renderer.capabilities.isWebGL2) {
                const fence = this.gl.fenceSync(this.gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
                if (!fence) {
                    this.stopRendering();
                    return;
                }
                this.gpuFrames.push({ fence, submittedAt: performance.now() });
                this.gl.flush();
            }
            if (!page.hasAttribute('data-scene-ready')) {
                page.setAttribute('data-scene-ready', '');
                page.removeAttribute('data-render-paused');
                ui('.my-home-load-cover').inert = true;
                setTimeout(() => this.loadHouseDetails(), 0);
            }
            this.requestFrame();
        }

        resume() {
            if (this.frame || document.hidden || !page.classList.contains('active') || this.contextLost || this.renderStopped) return;
            this.resize();
            void this.syncFeed();
            this.requestFrame();
        }

        pause() {
            if (this.cameraMove) this.finishCameraMove();
            this.releaseMouse();
            cancelAnimationFrame(this.frame);
            this.frame = 0;
            this.lastFrame = 0;
            this.nextFrameAt = 0;
            clearTimeout(this.feedAlarm);
            this.clearInputs();
        }

        pan(dx, dy) {
            const scale = this.cameraUnitsPerPixel || 0.065 / this.zoom;
            const sin = Math.sin(this.angle);
            const cos = Math.cos(this.angle);
            this.orbitTarget.x -= (cos * dx + sin * dy) * scale;
            this.orbitTarget.z += (sin * dx - cos * dy) * scale;
            const offset = Math.hypot(this.orbitTarget.x, this.orbitTarget.z);
            if (offset > 43) {
                this.orbitTarget.x *= 43 / offset;
                this.orbitTarget.z *= 43 / offset;
            }
        }

        gesturePoint(x, y) {
            return page.hasAttribute('data-rotated') ? { x: y, y: -x } : { x, y };
        }

        siteAt(clientX, clientY, pickAnimal=false) {
            if (this.cameraMove) return;
            const walking = this.view === 'walk';
            if (clientX == null) this.sitePoint.set(0, 0);
            else {
                const rect = this.canvas.getBoundingClientRect();
                const x = (clientX - rect.left) / rect.width;
                const y = (clientY - rect.top) / rect.height;
                if (page.hasAttribute('data-rotated')) this.sitePoint.set(y * 2 - 1, x * 2 - 1);
                else this.sitePoint.set(x * 2 - 1, 1 - y * 2);
            }
            this.siteRay.setFromCamera(this.sitePoint, this.updateCamera());
            const { ray } = this.siteRay;
            if (walking) {
                const door = this.doors.at(ray) || this.train.doorAt(ray);
                if (door) return door;
            }
            if(pickAnimal && this.ranch.root.visible) {
                let closest=walking?4.25:Infinity, picked;
                for(const animal of this.ranch.flock) {
                    if(!animal.body.visible || animal.dead) continue;
                    const hit=this.siteRay.intersectObject(animal.body,true).find(h=>h.object.isMesh);
                    if(hit && hit.distance<closest) { closest=hit.distance; picked=animal; }
                }
                if(picked) return picked;
            }
            let nearest = walking ? 4.25 : Infinity;
            let target;
            for (const [name, bounds] of walking ? this.walkTargets : this.siteBounds) {
                const hit = ray.intersectBox(bounds, this.siteHit);
                if (!hit) continue;
                const distance = hit.distanceTo(ray.origin);
                if (distance >= nearest) continue;
                nearest = distance;
                target = name;
            }
            if (!target) return;
            if (walking && target === 'shop' && this.landmarks.shopDoor.occludes(ray,nearest)) return;
            if (walking && target === 'shop' && this.shopOccluders.some(box => {
                const wall = ray.intersectBox(box, this.siteHit);
                return wall && wall.distanceTo(ray.origin) < nearest;
            })) return;
            // Occlude the interaction ray with terrain and solid house walls.
            const step = walking ? .16 : .32;
            for (let distance = step; distance < nearest - step; distance += step) {
                const { x, y, z } = ray.at(distance, this.siteHit);
                const key = keyOf(Math.floor(x), Math.floor(y), Math.floor(z));
                if (this.blocks.has(key) || this.terrain.structure.has(key)) return;
            }
            return target;
        }

        updatePinch() {
            if (this.view !== 'free' || this.pointers.size !== 2) return;
            const [a, b] = this.pointers.values();
            const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.hypot(a.x - b.x, a.y - b.y) };
            const before = this.pinch;
            this.pinch = center;
            if (!before) return;
            if (before.gap > 10 && center.gap > 10 && before.gap !== center.gap) {
                this.zoom = limit(this.zoom * center.gap / before.gap, minimumZoom, 3.2);
            }
            this.pan(center.x - before.x, center.y - before.y);
        }

        pointerMove(event) {
            if (document.pointerLockElement === this.canvas) return;
            const pointer = this.pointers.get(event.pointerId);
            if (!pointer) {
                this.canvas.toggleAttribute('data-manage-site', this.view === 'free' && event.pointerType === 'mouse' &&
                    Boolean(this.siteAt(event.clientX, event.clientY)));
                return;
            }
            const { x, y } = this.gesturePoint(event.clientX, event.clientY);
            const dx = x - pointer.x;
            const dy = y - pointer.y;
            if (this.pointers.size === 1 && (Math.hypot(x - pointer.startX, y - pointer.startY) > 5 || pointer.dragged)) {
                pointer.dragged = true;
                if (this.view === 'walk') {
                    this.look(dx * (pointer.touch ? 2.25 : 1.9), dy * (pointer.touch ? 2.05 : 1.75));
                } else if (pointer.pan || event.shiftKey) {
                    this.pan(dx, dy);
                } else {
                    this.angle -= dx * 0.006;
                    this.tilt = limit(this.tilt + dy * 0.005, 0.32, 1.35);
                }
            }
            pointer.x = x;
            pointer.y = y;
        }

        bindEvents() {
            const canvas = this.canvas;
            const settings = ui('.my-home-settings');
            const tabs = [...settings.querySelectorAll('[data-my-home-settings-tab]')];
            const farm = ui('.my-home-farm');
            const shop = ui('.my-home-shop');
            const funds = ui('.my-home-funds');
            const harvest = ui('.my-home-harvest');
            const naming=ui('.animal-name');
            const animalInput=naming.querySelector('input');
            const positionNaming = () => {
                if (!naming.open) return;
                const viewport = window.visualViewport;
                const nativeInset = parseFloat(getComputedStyle(document.documentElement)
                    .getPropertyValue('--nb-forum-ime-bottom')) || 0;
                const covered = Math.max(nativeInset, viewport ? innerHeight - viewport.height - viewport.offsetTop : 0);
                const spare = (innerHeight - naming.offsetHeight) / 2;
                const lift = Math.min(Math.max(0, spare - 4), Math.max(0, covered + 12 - spare));
                naming.style.setProperty('--naming-lift', lift + 'px');
            };
            animalInput.addEventListener('focus', () => {

                positionNaming();
            });
            naming.addEventListener('close', () => {

                naming.style.removeProperty('--naming-lift');
            });
            window.addEventListener('nb-ime-change', positionNaming);
            window.addEventListener('resize', positionNaming);
            window.visualViewport?.addEventListener('resize', positionNaming);
            let chosen;
            naming.querySelector('[data-cancel]').onclick=()=>naming.querySelector('form').requestSubmit();
            naming.querySelector('.animal-form').onsubmit=async event=>{
                event.preventDefault();
                const confirm=event.submitter;
                if(confirm) confirm.disabled=true;
                try {
                    const message=await this.manage('rename',chosen.kind,{slot:chosen.index,name:animalInput.value});
                    if(message==='已保存') naming.querySelector('form').requestSubmit();
                    else naming.querySelector('output').textContent=message;
                } finally { if(confirm) confirm.disabled=false; }
            };
            const siteDialogs = { ranch: farm, shop };
            const stick = ui('.my-home-stick');
            const knob = stick.querySelector('span');
            const jumpButton = ui('.my-home-jump');
            const movement = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight']);
            let aimDialog = null;
            const show = dialog => {
                const desktopWalk = this.view === 'walk' && (!this.coarsePointer.matches || document.pointerLockElement === canvas);
                aimDialog = desktopWalk ? dialog : null;
                this.releaseMouse();
                this.clearInputs();
                const status = dialog.querySelector('[data-management-status]');
                if (status) status.hidden = true;
                void this.syncFeed();
                if (dialog === shop) this.management.browse();
                dialog.showModal();
            };
            const interact = (x, y) => {
                const target = this.siteAt(x, y, true);
                if (typeof target === 'string') {
                    if (target === 'ticket-door' || target.startsWith('house-')) return this.doors.toggle(target,this.player);
                    if (target === 'cab-door' || target.startsWith('coach-door-')) return this.train.toggleDoor(target);
                }
                if (target?.body) {
                    if (this.view !== 'walk') return;
                    chosen=target;
                    animalInput.value=target.title||'';
                    naming.querySelector('output').textContent='';
                    show(naming);

                } else if (target?.startsWith('plot-')) {
                    this.inventory.open(Number(target.slice(5)));
                    show(harvest);
                } else if (target) show(siteDialogs[target]);
            };
            for (const dialog of [settings, funds, farm, shop, harvest, naming]) {
                dialog.querySelector('.my-home-help-heading form').addEventListener('submit', event => {
                    if (aimDialog !== dialog) return;
                    event.preventDefault();
                    aimDialog = null;
                    dialog.close();
                    if (this.view !== 'walk' || !page.classList.contains('active')) return;
                    canvas.focus({ preventScroll: true });
                    this.captureMouse();
                });
                dialog.addEventListener('close', () => {
                    if (aimDialog === dialog && !dialog.open) aimDialog = null;
                });
            }
            const chooseSettingsTab = name => {
                tabs.forEach(tab => tab.setAttribute('aria-pressed', String(tab.dataset.myHomeSettingsTab === name)));
                for (const panel of settings.querySelectorAll('[data-my-home-settings-panel]')) {
                    panel.hidden = panel.dataset.myHomeSettingsPanel !== name;
                }
            };
            tabs.forEach(tab => tab.addEventListener('click', () => chooseSettingsTab(tab.dataset.myHomeSettingsTab)));
            const actions = {
                bag: () => { this.inventory.open(); show(harvest); },
                settings: () => {
                    chooseSettingsTab('lighting');
                    show(settings);
                },
                funds: () => show(funds)
            };
            for (const button of page.querySelectorAll('[data-my-home-action]')) {
                button.addEventListener('click', actions[button.dataset.myHomeAction]);
            }
            ui('.my-home-view-toggle').addEventListener('click', event => {
                this.setView(this.view === 'free' ? 'walk' : 'free');
                if (event.detail > 0 && this.view === 'walk' &&
                    (event.pointerType === 'mouse' || !event.pointerType && !this.coarsePointer.matches)) {
                    canvas.focus({ preventScroll: true });
                    this.captureMouse();
                }
            });
            if (canvas.requestPointerLock) page.dataset.lockAvailable = 'true';
            document.addEventListener('pointerlockchange', () => {
                const locked = document.pointerLockElement === canvas;
                if (locked) this.cancelMouseLock();
                if (locked && (this.view !== 'walk' || !page.classList.contains('active') || document.hidden ||
                    hasDialog() || this.contextLost || this.renderStopped)) {
                    this.releaseMouse();
                    return;
                }
                page.toggleAttribute('data-pointer-locked', locked);
                this.stopMouseLook();
                if (locked) {
                    this.mouseLooking = true;
                    this.lookAfter = performance.now() + 70;
                    this.pointers.clear();
                } else this.clearInputs();
            });
            document.addEventListener('pointerlockerror', () => this.cancelMouseLock());
            document.addEventListener('mousemove', event => {
                if (!this.mouseLooking || document.pointerLockElement !== canvas || this.view !== 'walk') return;
                // Opening pointer lock or restoring the cursor can produce an OS warp event.
                if (this.cameraMove || performance.now() < this.lookAfter ||
                    Math.abs(event.movementX) > 150 || Math.abs(event.movementY) > 150) return;
                const pending = this.lookPending ??= { x: 0, y: 0 };
                pending.x += event.movementX;
                pending.y += event.movementY;
            });
            canvas.addEventListener('contextmenu', event => event.preventDefault());
            canvas.addEventListener('pointerdown', event => {
                if (event.button > 2) return;
                canvas.focus({ preventScroll: true });
                if (this.view === 'walk' && event.pointerType === 'mouse') {
                    if (document.pointerLockElement === canvas) {
                        if (event.button === 0 && !this.cameraMove && this.mouseLooking) interact();
                        return;
                    }
                    if (event.button === 0 && this.captureMouse()) return;
                }
                if (this.pointers.size >= 2 || this.cameraMove) return;
                const { x, y } = this.gesturePoint(event.clientX, event.clientY);
                canvas.removeAttribute('data-manage-site');
                for (const existing of this.pointers.values()) existing.clickable = false;
                this.pointers.set(event.pointerId, {
                    x, y, startX: x, startY: y, dragged: this.pointers.size > 0,
                    touch: event.pointerType === 'touch',
                    pan: event.button === 1 || event.button === 2,
                    clickable: !this.pointers.size && event.button === 0 && !event.shiftKey
                });
                if (this.pointers.size === 2) this.updatePinch();
                canvas.setPointerCapture(event.pointerId);
            });
            canvas.addEventListener('pointermove', event => this.pointerMove(event));
            for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
                canvas.addEventListener(type, event => {
                    const released = this.pointers.get(event.pointerId);
                    if (!released) return;
                    this.updatePinch();
                    this.pointers.delete(event.pointerId);
                    this.pinch = null;
                    for (const pointer of this.pointers.values()) {
                        pointer.startX = pointer.x;
                        pointer.startY = pointer.y;
                        pointer.dragged = false;
                    }
                    if (type !== 'pointerup' || !released.clickable || released.dragged || hasDialog() || this.cameraMove) return;
                    const { x, y } = this.gesturePoint(event.clientX, event.clientY);
                    if (Math.hypot(x - released.startX, y - released.startY) > 5) return;
                    if (this.view === 'walk' && event.pointerType === 'mouse') interact();
                    else interact(event.clientX, event.clientY);
                });
            }
            canvas.addEventListener('wheel', event => {
                if (this.view !== 'free' || this.cameraMove) return;
                event.preventDefault();
                const wheel = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
                this.zoom = limit(this.zoom * Math.exp(-wheel * 0.0015), minimumZoom, 3.2);
            }, { passive: false });

            const dragStick = (event) => {
                if (event.pointerId !== this.stickPointer) return;
                const rect = stick.getBoundingClientRect();
                const point = this.gesturePoint(event.clientX - rect.left - rect.width / 2,
                    event.clientY - rect.top - rect.height / 2);
                const x = point.x, z = point.y;
                const distance = Math.hypot(x, z);
                const inputDistance = Math.max(distance, 28);
                this.walkInput = { x: x / inputDistance, z: z / inputDistance };
                const travel = (rect.width + knob.offsetWidth) / 2;
                const scale = travel / Math.max(travel, distance);
                knob.style.transform = `translate(${x * scale}px, ${z * scale}px)`;
            };
            stick.addEventListener('pointerdown', event => {
                if (event.button !== 0 || this.stickPointer != null || this.cameraMove) return;
                this.stickPointer = event.pointerId;
                stick.setPointerCapture(event.pointerId);
                dragStick(event);
            });
            stick.addEventListener('pointermove', dragStick);
            for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
                stick.addEventListener(type, event => {
                    if (event.pointerId !== this.stickPointer) return;
                    this.stickPointer = null;
                    this.walkInput = { x: 0, z: 0 };
                    knob.style.transform = '';
                });
            }
            jumpButton.addEventListener('pointerdown', event => {
                // A second touch can produce pointer events without a click while the stick is held.
                if (event.button !== 0) return;
                event.preventDefault();
                this.jump();
            });
            jumpButton.addEventListener('click', event => {
                if (event.detail === 0) this.jump();
            });

            window.addEventListener('keydown', event => {
                if (!page.classList.contains('active') || hasDialog() || event.altKey || event.ctrlKey || event.metaKey) return;
                const code = event.code;
                if (code === 'Escape' && document.pointerLockElement === canvas) this.releaseMouse();
                else if (movement.has(code) && this.canWalk()) this.keys.add(code);
                else if (code === 'Space' && this.canWalk() && !event.target.closest?.('button')) {
                    if (!event.repeat) this.jump();
                } else if (code === 'KeyE' && this.canWalk()) {
                    if (!event.repeat) interact();
                } else if (code === 'KeyV') {
                    if (!event.repeat) {
                        this.setView(this.view === 'free' ? 'walk' : 'free');
                        if (this.view === 'walk' && !this.coarsePointer.matches) {
                            canvas.focus({ preventScroll: true });
                            this.captureMouse();
                        }
                    }
                } else return;
                event.preventDefault();
                event.stopPropagation();
            }, true);
            window.addEventListener('keyup', event => this.keys.delete(event.code));
            window.addEventListener('blur', () => {
                this.releaseMouse();
                this.clearInputs();
            });
            window.addEventListener('resize', () => {
                if (!document.hidden && page.classList.contains('active')) this.resize();
            });
            document.addEventListener('visibilitychange', () => {
                if (document.hidden) this.pause();
                else this.resume();
            });
            window.addEventListener('storage', event => {
                if (event.key === window.MyHomeFeed?.key) void this.syncFeed();
            });
            canvas.addEventListener('webglcontextlost', event => {
                event.preventDefault();
                this.contextLost = true;
                this.contextLosses = (this.contextLosses || 0) + 1;
                this.gpuFrames.length = 0;
                this.gpuWarmupRemaining = gpuWarmupFrames;
                this.pause();
                page.setAttribute('data-render-paused', '');
                if (page.classList.contains('active')) showLoading('正在恢复 3D 场景…');
                clearTimeout(this.contextRestoreTimer);
                this.contextRestoreTimer = setTimeout(() => {
                    this.contextRestoreTimedOut = true;
                    if (page.classList.contains('active')) showLoading('3D 场景暂时无法恢复，请退出家园');
                }, 5000);
            });
            canvas.addEventListener('webglcontextrestored', () => {
                clearTimeout(this.contextRestoreTimer);
                this.contextLost = false;
                this.contextRestoreTimedOut = false;
                this.safeGraphics = true;
                this.renderer.shadowMap.enabled = false;
                this.bufferRatio = undefined;
                if (this.renderStopped || this.contextLosses > 1) this.stopRendering();
                else this.resume();
            });
        }
    }

    let game;
    // Keep the rendered scene across visits, but never share unfinished model
    // downloads or retry timers with a new visit after a quick exit.
    let visit;
    const isCurrent = current => current && current === visit && isOpen();

    async function retryHomeResource(load) {
        const current = visit;
        for (let attempt = 0; ; attempt++) {
            try { return await load(attempt); }
            catch (error) {
                if (attempt === 2 || !isCurrent(current)) throw error;
                await new Promise(resolve => setTimeout(resolve, 240 * (attempt + 1)));
                if (!isCurrent(current)) throw error;
            }
        }
    }

    function loadHomeScript(url, ready) {
        return retryHomeResource(attempt => loadOptionalScript(attempt ? `${url}&retry=${attempt}` : url,
            ready, attempt ? 8000 : 4800));
    }

    const houseVersions = {
        'my_home_house.bin': 'loft8',
        'my_home_house_overview.bin': 'loft8'
    };

    async function fetchHouseData(file, timeout, retry = 0) {
        const { downloads } = visit;
        const controller = new AbortController();
        downloads.add(controller);
        const timer = setTimeout(() => controller.abort(), timeout);
        const url = assetUrl(`assets/${file}`, houseVersions[file] ?? assetVersion);
        try {
            const response = await fetch(url, {signal:controller.signal, cache:retry ? 'reload' : 'default'});
            if (!response.ok) throw new Error(`家园模型无法读取：HTTP ${response.status} ${url}`);
            return await response.arrayBuffer();
        } finally {
            clearTimeout(timer);
            downloads.delete(controller);
        }
    }

    function requestMoon(current) {
        return current.moon ??= fetchHouseData('my_home_moon.bin', 4500).catch(() => null);
    }

    function resumeScene(current) {
        if (!game.moonReady) {
            void requestMoon(current).then(buffer => {
                if (!buffer || !isCurrent(current) || game.moonReady) return;
                game.sky.setMoonSurface(buffer);
                game.moonReady = true;
                current.moon = null;
            });
        }
        game.resume();
        if (page.hasAttribute('data-scene-ready')) game.loadHouseDetails();
    }

    async function enter() {
        if (!isOpen()) return;
        const current = visit ??= { downloads: new Set() };
        loadTimerData();
        rotateLandscape();
        if (game) {
            if (game.contextLost) showLoading(game.contextRestoreTimedOut ? '3D 场景暂时无法恢复，请退出家园' : '正在恢复 3D 场景…');
            else if (game.renderStopped) showLoading('3D 渲染已暂停', true);
            else resumeScene(current);
            return;
        }
        if (current.loading) return;
        showLoading();
        const three = loadHomeScript(assetUrl('../vendor/three.min.js', 'r128'), () => !!window.THREE);
        const scripts = [
            ['fields','Fields','grain1'], ['inventory','Inventory','spring2'], ['world', 'World','office1'], ['display','Display','lcd1'], ['ranch', 'Ranch','lcd1'], ['management', 'Management', 'rewards1'], ['landmarks','Landmarks','shopdoors2'],
            ['camera','Camera','focus1'], ['mirror','Mirror','vanity5'], ['doors','Doors','hinge6'], ['station','Station','platform5'], ['railway','Railway','valley3'],
            ['train','Train','express10'], ['locomotive','Locomotive','express5'], ['train_cabins','TrainCabins','express3'],
            ['basin', 'Basin', 'river1'], ['heat', 'Heat', 'plumes1'],
            ['daylight', 'Daylight', 'weather2'], ['weather', 'Weather', 'weather1'], ['three_body', 'ThreeBody', 'orbit3'],
            ['sky', 'Sky', 'sky5'], ['valley', 'Valley', 'sand3'], ['paths','Paths','lake2'], ['water', 'Water', 'ice1'], ['aquatics','Aquatics','ice1'], ['spring','Spring','ice1'],
            ['celestial', 'Celestial', 'orbit7'], ['clouds', 'Clouds', 'valley1'], ['controls', 'Controls', 'farm7']
        ].map(([file, factory, version]) => loadHomeScript(assetUrl(`my_home_${file}.js`, version + '-2.40.0'),
            () => !!window[`createMyHome${factory}`]));
        const overview = Promise.all([three, fetchHouseData('my_home_house_overview.bin', 3000)])
            .then(([,buffer]) => isCurrent(current) ? loadModel(window.THREE, buffer) : null).catch(() => null);
        // Optional lunar detail must never hold up the first frame.
        void requestMoon(current);
        current.loading = Promise.all([overview, three, ...scripts]);
        let renderer;
        try {
            const [houseOverview] = await current.loading;
            if (!isCurrent(current)) return;
            let lowPower = false;
            try {
                renderer = new window.THREE.WebGLRenderer({alpha:true, antialias:false});
            } catch (error) {
                lowPower = true;
                renderer = new window.THREE.WebGLRenderer({alpha:true, antialias:false, powerPreference:'low-power'});
            }
            game = new MyHome(window.THREE, renderer, houseOverview);
            if (lowPower) {
                game.safeGraphics = true;
                renderer.shadowMap.enabled = false;
            }
            resumeScene(current);
        } catch (error) {
            if (!isCurrent(current)) return;
            if (!game && renderer) {
                renderer.dispose();
                renderer.forceContextLoss();
                renderer.domElement.remove();
            }
            if (isOpen()) showLoading('暂时无法载入 3D 场景', true);
            console.warn('家园场景初始化失败', error);
        } finally {
            current.loading = null;
        }
    }

    window.MyHomeEntry.scene = {
        enter,
        pause() {
            const previous = visit;
            visit = null;
            if (previous) for (const controller of previous.downloads) controller.abort();
            game?.pause();
        },
        notify: message => game?.notify(message),
        retry() {
            if (game?.renderStopped && !game.contextLost) {
                game.renderStopped = false;
                game.renderer.shadowMap.enabled = false;
                const retryTime = performance.now();
                for (const frame of game.gpuFrames) frame.submittedAt = retryTime;
                showLoading();
            }
            void enter();
        }
    };
})();
