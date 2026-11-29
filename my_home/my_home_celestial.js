(() => {
    'use strict';

    window.createMyHomeCelestial = THREE => {
        const direction = (azimuth, elevation) => new THREE.Vector3(
            Math.sin(azimuth) * Math.cos(elevation),
            Math.sin(elevation),
            Math.cos(azimuth) * Math.cos(elevation)
        );
        // The entrance opens toward +Z, so all three modes are framed from the front of the house.
        const blackHole = direction(.06, .385);
        const suns = [direction(.44, .395), direction(.035, .491), direction(-.39, .438)];
        const modes = { earth: 0, gargantua: 1, three: 2 };
        const uniforms = {
            celestialMode: { value: modes.earth },
            skyTime: { value: 0 },
            blackHoleDirection: { value: blackHole },
            threeSunDirection: { value: suns }
        };
        const fragmentShader = `
            uniform int celestialMode;
            uniform float skyTime;
            uniform vec3 blackHoleDirection, threeSunDirection[3];

            vec2 viewPlane(vec3 ray, vec3 direction) {
                vec3 horizontal = normalize(cross(vec3(0., 1., 0.), direction));
                return vec2(dot(ray, horizontal), dot(ray, cross(direction, horizontal)));
            }

            const float blackHoleSize = .122;
            const float overviewBlackHoleSize = .105;
            const mat2 discTilt = mat2(.999, .046, -.046, .999);

            // Project the center onto the overview screen, then draw with equal scale along both axes.
            mat2 blackHoleScreenBasis(vec3 ray, out vec2 offset) {
                vec3 forward = -rotation[2];
                vec3 direction = blackHoleDirection;
                vec2 center = vec2(dot(direction, rotation[0]), dot(direction, rotation[1])) / dot(direction, forward);
                vec3 horizontal = normalize(cross(vec3(0., 1., 0.), direction));
                vec2 axis = normalize(vec2(dot(horizontal, rotation[0]), dot(horizontal, rotation[1])) - center * dot(horizontal, forward));
                offset = vec2(dot(ray, rotation[0]), dot(ray, rotation[1])) / dot(ray, forward) - center;
                return mat2(axis, vec2(axis.y, -axis.x));
            }

            vec2 blackHolePlane(vec3 ray) {
                vec2 angular = viewPlane(ray, blackHoleDirection) / blackHoleSize;
                if (skyOverview > 0. && dot(blackHoleDirection, -rotation[2]) > .15) {
                    vec2 offset;
                    mat2 basis = blackHoleScreenBasis(ray, offset);
                    angular = mix(angular, (offset * basis) / overviewBlackHoleSize, skyOverview);
                }
                return discTilt * angular;
            }

            vec3 lensStars(vec3 ray, vec2 point) {
                float r = length(point);
                if (r < .82 || r > 2.25) return ray;
                float strength = .21 * (1. - smoothstep(.84, 2.25, r)) / r;
                vec2 shift = (point * discTilt) * strength;
                vec3 side = normalize(cross(vec3(0., 1., 0.), blackHoleDirection));
                vec3 angularShift = (side * shift.x + cross(blackHoleDirection, side) * shift.y) * blackHoleSize;
                if (skyOverview > 0. && dot(blackHoleDirection, -rotation[2]) > .15) {
                    vec2 offset;
                    vec2 screenShift = blackHoleScreenBasis(ray, offset) * shift;
                    vec3 worldShift = rotation * vec3(screenShift, 0.) * overviewBlackHoleSize * dot(ray, -rotation[2]);
                    angularShift = mix(angularShift, worldShift, skyOverview);
                }
                return normalize(ray - angularShift);
            }

            float skyHash(vec2 p) {
                vec3 h = fract(p.xyx * vec3(.1031, .1030, .0973));
                h += dot(h, h.yzx + 19.19);
                return fract((h.x + h.y) * h.z);
            }

            float skyNoise(vec2 p) {
                vec2 i = floor(p), f = fract(p);
                vec2 t = f * f * (3. - 2. * f);
                return mix(mix(skyHash(i), skyHash(i + vec2(1., 0.)), t.x),
                    mix(skyHash(i + vec2(0., 1.)), skyHash(i + 1.), t.x), t.y);
            }

            float filaments(float ring, float angle) {
                // Inner parts turn faster. The slowly varying phase also winds the streams along the disc.
                float scaledRadius = max(.75, ring);
                float orbit = angle - .35 * skyTime / (scaledRadius * sqrt(scaledRadius));
                float twist = orbit + ring * 3.7;
                vec2 loop = vec2(cos(twist), sin(twist));
                float eddy = skyNoise(loop * 4.3 + vec2(ring * 5.6, ring * 10.));
                float strands = skyNoise(loop * 11.8 + vec2(ring * 52., ring * 22.) + eddy * 1.9);
                return .37 + .93 * eddy * eddy + .45 * strands;
            }

            vec3 exposure(vec3 sky, vec3 radiance) {
                return 1. - (1. - sky) * exp(-radiance);
            }

            float bell(float distance) {
                return exp(-distance * distance);
            }

            float gasDensity(float radius, float angle, float height) {
                float drift = skyTime * .24 / max(.75, radius * sqrt(radius));
                float spiral = angle - drift + radius * 1.7;
                vec2 loop = vec2(cos(spiral), sin(spiral));
                float curl = skyNoise(loop * 2.6 + vec2(radius * 1.4, height * 4.1));
                vec2 volume = loop * (2.8 + radius * 1.15) + vec2(height * 7.5, radius * 3.9) + curl * 1.85;
                float body = skyNoise(volume);
                float grain = skyNoise(volume * 3.45 + vec2(curl * 2.1, radius));
                return smoothstep(.18, .81, body * .63 + curl * .20 + grain * .17);
            }

            vec3 drawBlackHole(vec3 sky, vec2 p) {
                float r = length(p);
                float angle = atan(p.y, p.x);
                float sideLight = mix(.67, 1.19, smoothstep(-1.8, 1.2, p.x));
                float outsideShadow = smoothstep(.796, .816, r);
                sky *= outsideShadow;
                vec3 cool = vec3(.65, .75, 1.);
                vec3 white = vec3(1., .95, .89);
                vec3 copper = vec3(1., .59, .37);

                float top = smoothstep(-.08, .16, p.y);
                float ring = length(vec2(p.x / 1.04, p.y / mix(.955, 1.02, top)));
                float inner = exp(-abs(r - .819) * 91.) * .88;
                float archCore = bell((ring - .947) / mix(.052, .070, top));
                float arcGas = gasDensity(ring, angle, p.y);
                float archBody = bell((ring - .98) / .175) * mix(filaments(ring, angle), arcGas + .35, .47);
                float arch = (archCore * 2.65 + archBody * .95) * mix(.70, 1., top) * outsideShadow;

                // Above the disc's midline the background is occulted by the shadow.
                float centre = -.041 * exp(-p.x * p.x * .64);
                float across = p.y - centre;
                vec2 disc = vec2(p.x, across / .156);
                float radius = length(disc);
                float front = max(outsideShadow, 1. - smoothstep(-.05, .02, across));
                float layer = smoothstep(.78, .97, radius) * (1. - smoothstep(2.1, 3.65, radius));
                float stream = filaments(radius, atan(disc.y, disc.x));
                float core = bell((radius - 1.09) / .38);
                float gas = gasDensity(radius, atan(disc.y, disc.x), across);
                float density = layer * front * exp(-abs(across) * 5.3) * sideLight * (.30 + .40 * stream + .80 * gas);
                vec3 discLight = mix(copper, white, .35 + core * .65) * density * (.58 + core * 3.35);

                // The falloff around the lensed rim is stretched along the disc. The dark shadow still uses r.
                float ellipse = length(vec2(p.x / 1.42, p.y / .95));
                float distanceToRim = abs(ellipse - .92);
                float halo = .26 * exp(-distanceToRim * 3.12) + .13 * exp(-distanceToRim * 1.40);
                halo *= mix(.32, 1., outsideShadow);
                float plume = gasDensity(length(vec2(p.x, across * 2.65)), atan(across * 2.65, p.x), across);
                float haze = exp(-abs(across) * 3.95 - p.x * p.x * .31) * (.13 + plume * .40) * front;
                float envelope = 1. - smoothstep(3.05, 4.35, r);
                vec3 light = cool * (inner + halo) + white * arch * sideLight + discLight + haze * mix(cool, copper, .47 + gas * .31);
                return exposure(sky, light * envelope);
            }

            vec3 drawCompanionSun(vec3 sky, vec3 ray, vec3 direction, float size, vec3 tint, float detail) {
                if (dot(ray, direction) < .83) return sky;
                vec2 p = viewPlane(ray, direction) / size;
                vec3 forward = -rotation[2];
                vec2 radial = viewPlane(forward, direction);
                // Keep the photosphere from stretching at the edges of the wide overview lens.
                p += radial * dot(p, radial) / max(.60, 1. + dot(forward, direction));
                float r = length(p);
                if (r > 6.3) return sky;
                float angle = atan(p.y, p.x);
                float height = max(0., r - 1.);
                float streak = sin(angle * 5. + .55 * cos(angle * 3. + detail) + height * .66) * .5 + .5;
                float rayDetail = sin(angle * 13. + detail) * .5 + .5;
                float streamer = streak * streak * (.38 + .62 * rayDetail) / (1. + height * height * 2.4);
                float glow = 1.14 * exp(-height * 4.4) + .36 * exp(-height * 1.20) + streamer * .63;
                glow *= 1. - smoothstep(4.6, 6.3, r);
                vec3 color = exposure(sky, tint * glow);
                if (r < 1.042) {
                    float limb = smoothstep(.34, 1.06, r);
                    vec3 disc = mix(vec3(1., .994, .967), mix(tint, vec3(1.), .58), limb * .62);
                    color = mix(color, disc, 1. - smoothstep(.965, 1.042, r));
                }
                return color;
            }

            vec3 drawThreeSuns(vec3 sky, vec3 ray) {
                sky = drawCompanionSun(sky, ray, threeSunDirection[0], .076, vec3(1., .59, .19), .3);
                sky = drawCompanionSun(sky, ray, threeSunDirection[1], .055, vec3(1., .88, .70), 2.6);
                return drawCompanionSun(sky, ray, threeSunDirection[2], .039, vec3(.39, .66, 1.), 5.4);
            }
        `;

        return {
            uniforms,
            fragmentShader,
            setMode(mode) {
                uniforms.celestialMode.value = modes[mode];
                return mode === 'gargantua' ? blackHole : suns[0];
            }
        };
    };
})();
