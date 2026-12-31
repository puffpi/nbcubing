(() => {
    'use strict';

    // Reuse the walking collision planes for precipitation. A tiny height map
    // clips rain under the eaves without hiding the rain outside the windows.
    function shelterMap(THREE, covers) {
        const side = 512, units = side / 96;
        const pixels = new Uint8Array(side * side * 4);
        const cell = v => Math.max(0, Math.min(side, Math.round((v + 48) * units)));
        for (const roof of covers) {
            const x0 = cell(roof.x - .09), x1 = cell(roof.maxX + .09);
            const z0 = cell(roof.z - .09), z1 = cell(roof.maxZ + .09);
            for (let z = z0; z < z1; z++) {
                const dz = (z + .5) / units - 48 - roof.centerZ;
                const ridge = roof.bottom + roof.thickness + dz * roof.slope;
                for (let x = x0; x < x1; x++) {
                    // 24 samples per metre leaves headroom for the second storey.
                    const dx = roof.slopeX ? ((x + .5) / units - 48 - roof.centerX) * roof.slopeX : 0;
                    const top = Math.ceil(24 * (ridge + dx + .08));
                    const i = (z * side + x) * 4;
                    pixels[i] = Math.max(pixels[i], Math.min(255, top));
                }
            }
        }
        const map = new THREE.DataTexture(pixels, side, side);
        map.needsUpdate = true;
        return map;
    }

    function precipitation(THREE, roofs, touch, state) {
        const count = touch ? 4800 : 8200;
        const meshData = new THREE.InstancedBufferGeometry();
        meshData.setAttribute('position', new THREE.Float32BufferAttribute([
            -1,-1,0, 1,-1,0, 1,1,0, -1,1,0
        ], 3));
        meshData.setIndex([0,1,2,0,2,3]);
        const seeds = Float32Array.from({ length: count * 4 }, Math.random);
        meshData.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
        meshData.instanceCount = count;
        const uniforms = {
            weather: state, roofs,
            clock: { value: 0 }, overview: { value: 0 }, day: { value: 0 },
            focus: { value: new THREE.Vector2() }
        };
        const material = new THREE.ShaderMaterial({
            uniforms, transparent: true, depthWrite: false,
            vertexShader: `
                attribute vec4 seed;
                uniform float clock, overview, day;
                uniform vec2 focus;
                uniform vec3 weather;
                varying vec2 uvDrop;
                varying float opacity, flake;
                varying vec3 point;
                void main() {
                    // Assign each particle a stable threshold during rain/snow crossfades.
                    float snow = step(seed.y * max(.0001, weather.y + weather.z), weather.z);
                    float field = mix(41., 110., overview);
                    float height = mix(19., 26., overview);
                    float velocity = mix(13.2, 1.37, snow) * (.77 + .51 * seed.w);
                    float phase = fract(seed.z - clock * velocity / height);
                    float sway = clock * (.8 + seed.w * .45) + seed.y * 541.;
                    vec2 offset = seed.xy * field + vec2(1., .36) * clock * mix(1.8, .52, snow);
                    offset += snow * vec2(.39 * sin(sway), .26 * cos(1.21 * sway));
                    // Wrap only off to the sides. Nearby particles remain anchored
                    // in world space, even when the user turns or walks indoors.
                    vec2 local = mod(offset - focus + field * .5, field) - field * .5;
                    point = vec3(local.x + focus.x, 1.9 + phase * height, local.y + focus.y);
                    vec4 eye = viewMatrix * vec4(point, 1.);
                    float fade = 1. - smoothstep(.31, .5, max(abs(local.x), abs(local.y)) / field);
                    fade *= 1. - smoothstep(.79, 1., phase);
                    fade *= smoothstep(.36, 1.52, -eye.z);
                    vec2 slope = (viewMatrix * vec4(1.8, -velocity, .65, 0.)).xy;
                    float projected = length(slope);
                    vec2 axis = projected < .01 ? vec2(0.,1.) : slope / projected;
                    float size = mix(.65, 1.35, seed.w);
                    float width = mix(.0115, .035, snow) * size * mix(1., 4.3, overview);
                    float halfLength = mix(width + projected * .016 * (1. + overview), width, snow);
                    eye.xy += vec2(axis.y, -axis.x) * position.x * width + axis * position.y * halfLength;
                    uvDrop = position.xy;
                    flake = snow;
                    opacity = fade * (weather.y + weather.z) * mix(.58, 1., day) * mix(.36, .88, snow) * (.64 + .36 * seed.w);
                    gl_Position = projectionMatrix * eye;
                }
            `,
            fragmentShader: `
                uniform sampler2D roofs;
                varying vec2 uvDrop;
                varying float opacity, flake;
                varying vec3 point;
                void main() {
                    if (opacity < .005) discard;
                    float roof = texture2D(roofs, point.xz / 96. + .5).r * (255. / 24.);
                    if (point.y < roof) discard;
                    float soft = 1. - smoothstep(.05, 1., dot(uvDrop, uvDrop));
                    float rain = soft * (.83 + .44 * uvDrop.y);
                    gl_FragColor = vec4(mix(vec3(.77,.87,.98), vec3(.97,.99,1.), flake),
                        mix(rain, sqrt(soft), flake) * opacity);
                }
            `
        });
        const mesh = new THREE.Mesh(meshData, material);
        mesh.name = 'Valley precipitation';
        mesh.renderOrder = 3;
        mesh.frustumCulled = false;
        return { mesh, uniforms, count };
    }

    window.createMyHomeWeather = (THREE, scene, terrain, touch, basin) => {
        // Cover, rain, snow. The second pair controls drying and freezing.
        const climate = { value: new THREE.Vector2() };
        const dryAir = new THREE.Color('#e8ad78');
        const dryGrass = new THREE.Color('#d69351');
        const scorched = ['#562c39','#ff9e52','#ff7042','#cf7446','#ffbe84','#d79b87','#b45d37'].map(tone => new THREE.Color(tone));
        const { smoothstep } = THREE.MathUtils;
        const state = { value: new THREE.Vector3() };
        const palettes = {
            cloudy: [.58, '#7392ac', '#cedae4', '#fcf1da', '#becfd7', '#f9f2e4', '#deebfd', '#978980'],
            rain:   [1,   '#475e76', '#9caebe', '#c8d6da', '#859ba9', '#c4ceda', '#adc2d6', '#6e757b'],
            snow:   [.9,  '#91aac4', '#deeaf5', '#fff7ee', '#c4d7e8', '#f4f5ff', '#dee9ff', '#acb9cc']
        };
        for (const palette of Object.values(palettes)) {
            for (let i = 1; i < palette.length; i++) palette[i] = new THREE.Color(palette[i]);
        }
        // The terrain sees retained moisture and snow, the sky sees current precipitation.
        const surface = { value: new THREE.Vector3() };
        const target = new THREE.Vector3();
        const tint = new THREE.Color();
        let restoring = false;
        let precipitationField, mode, forecast, remaining = 0, fading = false;

        // Once the visible effects have cleared, a cooling temperature alone
        // must not keep the 3D scene rendering behind a settings card.
        function hasAftereffects() {
            const v = basin.state.value;
            return climate.value.lengthSq() > 0 || v.x < 1 || v.y > 0 || v.z > 0 || v.w < 1;
        }
        function isFading() {
            return fading || (restoring && hasAftereffects());
        }

        function plan(type) {
            forecast = type;
            remaining = 65 + Math.random() * 95;
            target.set(palettes[type]?.[0] || 0, Number(type === 'rain'), Number(type === 'snow'));
            fading = true;
        }

        function nextForecast(previous) {
            // Pass through a bank of cloud between clear spells and precipitation.
            const chance = Math.random();
            if (!previous) return chance < .42 ? 'sunny' : chance < .72 ? 'cloudy' : chance < .89 ? 'rain' : 'snow';
            if (previous !== 'cloudy') return 'cloudy';
            return chance < .54 ? 'sunny' : chance < .84 ? 'rain' : 'snow';
        }

        function accumulate(seconds) {
            const land = surface.value, air = state.value;
            land.x = air.x;
            // Settling takes seconds. Retreating snow leaves meltwater which
            // evaporates after the sky has cleared. Rates are frame independent.
            const thaw = Math.max(0, land.z - air.z);
            const wet = Math.min(1, air.y + .68 * thaw);
            const meltRate = climate.value.x > 0 || air.y > .1 ? 3 : 6;
            land.z += (air.z - land.z) * (1 - Math.exp(-seconds / (thaw ? meltRate : 4)));
            land.y += (wet - land.y) * (1 - Math.exp(-seconds / (wet > land.y ? 2 : 5)));
            if (Math.abs(land.z - air.z) < .001) land.z = air.z;
            if (Math.abs(land.y - wet) < .001) land.y = wet;
        }
        // The roof materials are shared with other objects. Only coat upward
        // surfaces above the lintels, preserving the colours inside the cabin.
        const coated = new WeakSet();
        const roofs = { value: null };
        function coat(root, outdoors = false) {
            root.traverse(part => {
                const mat = part.material;
                if (!(mat?.isMeshStandardMaterial || mat?.isMeshLambertMaterial) || coated.has(mat)) return;
                coated.add(mat);
                // Outdoor surfaces below a roof use the same shelter map as falling particles.
                if (outdoors) mat.defines = { ...mat.defines, OUTDOOR_SURFACE: 1 };
                mat.onBeforeCompile = shader => {
                    Object.assign(shader.uniforms, basin.lighting);
                    shader.uniforms.weather = surface;
                    shader.uniforms.roofs = roofs;
                    const common = 'varying vec4 catchment;\n';
                    shader.vertexShader = common + shader.vertexShader.replace(
                        '#include <project_vertex>', `
                        #include <project_vertex>
                        vec4 localPoint = vec4(transformed, 1.);
                        #ifdef USE_INSTANCING
                            localPoint = instanceMatrix * localPoint;
                        #endif
                        vec3 point = (modelMatrix * localPoint).xyz;
                        float slope = dot(normalize(transformedNormal), viewMatrix[1].xyz);
                        catchment = vec4(point, smoothstep(.15,.80,slope));
                        #ifndef OUTDOOR_SURFACE
                            catchment.w *= smoothstep(4.45,4.77,point.y);
                        #endif
                    `);
                    shader.fragmentShader = common + 'uniform vec4 basin;\n' + basin.glow + 'uniform sampler2D roofs;\nuniform vec3 weather;\n' +
                        shader.fragmentShader.replace('#include <color_fragment>', `
                        #include <color_fragment>
                        float exposureMask = catchment.w;
                        #ifdef OUTDOOR_SURFACE
                            if (weather.y + weather.z > .0) {
                                float ceiling = texture2D(roofs, catchment.xz / 96. + .5).r * (255. / 24.);
                                // Preserve the underlying grain of stone steps, boards and tilled soil.
                                exposureMask *= step(ceiling, catchment.y + .26);
                                float grain = dot(diffuseColor.rgb, vec3(.25, .6, .15));
                                exposureMask *= mix(1., .58 + .31 * smoothstep(.04,.55,grain), weather.z);
                            }
                        #endif
                        diffuseColor.rgb *= 1. - .29 * exposureMask * weather.y;
                        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.82,.89,.99), .94 * exposureMask * weather.z);
                        diffuseColor.rgb += vec3(.63,.154,.014)*localFire(catchment.xyz);
                    `);
                };
            });
        }
        function apply(cover, rain, snow) {
            state.value.set(cover, rain, snow);
            const falling = rain + snow > .001;
            if (falling && !precipitationField) {
                roofs.value = shelterMap(THREE, terrain.overhead);
                precipitationField = precipitation(THREE, roofs, touch, state);
                scene.add(precipitationField.mesh);
            }
            if (precipitationField) precipitationField.mesh.visible = falling;
        }
        return {
            state, surface, climate, coat, basin,
            set(type) {
                if (type === mode) return;
                if (mode === null) restoring = true;
                mode = type;
                plan(type === 'random' ? nextForecast() : type);
            },
            isFading,
            settle: accumulate,
            advance(seconds) {
                if (mode === 'random') {
                    remaining -= seconds;
                    if (remaining <= 0) plan(nextForecast(forecast));
                }
                const air = state.value;
                const changed = isFading();
                if (restoring) {
                    basin.recover(seconds);
                    const land = climate.value;
                    land.x = Math.max(0, land.x - seconds / 9);
                    land.y = Math.max(0, land.y - seconds / 5);
                    restoring = hasAftereffects() || basin.temperature !== 16;
                }
                if (fading) {
                    air.lerp(target, 1 - Math.exp(-seconds / (mode === 'random' ? 2.4 : .56)));
                    if (air.distanceToSquared(target) < .000004) {
                        air.copy(target);
                        fading = false;
                    }
                    apply(air.x, air.y, air.z);
                }
                accumulate(seconds);
                return changed;
            },
            // Irradiance includes solar altitude and inverse-square falloff.
            simulate(delta, irradiance, colors, twilight) {
                mode = null;
                restoring = false;
                fading = false;
                const temperature = basin.evolve(delta, irradiance);
                const dry = smoothstep(temperature, 32, 62);
                const snow = 1 - smoothstep(temperature, -6, 0);
                const ice = 1 - smoothstep(temperature, -15, -6);
                climate.value.set(dry, ice);
                const cover = .62 * (1 - smoothstep(temperature, 0, 14)) + .22 * snow;
                apply(cover, 0, snow);
                accumulate(delta);
                if (precipitationField) precipitationField.uniforms.day.value = twilight;
                colors[1].lerp(dryAir, .44 * dry);
                colors[3].lerp(dryAir, .36 * dry);
                colors[6].lerp(dryGrass, .45 * dry);
                colors[5].lerp(palettes.snow[6], snow * .21);
                const fire = basin.state.value.z * twilight;
                if (fire > 0) for (let i = 0; i < colors.length; i++) {
                    colors[i].lerp(scorched[i], fire * (i < 4 ? .86 : .53));
                }
                return temperature;
            },
            light(colors, twilight) {
                if (precipitationField) precipitationField.uniforms.day.value = twilight;
                const {x: cover, y: rain, z: snow} = state.value;
                if (!cover) return 0;
                for (let i = 0; i < colors.length; i++) {
                    tint.copy(palettes.cloudy[i + 1]).lerp(palettes.rain[i + 1], rain).lerp(palettes.snow[i + 1], snow);
                    colors[i].lerp(tint, cover * twilight);
                }
                return cover;
            },
            update(time, overview, camera, target, safeGraphics) {
                if (!precipitationField?.mesh.visible) return;
                const { uniforms, mesh, count } = precipitationField;
                uniforms.clock.value = time;
                uniforms.overview.value = overview;
                uniforms.focus.value.set(THREE.MathUtils.lerp(camera.position.x, target.x, overview),
                    THREE.MathUtils.lerp(camera.position.z, target.z, overview));
                mesh.geometry.instanceCount = safeGraphics ? count / 2 : count;
            }
        };
    };
})();
