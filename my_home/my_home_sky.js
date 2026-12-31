(() => {
    'use strict';

    // One small, mipmapped texture for the whole sky. R is the Moon, G/B are
    // seamless turbulence at two scales, and A is the mottled stellar surface.
    function surfaceMap(THREE) {
        const size = 128;
        const pixels = new Uint8ClampedArray(size * size * 4);
        let seed = 7321;
        const random = () => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed / 4294967296;
        };
        const lattice = Float32Array.from({length: size * size}, random);
        const sample = (x, y, mask) => lattice[(y & mask) * size + (x & mask)];
        const mix = (a, b, t) => a + (b - a) * t;
        function noise(x, y, period) {
            const sx = x * period, sy = y * period, i = Math.floor(sx), j = Math.floor(sy);
            const dx = sx - i, dy = sy - j, mask = period - 1;
            const u = dx * dx * (3 - 2 * dx), v = dy * dy * (3 - 2 * dy);
            return mix(mix(sample(i, j, mask), sample(i + 1, j, mask), u),
                mix(sample(i, j + 1, mask), sample(i + 1, j + 1, mask), u), v);
        }

        // Fallback maria while the optional terrain loads or if the user is offline.
        const maria = [
            [-.55, -.18, .36, .32, 69], [-.34, .07, .29, .20, 76],
            [-.29, .42, .29, .27, 87], [-.17, -.39, .22, .17, 85],
            [-.48, -.42, .10, .09, 76], [.19, .36, .21, .20, 83],
            [.36, .12, .24, .18, 91], [.50, -.15, .16, .18, 72],
            [.72, .28, .11, .13, 97], [.31, -.32, .095, .10, 60]
        ];
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
            const u = (x + .5) / size, v = (y + .5) / size;
            const broad = noise(u, v, 8), medium = noise(u, v, 16), small = noise(u, v, 32);
            const grain = noise(u, v, 64), grit = random();
            const k = 4 * (y * size + x);
            const relief = (small - .5) * .7 + (grain - .5) * .4 + (grit - .5) * .33;
            const px = 2 * u - 1 + (medium - .5) * .142, py = 1 - 2 * v + (broad - .5) * .135;
            let sea = 0;
            for (let i = 0; i < maria.length; i++) {
                const basin = maria[i], dx = (px - basin[0]) / basin[2], dy = (py - basin[1]) / basin[3];
                const edge = 1.26 - dx * dx - dy * dy + relief * 1.12;
                if (edge > 0) sea = Math.max(sea, basin[4] * Math.min(1, edge * 1.65));
            }
            pixels[k] = 187 + 34 * (medium - .5) + relief * 61 - sea * .74;
            pixels[k + 1] = 255 * (.48 * broad + .28 * medium + .16 * small + .08 * grain);
            pixels[k + 2] = 255 * (.54 * small + .30 * grain + .16 * grit);
            pixels[k + 3] = 255 * (.32 * medium + .31 * grain + .37 * grit);
        }
        const map = new THREE.DataTexture(new Uint8Array(pixels.buffer), size, size);
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.magFilter = THREE.LinearFilter;
        map.minFilter = THREE.LinearMipmapLinearFilter;
        map.generateMipmaps = true;
        map.needsUpdate = true;
        return map;
    }

    window.createMyHomeSky = (THREE, scene, weather) => {
        const celestialModes = window.createMyHomeCelestial(THREE);
        // The galactic plane cuts across the view from the front door (+Z).
        // Offset the spin axis slightly so the band changes inclination as it rises.
        const pole = new THREE.Vector3(.79, 1, -.42).normalize();
        const center = new THREE.Vector3(0, .42, 1).normalize();
        const tangent = new THREE.Vector3().crossVectors(pole, center);
        const galactic = new THREE.Matrix4().makeBasis(tangent, pole, center).transpose();
        const spinAxis = new THREE.Vector3(.56, 1, -.28).normalize();
        const spin = new THREE.Matrix4();
        const uniforms = {
            ...celestialModes.uniforms, weather,
            surfaceMap: { value: surfaceMap(THREE) },
            rotation: { value: new THREE.Matrix3() },
            starRotation: { value: new THREE.Matrix3() },
            lens: { value: new THREE.Vector2() },
            arcScale: { value: new THREE.Vector2(1, 1) },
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
            extensions: { derivatives: true },
            vertexShader: `
                varying vec2 frame;
                void main() { frame = position.xy; gl_Position = vec4(position.xy, 1., 1.); }
            `,
            fragmentShader: `
                uniform sampler2D surfaceMap;
                uniform mat3 rotation, starRotation;
                uniform vec2 lens;
                uniform vec2 arcScale;
                uniform vec3 zenith, horizon, celestial, dusk, weather;
                uniform float rise, night, moon, discBrightness;
                varying vec2 frame;
                ${celestialModes.fragmentShader}

                // Both star layers and the dust share one celestial frame.
                // Equal-area projection puts its only singularity below the ground.
                vec3 starField(vec2 grid, float density, bool fine) {
                    vec2 dx = dFdx(grid), dy = dFdy(grid);
                    float seed = skyHash(floor(grid) + 17.53);
                    if (seed > density) return vec3(0.);
                    vec2 id = floor(grid);
                    vec2 offset = vec2(skyHash(id + 41.73), skyHash(id - 27.52));
                    float magnitude = skyHash(id + 6.12);
                    float peak = magnitude * magnitude;
                    peak *= peak * peak;
                    float margin = fine ? .19 : .14 + .17 * peak;
                    vec2 d = fract(grid) - mix(vec2(margin), vec2(1. - margin), offset);
                    // Invert the local projection so the cores stay round at wide viewing angles.
                    vec2 screen = mat2(dy.y, -dx.y, -dy.x, dx.x) * d;
                    float radius = length(screen) / max(.00004, abs(dx.x * dy.y - dx.y * dy.x));
                    float size = fine ? .55 : .64 + .43 * peak;
                    float power = fine ? .067 + .30 * peak : .21 + 2.17 * peak;
                    float light = power * bell(radius / size);
                    if (!fine && peak > .38) {
                        light += .17 * peak * bell(radius / 2.46);
                        light *= 1. + .057 * sin(skyTime * (.75 + offset.x) + 30. * offset.y);
                    }
                    light *= 1. - smoothstep(margin * .72, margin, max(abs(d.x), abs(d.y)));
                    float temperature = skyHash(id + 13.2);
                    vec3 tint = mix(vec3(.42, .65, 1.), vec3(1., .97, .91), smoothstep(.03, .58, temperature));
                    tint = mix(tint, vec3(1., .63, .35), smoothstep(.76, 1., temperature));
                    return tint * light;
                }

                // The broad halo, luminous clouds and intervening dust have different
                // widths and structure. Reuse the seamless G/B/A channels at each scale.
                vec3 milkyWay(vec3 axis, vec2 uv, out float stars) {
                    stars = 0.;
                    if (abs(axis.y) > .61) return vec3(0.);
                    vec2 broad = texture2D(surfaceMap, uv * .71).gb - .5;
                    vec2 p = uv + .053 * broad;
                    vec2 cloud = texture2D(surfaceMap, p * 2.17).gb - .5;
                    vec2 fleck = texture2D(surfaceMap, p * 6.72 + .049 * cloud).gb - .5;
                    vec3 grain = texture2D(surfaceMap, uv * 15.3).gba - .5;
                    float center = smoothstep(.65, 1., axis.z);
                    float bulge = smoothstep(.916, .999, axis.z);
                    float detail = .58 * cloud.x + .32 * fleck.x + .20 * grain.x + .14 * grain.z;
                    float latitude = axis.y + .117 * broad.x + .073 * detail;
                    float halo = bell(latitude * 3.76) * (1. - smoothstep(.46, .61, abs(axis.y)));
                    float body = bell(latitude * (8.8 - 2.5 * bulge));
                    float ridge = bell((latitude + .023 + .057 * broad.y) * 15.);
                    float seam = latitude + .087 * broad.y + .11 * cloud.y + .043 * fleck.y;
                    float dust = bell(seam * 25.) + .46 * bell((seam - .062 - .1 * broad.x) * 41.);
                    float veil = clamp(1. - (.77 + 1.26 * broad.x + .53 * cloud.x) * dust, .05, 1.);
                    float knots = max(.03, .59 + 1.78 * broad.x + 2.4 * detail);
                    float glow = (.226 * body + .176 * ridge) * (.72 + .62 * center + .35 * bulge) * knots * veil;
                    float haze = halo * max(.02, .070 + .136 * detail + .073 * broad.y);
                    stars = clamp((glow * 4.8 + haze) * (1. + grain.y), 0., 1.);
                    vec3 mist = mix(vec3(.22, .48, 1.2), vec3(.88, .40, 1.1), smoothstep(-.25, .15, broad.y));
                    vec3 stardust = mix(vec3(.38, .61, 1.), vec3(1., .65, .36), bulge);
                    vec3 pink = vec3(1., .24, .39) * smoothstep(.18, .43, cloud.y + fleck.x * .42);
                    return haze * mist + glow * (stardust + .78 * pink + .31 * knots);
                }

                // A distant broken cloud deck behind the low cumulus volumes.
                // Project in world space to keep the gaps anchored as the camera pans.
                vec3 cloudDeck(vec3 sky, vec3 ray) {
                    vec2 q = ray.xz * .235 / (max(0., ray.y) + .14);
                    q -= skyTime * vec2(.0015, .00054);
                    vec2 coarse = texture2D(surfaceMap, q * .48).gb - .5;
                    vec2 mid = texture2D(surfaceMap, q * 1.16 + coarse * .083).gb - .5;
                    float textureDetail = texture2D(surfaceMap, q * 3.11 + mid * .068).g - .5;
                    float shape = coarse.x + .59 * mid.x + .12 * mid.y + .21 * textureDetail;
                    float cover = weather.x;
                    float density = smoothstep(.24, .76, shape * 1.74 + cover) * smoothstep(-.02, .25, ray.y);
                    float glint = smoothstep(.5, .98, dot(ray, celestial));
                    vec3 shadow = mix(zenith, horizon, .37);
                    vec3 pearl = mix(horizon, dusk, .32 + glint * .4);
                    vec3 tint = mix(shadow * .75, pearl, clamp(.64 - 1.53 * shape + glint * .35, .0, 1.));
                    tint *= (1.18 - .23 * weather.y) * (.92 + .19 * mid.x + .085 * textureDetail);
                    if (celestialMode == 1) {
                        tint = mix(zenith, vec3(.32,.32,.36), .36 - .51 * shape + .35 * glint);
                    }
                    return mix(sky, tint, density * smoothstep(0., .45, cover) * (.76 + .21 * cover));
                }

                // One sky direction per pixel. In the black-hole sky sweep
                // equal arcs across the entire star field, so the outer parts
                // of the view do not magnify, bank or rise on a horizontal turn.
                vec3 skyRay(vec2 plane) {
                    if (celestialMode != 1) return normalize(rotation * vec3(plane, -1.));
                    vec3 right = rotation[0];
                    vec3 forward = vec3(right.z, 0., -right.x);
                    vec2 angle = plane * arcScale;
                    vec2 s = sin(angle), c = cos(angle);
                    vec2 pitch = vec2(rotation[1].y, -rotation[2].y);
                    vec2 latitude = mat2(c.y,s.y,-s.y,c.y) * pitch;
                    vec3 around = forward * c.x + right * s.x;
                    vec3 panorama = around * latitude.x + vec3(0., latitude.y, 0.);
                    // Avoid a mirrored band of stars if a row crosses a pole.
                    if (latitude.x > .5) return panorama;
                    vec3 polar = normalize(rotation * vec3(plane, -1.));
                    return normalize(mix(polar, panorama, smoothstep(.05, .5, latitude.x)));
                }

                void main() {
                    vec2 plane = frame * lens + vec2(0., rise);
                    vec3 ray = skyRay(plane);
                    float height = ray.y;
                    vec3 sky = mix(horizon, zenith, smoothstep(-.52, .76, height));
                    bool space = celestialMode == 1;
                    float facing = dot(ray, celestial);
                    bool seeBlackHole = space && facing > .77;
                    vec2 blackHolePoint = seeBlackHole ? blackHolePlane(ray) : vec2(0.);
                    seeBlackHole = seeBlackHole && dot(blackHolePoint, blackHolePoint) < 4.2 * 4.2;
                    if (night > .001 && height > -.20) {
                        vec3 starRay = seeBlackHole ? lensStars(ray, blackHolePoint) : ray;
                        vec3 axis = starRotation * starRay;
                        vec2 panorama = axis.xz * inversesqrt(max(.08, 1. + axis.y));
                        float visible = night * smoothstep(-.17, .20, height);
                        float clusters = 0.;
                        vec3 galaxy = vec3(0.);
                        if (!space) {
                            vec3 tint = mix(vec3(.88, .97, 1.09), vec3(.31, .39, .57), smoothstep(-.06, .79, height));
                            sky *= mix(vec3(1.), tint, night * smoothstep(-.20, -.03, height));
                            if (celestialMode == 0 && moon > .5)
                                visible *= 1. - .99 * smoothstep(.918, .997, dot(ray, celestial));
                            galaxy = milkyWay(axis, panorama, clusters) * night * smoothstep(-.04, .31, height);
                        }
                        vec3 points = starField(panorama * 59., .33, false) * (1. + .53 * clusters);
                        points += starField(panorama * 143. + 4.2, .63, true) * (.59 + 3.1 * clusters);
                        sky = exposure(sky, visible * (galaxy + points * (space ? 2.8 : 1.)));
                    }
                    // Let the accretion disc shine through the cloud deck.
                    if (weather.x > 0. && celestialMode == 1) sky = cloudDeck(sky, ray);
                    if (seeBlackHole) sky = drawBlackHole(sky, blackHolePoint);
                    else if (celestialMode == 2) sky = drawThreeSuns(sky, ray);
                    else if (celestialMode == 0 && dot(ray, celestial) > .905) {
                        vec3 body = moon > .5 ? drawMoon(sky, ray, celestial)
                            : daylightSun(sky, ray, celestial, dusk);
                        sky = mix(sky, body, discBrightness);
                    }
                    if (weather.x > 0. && celestialMode != 1) sky = cloudDeck(sky, ray);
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
            // NASA Scientific Visualization Studio / Ernie Wright, LRO full Moon.
            // Replace only the red channel once. Keep the same texture and GPU program.
            setMoonSurface(buffer) {
                const map = uniforms.surfaceMap.value;
                const pixels = map.image.data;
                if (buffer?.byteLength !== pixels.length / 4) return;
                const luminance = new Uint8Array(buffer);
                for (let i = 0; i < luminance.length; i++) pixels[4 * i] = luminance[i];
                map.needsUpdate = true;
            },
            setMode: celestialModes.setMode,
            suns: celestialModes.uniforms.threeSunDirection.value,
            sunScale: celestialModes.uniforms.threeSunScale.value,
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
                const eyeField = camera.userData.eyeField ?? (camera.isPerspectiveCamera ? 1 / camera.projectionMatrix.elements[5] : .66);
                const field = THREE.MathUtils.lerp(eyeField, .96, overview);
                if (uniforms.celestialMode.value === 1) {
                    // Fix the star map to the same world bearings as the disc.
                    // Twinkling and accretion still run on skyTime.
                    uniforms.starRotation.value.setFromMatrix4(galactic);
                    // Use the actual camera half-angles, not the tangent lengths of
                    // its image plane. Convert the horizontal arc to longitude at
                    // the disc's elevation. All sky detail shares the same bearing.
                    const longitude = Math.hypot(uniforms.celestial.value.x, uniforms.celestial.value.z);
                    const width = field * aspect;
                    const halfYaw = Math.min(Math.PI / 2, Math.atan(width) / Math.max(.01, longitude));
                    const scale = uniforms.arcScale.value.set(halfYaw / width, Math.atan(field) / field);
                    uniforms.holeRadius.value.copy(scale).multiplyScalar(THREE.MathUtils.lerp(.160, .138, overview));
                } else if (uniforms.night.value > .001) {
                    spin.makeRotationAxis(spinAxis, time * .00135).premultiply(galactic);
                    uniforms.starRotation.value.setFromMatrix4(spin);
                }
                uniforms.lens.value.set(field * aspect, field);
                uniforms.rise.value = overview * .34;
            }
        };
    };
})();
