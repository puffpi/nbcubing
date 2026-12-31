(() => {
    'use strict';

    window.createMyHomeWater = (THREE, scene, terrain, noise, coarse, climate, weather, valley, basin) => {
        const { water, lights, trees, river, lake, bridges, boardwalk, pavilion } = terrain;
        const level = river.level;
        const surfacePoints = [], streamBounds = new THREE.Box3();
        const point = new THREE.Vector3();
        const depths = [], bedHeights = [], triangles = [];
        function gridVertex(x, y, z, distance, i, j, stride = 3) {
            const v = depths.length;
            // Cull dry basin cells and leave the edge slightly under the bank.
            if (i && j && (y!==level || Math.max(distance,depths[v-1],depths[v-stride],depths[v-stride-1])>-.36)) {
                const a=v-stride-1, b=v-stride;
                if (i === j) triangles.push(a, v-1, v, a, v, b);
                else triangles.push(a, v-1, b, v-1, v, b);
            }
            surfacePoints.push(x, y, z);
            if (y === level) streamBounds.expandByPoint(point.set(x, y, z));
            depths.push(distance);
            bedHeights.push(y === level ? valley.bedAt(x,z) : 0);
        }

        // A ribbon follows the same profiles used to cut the valley floor.
        // Its edges extend under the grass, so the water meets the sloping
        // gravel without seams. Subdivide only the plunge pool for the impact.
        const cols=24;
        let rowIndex=0;
        for (let j=0;j<river.rows.length;j++) {
            const row=river.rows[j];
            const steps=j>0 && row.z<=river.start+2 ? 2 : 1;
            for (let n=1;n<=steps;n++) {
                const p=n===steps ? row : river.rows[j-1];
                const left=(p.left+row.left)*.5-.38, right=(p.right+row.right)*.5+.38;
                const v=(p.z+row.z)*.5;
                for (let i=0;i<=cols;i++) {
                    const u=left+(right-left)*i/cols;
                    const d=(river.depth(u,p)+river.depth(u,row))*.5;
                    gridVertex(u,level,v,d,i,rowIndex,cols+1);
                }
                rowIndex++;
            }
        }
        // Reuse the stream surface, shader and reflection target. The ground
        // cuts the water out around the island, including below the boardwalk.
        const lakeCols=(lake.east-lake.west)/lake.step;
        for (let j=0; j<=(lake.south-lake.north)/lake.step; j++) {
            for (let i=0; i<=lakeCols; i++) {
                const x=lake.west+i*lake.step, z=lake.north+j*lake.step;
                gridVertex(x,level,z,lake.depth(x,z),i,j,lakeCols+1);
            }
        }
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
        for (const {start,end,z,deck,halfWidth} of bridges) {
            for (const side of [-1,1]) {
                const rail=z+side*(halfWidth-.095);
                for (let j=0;j<6;j++) {
                    const w=(end-start)/6, x=start+w*(j+.5);
                    proxy(block,materials.bark,x,deck(x)-.14,rail,w,.29,.2);
                    proxy(block,materials.bark,x,deck(x)+.84,rail,w,.13,.18);
                }
            }
        }
        const walkLength=boardwalk.end-boardwalk.start, middle=(boardwalk.start+boardwalk.end)*.5;
        proxy(block,materials.bark,boardwalk.x,boardwalk.top-.09,middle,boardwalk.halfWidth*2,.18,walkLength);
        for (const side of [-1,1]) {
            const x=boardwalk.x+side*(boardwalk.halfWidth-.098);
            proxy(block,materials.bark,x,boardwalk.top+.85,middle,.15,.13,walkLength);
            for (const end of [-1,1]) {
                const h=pavilion.postHeight;
                proxy(block,materials.bark,pavilion.x+side*pavilion.postX,2+h*.5,pavilion.z+end*pavilion.postZ,.21,h,.21);
            }
        }
        for (const row of pavilion.roof) {
            proxy(block,materials.bark,pavilion.x,2+row.y,pavilion.z+row.z,row.width,row.thickness,row.depth);
        }
        const lamp=pavilion.lamp;
        proxy(block,materials.glow,lamp.x,lamp.y,lamp.z,lamp.width,lamp.height,lamp.depth);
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
        // One seamless 256 KiB tile packs two wave slopes, cell edges and
        // gravel relief. The shader can advect, bend and refocus the same
        // field at several scales instead of searching cells per fragment.
        function rippleMap() {
            const size = 256, cells = 8;
            const data = new Uint8Array(size * size * 4);
            const seeds = [];
            for (let z = 0; z < cells; z++) for (let x = 0; x < cells; x++) {
                seeds.push([.07 + .86 * noise(x, 58, z), .07 + .86 * noise(x, 83, z), noise(x, 28, z)]);
            }
            for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
                const u = i * cells / size, v = j * cells / size;
                const cx = Math.floor(u), cz = Math.floor(v);
                let first = 9, second = 9, grain = 0;
                for (let z = cz - 1; z <= cz + 1; z++) for (let x = cx - 1; x <= cx + 1; x++) {
                    const p = seeds[((z + cells) % cells) * cells + (x + cells) % cells];
                    const d = (x + p[0] - u) ** 2 + (z + p[1] - v) ** 2;
                    if (d < first) {
                        second = first;
                        first = d;
                        grain = p[2];
                    } else if (d < second) second = d;
                }
                const a = i * Math.PI * 2 / size, b = j * Math.PI * 2 / size;
                const k = (j * size + i) * 4;
                data[k] = 127 + 65 * Math.sin(a * 3 + b * 4) + 39 * Math.sin(a * 7 - b * 3) + 22 * Math.sin(a * 13 + b * 9);
                data[k + 1] = 127 + 63 * Math.sin(a * 3 + b * 4) - 29 * Math.sin(a * 7 - b * 3) + 34 * Math.sin(b * 11 - a * 2);
                const edge = Math.sqrt(second) - Math.sqrt(first);
                data[k + 2] = 255 * Math.max(0, 1 - edge * 5.4);
                data[k + 3] = 255 * Math.min(1, edge * 7) * (.25 + .75 * grain) * Math.max(0, 1 - first);
            }
            const map = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
            map.wrapS = map.wrapT = THREE.RepeatWrapping;
            map.magFilter = THREE.LinearFilter;
            map.minFilter = THREE.LinearMipmapLinearFilter;
            map.generateMipmaps = true;
            map.needsUpdate = true;
            return map;
        }
        const reflection = new THREE.WebGLRenderTarget(coarse ? 192 : 352, coarse ? 144 : 256);
        const uniforms = {
            climate, weather, basin: basin.state, ripples: { value: rippleMap() },
            impact: { value: new THREE.Vector2(...terrain.spring.impact) },
            rippleTime: { value: 0 }, reflection: { value: reflection.texture },
            reflectFrom: { value: new THREE.Matrix4() }, reflected: { value: 0 },
            skyTone: { value: new THREE.Color('#b0d5c7') }, lightDirection: { value: new THREE.Vector3(0, 1, 0) },
            darkness: { value: 0 }, eyeDirection: { value: new THREE.Vector3(0, -1, 0) },
            overview: { value: 0 }
        };
        valley.bedGrain.value = uniforms.ripples.value;
        const vertexShader = `
            ${basin.glsl}
            attribute float bed;
            varying float depthAboveBed;
            varying vec3 world;
            uniform mat4 reflectFrom;
            uniform vec2 impact, climate;
            uniform float rippleTime;
            attribute float bank;
            varying float shore;
            varying vec4 mirrorUV;
            void main() {
                shore = bank;
                world = position;
                depthAboveBed = 1.;
                // Wind-driven capillary swell. Pin the shoreline and shared
                // inlet seam; constructed channels retain their exact lip height.
                if (position.y < 2.) {
                    float retreat = basinDrop(position.z);
                    world.y -= retreat;
                    depthAboveBed = world.y - bed;
                    shore = mix(bank, depthAboveBed * 1.2, smoothstep(0., .12, retreat));
                    float lake = smoothstep(14.,20.,position.z);
                    float run = sin(dot(position.xz,vec2(.92,2.56))-1.93*rippleTime);
                    float crosswind = sin(dot(position.xz,vec2(2.09,-1.25))-.98*rippleTime);
                    float mask = smoothstep(.01,.83,shore)*smoothstep(.0,.9,abs(position.z-14.));
                    world.y += mask * basin.y * .042 * sin(14.*position.x + 11.*rippleTime) * sin(17.*position.z - 13.*rippleTime);
                    world.y += mask*(.014+.009*lake)*(run+.49*crosswind)*(1.-smoothstep(.12,.82,climate.y));
                }
                vec2 d = (position.xz-impact)*vec2(.612,1.64);
                float r = length(d);
                if (r < .97) {
                    float curl = sin(18.*r-5.6*rippleTime+sin(22.*d.x+3.*rippleTime));
                    float chop = sin(31.*d.x+5.*rippleTime)*sin(22.*d.y-4.*rippleTime);
                    world.y += springStrength()*(.128+.036*curl+.051*chop)*(1.-smoothstep(.35,.97,r))*(1.-climate.y);
                }
                mirrorUV = reflectFrom * vec4(world, 1.);
                gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 1.);
            }`;
        const surfaceMaterial = new THREE.ShaderMaterial({
            uniforms, vertexShader, transparent: true, depthWrite: false, side: THREE.DoubleSide,
            fragmentShader: `
                ${basin.glsl}
                varying float depthAboveBed;
                uniform float rippleTime, darkness, reflected, overview;
                uniform vec3 skyTone, lightDirection, eyeDirection;
                uniform sampler2D reflection;
                uniform vec2 climate, impact;
                varying vec3 world;
                varying vec4 mirrorUV;

                varying float shore;
                uniform vec3 weather;
                uniform sampler2D ripples;

                void main() {
                    vec2 xz = world.xz;
                    bool channel = world.y > 2.;
                    bool branch = world.x > 7.74 && world.z < -29.43 && channel;
                    bool trough = world.y > 2.5 && !branch;
                    if (!trough && (basin.x <= .001 || (basin.x < 1. && depthAboveBed <= 0.))) discard;
                    float sun = (1. - darkness) * (1. - .55 * weather.x) * (trough ? .61 : 1.);
                    float shallow = 1. - smoothstep(.02, channel ? .36 : 1.33, shore);
                    float tailrace = (1. - smoothstep(.7, 2.4, abs(xz.x + .53))) * (1. - smoothstep(.39, .62, abs(xz.y + 29.7)));
                    vec3 view = mix(cameraPosition - world, -eyeDirection * 80., overview);
                    vec3 e = normalize(view);
                    float nearEye = 1. - smoothstep(5., 19., length(view));

                    // Drift downstream in the brook and west with the wheel.
                    // Blend the samples, not the phases, so long sessions
                    // never stretch the transition at the edge of the wake.
                    // Vary the wavefront across long fetches without a second texture.
                    float lakeWeight = smoothstep(14.,19.,world.z);
                    vec2 drift = vec2(0.);
                    if (lakeWeight > 0.) {
                        drift = texture2D(ripples, xz * mat2(.019,.035,-.035,.019) + rippleTime * vec2(.006,-.009)).rg - .5;
                    }
                    vec4 swell = texture2D(ripples, xz * .27 + .26 * lakeWeight * drift + rippleTime * vec2(.0243, -.0432));
                    if (channel && !trough) {
                        // Blend three moving samples at bends. The race travels
                        // west, the side runs south and both feeder sets inward.
                        float bend = smoothstep(7.15, 7.53, abs(xz.x));
                        float header = 1. - smoothstep(-29.76, -29.31, xz.y);
                        vec4 race = texture2D(ripples, xz * .27 + vec2(rippleTime * .115, 0.));
                        vec4 side = texture2D(ripples, xz * .27 - vec2(0., rippleTime * .08));
                        vec4 feeder = texture2D(ripples, xz * .27 + vec2(sign(xz.x) * rippleTime * .065, 0.));
                        if (branch) {
                            float turn = smoothstep(-36.99,-35.26,xz.y) * (1.-smoothstep(-31.4,-29.74,xz.y));
                            swell = mix(race, side, turn);
                        } else {
                            swell = mix(mix(feeder, side, bend), race, header * (1. - .5 * bend));
                        }
                    }
                    vec4 chop = texture2D(ripples, xz.yx * vec2(.59, -.41) + (swell.rg - .5) * .055 - rippleTime * .039);
                    vec2 slope = (swell.rg - .5) * 1.62 + (chop.gr - .5) * .76;
                    float openLake = smoothstep(15.,22.,world.z) * smoothstep(.18,3.8,shore);
                    slope = mix(slope, (.26 + .26*nearEye)*slope + .55*drift + .53*(chop.rg-.5), lakeWeight);
                    if (!channel) {
                        vec2 wave = texture2D(ripples,xz*vec2(.42,.87)+drift*.09+
                            vec2(.021,-.132)*rippleTime+.036*chop.rg).rg-.5;
                        vec2 tilt=vec2(cos(dot(xz,vec2(.92,2.56))-1.93*rippleTime),
                                       cos(dot(xz,vec2(2.09,-1.25))-.98*rippleTime));
                        slope += wave*.84 - vec2(.16*tilt.x+.17*tilt.y,.55*tilt.x-.13*tilt.y);
                    }
                    vec2 source = xz - impact;
                    float surge = 0.;
                    if (dot(source, source) < 5.34) {
                        float d = length(source*vec2(.78,1.));
                        surge = sin(25. * d - 4.3 * rippleTime + .47 * slope.y) * (1. - smoothstep(.0, 1.8, d));
                        slope += source * (surge / (.16 + d));
                    }
                    float drop = 0.;
                    if (weather.y > .001 && !trough && nearEye > .0) {
                        vec2 cell = xz * 1.8;
                        float seed = fract(sin(dot(floor(cell), vec2(12.99, 78.23))) * 4317.27);
                        vec2 offset = fract(cell) - .5 + .16 * (fract(vec2(seed * 17., seed * 31.)) - .5);
                        float age = fract(rippleTime * 1.37 + seed);
                        float wave = length(offset) - .39 * age;
                        drop = (1. - smoothstep(.0, .038, abs(wave))) * (1. - age) * weather.y * nearEye;
                        slope += offset * (drop * 13.);
                    }
                    // Bubbles grow and burst at different phases instead of flashing together.
                    float bubbles = 0.;
                    if (!channel && basin.y > .001) {
                        vec2 cell = xz * 3.45 + .15*drift;
                        float seed = fract(sin(dot(floor(cell), vec2(41.31,73.47)))*3415.37);
                        float age = fract(rippleTime*(1.38+seed*1.46)+seed*9.);
                        vec2 q = fract(cell)-.5 + .26*(fract(vec2(seed*19.,seed*5.))-.5);
                        float shell = length(q) - .345*age;
                        float hot = basin.y * smoothstep(.03,.35,depthAboveBed);
                        bubbles = (1.-smoothstep(.012,.118,abs(shell))) * hot * (1.-age*age);
                        bubbles += hot * smoothstep(.46,.92,chop.b+.63*swell.b);
                        slope += hot * (2.1*chop.rg-1.) + q*(bubbles*9.);
                    }
                    vec3 n = normalize(vec3(slope.x, 10. - tailrace * 4., slope.y));
                    float fresnel = pow(1. - clamp(abs(dot(e, n)), 0., 1.), 3.);
                    float gloss = pow(clamp(dot(n, normalize(e + lightDirection)), 0., 1.), 108.);
                    gloss *= 1. - lakeWeight * (.69 - .31 * nearEye);

                    // Project highlights and the pebble pattern below the
                    // surface, so their apparent position shifts with the eye.
                    vec2 bottom = xz - e.xz * (channel ? .055 : mix(.09,2.72,openLake)*.64 + .79*(1.-shallow)) + slope * .035;
                    vec4 gravel = texture2D(ripples, bottom * .72);
                    vec4 lens = texture2D(ripples, bottom * .225 + slope * .062 + rippleTime * vec2(.014, -.017));
                    float caustic = lens.b * (.28 + chop.b * .6 + swell.r * .38) + .25 * chop.b;
                    vec3 depth = mix(vec3(.073,.224,.264), vec3(.11,.52,.58), sun);
                    depth = mix(depth, mix(vec3(.041,.153,.211),vec3(.081,.372,.486),sun),openLake);
                    vec3 shade = depth * (.83 + .17 * shallow + .10 * slope.x + .074 * slope.y);
                    shade += vec3(.18,.18,.06) * shallow * (.25 + .75 * sun);
                    shade += vec3(.135,.145,.12) * (gravel.a - .32) * (.35 + shallow) * sun * nearEye;
                    shade += vec3(.17,.275,.24) * caustic * (.16 + .84 * sun) * (.24 + .76 * nearEye);
                    if (!channel) {
                        float crest=smoothstep(.91,1.61,slope.y+.38*slope.x);
                        shade+=vec3(.17,.24,.25)*crest*(.54+.46*sun)*(.45+.55*nearEye);
                    }
                    shade = mix(shade, skyTone, .095 + .52 * fresnel);

                    vec2 uv = mirrorUV.xy / max(.0001, mirrorUV.w) * .5 + .5 + slope * vec2(.009, .017);
                    vec2 edge = smoothstep(vec2(0.), vec2(.04), uv) * smoothstep(vec2(0.), vec2(.04), 1. - uv);
                    vec4 echo = texture2D(reflection, clamp(uv, 0., 1.));
                    float mirrorStrength = channel ? 0. : reflected * step(.0001, mirrorUV.w) * edge.x * edge.y * echo.a * (.48 + .31 * fresnel);
                    mirrorStrength *= smoothstep(.82,1.,basin.x);
                    vec3 color = mix(shade, echo.rgb, mirrorStrength);
                    float alpha = clamp((channel ? .63 : .47) + .19 * openLake + fresnel * .32 + mirrorStrength * .19, 0., .94);

                    // Break the thin edge glints into moving fragments. The
                    // wheel leaves stronger whitewater on its downstream side.
                    float rim = (channel ? .035 : .087) * (.84 + slope.x * .39);
                    float foam = (1. - smoothstep(.0, rim, shore)) * (.08 + .71 * chop.b + .45 * swell.r);
                    foam += .27 * smoothstep(.34,.88,surge) + .93*bubbles;
                    vec2 churn = source * vec2(.55, 1.48);
                    float froth = 1. - smoothstep(.29,.91,length(churn)+.19*slope.x+.09*slope.y);
                    foam += froth * (.29+.45*swell.a+.30*chop.b);
                    color=mix(color,vec3(.58,.75,.76)*(.43+.57*sun),froth*.65);
                    alpha+=.38*froth;
                    foam += tailrace * smoothstep(.32, .91, swell.b + .55 * chop.a + .25 * slope.x);
                    float light = .39 + .61 * sun;
                    color += vec3(.53,.60,.54) * light * (.64 * foam + .58 * drop);
                    float sparkle = smoothstep(.77, 1.08, slope.y) * smoothstep(.34, .83, chop.b);
                    gloss += sparkle * sun * nearEye * .62;
                    color += mix(vec3(.16,.21,.29), vec3(.74,.71,.58), sun) * gloss;
                    alpha = min(.97, alpha + .25 * (foam + drop + gloss));
                    if (climate.y > 0.) {
                        // Ice grows in stationary patches. The fine white veins
                        // follow the same spatial field during freezing and thawing.
                        vec2 q = xz + .062 * sin(xz.yx * 3.43) + .023 * sin(xz * 7.1);
                        float pane = sin(q.x*1.1 + q.y*.54) * cos(q.y*1.8 - q.x*.84);
                        float vein = 1. - smoothstep(.0, .052, abs(pane + .13*sin(q.x*6.)));
                        float crystal = .03 * sin(q.x*48. + q.y*21.) * cos(q.x*23. - q.y*37.);
                        float frozen = smoothstep(.025, .91, climate.y * 1.24 - .28 * (.5 + .5*pane));
                        vec3 ice = mix(vec3(.54,.79,.87), vec3(.87,.95,1.), .48 + .21*pane + .25*fresnel + crystal);
                        ice *= mix(vec3(1.), vec3(.53,.63,.81), darkness);
                        color = mix(color, ice + (.13 + .07 * pane) * vein, frozen);
                        alpha = mix(alpha, .975, frozen);
                    }
                    if (!trough) alpha *= channel ? springStrength() :
                        mix(1.,smoothstep(0.,.085,depthAboveBed),smoothstep(0.,.04,1.-basin.x));
                    gl_FragColor = vec4(color, alpha);
                }`
        });
        // Share the field layout and measure bank distance only to real banks.
        // Contiguous cells have identical edge samples at every T-junction.
        const {cells, banks: channelBanks} = window.myHomeIrrigation;
        for (const [x0,z0,x1,z1] of cells) {
            for (let j = 0; j <= 2; j++) for (let i = 0; i <= 2; i++) {
                const x = x0 + (x1 - x0) * i * .5, z = z0 + (z1 - z0) * j * .5;
                let distance = 1;
                for (const [cx,cz,w,d] of channelBanks) {
                    const dx = Math.max(0, Math.abs(x - cx) - w);
                    const dz = Math.max(0, Math.abs(z - cz) - d);
                    distance = Math.min(distance, dx * dx + dz * dz);
                }
                gridVertex(x, 2.074, z, Math.sqrt(distance), i, j);
            }
        }
        const spring = window.createMyHomeSpring(THREE, scene, terrain.spring, uniforms, basin);
        const {branch}=spring;
        const firstRaceTriangle=triangles.length;
        for (let i=0; i<branch.length; i++) {
            const row=branch[i];
            for (let j=0; j<row.length; j++) {
                const k=depths.length;
                surfacePoints.push(...row[j]);
                depths.push(j === 1 ? .26 : 0);
                bedHeights.push(0);
                if (i && j) triangles.push(k-4,k-1,k, k-4,k,k-3);
            }
        }
        // Index only the narrow, inclined ice sheets. Store plane
        // coefficients from the rendered triangles, including the bend of
        // the waterfall and the mitred corners of the irrigation feeder.
        const slopes=new Map();
        const bucket=(x,z)=>Math.floor(x*2)+64*Math.floor(z*2);
        function record(points,faces,first) {
            for(let i=first;i<faces.length;i+=3) {
                const a=faces[i]*3,b=faces[i+1]*3,c=faces[i+2]*3;
                const x=points[a], y=points[a+1], z=points[a+2];
                const u=points[b]-x,v=points[b+2]-z,s=points[c]-x,t=points[c+2]-z;
                const det=u*t-v*s;
                if(Math.abs(det)<1e-8) continue;
                const triangle={x,y,z,ux:t/det,uz:-s/det,vx:-v/det,vz:u/det,dy:points[b+1]-y,ey:points[c+1]-y};
                for(let j=Math.floor(2*(z+Math.min(0,v,t))); j<=2*(z+Math.max(0,v,t)); j++)
                    for(let k=Math.floor(2*(x+Math.min(0,u,s))); k<=2*(x+Math.max(0,u,s)); k++) {
                        const id=k+64*j;
                        if(!slopes.has(id)) slopes.set(id,[]);
                        slopes.get(id).push(triangle);
                    }
            }
        }
        record(spring.vertices,spring.indices,0);
        record(surfacePoints,triangles,firstRaceTriangle);
        function slopedHeight(x,z) {
            const list=slopes.get(bucket(x,z));
            if(!list) return -Infinity;
            let h=-Infinity;
            for(const p of list) {
                const u=(x-p.x)*p.ux+(z-p.z)*p.uz;
                const v=(x-p.x)*p.vx+(z-p.z)*p.vz;
                if(u>=-1e-6 && v>=-1e-6 && u+v<=1.000001) h=Math.max(h,p.y+u*p.dy+v*p.ey);
            }
            return h;
        }
        const stable = terrain.ranch.stable;
        for (let j = 0; j <= 2; j++) for (let i = 0; i <= 2; i++) {
            gridVertex(stable.x + 4.5 + (i - 1) * .75, 2.596, stable.z + (j - 1) * .34,
                i === 1 && j === 1 ? .34 : 0, i, j);
        }
        const cullPlants=window.createMyHomeAquatics(THREE,scene,terrain,valley,noise,uniforms,basin);
        const surfaceGeometry = new THREE.BufferGeometry();
        surfaceGeometry.setAttribute('position', new THREE.Float32BufferAttribute(surfacePoints, 3));
        surfaceGeometry.setAttribute('bank', new THREE.Float32BufferAttribute(depths, 1));
        surfaceGeometry.setAttribute('bed', new THREE.Float32BufferAttribute(bedHeights, 1));
        surfaceGeometry.setIndex(triangles);
        const surface = new THREE.Mesh(surfaceGeometry, surfaceMaterial);
        surface.renderOrder = 1;
        scene.add(surface);

        const nextView = new THREE.Matrix4();
        let nextReflection = 0, reflectedDarkness = -1;
        return {
            floorAt(x,z) {
                // Keep the original wading height in liquid water, even
                // above the deeper hollows. The valley still supplies the
                // actual shore, deck and obstacle heights.
                const frozen = climate.value.y >= .82;
                if (frozen && basin.spring >= .45 && z < -29.43 && x >= 7.7) {
                    const slope=slopedHeight(x,z);
                    if (Number.isFinite(slope)) {
                        const fall = level - basin.level(z);
                        return slope - fall * (1 - THREE.MathUtils.smoothstep(slope,level,3.01));
                    }
                }
                if (z >= river.start && z < lake.south &&
                    (z < lake.north ? x>4 && x<20 : x>lake.west && x<lake.east)) {
                    const bed = valley.bedAt(x,z);
                    const line = basin.level(z);
                    if (bed < line && basin.state.value.x > .001) return frozen ? line : line - .75;
                }
                const pool=terrain.fountain;
                const r2=(x-pool.x)**2+(z-pool.z)**2;
                if(r2<2.02**2) return r2>1.38**2 ? 2.754 : frozen ? 2.552 : 2.51;
                const dx=Math.abs(x-stable.x-4.5), dz=Math.abs(z-stable.z);
                if(dx<1.12 && dz<.69) return dx>.75 || dz>.34 ? 2.665 : frozen ? 2.596 : 2.58;
                if (!frozen || basin.spring < .45) return -Infinity;
                if (z <= -21 && z >= -30.34 && Math.abs(x) <= 7.74 &&
                    cells.some(([a,b,c,d]) => x>=a && x<=c && z>=b && z<=d)) return 2.074;
                return -Infinity;
            },
            setLight(sky, direction, darkness) {
                uniforms.skyTone.value.copy(sky);
                uniforms.lightDirection.value.copy(direction);
                uniforms.darkness.value = darkness;
                materials.glow.color.set('#fbc779').multiplyScalar(.56 + darkness * .72);
            },
            update(renderer, camera, frustum, time, waves, overhead, touchCameraMoving) {
                cullPlants(frustum);
                uniforms.rippleTime.value = waves;
                uniforms.overview.value = overhead;
                camera.getWorldDirection(uniforms.eyeDirection.value);
                // Reuse the last projected reflection during touch drags while ripples keep moving.
                if (basin.state.value.x < .82 || climate.value.y >= .99 || touchCameraMoving || time < nextReflection || !frustum.intersectsBox(streamBounds) || camera.position.y <= level) return;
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
