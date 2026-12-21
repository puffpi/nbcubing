(() => {
    'use strict';

    window.createMyHomeWater = (THREE, scene, terrain, noise, coarse) => {
        const { water, cascades, lights, trees } = terrain;
        const level = water[0].y;
        const waterKeys = new Set(water.map(({ x, z }) => `${x},${z}`));
        const surfacePoints = [], fallPoints = [], plants = [], plantColors = [], streamBounds = new THREE.Box3();
        const point = new THREE.Vector3();
        const appendQuad = (positions, a, b, c, d) => positions.push(...a, ...b, ...c, ...a, ...c, ...d);

        function addWaterPlant(x, y, z, scale, seed) {
            const tone = new THREE.Color();
            const shades = ['#49634d', '#678054', '#7e8c59', '#4a735f'];
            for (let i = 0; i < 7; i++) {
                const angle = i * 2.399 + seed * 6, dx = Math.cos(angle), dz = Math.sin(angle);
                const height = scale * (.43 + noise(i, Math.floor(seed * 100), 4) * .52);
                const width = scale * (.046 + noise(i, 83, 2) * .022);
                const bend = .16 + noise(i, 19, 14) * .34;
                const strand = [];
                for (let j = 0; j <= 5; j++) {
                    const t = j / 5;
                    const sweep = bend * t ** 2;
                    const sway = Math.sin(t * Math.PI * 1.16) * .095 * scale;
                    const cx = x + dx * (.042 + sweep) - dz * sway;
                    const cz = z + dz * (.042 + sweep) + dx * sway;
                    const cy = y + height * (t - Math.max(0, t - .78) ** 2 * 1.56);
                    const span = width * Math.sin(t * Math.PI) ** .58 + .007 * (1 - t);
                    strand.push([[cx - dz * span, cy, cz + dx * span], [cx + dx * span * .33, cy, cz + dz * span * .33],
                        [cx + dz * span, cy, cz - dx * span]]);
                }
                for (let j = 1; j < strand.length; j++) {
                    for (let side = 0; side < 2; side++) {
                        appendQuad(plants, strand[j - 1][side], strand[j][side], strand[j][side + 1], strand[j - 1][side + 1]);
                        tone.set(shades[(i + Math.floor(seed * 9)) % shades.length]).convertSRGBToLinear()
                            .multiplyScalar((.60 + j * .075) * (side ? .85 : 1.12));
                        for (let n = 0; n < 6; n++) plantColors.push(tone.r, tone.g, tone.b);
                    }
                }
            }
        }

        for (const { x, y, z } of water) {
            const a = [x, y, z], b = [x, y, z + 1], c = [x + 1, y, z + 1], d = [x + 1, y, z];
            appendQuad(surfacePoints, a, b, c, d);
            streamBounds.expandByPoint(point.set(...a));
            streamBounds.expandByPoint(point.set(...c));
            const seed = noise(x, 37, z);
            if (seed > .77 && !terrain.blocks.has(`${x},0,${z}`)) {
                addWaterPlant(x + .27 + seed * .31, .05, z + .23 + noise(x, 49, z) * .48, 1.05 + seed * .42, seed);
            }
        }
        for (const { x, y, z, width, drop } of cascades) {
            // Two broad, slightly staggered sheets. Surface motion lives in the shader.
            for (let i = 0; i < 2; i++) {
                const left = x + width * i * .49, right = left + width * .50;
                const base = y - drop + i * .8;
                appendQuad(fallPoints, [left, y, z], [left + .035, base, z + .16],
                    [right, base + .39, z + .19], [right, y, z]);
            }
        }

        function mesh(points, material) {
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
            geometry.computeVertexNormals();
            return new THREE.Mesh(geometry, material);
        }
        const weeds = mesh(plants, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
        weeds.name = 'Underwater ribbon plants';
        weeds.geometry.setAttribute('color', new THREE.Float32BufferAttribute(plantColors, 3));
        weeds.receiveShadow = true;
        scene.add(weeds);

        const reflectionScene = new THREE.Scene();
        const mirrored = new THREE.Group();
        mirrored.scale.y = -1;
        mirrored.position.y = 2 * level;
        reflectionScene.add(mirrored);
        const block = new THREE.BoxGeometry();
        const crownShape = new THREE.IcosahedronGeometry(.5);
        const closeToWater = (x, z, range) => water.some(tile => (tile.x + .5 - x) ** 2 + (tile.z + .5 - z) ** 2 < range ** 2);
        const materials = {
            pole: new THREE.MeshBasicMaterial({ color: '#414943' }),
            glow: new THREE.MeshBasicMaterial({ color: '#caad73' }),
            bark: new THREE.MeshBasicMaterial({ color: '#57534a' }),
            crown: new THREE.MeshBasicMaterial({ color: '#495d54' }),
            stone: new THREE.MeshBasicMaterial({ color: '#6d7d7e' })
        };
        const batches = new Map();
        let reflectedObjects = 0;
        function proxy(geometry, material, x, y, z, width, height, depth) {
            if (!batches.has(material)) batches.set(material, { geometry, pieces: [] });
            batches.get(material).pieces.push({ x, y, z, width, height, depth });
            reflectedObjects++;
        }
        for (const light of lights.filter(item => (item.street || item.bridgeLight) && closeToWater(item.x, item.z, 7))) {
            const { x, y, z, width, height, depth, street } = light;
            const postHeight = street ? 2.65 : 1;
            proxy(block, materials.pole, x, y - postHeight * .5, z, street ? .13 : .19, postHeight, .15);
            proxy(block, materials.glow, x, y, z, width, height, depth);
            proxy(block, materials.pole, x, y + height * .6, z, width * 1.32, .09, depth * 1.32);
        }
        for (const { x, y, z, height } of trees.filter(tree => closeToWater(tree.x, tree.z, 7))) {
            proxy(block, materials.bark, x, y + height * .46, z, .34, height * .92, .33);
            proxy(crownShape, materials.crown, x, y + height * .88, z, 2.4, 1.75, 2.3);
        }
        for (const piece of terrain.details) {
            if (piece.y < 2.05 || piece.y > 2.57 || piece.width < .36 || piece.depth < .25 ||
                !closeToWater(piece.x, piece.z, 2.1) || reflectedObjects >= 85) continue;
            proxy(block, materials.stone, piece.x, piece.y, piece.z, piece.width, piece.height, piece.depth);
        }

        const cursor = new THREE.Object3D();
        for (const [material, { geometry, pieces }] of batches) {
            const batch = new THREE.InstancedMesh(geometry, material, pieces.length);
            for (let i = 0; i < pieces.length; i++) {
                const { x, y, z, width, height, depth } = pieces[i];
                cursor.position.set(x, y, z);
                cursor.scale.set(width, height, depth);
                cursor.updateMatrix();
                batch.setMatrixAt(i, cursor.matrix);
            }
            batch.frustumCulled = false;
            mirrored.add(batch);
        }
        const reflection = new THREE.WebGLRenderTarget(coarse ? 128 : 224, coarse ? 96 : 160);
        const uniforms = {
            rippleTime: { value: 0 }, reflection: { value: reflection.texture },
            reflectFrom: { value: new THREE.Matrix4() }, reflected: { value: 0 },
            skyTone: { value: new THREE.Color('#b0d5c7') }, lightDirection: { value: new THREE.Vector3(0, 1, 0) },
            darkness: { value: 0 }, eyeDirection: { value: new THREE.Vector3(0, -1, 0) },
            overview: { value: 0 }
        };
        const vertexShader = `
            varying vec3 world;
            uniform mat4 reflectFrom;
            varying vec4 mirrorUV;
            void main() {
                world = position;
                mirrorUV = reflectFrom * vec4(world, 1.);
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
            }`;
        const surfaceMaterial = new THREE.ShaderMaterial({
            uniforms, vertexShader, transparent: true, depthWrite: false, side: THREE.DoubleSide,
            fragmentShader: `
                uniform float rippleTime, darkness, reflected, overview;
                uniform vec3 skyTone, lightDirection, eyeDirection;
                uniform sampler2D reflection;
                varying vec3 world;
                varying vec4 mirrorUV;

                void main() {
                    vec2 xz = world.xz;
                    float a = sin(xz.x * 6.1 + xz.y * 4.8 - rippleTime * 2.5);
                    float b = cos(xz.y * 9.3 - xz.x * 3.5 - rippleTime * 3.);
                    vec3 n = normalize(vec3(a * .053 + b * .025, 1., b * .047));
                    vec3 e = normalize(mix(cameraPosition - world, -eyeDirection * 80., overview));
                    float fresnel = pow(1. - clamp(abs(dot(e, n)), 0., 1.), 3.);
                    float gloss = pow(max(0., dot(n, normalize(e + lightDirection))), 62.);
                    vec3 waterTone = mix(vec3(.115, .40, .43), vec3(.082, .207, .29), darkness);
                    vec3 shade = mix(waterTone, skyTone, .16 + .42 * fresnel);
                    shade += (vec3(.11, .18, .19) * a + vec3(.06, .10, .11) * b) * (.31 - .19 * darkness);
                    float ripple = smoothstep(.55, 1., sin(xz.y * 12.5 - rippleTime * 2.9 + a * 1.35));
                    shade += vec3(.11, .20, .21) * ripple * (.54 - darkness * .33);
                    shade += gloss * mix(vec3(.61, .64, .52), vec3(.16, .21, .29), darkness);
                    vec2 uv = mirrorUV.xy / max(.0001, mirrorUV.w) * .5 + .5 + vec2(a * .006, b * .008);
                    vec2 edge = smoothstep(vec2(0.), vec2(.04), uv) * smoothstep(vec2(0.), vec2(.04), 1. - uv);
                    vec4 echo = texture2D(reflection, clamp(uv, 0., 1.));
                    float mirrorStrength = reflected * step(.0001, mirrorUV.w) * edge.x * edge.y * echo.a * (.51 + .31 * fresnel);
                    gl_FragColor = vec4(mix(shade, echo.rgb, mirrorStrength),
                        clamp(.50 + fresnel * .30 + mirrorStrength * .21, 0., .91));
                }`
        });
        // Irrigation channels share the stream shader, reflection pass and clock.
        function channel(x,z,w,d) {
            const y=2.074, l=x-w/2,r=x+w/2,a=z-d/2,b=z+d/2;
            appendQuad(surfacePoints,[l,y,a],[l,y,b],[r,y,b],[r,y,a]);
            streamBounds.expandByPoint(point.set(l,y,a));
            streamBounds.expandByPoint(point.set(r,y,b));
        }
        for (const side of [-1,1]) {
            channel(side*7.34,-25.9,.48,7.96);
            for (let row=0;row<3;row++) channel(side*4,-23.29-row*2.65,6.2,.36);
        }
        channel(0,-29.7,14.2,.52);
        const surface = mesh(surfacePoints, surfaceMaterial);
        surface.renderOrder = 1;
        scene.add(surface);
        const falls = mesh(fallPoints, new THREE.ShaderMaterial({
            uniforms, vertexShader, transparent: true, depthWrite: false, side: THREE.DoubleSide,
            fragmentShader: `
                uniform float rippleTime, darkness;
                varying vec3 world;
                void main() {
                    float thread = sin(world.x * 61. + sin(world.y * 3. + rippleTime * 5.) * 1.3);
                    float flow = sin(world.y * 8. + world.x * 32. + rippleTime * 9.);
                    float foam = smoothstep(.6, 1., thread) * (.6 + flow * .4);
                    vec3 tint = mix(vec3(.45, .68, .70), vec3(.20, .33, .41), darkness);
                    gl_FragColor = vec4(tint * (.77 + foam * .74), .43 + foam * .28);
                }`
        }));
        falls.renderOrder = 2;
        scene.add(falls);

        const nextView = new THREE.Matrix4();
        let nextReflection = 0, reflectedDarkness = -1;
        return {
            supports(x, y, z) {
                return y < .77 && y > -.5 && waterKeys.has(`${Math.floor(x)},${Math.floor(z)}`);
            },
            setLight(sky, direction, darkness) {
                uniforms.skyTone.value.copy(sky);
                uniforms.lightDirection.value.copy(direction);
                uniforms.darkness.value = darkness;
                materials.glow.color.set('#fbc779').multiplyScalar(.56 + darkness * .72);
            },
            update(renderer, camera, frustum, time, waves, overhead, touchCameraMoving) {
                uniforms.rippleTime.value = waves;
                uniforms.overview.value = overhead;
                camera.getWorldDirection(uniforms.eyeDirection.value);
                // Reuse the last projected reflection during touch drags while ripples keep moving.
                if (touchCameraMoving || time < nextReflection || !frustum.intersectsBox(streamBounds) || camera.position.y <= level) return;
                nextView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
                if (uniforms.reflected.value && nextView.equals(uniforms.reflectFrom.value) &&
                    Math.abs(uniforms.darkness.value - reflectedDarkness) < .04) return;
                nextReflection = time + (coarse ? 125 : 83);
                const target = renderer.getRenderTarget();
                const shadows = renderer.shadowMap.enabled;
                renderer.shadowMap.enabled = false;
                renderer.setRenderTarget(reflection);
                renderer.render(reflectionScene, camera);
                renderer.setRenderTarget(target);
                renderer.shadowMap.enabled = shadows;
                uniforms.reflectFrom.value.copy(nextView);
                reflectedDarkness = uniforms.darkness.value;
                uniforms.reflected.value = 1;
            }
        };
    };
})();
