(() => {
    'use strict';

    window.createMyHomeClouds = (THREE, scene, noise) => {
        const { lerp, smoothstep, euclideanModulo } = THREE.MathUtils;
        const geometry = new THREE.BoxGeometry(1, 1, 1);
        const light = { value: new THREE.Color() }, shade = { value: new THREE.Color() };
        const sunDirection = { value: new THREE.Vector3() };
        const vertexShader = `
            varying vec3 cloudPoint;
            void main() {
                cloudPoint = position;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
            }
        `;
        const fragmentShader = `
            uniform vec3 center, extent, sunDirection, light, shade;
            uniform vec4 puffs[7];
            uniform float opacity, seed;
            varying vec3 cloudPoint;

            float cloudHash(vec3 cell) {
                cell = fract(cell * .1031);
                cell += dot(cell, cell.yzx + 33.33);
                return fract((cell.x + cell.y) * cell.z);
            }

            float cloudNoise(vec3 p) {
                vec3 cell = floor(p), f = fract(p);
                f = f * f * (3. - 2. * f);
                float x0 = mix(cloudHash(cell), cloudHash(cell + vec3(1.,0.,0.)), f.x);
                float x1 = mix(cloudHash(cell + vec3(0.,1.,0.)), cloudHash(cell + vec3(1.,1.,0.)), f.x);
                float y0 = mix(x0, x1, f.y);
                float x2 = mix(cloudHash(cell + vec3(0.,0.,1.)), cloudHash(cell + vec3(1.,0.,1.)), f.x);
                float x3 = mix(cloudHash(cell + vec3(0.,1.,1.)), cloudHash(cell + vec3(1.,1.,1.)), f.x);
                return mix(y0, mix(x2, x3, f.y), f.z);
            }

            void main() {
                vec3 origin = (cameraPosition - center) / extent;
                vec3 ray = normalize(cloudPoint - origin);
                if (isOrthographic) {
                    vec3 forward = -vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z);
                    ray = normalize(forward / extent);
                    origin = cloudPoint - ray * 2.;
                }

                float opticalDepth = 0., illuminated = 0.;
                for (int i = 0; i < 7; i++) {
                    vec4 puff = puffs[i];
                    vec3 radius = puff.w * vec3(1., 1.05, .94);
                    vec3 localOrigin = (origin - puff.xyz) / radius;
                    vec3 direction = ray / radius;
                    float invLength = inversesqrt(dot(direction, direction));
                    vec3 unitDirection = direction * invLength;
                    float midpoint = -dot(localOrigin, unitDirection);
                    vec3 closest = localOrigin + unitDirection * midpoint;
                    float section = 1. - dot(closest, closest);
                    if (section <= -.12 || midpoint <= 0.) continue;
                    vec3 surface = closest - unitDirection * sqrt(max(section, 0.));
                    vec3 offset = vec3(seed * 1.13, float(i) * 2.67, seed * .47);
                    float billows = cloudNoise(surface * 4.4 + offset);
                    float edgeDetail = cloudNoise(surface * 15. + offset);
                    section += .23 * (billows - .52) + .09 * (edgeDetail - .53) - .055;
                    float core = max(section, 0.);
                    float density = core * sqrt(core) * invLength * 4.2;
                    float altitude = puff.y + radius.y * closest.y;
                    float sunward = dot(closest, sunDirection);
                    float lighting = clamp(.52 + altitude * 1.4 + sunward * .29 + (billows - .5) * .29, .08, 1.);
                    opticalDepth += density;
                    illuminated += density * lighting;
                }
                float alpha = (1. - exp(-opticalDepth * 2.2)) * opacity;
                if (alpha < .004) discard;
                vec3 color = mix(shade, light, illuminated / max(.001, opticalDepth));
                gl_FragColor = vec4(color, alpha);
                #include <tonemapping_fragment>
                #include <encodings_fragment>
            }
        `;

        const profiles = [
            { width: 30, height: 18, depth: 24, altitude: 35, speed: 1.06, density: .80 },
            { width: 42, height: 14, depth: 26, altitude: 46, speed: 1.25, density: .69 },
            { width: 28, height: 17, depth: 25, altitude: 65, speed: 1.55, density: .66 }
        ];
        const profilesPuffs = [
            [[-.19,-.12,0,.23], [.10,-.12,-.05,.26], [.24,-.07,.12,.19], [-.13,.11,.03,.24], [.11,.17,.03,.26], [.09,.02,.20,.20], [-.23,-.01,-.18,.18]],
            [[-.27,0,-.08,.19], [-.14,.05,.10,.23], [.09,-.08,.13,.23], [.27,.02,-.08,.20], [.02,.09,-.04,.26], [-.12,-.09,-.19,.20], [.15,.05,-.18,.18]],
            [[-.15,-.07,-.11,.25], [.11,-.055,-.13,.19], [.15,-.05,.10,.23], [-.05,.15,.04,.23], [-.19,.04,.12,.20], [.19,.17,-.13,.15], [.055,-.04,.20,.19]]
        ];
        const fieldLength = 286;
        const wind = new THREE.Vector2(.94, .34).normalize();
        const skyDirection = new THREE.Vector3();
        const cloudCount = 24;
        const clouds = Array.from({ length: cloudCount }, (_, index) => {
            const uniforms = {
                center: { value: new THREE.Vector3() },
                extent: { value: new THREE.Vector3() },
                puffs: { value: Array.from({ length: 7 }, () => new THREE.Vector4()) },
                light, shade, sunDirection,
                opacity: { value: 0 },
                seed: { value: 0 }
            };
            const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
                uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false, side: THREE.BackSide
            }));
            // A viewer can be inside the volume in overview. Discarded sky pixels write no depth.
            mesh.name = 'cloud';
            scene.add(mesh);
            const lane = index % 7;
            return { mesh, uniforms, index, lane, profile: profiles[index % profiles.length],
                phase: ((index * 11) % cloudCount + .5) / cloudCount, cycle: -1 };
        });

        let mode = 'earth', coverage = 0, suns = [], lastTime = 0, overview = 0;
        function update(time) {
            lastTime = time;
            for (const cloud of clouds) {
                const { mesh, uniforms, profile, lane, index } = cloud;
                if (coverage <= .004 || overview >= .998) {
                    mesh.visible = false;
                    continue;
                }
                const travelled = cloud.phase + time * profile.speed / fieldLength;
                const cycle = Math.floor(travelled);
                const progress = euclideanModulo(travelled, 1);
                if (cloud.cycle !== cycle) {
                    cloud.cycle = cycle;
                    cloud.crosswind = (lane - 3) * 29 + (noise(index, cycle, 11) - .5) * 24;
                    cloud.altitude = profile.altitude + (noise(index, cycle, 19) - .5) * 15;
                    const size = .82 + noise(index, cycle, 22) * .39;
                    mesh.scale.set(profile.width * size, profile.height * size, profile.depth * size);
                    uniforms.extent.value.copy(mesh.scale);
                    uniforms.seed.value = (index + cycle * 7) % 100;
                    profilesPuffs[index % profiles.length].forEach(([x,y,z,radius], i) => {
                        uniforms.puffs.value[i].set(
                            x + (noise(index + i, cycle, 31) - .5) * .10,
                            y + (noise(index + i, cycle, 47) - .5) * .08,
                            z + (noise(index + i, cycle, 59) - .5) * .11,
                            radius * (.9 + noise(index + i, cycle, 70) * .17)
                        );
                    });
                }
                const downwind = (progress - .5) * fieldLength;
                const across = cloud.crosswind + Math.sin(time * .054 + index) * 2.4;
                mesh.position.set(downwind * wind.x - across * wind.y,
                    cloud.altitude + Math.sin(time * .11 + index) * 1.05,
                    downwind * wind.y + across * wind.x);
                uniforms.center.value.copy(mesh.position);
                const fade = smoothstep(progress, 0, .21) * (1 - smoothstep(progress, .72, 1));
                let humidity = 1;
                if (mode === 'three') {
                    skyDirection.copy(mesh.position).normalize();
                    const heat = Math.max(...suns.map(sun => skyDirection.dot(sun)));
                    humidity = lerp(1, .11, smoothstep(heat, .65, .97));
                }
                uniforms.opacity.value = profile.density * coverage * fade * humidity * (1 - overview);
                mesh.visible = uniforms.opacity.value > .012;
            }
        }
        return {
            update,
            // Fade cloud volumes before they intersect the overview's near slope.
            setOverview(amount) {
                if (overview === amount) return;
                overview = amount;
                update(lastTime);
            },
            setLight(fill, twilight, celestial, directions, towardsSun) {
                mode = celestial;
                suns = directions;
                coverage = mode === 'gargantua' ? 0 : smoothstep(twilight, .045, .85);
                sunDirection.value.copy(towardsSun);
                light.value.set('#f9fbff').lerp(fill, .25 + (1 - twilight) * .34);
                shade.value.set('#a7b4c6').lerp(fill, .42).multiplyScalar(.71 + .24 * twilight);
                update(lastTime);
            }
        };
    };
})();
