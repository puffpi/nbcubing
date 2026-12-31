(() => {
    'use strict';

    // Seeded world-space emitters. No structure, inventory or living plant is
    // modified. The whole layer can disappear without rebuilding the landscape.
    window.createMyHomeHeat = (THREE, scene, terrain, valley, basin, touch) => {
        const root = new THREE.Group();
        root.name = 'Three body heat';
        root.visible = false;
        scene.add(root);
        let seed = 7314;
        function random() {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed / 4294967296;
        }

        // A single, small, filtered texture supplies eddies at several scales.
        function turbulence() {
            const data = Uint8Array.from({length: 128 * 128}, () => random()*256);
            const map = new THREE.DataTexture(data,128,128,THREE.LuminanceFormat);
            map.wrapS = map.wrapT = THREE.RepeatWrapping;
            map.magFilter = THREE.LinearFilter;
            map.minFilter = THREE.LinearMipmapLinearFilter;
            map.generateMipmaps = map.needsUpdate = true;
            return map;
        }
        const uniforms = {
            basin: basin.state, clock: { value: 0 }, haze: { value: null },
            overview: { value: 0 }, limited: { value: 0 }
        };

        // Draw four instanced layers. The base is attached to the object,
        // the upper edge leans with the wind, even in the overhead view.
        const vertex = `
            ${basin.glsl}
            uniform float clock, overview, limited;
            attribute vec4 origin, shape;
            varying vec2 coord;
            varying float power, seed;
            void main() {
                coord = position.xy;
                seed = shape.y;
                vec3 p = origin.xyz;
                float width = origin.w;
                float height = shape.x;
                #ifdef VAPOUR
                    p.y = basinLevel(p.z);
                    float depth = p.y - shape.w;
                    power = basin.y * smoothstep(.06,.52,depth) * smoothstep(.0,.15,basin.x);
                #else
                    power = smoothstep(shape.z,shape.z+.31,basin.z);
                #endif
                vec4 foot = viewMatrix * vec4(p,1.);
                power *= mix(smoothstep(.45,2.8,-foot.z),1.,overview);
                if (power < .008 || (limited > .5 && seed > .58)) {
                    gl_Position = vec4(2.,2.,2.,1.);
                    return;
                }
                float t = clock + 31.*seed;
                float k = position.y;
                float rise = k * height * (.37+.63*power);
                float gust = .12*sin(clock*1.08 + dot(p.xz, vec2(.18,.25)));
                vec3 wind = vec3(.23+gust,0.,-.12);
                #ifdef FLAME
                    rise *= 1. + .065*sin(t*6.7);
                    wind *= .47;
                #endif
                #ifdef SPARK
                    float age = fract(t*(.5+.43*seed));
                    power *= smoothstep(.0,.13,age)*(1.-smoothstep(.58,1.,age));
                    rise = height*(.24+1.2*age) + position.y*.089;
                    foot.x += sin(t*5.2)*.16 + origin.w*(2.*seed-1.);
                    width = mix(.016,.041,seed);
                #endif
                #ifdef CLOUD
                    rise += height * .058;
                #endif
                foot.xyz += mat3(viewMatrix)*(wind*rise);
                vec3 vertical = viewMatrix[1].xyz;
                // Keep some vertical silhouette as the overhead camera looks down.
                foot.y += max(.56,vertical.y)*rise;
                foot.z += vertical.z*rise;
                foot.x += position.x*width*(.5+.5*power);
                gl_Position = projectionMatrix*foot;
            }
        `;
        const fragment = `
            uniform sampler2D haze;
            uniform float clock;
            varying vec2 coord;
            varying float power, seed;
            float eddy(vec2 q) { return texture2D(haze,q/128.).r; }
            void main() {
                #ifdef SPARK
                    float flare = max(0.,1.-dot(vec2(coord.x,coord.y*2.-1.),vec2(coord.x,coord.y*2.-1.)));
                    gl_FragColor = vec4(1.,.69,.13,flare*power);
                #else
                    float x = coord.x, y = coord.y;
                    float t = clock*(.85+.23*seed);
                    vec2 key = seed*vec2(93.,47.);
                    #ifdef FLAME
                        // Billowing fuel column with a slower outer curl and an
                        // independently advected, hotter filament. Noise also
                        // breaks up the root so it blends into leaves or timber.
                        vec2 p = key+vec2(x*2.65, y*5.4 - t*4.3);
                        float curl = eddy(p*.52+vec2(.34*t,0.))-.5;
                        float rim = eddy(p*1.07+vec2(0.,-t*.74))-.5;
                        float q = x + (.12+.75*y)*curl + .135*rim;
                        p.x += 1.86*curl;
                        float n = .50*eddy(p)+.29*eddy(p*2.1+rim)+.15*eddy(p*4.25)+.06*eddy(p*8.4);
                        float f = eddy(vec2(q*8.+seed*81.,y*2.45-3.4*t+curl));
                        float hot = .68 - 1.12*y - .92*abs(q) + 1.15*(n-.43) + .5*(f-.5);
                        float core = smoothstep(.02,.71,hot);
                        vec3 shade = mix(vec3(.96,.26,.038),vec3(1.,.66,.115),smoothstep(-.13,.32,hot));
                        shade = mix(shade,vec3(1.,.97,.67),core);
                        float skirt = smoothstep(.014,.29,y+.20*(n-.46)+.053*rim);
                        float vein = smoothstep(-.205,.13,hot);
                        float halo = max(0.,1.-dot(vec2(q,y-.19),vec2(q,y-.19))*1.57);
                        float coverage = skirt * (.88*vein+.21*halo*halo);
                        coverage *= 1.-smoothstep(.56,.99,abs(x));
                        coverage *= 1.-smoothstep(.71,.99,y);
                        gl_FragColor = vec4(shade,coverage*power);
                    #else
                        vec2 p = key+vec2(2.3*x,4.6*y-1.15*t);
                        float bend = eddy(p*.55)-.5;
                        float f = .54*eddy(p+vec2(bend,.27*t)) + .29*eddy(p*2.1) + .17*eddy(p*4.2);
                        float r = abs(x + bend*.45) / (.31+.67*y);
                        float wisp = 1. - smoothstep(.14,1.,r + .59*(.5-f));
                        float cloud = wisp*(1.-smoothstep(.41,1.,y))*smoothstep(0.,.25,y);
                        cloud *= smoothstep(.035,.88,f)*(1.-smoothstep(.8,1.,abs(x)));
                        #ifdef VAPOUR
                            vec3 steam = mix(vec3(.82,.867,.902), vec3(1.,.974,.91),f);
                            gl_FragColor = vec4(steam,power*cloud*.69);
                        #else
                            vec3 soot = mix(vec3(.17,.135,.133),vec3(.51,.46,.425),f);
                            soot += vec3(.51,.126,.025)*(1.-smoothstep(.08,.34,y));
                            gl_FragColor = vec4(soot,power*cloud*.63);
                        #endif
                    #endif
                #endif
            }
        `;

        function layer(kind, collection, order) {
            const geometry = new THREE.InstancedBufferGeometry();
            geometry.setAttribute('position',new THREE.Float32BufferAttribute([-1,0,0, 1,0,0, 1,1,0, -1,1,0],3));
            geometry.setIndex([0,1,2, 0,2,3]);
            geometry.setAttribute('origin',new THREE.InstancedBufferAttribute(new Float32Array(collection.origin),4));
            geometry.setAttribute('shape',new THREE.InstancedBufferAttribute(new Float32Array(collection.shape),4));
            geometry.instanceCount = collection.origin.length / 4;
            const defines = { [kind]: 1 };
            if (kind === 'SMOKE' || kind === 'VAPOUR') defines.CLOUD = 1;
            const material = new THREE.ShaderMaterial({
                vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false,
                blending: kind === 'SPARK' ? THREE.AdditiveBlending : THREE.NormalBlending,
                uniforms, defines
            });
            const mesh = new THREE.Mesh(geometry,material);
            mesh.name = kind;
            mesh.frustumCulled = false;
            mesh.renderOrder = order;
            root.add(mesh);
            return mesh;
        }

        function populate() {
            uniforms.haze.value = turbulence();
            const group = () => ({ origin: [], shape: [] });
            const flames = group(), sparks = group(), smoke = group(), steam = group();
            const size = 256, units = size / 112;
            const light = new Uint8Array(size * size * 4);
            function illuminate(x,y,z,w,start) {
                const cx = (x + 56)*units-.5, cz = (z + 56)*units-.5;
                const r = (w*1.3+.89)*units;
                for (let v=Math.ceil(cz-r);v<=cz+r;v++) for (let u=Math.ceil(cx-r);u<=cx+r;u++) {
                    const k = (u+v*size)*4;
                    const d = Math.max(0,1-((u-cx)**2+(v-cz)**2)/(r*r));
                    const strength = Math.round(255*d*d);
                    if (strength <= light[k]) continue;
                    light[k] = strength;
                    light[k+1] = Math.round(strength*Math.min(1,(y+.26)/20));
                    light[k+2] = Math.round(strength*start);
                }
            }
            function emit(batch,x,y,z,w,h,start,bed=0) {
                batch.origin.push(x,y,z,w);
                batch.shape.push(h,random(),start,bed);
            }
            function burn(x,y,z,w,h,start,plume) {
                emit(flames,x,y,z,w,h,start);
                illuminate(x,y,z,w,start);
                if (plume) {
                    emit(smoke,x,y,z,1.85*w,h*2.54,start);
                    for (let j=0;j<3;j++) emit(sparks,x,y,z,w*.6,1.39*h,start);
                }
            }
            function tree(x,y,z,h,full) {
                const threshold = .11 + random()*.49, angle = random()*6.28;
                // One windward patch per tree; vary the height and diameter.
                const radius = full ? 1.04 : h*.102;
                const heart = full ? .83*h : .53*h;
                for (let j=0;j<4;j++) {
                    const a = angle+(j-1.5)*.51;
                    const size = Math.min(h,5.1)*(.26+.21*random());
                    burn(x+Math.sin(a)*radius,y+heart+random()*.48-.43,z+Math.cos(a)*radius,
                        size*.48,size,threshold+.08*random(),j===1);
                }
                if (random() < .51) {
                    burn(x+.16,y-.15,z+.13,.59,1.42,threshold,false);
                    burn(x-.16,y-.17,z-.07,.45,1.16,threshold,false);
                }
            }
            for (const {x,y,z,height} of terrain.trees) {
                if (random() < .35) tree(x,y,z,height,true);
            }
            const cells = new Set();
            for (const mesh of valley.root.children) {
                const fuel = mesh.userData.fuel;
                if (!fuel) continue;
                const m = mesh.instanceMatrix.array;
                for (let i=0;i<mesh.count;i++) {
                    const j=i*16,x=m[j+12],y=m[j+13],z=m[j+14],h=m[j+5];
                    if (x*x+z*z>2550 || y<1.9) continue;
                    if (fuel === 'pine') {
                        if (random()<.087) tree(x,y,z,h,false);
                    } else if (random()<.017) {
                        const tile = Math.floor(x/5)*100+Math.floor(z/5);
                        if (cells.has(tile)) continue;
                        cells.add(tile);
                        const size = .42+.61*random(), start=.04+.54*random();
                        burn(x,y-.11,z,size*.57,size*1.27,start,random()<.34);
                        burn(x+.21,y-.08,z+.09,size*.46,size*.93,start+.07,false);
                    }
                }
            }
            const {pavilion, ranch, bridges, boardwalk} = terrain;
            // Localised fires along the roof boards and the barn eaves.
            for (const i of [1,2,3,4]) {
                const row = pavilion.roof[i];
                burn(pavilion.x+2.31+random()*.44,2+row.y-.13,pavilion.z+row.z,
                    .67,1.18+random()*.66,.18+random()*.31,i%2===0);
            }
            for (const dx of [-4.97,-4.42,-3.91,1.85,2.19]) {
                const d = 1.37+random()*.47;
                burn(ranch.stable.x+dx,5.56-.47*d,ranch.stable.z+d,.83,1.47+random()*.67,
                    .32+.27*random(),random()<.58);
            }
            for (const cell of terrain.water) {
                if (!(cell.river || cell.lake) || random()>(cell.lake ? .35 : .75)) continue;
                const x=cell.x+.5, z=cell.z+.5, bed=valley.bedAt(x,z);
                if (bed>1.34 || boardwalk.contains(x,z) ||
                    bridges.some(b=>x>=b.start && x<=b.end && Math.abs(z-b.z)<=b.halfWidth)) continue;
                const size = (cell.river ? .87 : 1.22)*(.8+.57*random());
                emit(steam,x,0,z,1.28*size,size*(2.42+2.66*random()),0,bed);
            }
            const map = new THREE.DataTexture(light,size,size,THREE.RGBAFormat);
            map.magFilter = map.minFilter = THREE.LinearFilter;
            map.needsUpdate = true;
            basin.lighting.heatMap.value = map;
            layer('VAPOUR',steam,5);
            layer('SMOKE',smoke,6);
            layer('FLAME',flames,7);
            layer('SPARK',sparks,8);
        }

        return {
            root,
            update(time, overhead, safe) {
                const { x:water, y:boil, z:fire } = basin.state.value;
                const steaming = boil > .008 && water > .001;
                root.visible = steaming || fire > .008;
                if (!root.visible) return;
                if (!root.children.length) populate();
                uniforms.clock.value = basin.lighting.heatTime.value = time;
                uniforms.overview.value = overhead;
                uniforms.limited.value = safe ? 1 : 0;
                for (const layer of root.children) {
                    layer.visible = layer.name === 'VAPOUR' ? steaming :
                        fire > .008 && !(layer.name === 'SPARK' && (safe || (touch && overhead > .92)));
                }
            }
        };
    };
})();
