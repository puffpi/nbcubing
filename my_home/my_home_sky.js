(() => {
    'use strict';

    function paintMoon() {
        const canvas = document.createElement('canvas');
        const size = canvas.width = canvas.height = 256;
        const ctx = canvas.getContext('2d');
        const texture = ctx.createImageData(size, size);
        // Maria and impact basins placed against the near-side map, with neutral highlands.
        const maria = [
            [-.39, -.26, .36, .33, .25], [-.27, -.46, .25, .20, .20],
            [-.40, .23, .26, .17, .14], [.17, -.36, .21, .21, .22],
            [.40, -.12, .27, .18, .21], [.42, .13, .19, .22, .22], [.71, -.24, .105, .12, .24]
        ];
        const craters = [[-.06, .58, .053], [-.40, -.11, .06], [.31, .47, .036],
            [-.31, -.55, .044], [.60, .27, .043], [-.48, .54, .037], [.30, -.74, .041], [-.59, -.37, .029]];
        const random = (x, y) => {
            const n = (Math.imul(x + 359, 2654435761) ^ Math.imul(y + 673, 1597334677)) >>> 0;
            return ((Math.imul(n ^ n >>> 16, 0x45d9f3b) >>> 0) / 4294967296) - .5;
        };
        const mix = (a, b, t) => a + (b - a) * t;
        const noise = (x, y, frequency) => {
            const sx = x * frequency, sy = y * frequency;
            const u = Math.floor(sx), v = Math.floor(sy);
            const a = sx - u, b = sy - v;
            const ax = a * a * (3 - 2 * a), by = b * b * (3 - 2 * b);
            return mix(mix(random(u, v), random(u + 1, v), ax), mix(random(u, v + 1), random(u + 1, v + 1), ax), by);
        };
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
            const u = (x + .5) / (size / 2) - 1, v = (y + .5) / (size / 2) - 1;
            const relief = noise(u, v, 14) * .41 + noise(u, v, 31) * .32 + noise(u, v, 62) * .17;
            let albedo = .84 + noise(u, v, 7) * .12 + relief * .15 + random(x, y) * .026;
            let sea = 0;
            for (const [a, b, rx, ry, darkness] of maria) {
                const distance = Math.hypot((u - a) / rx, (v - b) / ry) + relief * .51;
                sea = Math.max(sea, darkness * Math.min(1, Math.max(0, (1.19 - distance) * 3.3)));
            }
            albedo -= sea * (.95 + relief * .38);
            for (const [a, b, radius] of craters) {
                const dx = u - a, dy = v - b, dist = Math.hypot(dx, dy) / radius;
                const rays = .5 + .5 * Math.cos(Math.atan2(dy, dx) * 16 + relief * 8);
                const rim = Math.exp(-((dist - 1) ** 2) * 14);
                albedo += rim * (.039 - .055 * dy / radius) + .078 * rays ** 4 * Math.exp(-dist * .20)
                    - .042 * Math.exp(-dist * dist * 1.85);
            }
            const k = (y * size + x) * 4;
            texture.data[k] = albedo * 247;
            texture.data[k + 1] = albedo * 249;
            texture.data[k + 2] = albedo * 251;
            texture.data[k + 3] = 255;
        }
        ctx.putImageData(texture, 0, 0);
        return canvas;
    }

    window.createMyHomeSky = (THREE, scene) => {
        const celestialModes = window.createMyHomeCelestial(THREE);
        const uniforms = {
            ...celestialModes.uniforms,
            moonMap: { value: new THREE.CanvasTexture(paintMoon()) },
            rotation: { value: new THREE.Matrix3() },
            lens: { value: new THREE.Vector2() },
            skyOverview: { value: 0 },
            rise: { value: 0 },
            zenith: { value: new THREE.Color('#3d8089') },
            horizon: { value: new THREE.Color('#b0d5c7') },
            celestial: { value: new THREE.Vector3(0, 1, 0) },
            dusk: { value: new THREE.Color('#ffeead') },
            night: { value: 0 },
            moon: { value: 0 },
            discBrightness: { value: 0 }
        };
        const material = new THREE.ShaderMaterial({
            uniforms, depthTest: true, depthWrite: false, fog: false,
            vertexShader: `
                varying vec2 frame;
                void main() { frame = position.xy; gl_Position = vec4(position.xy, 1., 1.); }
            `,
            fragmentShader: `
                uniform sampler2D moonMap;
                uniform mat3 rotation;
                uniform vec2 lens;
                uniform float skyOverview;
                uniform vec3 zenith, horizon, celestial, dusk;
                uniform float rise, night, moon, discBrightness;
                varying vec2 frame;
                ${celestialModes.fragmentShader}

                vec3 starField(vec2 uv, bool space) {
                    // Angular cells anchor stars to the sky. Derivatives filter the tiny cores after projection.
                    vec2 columns = vec2(410., 205.);
                    vec2 grid = uv * columns;
                    vec2 id = floor(grid);
                    id.x = mod(id.x, columns.x);
                    vec2 pixel = clamp(fwidth(grid), vec2(.024), vec2(.5));
                    float random = skyHash(id);
                    if (random >= (space ? .255 : .31)) return vec3(0.);
                    vec2 offsets = vec2(skyHash(id + 41.73), skyHash(id - 27.52));
                    vec2 d = (fract(grid) - mix(vec2(.22), vec2(.78), offsets)) / pixel;
                    float radius = length(d);
                    bool bright = random < (space ? .012 : .016);
                    float scatter = skyHash(id + 6.12);
                    float power = bright ? .83 + .36 * scatter : .12 + .60 * scatter * scatter * scatter;
                    float size = bright ? 1.07 : .43 + .33 * scatter;
                    float light = power * bell(radius / size);
                    if (bright) light += .17 * bell(radius / 2.40);
                    float temperature = skyHash(id + 13.2);
                    vec3 tint = mix(vec3(.39, .65, 1.), vec3(1., .97, .91), smoothstep(.06, .62, temperature));
                    tint = mix(tint, vec3(1., .68, .40), smoothstep(.71, 1., temperature));
                    return tint * light;
                }

                void main() {
                    vec3 ray = normalize(rotation * vec3(frame * lens + vec2(0., rise), -1.));
                    float height = ray.y;
                    vec3 sky = mix(horizon, zenith, smoothstep(-.52, .76, height));
                    bool seeBlackHole = celestialMode == 1 && dot(ray, blackHoleDirection) > .85;
                    vec2 blackHolePoint = seeBlackHole ? blackHolePlane(ray) : vec2(0.);
                    if (night > .005) {
                        vec3 starRay = seeBlackHole ? lensStars(ray, blackHolePoint) : ray;
                        float latitude = asin(clamp(starRay.y, -1., 1.));
                        vec2 panorama = vec2(atan(starRay.x, -starRay.z) / 6.2831853 + .5, latitude / 3.14159265 + .5);
                        bool space = celestialMode == 1;
                        float visible = night * smoothstep(-.20, .10, height);
                        if (!space) sky *= 1. - visible * .39;
                        vec3 points = starField(panorama, space);
                        sky = exposure(sky, points * visible * (space ? 3.06 : 1.92));
                    }
                    float facing = dot(ray, celestial);
                    if (seeBlackHole) sky = drawBlackHole(sky, blackHolePoint);
                    else if (celestialMode == 2) sky = drawThreeSuns(sky, ray);
                    else if (celestialMode == 0 && facing > .67) {
                        vec3 side = normalize(cross(vec3(0., 1., 0.), celestial));
                        vec3 up = normalize(cross(celestial, side));
                        vec2 plane = vec2(dot(ray, side), dot(ray, up));
                        float diameter = mix(.040, .031, moon);
                        float r = length(plane) / diameter;
                        float angle = atan(plane.y, plane.x);
                        float corona = exp(-r * mix(1.31, 1.9, moon));
                        float veil = exp(-r * .45) * (1. + .12 * sin(angle * 7. + r * .38) + .085 * cos(angle * 13. - r * .27));
                        sky += mix(dusk, vec3(.59, .70, .95), moon) *
                            (corona * mix(.88, .34, moon) + veil * mix(.175, .062, moon)) * discBrightness;
                        float disc = 1. - smoothstep(mix(.88, .97, moon), mix(1.12, 1.025, moon), r);
                        if (disc > .001) {
                            vec3 lunar = texture2D(moonMap, plane / diameter * .5 + .5).rgb;
                            lunar *= mix(.80, 1.08, sqrt(max(0., 1. - r * r)));
                            vec3 solar = mix(dusk, vec3(1., .994, .949), 1. - smoothstep(.10, 1.16, r));
                            sky = mix(sky, mix(solar, lunar, moon), disc * discBrightness);
                        }
                    }
                    gl_FragColor = vec4(clamp(sky, 0., 1.), 1.);
                }
            `
        });
        const dome = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
        // Draw the background after opaque scenery so covered pixels skip the sky shader.
        dome.renderOrder = 1000;
        dome.frustumCulled = false;
        scene.add(dome);
        return {
            setMode: celestialModes.setMode,
            suns: celestialModes.uniforms.threeSunDirection.value,
            setLight(top, rim, tint, direction, stars, moon, brightness) {
                uniforms.zenith.value.copy(top);
                uniforms.horizon.value.copy(rim);
                uniforms.dusk.value.copy(tint);
                uniforms.celestial.value.copy(direction);
                uniforms.night.value = stars;
                uniforms.moon.value = Number(moon);
                uniforms.discBrightness.value = brightness;
            },
            align(camera, aspect, overview, time) {
                uniforms.rotation.value.setFromMatrix4(camera.matrixWorld);
                uniforms.skyTime.value = time;
                uniforms.skyOverview.value = overview;
                const field = .66 + overview * .30;
                uniforms.lens.value.set(field * aspect, field);
                uniforms.rise.value = overview * .34;
            }
        };
    };
})();
