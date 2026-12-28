(() => {
    'use strict';

    window.createMyHomeCelestial = THREE => {
        const direction = (azimuth, elevation) => new THREE.Vector3(
            Math.sin(azimuth) * Math.cos(elevation),
            Math.sin(elevation),
            Math.cos(azimuth) * Math.cos(elevation)
        );
        // The entrance opens toward +Z, so all three modes are framed from the front of the house.
        const blackHole = direction(-.025, .516);
        const originalSuns = [direction(.418, .399), direction(.006, .54), direction(-.293, .428)];
        const suns = originalSuns.map(sun => sun.clone());
        const sunScale = new Float32Array([1, 1, 1]);
        const modes = { earth: 0, gargantua: 1, three: 2 };
        const uniforms = {
            celestialMode: { value: modes.earth },
            skyTime: { value: 0 },
            blackHoleDirection: { value: blackHole },
            threeSunDirection: { value: suns },
            threeSunScale: { value: sunScale }
        };
        const fragmentShader = `
            uniform int celestialMode;
            uniform float skyTime, threeSunScale[3];
            uniform vec3 blackHoleDirection, threeSunDirection[3];

            vec2 viewPlane(vec3 ray, vec3 direction) {
                vec3 horizontal = abs(direction.y) > .99999 ? vec3(1., 0., 0.)
                    : normalize(cross(vec3(0., 1., 0.), direction));
                return vec2(dot(ray, horizontal), dot(ray, cross(direction, horizontal)));
            }

            const float blackHoleSize = .160;
            const float overviewBlackHoleSize = .138;

            // Project the center in camera space. Measure both disc axes in
            // screen units so the outer wing cannot stretch while turning the camera.
            mat2 blackHoleBasis(vec2 center) {
                vec3 direction = blackHoleDirection;
                vec3 horizontal = cross(vec3(0., 1., 0.), direction);
                vec2 axis = normalize(vec2(dot(horizontal, rotation[0]), dot(horizontal, rotation[1]))
                    + center * dot(horizontal, rotation[2]));
                return mat2(axis, vec2(axis.y, -axis.x));
            }

            vec2 blackHoleCenter() {
                vec3 d = blackHoleDirection * rotation;
                return d.xy / max(.001, -d.z);
            }

            float blackHoleScale() {
                return mix(blackHoleSize, overviewBlackHoleSize, skyOverview);
            }

            vec2 blackHolePlane(vec3 ray) {
                if (dot(blackHoleDirection, rotation[2]) >= 0.) return vec2(5.);
                vec2 center = blackHoleCenter();
                vec3 view = ray * rotation;
                vec2 offset = view.xy / -view.z - center;
                return (offset * blackHoleBasis(center)) / blackHoleScale();
            }

            vec3 lensStars(vec3 ray, vec2 point) {
                float r = length(point);
                if (r < .82 || r > 2.25) return ray;
                float strength = .21 * (1. - smoothstep(.84, 2.25, r)) / r;
                vec2 shift = blackHoleBasis(blackHoleCenter()) * point * strength;
                vec3 worldShift = rotation * vec3(shift, 0.) * blackHoleScale() * dot(ray, -rotation[2]);
                return normalize(ray - worldShift);
            }

            float skyHash(vec2 p) {
                vec3 h = fract(p.xyx * vec3(.1031, .1030, .0973));
                h += dot(h, h.yzx + 19.19);
                return fract((h.x + h.y) * h.z);
            }

            vec3 exposure(vec3 sky, vec3 radiance) {
                return 1. - (1. - sky) * exp(-radiance);
            }

            float bell(float distance) {
                return exp(-distance * distance);
            }

            // Gaps between bright sectors come from weaker emission on the same
            // surface. Its silhouette stays fixed as the light travels around it.
            float emission(vec2 direction, vec2 inner, vec2 outer) {
                float a = dot(direction, inner);
                float b = dot(direction, outer);
                float wake = .84 * a + .54 * (direction.x * inner.y - direction.y * inner.x);
                return .33 + .57 * smoothstep(-.33, .98, wake)
                     + .81 * smoothstep(.86, 1., a) + .60 * smoothstep(.15, .99, b)
                     + .38 * smoothstep(.73, .99, -a);
            }

            // Inner gas makes two turns per outer orbit. Both texture offsets
            // wrap by whole periods, including at the azimuth seam.
            float plasma(float radius, float angle, float turns) {
                vec2 uv = vec2(angle * .15915494 + radius * .16, radius * .91);
                vec2 inner = texture2D(surfaceMap, vec2(2. * uv.x - 4. * turns, uv.y)).gb;
                vec2 outer = texture2D(surfaceMap, uv - vec2(turns, 0.)).gb;
                vec2 gas = mix(inner, outer, smoothstep(1.14, 2.53, radius));
                return .10 + 2.22 * gas.x * gas.x + .62 * gas.y;
            }

            vec3 drawBlackHole(vec3 sky, vec2 p) {
                float r = length(p);
                if (r >= 4.2) return sky;
                p = mat2(.99953, .031, -.031, .99953) * p;
                float x = abs(p.x);
                float pixel = clamp(length(fwidth(p)) * .7, .008, .12);
                float rim = max(.012, pixel * .72);
                float outer = smoothstep(.695 - rim, .901 + rim, r);
                float approach = smoothstep(-1.6, 1.6, p.x);
                vec3 hot = mix(vec3(1., .857, .71), vec3(1., .951, .884), approach);
                vec3 amber = mix(vec3(.95, .507, .338), vec3(1., .715, .531), approach);
                float boost = mix(.943, 1.057, approach);
                vec3 light = vec3(0.);

                // The screen basis reflects X. Undo that reflection once, after
                // the tilt, so increasing orbital phase looks counterclockwise.
                p.x = -p.x;
                float turns = fract(skyTime / 40.);
                float phase = 6.2831853 * turns;
                vec2 inner = vec2(cos(2. * phase - 1.90), sin(2. * phase - 1.90));
                vec2 slow = vec2(cos(phase + .40), sin(phase + .40));
                float flux = emission(p / max(r, .01), inner, slow);
                vec3 warm = vec3(1., .716, .47);

                // Project the far side and the near side onto one continuous disc.
                float y = p.y + .024 * exp(-.55 * x * x);
                if (y < 1.80 && y > -.54 && r > .06) {
                    float arc = smoothstep(.04, .34, y);
                    vec2 q = vec2(p.x, y * 8.36);
                    // Approximate the bend with b^2 = R^2 sin^2(a) + bend * R.
                    // Use the positive root in rationalized form near the far axis.
                    float b2 = r * r;
                    float invDistance = inversesqrt(max(.00001, dot(q, q)));
                    float depth = 1. + q.y * invDistance;
                    float bend = .213 * depth * depth;
                    float projected = 2. * b2 * invDistance;
                    float orbit = 2. * b2 / max(.00001, length(vec2(bend, projected)) + bend);
                    if (orbit < 3.81 && orbit > 1.03) {
                        float angle = atan(mix(q.y, y, smoothstep(-.012, .012, y)), q.x);
                        float grain = plasma(orbit, angle, turns);
                        float rear = arc * (1. - smoothstep(1.53, 2.45, x));
                        // Extend the rear glow outward, keeping the inner shadow clear.
                        float radial = (orbit - 1.442) * (1. - .585 * rear);
                        float core = 1.14 * exp(-abs(radial) * 9.8) + .69 * bell(radial * 2.51);
                        float apron = .61 * bell(radial * 1.51) + .43 * (1. - rear);
                        float front = max(outer, 1. - smoothstep(-.044, .008, y));
                        float gas = smoothstep(1.03, 1.34, orbit) * (1. - smoothstep(1.97, 3.81, orbit)) * front;
                        float intensity = mix(.90, flux, mix(.66 * outer, 1., rear));
                        float strength = gas * (core + apron) * grain * intensity
                            * (1. - rear * smoothstep(2.27, 3.26, orbit));
                        light += mix(hot, amber, smoothstep(1.42, 2.99, orbit)) * strength * boost;
                    }
                }
                // The secondary image sees the same light through a narrower arc.
                if (r < 1.8 && r > .6 && p.y < .10) {
                    float band = (length(vec2(p.x / 1.082, p.y / .991)) - 1.) / .165;
                    float grain = plasma(1.32 + band * .305, atan(p.y, p.x), turns);
                    float layer = .675 * bell(band * .98) + .86 * exp(-abs(band) * 2.89);
                    float falloff = outer * (1. - smoothstep(-.21, .10, p.y));
                    light += hot * layer * flux * grain * boost * falloff;
                }
                // The foreground crosses the shadow from left to right.
                if (abs(y) < .56) {
                    float plane = exp(-x * x * .264);
                    float crest = y + .095 - .013 * x * x;
                    float angle = .84 * p.x - 1.57 + 1.42 * crest;
                    float nearFlux = emission(vec2(cos(angle), sin(angle)), inner, slow);
                    float grain = plasma(1.47 + 2.32 * crest, angle, turns);
                    float ridge = bell(crest / (.114 + pixel * .50));
                    float scatter = exp(-.18 * x * x - abs(crest) * 6.82) * (1. - smoothstep(.37, .56, abs(y)));
                    light += (hot * 1.54 * ridge * plane * grain + warm * .86 * scatter) * nearFlux;
                }
                // Single-pass veiling glare: scattered light reaches the silhouette,
                // while background stars are still completely occulted by the shadow.
                float ringHaze = bell((r - 1.11) * 2.41);
                float broad = exp(-.53 * p.x * p.x - .82 * p.y * p.y);
                float line = exp(-.147 * x * x - abs(y + .041) * 4.38);
                vec3 haze = vec3(.864, .879, .973) * (.06 * broad + .131 * ringHaze)
                          + hot * (.53 * line + .15 * flux * ringHaze);
                return exposure(sky * outer, (light + haze) * (1. - smoothstep(3.34, 4.2, r)));
            }

            // Resolve the disc in a tangent plane. Correct the wide-angle stretch near
            // the edge of the overview, keeping all three stars on their original bearings.
            vec2 discPlane(vec3 ray, vec3 direction, float size) {
                vec2 p = viewPlane(ray, direction) / size;
                vec3 forward = -rotation[2];
                vec2 radial = viewPlane(forward, direction);
                return p + radial * dot(p, radial) / max(.60, 1. + dot(forward, direction));
            }

            // Sum radiance before exposing the sky. A hot photosphere clips towards
            // white; the surrounding gas, rather than a shaded rim, carries its colour.
            vec3 sunlight(vec3 ray, vec3 direction, float radius, vec3 tint, float seed) {
                if (dot(ray, direction) < .79) return vec3(0.);
                vec2 p = discPlane(ray, direction, radius);
                float r = length(p);
                if (r > 8.4) return vec3(0.);
                float h = max(0., r - 1.);
                float scatter = .56 * exp(-.65 * h) + .295 * exp(-.206 * h);
                vec3 energy = tint * scatter * (1. - smoothstep(5., 8.4, r));
                if (r < 4.5) {
                    vec2 dir = p / max(.08, r);
                    vec2 wind = texture2D(surfaceMap, dir * .29 + vec2(seed, .04 * h)).gb;
                    float wisps = wind.x * wind.x + wind.y * .28;
                    float corona = (1.28 + wisps * 1.18) * exp(-h * 4.05);
                    float rays = (.09 + wisps * wisps * .72) * exp(-h * 1.08);
                    energy += tint * (corona + rays);
                    if (r < 1.22) {
                        vec4 granules = texture2D(surfaceMap, .42 * p + seed);
                        float edge = r + .033 * (granules.b - .5);
                        float surface = (3.24 + 2.7 * (granules.g + granules.a - 1.))
                            * (1. - smoothstep(.764, 1.19, edge));
                        energy += mix(tint, vec3(1.), .224) * surface;
                    }
                }
                return energy * smoothstep(.79, .92, dot(ray, direction));
            }

            vec3 daylightSun(vec3 sky, vec3 ray, vec3 direction, vec3 dusk) {
                float low = 1. - smoothstep(.03, .44, direction.y);
                // Stronger extinction along the longer path near the horizon.
                vec3 tint = mix(dusk * vec3(1., .90, .74), vec3(1., .366, .064), low);
                vec3 radiance = sunlight(ray, direction, .039, tint, .46);
                float air = low * exp(-9. * abs(ray.y - direction.y));
                return exposure(sky, radiance * vec3(1., 1. - .16 * air, 1. - .60 * air));
            }

            vec3 drawThreeSuns(vec3 sky, vec3 ray) {
                vec3 light = sunlight(ray, threeSunDirection[0], .069 * threeSunScale[0], vec3(1., .345, .082), .31)
                    * smoothstep(-.02, .16, threeSunDirection[0].y);
                light += sunlight(ray, threeSunDirection[1], .049 * threeSunScale[1], vec3(1., .837, .51), .66)
                    * smoothstep(-.02, .16, threeSunDirection[1].y);
                light += sunlight(ray, threeSunDirection[2], .034 * threeSunScale[2], vec3(.366, .678, 1.), .07)
                    * smoothstep(-.02, .16, threeSunDirection[2].y);
                return exposure(sky, light);
            }

            vec3 drawMoon(vec3 sky, vec3 ray, vec3 direction) {
                vec2 p = discPlane(ray, direction, .042);
                float r = length(p);
                if (r > 7.5) return sky;
                // A near-full moon has little centre-to-limb shading. Let the maria
                // and impact rays supply the contrast, with a cool aureole in the air.
                float glare = .115 * exp(-.66 * r) + .15 * exp(-2.65 * max(0., r - 1.));
                vec3 color = exposure(sky, vec3(.62, .76, 1.) * glare);
                if (r < 1.1) {
                    float terrain = texture2D(surfaceMap, .5 - p * .487).r;
                    float light = .115 + 1.015 * terrain - .095 * smoothstep(.70, 1., terrain);
                    vec3 moonlight = vec3(1., .994, .968) * light;
                    float aa = clamp(.55 * fwidth(r), .012, .09);
                    color = mix(color, moonlight, 1. - smoothstep(1. - aa, 1. + aa, r));
                }
                return color;
            }
        `;

        return {
            uniforms,
            fragmentShader,
            setMode(mode) {
                uniforms.celestialMode.value = modes[mode];
                suns.forEach((sun, i) => sun.copy(originalSuns[i]));
                sunScale.fill(1);
                return mode === 'gargantua' ? blackHole : suns[0];
            }
        };
    };
})();
