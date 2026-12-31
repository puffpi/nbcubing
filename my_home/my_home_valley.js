(() => {
    'use strict';

    // Deterministic scenery, independent of farm state and the house model.
    window.createMyHomeValley = (THREE, scene, terrain, sun, ambient, touch, paths, weather, climate, railway, train, thermal) => {
        const root = new THREE.Group();
        root.name = 'Alpine meadow';
        let seed = 297053;
        const random = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
        const { sin, cos, floor, min, max, abs, hypot, PI } = Math;
        const { smoothstep: ramp, lerp } = THREE.MathUtils;
        const lattice = Float32Array.from({ length: 65536 }, random);
        function noise(x, z) {
            const i = floor(x), j = floor(z), u = (i & 255), v = ((i + 1) & 255);
            const a = (j & 255) << 8, b = ((j + 1) & 255) << 8;
            const s = ramp(x - i, 0, 1), t = ramp(z - j, 0, 1);
            return lerp(lerp(lattice[a + u], lattice[a + v], s), lerp(lattice[b + u], lattice[b + v], s), t);
        }
        const limit = 56, stride = limit * 2 + 1, base = 2;
        const grid = new Float32Array(stride * stride);
        const index = (x, z) => x + limit + (z + limit) * stride;
        const { river, lake, bridges, boardwalk } = terrain;
        const spring = terrain.spring;
        const atFalls = (x,z) => z < -33 && z > spring.start - 2 && abs(x-spring.sample(z).x)<(z<-45 ? 3.55 : 3.05);
        const block = (x, z) => terrain.blocks.get(x + ',1,' + z);
        // Keep the pasture, village, irrigation beds and promenade level.
        const inPasture = (x,z) => x < -16 && x > -42 && z > -17 && z < 15;
        function grassHeight(x, z) {
            const r = hypot(x,z);
            const edge = min(hypot(max(abs(x)-14,0), max(abs(z)-18,0)),
                hypot(max(abs(x+29)-12,0), max(abs(z+.5)-16,0)),
                hypot(max(abs(x-26)-12,0), max(abs(z)-9,0)),
                hypot(max(abs(x-16)-4,0), max(abs(z+18)-3,0)),
                hypot(max(abs(x)-11,0), max(abs(z)-35,0)));
            const soft = ramp(edge, 0, 10);
            const lift = noise(x * .071, z * .071) + .36 * noise(x * .142, z * .142);
            return base + soft * (.2 + 1.56 * lift + ramp(r, 43, 76) *
                (2 + 7.5 * noise(x * .048, z * .048))) * (.33 + .67 * ramp(abs(x),3,32));
        }
        function mountain(x, z) {
            const r = hypot(x, z), a = Math.atan2(x, z);
            // A break in the front range opens onto the distant cirque.
            const mouth = ramp(abs(a + .09), .034, .56);
            const wall = .14 + .86 * mouth;
            const t = 3.2 * sin(a * 7 + .4) + 2 * cos(a * 12) + (noise(x * .063, z * .063) - .5) * 8;
            const crest = r - t;
            const ridges = 1 - abs(2 * noise(17 + x * .073, z * .073) - 1);
            const buttress = noise(24 + 18 * sin(a) + r * .024, 18 * cos(a));
            const high = 29 + 33 * buttress + 6 * sin(a * 10) + 7 * noise(x * .22, z * .22);
            const peak = max(0, 1 - abs(crest - 111) / (23 + 15 * ridges));
            const far = max(0, 1 - abs(crest - 143) / 24);
            const ridge = max(0, 1 - abs(crest - 79) / 23);
            const alpine = 5 + wall * (6 + 12 * noise(x * .05, z * .05) + ridges * 5) * ridge;
            const stone = (peak * wall * high + far * (.62 + .38 * mouth) *
                (24 + 21 * noise(x * .076, z * .076))) * (.825 + .20 * ridges + .095 * noise(x, z));
            // Offset secondary massifs behind the pass conceal the outer boundary
            // even on a grazing, fully zoomed-out view.
            const spur = max(0, 1 - abs(crest - 181 - 9*sin(5*a)) / 36);
            const rim = max(0, 1 - abs(crest - 221 + 6*cos(8*a)) / 32);
            const skyline = (19 + 43*noise(.037*x,.037*z) + 11*ridges) * (.51 + .49*mouth);
            return lerp(grassHeight(x, z), max(alpine, 5 + stone, 3 + skyline*max(spur,rim)), ramp(r, 57, 79));
        }
        // The stream and lake meet at the same row of terrain vertices.
        // The walking surface and the rendered channel use identical triangles.
        const west=4, east=20, north=spring.start-1, south=spring.start+spring.sections.length-1;
        const detail=1/river.step, span=(east-west)*detail+1, lastRow=Math.ceil(river.end);
        const [springX,springY] = spring.sections[0];
        const lipZ = spring.start+1;
        const cut = new Uint32Array(span*((lastRow-north)*detail+1));
        const inCut = (x,z)=>x>=west && x<east && z>=north && z<lastRow;
        const stream={west,north,span,detail,points:cut,rows:(lastRow-north)*detail};
        const basin={west:lake.west,north:lake.north,detail:1/lake.step,
            span:(lake.east-lake.west)/lake.step+1,rows:(lake.south-lake.north)/lake.step};
        basin.points=new Uint32Array(basin.span*(basin.rows+1));
        const inBasin=(x,z)=>x>=lake.west && x<lake.east && z>=lake.north && z<lake.south;
        // Piecewise planar interpolation uses the exact diagonal used by the mesh.
        function heightAt(x,z,feet) {
            if (abs(x)>=limit || abs(z)>=limit) return -Infinity;
            const patch=inCut(x,z) ? stream : inBasin(x,z) ? basin : null;
            const h=groundSample(x,z,patch);
            const ground=patch && z>south ? h : max(2,h);
            if (boardwalk.contains(x,z)) return max(ground,boardwalk.top);
            for (const bridge of bridges) {
                if (x>=bridge.start && x<=bridge.end && abs(z-bridge.z)<=bridge.halfWidth+.06)
                    return max(ground,bridge.deck(x));
            }
            if (feet === undefined) return ground;
            const surface = railway.floorAt(x, z, feet, ground);
            return train ? max(surface, train.floorAt(x, z)) : surface;
        }

        const xyz = [], indices = [], shades = [];
        function groundSample(x,z,patch) {
            const u=patch ? (x-patch.west)*patch.detail : x, v=patch ? (z-patch.north)*patch.detail : z;
            const i=floor(u), j=floor(v), s=u-i, t=v-j;
            const pitch=patch ? patch.span : stride;
            const k=patch ? j*pitch+i : index(i,j);
            const h=patch ? xyz[patch.points[k]*3+1] : grid[k];
            const d=patch ? xyz[patch.points[k+pitch+1]*3+1] : grid[k+pitch+1];
            const edge=k+(t>s ? pitch : 1);
            const b=patch ? xyz[patch.points[edge]*3+1] : grid[edge];
            return h+(b-h)*abs(t-s)+(d-h)*min(s,t);
        }
        function carve(x,z,baseHeight,section) {
            const {x:cx,y,w}=section;
            const variation=noise(x*1.32,z*1.47)-.5;
            const seam=noise(x*.83,z*.86)-.5;
            const offset=abs(x-cx)+.32*seam+.16*variation;
            const rise=ramp(offset,w*.67,w+.42);
            const shoulder=1-ramp(offset,w+.32,w+2.17-.54*ramp(-z,44,47));
            const relief=.66+.56*seam+.34*variation+.113*sin(5*y+x*1.88);
            const bed=y-.29+rise*relief+.044*variation;
            const head=ramp(z,north,north+1.05);
            let h=lerp(baseHeight,bed,shoulder*head);
            // Grass and exposed rock continue over the spring. The north
            // side of this row forms the walkable top of the overhang.
            if (z<=lipZ && abs(x-springX)<3.24) {
                const taper=1-ramp(abs(x-springX),1.04,3.24);
                const crown=springY+1.31+.17*variation+.28*seam+.09*sin(2.22*x)+.48*(lipZ-z);
                h=lerp(h,max(h,crown),taper);
            }
            // Cut along the actual line of the masonry race. Keep the
            // gate and the grating clear all the way around its first bend.
            if (z>=-38 && x>=9.5 && x<=spring.race[0][0]) {
                const i=spring.race.findIndex(p=>p[0]<x);
                if (i<1) return h;
                const a=spring.race[i-1], b=spring.race[i];
                const t=(x-a[0])/(b[0]-a[0]);
                const slot=1-ramp(abs(z-lerp(a[2],b[2],t)),.39,.88);
                h=lerp(h,min(h,lerp(a[1],b[1],t)-.15),slot);
            }
            return h;
        }
        const color = new THREE.Color();
        function groundVertex(x, y, z) {
            xyz.push(x, y, z);
            const r = hypot(x, z);
            const patch = noise(x * .186, z * .186) * .35 + noise(x * .077, z * .077) * .65;
            color.setRGB(.396 + patch * .36, .50 + patch * .295, .309 + patch * .233);
            const cool = ramp(r, 38, 82) * (.68 + .32 * noise(.22 * x, .18 * z));
            shades.push(lerp(color.r, .19, cool), lerp(color.g, .395, cool), lerp(color.b, .33, cool));
        }
        for (let z = -limit; z <= limit; z++) for (let x = -limit; x <= limit; x++) {
            const k = index(x, z);
            grid[k] = railway.terrainHeight(x, z, mountain(x, z), noise);
            // Extend the north ridge west of the spring. Taper back to
            // pasture before the wheel race, leaving the rail portal intact.
            if (x>-3 && x<17 && z<-36) {
                const ridge=ramp(x,-3,9)*(1-ramp(x,14,17))*ramp(-z,36.5,49)*(1-ramp(-z,51,56));
                const bump=12.24+2.28*(noise(x*.24,z*.25)-.5)+.39*sin(x*1.26+z*.48);
                grid[k]=max(grid[k],2+ridge*bump);
            }
            if (x>=7 && x<=east && z>=north && z<=south)
                grid[k]=carve(x,z,grid[k],spring.sample(z));
            groundVertex(x, grid[k], z);
        }
        // Blend the grass down into a band of earth, shallow gravel and a
        // darker bed. The last cascade remains attached to its original lip.
        function riverVertex(x,z,k,d) {
            if (d< -1.2) return;
            const fleck=noise(x*3.5,z*3.5)-.5;
            const shelf=noise(x*.76,z*.69)-.5;
            const bank=d*(.77+.21*shelf+.076*fleck);
            const land=xyz[k*3+1];
            // Ease below the gravel shelf into deeper, uneven basins. Fade
            // all new relief out at the mouth, shoreline and island footing.
            const basinWeight = ramp(z,lake.north,lake.north+5)*ramp(d,.72,3.48);
            const hollows = 2.78 + .92*(noise(x*.24,z*.18)-.5) + .58*shelf + .19*fleck
                + .26*sin(x*1.04+z*.44)*cos(z*.84);
            const cutHeight = lerp(max(.02,river.level-bank),river.level-hollows,basinWeight);
            const blend=ramp(d,-1.14,-.25)*ramp(z,south,south+.71);
            const y=lerp(land,min(land,cutHeight),blend);
            xyz[k*3+1]=y;
            const sand=ramp(2-y+.12*fleck+.09*shelf,.055,.48);
            const deep=ramp(river.level-y,.03,1.24);
            const grain=(.97+.22*fleck+.11*shelf)*(1.-basinWeight*(.19+.07*shelf));
            const c=3*k;
            shades[c]=lerp(shades[c],grain*lerp(.66,.223,deep),sand);
            shades[c+1]=lerp(shades[c+1],grain*lerp(.565,.35,deep),sand);
            shades[c+2]=lerp(shades[c+2],grain*lerp(.398,.337,deep),sand);
        }
        // Outside the banks the fine samples merely interpolate the original
        // triangles. Draw those dry cells once at the meadow's own spacing.
        const channel = new Set();
        for (const row of river.rows) {
            for (let x=floor(row.left-1.2); x<=floor(row.right+1.2); x++) {
                channel.add(index(x,floor(row.z)));
                if (Number.isInteger(row.z) && row.z>south) channel.add(index(x,row.z-1));
            }
        }
        // Share the integer vertices with the meadow. Intermediate samples
        // on the patch boundary lie on the original one-metre edges.
        for (let j=0; j<=(lastRow-north)*detail; j++) {
            const z=north+j/detail, row=z<=south ? spring.sample(z) : river.rows[(z-south)*detail];
            for(let i=0; i<span; i++) {
                const x=west+i/detail, k=j*span+i;
                if (i%detail===0 && j%detail===0) cut[k]=index(x,z);
                else {
                    let y=groundSample(x,z);
                    if (z<south && x>7) {
                        const fade=ramp(min(x-7,east-x,z-north,south-z),0,.61);
                        y=lerp(y,carve(x,z,y,row),fade);
                    }
                    cut[k]=xyz.length/3;
                    groundVertex(x,y,z);
                }
                if (z>south && row) riverVertex(x,z,cut[k],river.depth(x,row));
                // Leave one row of faces open for the folded undercut below.
                if (z===lipZ+1/detail && x>9.25 && x<=13.25) continue;
                if (!i || !j) continue;
                const a=floor(x-river.step), b=floor(z-river.step);
                if (b>=south && (!channel.has(index(a,b)) || block(a,b))) continue;
                indices.push(cut[k-span-1],cut[k-1],cut[k],cut[k-span-1],cut[k],cut[k-span]);
            }
        }
        // Half-metre cells meet the finer stream on its final row. Put the
        // quarter-step vertices on that shared edge to avoid cracks.
        const seamRow=(lastRow-north)*detail*span;
        for (let i=1; i<span-1; i+=2) {
            const k=seamRow+i;
            xyz[cut[k]*3+1]=(xyz[cut[k-1]*3+1]+xyz[cut[k+1]*3+1])*.5;
        }
        const shoreSamples=[];
        for (let j=0; j<=basin.rows; j++) for (let i=0; i<basin.span; i++) {
            const x=lake.west+i*lake.step, z=lake.north+j*lake.step;
            const k=j*basin.span+i, patch=basin.points;
            if (!j && x>=west && x<=east) {
                patch[k]=cut[seamRow+(x-west)*detail];
            } else {
                if (Number.isInteger(x) && Number.isInteger(z)) patch[k]=index(x,z);
                else {
                    patch[k]=xyz.length/3;
                    groundVertex(x,groundSample(x,z),z);
                }
                const d=lake.depth(x,z);
                riverVertex(x,z,patch[k],d);
                if (abs(d)<.17 && z>lake.north+.5) shoreSamples.push([x,z]);
            }
            if (!i || !j || block(floor(x-lake.step),floor(z-lake.step))) continue;
            const a=k-basin.span-1;
            indices.push(patch[a],patch[k-1],patch[k],patch[a],patch[k],patch[a+1]);
        }
        for (let z = -limit; z < limit; z++) for (let x = -limit; x < limit; x++) {
            const k = index(x, z);
            if (!inBasin(x,z) && (!inCut(x,z) || (z>=south && !channel.has(k))) && !block(x,z) && !railway.portalCell(x,z)) {
                indices.push(k, k + stride, k + stride + 1, k, k + stride + 1, k + 1);
            }
        }

        // Fold the same strip of hillside back into the mountain. The roof,
        // throat and submerged floor share their outer vertices with the
        // meadow. At either jamb the fold closes onto a single terrain edge.
        const archStart=xyz.length/3;
        let last;
        for(let i=0; i<=16; i++) {
            const x=9.25+i/detail, dx=x-springX;
            const k=((lipZ-north)*span+x-west)*detail;
            const top=cut[k], bottom=cut[k+span];
            const line=[top];
            if (i>0 && i<16) {
                // A low elliptical vault, with broken bedding along the rim.
                // Taper the recess into the spring banks below the arch.
                const flank=abs(dx+.021*sin(dx*4.2));
                const width=1-ramp(flank,1.17,1.66);
                const stone=noise(x*3.55,lipZ)-.5;
                const arch=Math.sqrt(max(0,1-(flank/1.40)**2));
                const rise=.023+1.029*arch+.106*stone;
                const ledge=.151+.119*stone+.046*sin(dx*3.25)+.017*cos(dx*1.95);
                const depth=1.78+.14*sin(x*4.1);
                const lip=xyz[top*3+1], floor=xyz[bottom*3+1];
                const fold=(z,y,f)=>{
                    line.push(xyz.length/3);
                    const jamb=lerp(lip,floor,f);
                    // Let the rock close below the spring at both sides. Fade the
                    // depth of the recess before blending back to the turf.
                    const recess=1-ramp(flank,1.00,1.46);
                    const shoulder=1-ramp(flank,1.56,1.98);
                    const side=lerp(jamb,floor+.026*(1-f),shoulder);
                    const rough=.055*sin(x*14+f*11)*width;
                    const archSide=lerp(f,.91+.09*f,shoulder);
                    groundVertex(x,lerp(side,springY+y,width),lipZ+lerp(archSide/detail,z+rough,recess));
                };
                fold(ledge, rise+.13,.16);
                fold(ledge-.08, rise-.03,.27);
                for (const [d,h,f] of [[.22,.94,.33],[.39,.86,.39],[.54,.83,.45],[.68,.70,.49],[.82,.62,.54]]) {
                    const relief=noise(x*3.2,lipZ+d*7.5)-.5;
                    fold(ledge-depth*d+.11*relief,rise*h+.158*relief,f);
                }
                fold(ledge-depth,rise*.25,.66);
                fold(ledge-depth,-.34,.79);
                fold(ledge-depth*.35,-.42,.89);
            } else {
                line.push(top,top,top,top,top,top,bottom,bottom,bottom,bottom);
            }
            line.push(bottom);
            if (last) for(let j=1;j<line.length;j++) {
                const a=last[j-1], b=last[j], c=line[j], d=line[j-1];
                if (a!==b) indices.push(a,b,c);
                if (c!==d) indices.push(a,c,d);
            }
            last=line;
        }
        const archEnd=xyz.length/3;
        // Continue the square grid into progressively wider rings, reusing the seam vertices.
        const perimeter = [];
        for (let j = -limit; j < limit; j++) perimeter.push(index(j, limit));
        for (let j = limit; j > -limit; j--) perimeter.push(index(limit, j));
        for (let j = limit; j > -limit; j--) perimeter.push(index(j, -limit));
        for (let j = -limit; j < limit; j++) perimeter.push(index(-limit, j));
        const rings = [perimeter];
        let previous = perimeter;
        const innerLayers = touch ? 38 : 59;
        const layers = innerLayers + (touch ? 20 : 27);
        for (let ring = 1; ring <= layers; ring++) {
            const start = xyz.length / 3;
            const next = perimeter.map((k, i) => {
                const x = xyz[3*k], z = xyz[3*k+2], radius = hypot(x, z);
                const step = ring + (random() - .5) * .57;
                const scale = ring <= innerLayers ? lerp(1, 161 / radius, step / innerLayers)
                    : lerp(161, 255, (step - innerLayers) / (layers - innerLayers)) / radius;
                groundVertex(x * scale, mountain(x * scale, z * scale), z * scale);
                const j = (i + 1) % perimeter.length;
                indices.push(previous[i], start+i, start+j, previous[i], start+j, previous[j]);
                return start + i;
            });
            rings.push(next);
            previous = next;
        }

        // Plant on the actual triangulated hillside. Sampling the analytic
        // ridge here can put a tree above the slope between two coarse vertices.
        function slopeAt(x,z) {
            const span = max(abs(x),abs(z));
            if (span < limit) return heightAt(x,z);
            const s = limit / span;
            const sector = abs(x) > abs(z)
                ? (x > 0 ? 3*limit - z*s : 7*limit + z*s)
                : (z > 0 ? limit + x*s : 5*limit - x*s);
            const i = floor(sector) % perimeter.length, j = (i+1) % perimeter.length;
            const triangleY = (a,b,c) => {
                a *= 3; b *= 3; c *= 3;
                const bx = xyz[b]-xyz[a], bz = xyz[b+2]-xyz[a+2];
                const cx = xyz[c]-xyz[a], cz = xyz[c+2]-xyz[a+2];
                const px = x-xyz[a], pz = z-xyz[a+2], det = bx*cz-bz*cx;
                const u = (px*cz-pz*cx)/det, v = (pz*bx-px*bz)/det;
                if (u >= -1e-6 && v >= -1e-6 && u+v <= 1.000001) {
                    return xyz[a+1]*(1-u-v)+xyz[b+1]*u+xyz[c+1]*v;
                }
            };
            for (let k=1; k<rings.length; k++) {
                const a = rings[k-1], b = rings[k];
                const y = triangleY(a[i],b[i],b[j]) ?? triangleY(a[i],b[j],a[j]);
                if (y !== undefined) return y;
            }
            return mountain(x,z);
        }

        // Cap the perimeter with a continuous skirt. Neither the orbiting
        // camera nor the walk camera can cross the outermost ridgeline.
        for (let i = 0; i < previous.length; i++) {
            const a = previous[i], b = previous[(i + 1) % previous.length];
            const j = xyz.length / 3;
            groundVertex(xyz[3*a], -54, xyz[3*a+2]);
            groundVertex(xyz[3*b], -54, xyz[3*b+2]);
            indices.push(a,j,j+1,a,j+1,b);
        }
        // A single small tile supplies rock strata, snow breaks and fine grass grain.
        const grain = new THREE.DataTexture(Uint8Array.from(lattice, n => n * 255), 256, 256, THREE.LuminanceFormat);
        grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
        grain.magFilter = THREE.LinearFilter;
        grain.minFilter = THREE.LinearMipmapLinearFilter;
        grain.generateMipmaps = true;
        grain.needsUpdate = true;
        const uniforms = {
            ...thermal.lighting, bedGrain: { value: null },
            focusOffset: { value: 0 }, weather, climate, lightDir: { value: sun.position }, tint: { value: sun.color }, mist: { value: scene.fog.color },
            skyLight: { value: ambient.color }, energy: { value: new THREE.Vector2() }, grain: { value: grain }, pathMap: { value: paths.texture }
        };
        const common = `
            uniform float focusOffset;
            uniform vec3 lightDir, tint, mist, skyLight;
            uniform vec2 energy;
            varying vec3 vColor, vPoint, vNormal;
            varying float vRange;
        `;
        const vertexShader = common + `
            #ifdef MEADOW
                #include <shadowmap_pars_vertex>
            #endif
            void main() {
                vec3 p = position;
                vColor = color;
                vNormal = normal;
                float ortho = 1. - abs(projectionMatrix[2].w);
                vec3 foot = p;
                #ifdef USE_INSTANCING
                    // Move each tree as one piece with the slope under its trunk.
                    foot = instanceMatrix[3].xyz;
                    #ifdef GRASS
                        // Reduce subpixel grass shimmer gradually as the map pulls back.
                        p *= mix(1., smoothstep(.023, .056, projectionMatrix[1].y / max(1., projectionMatrix[3].w)), ortho);
                    #endif
                    p = (instanceMatrix * vec4(p,1.)).xyz;
                    vNormal = normalize(mat3(instanceMatrix) * normal);
                    vColor *= instanceColor;
                #endif
                vPoint = p;
                vec4 eye = viewMatrix * vec4(foot, 1.);
                // The overview camera can swing down into the near slope. Lower the
                // foreground away from the farm while retaining the far skyline.
                // Measure against the focal plane, not the moving lens, so the
                // far skyline stays still while only the near ridge recedes.
                float fold = ortho * (1. - smoothstep(104., 147., -eye.z + focusOffset));
                // Leave the entire village level with its foundations and stream.
                fold *= smoothstep(49., 76., length(foot.xz));
                p.y -= fold * .93 * max(0., foot.y - 1.);
                #if defined(MEADOW) && defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
                    vDirectionalShadowCoord[0] = directionalShadowMatrix[0] * vec4(p + normal * .02, 1.);
                #endif
                vRange = mix(distance(p, cameraPosition), length(p.xz), ortho);
                gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
            }
        `;
        const fragmentShader = common + `
            uniform vec3 weather;
            uniform vec2 climate;
            ${thermal.glsl}
            ${thermal.glow}
            uniform sampler2D bedGrain;
            uniform sampler2D grain, pathMap;
            #ifdef MEADOW
                #include <common>
                #include <packing>
                #include <shadowmap_pars_fragment>
            #endif
            float sampleNoise(vec2 p) { return texture2D(grain, p / 256.).r - .5; }
            void main() {
                vec3 p = vPoint;
                vec3 n = normalize(vNormal);
                vec3 sun = normalize(lightDir);
                vec3 albedo = vColor;
                #ifdef MEADOW
                    float trail = 0.;
                    float mark = sampleNoise(p.xz * 3.4);
                    float stain = sampleNoise(p.xz * .58);
                    albedo *= 1. + .115 * mark + .14 * stain + .10 * sampleNoise(p.xz * 18.);
                    if (max(abs(p.x),abs(p.z)) < 47.) {
                        trail = texture2D(pathMap, p.xz/96. + .5).r * smoothstep(1.85,1.995,p.y);
                        float wear = sampleNoise(p.xz * 9.6);
                        float edge = smoothstep(.04,.84,trail+.24*stain+.15*mark+.10*wear);
                        vec3 gravel = mix(vec3(.635,.52,.385),vec3(.864,.756,.564),trail);
                        albedo = mix(albedo, gravel + .135*wear + .084*mark + .084*stain,edge);
                    }
                    // Weathered shelves, damp moss and submerged stone use the
                    // hillside's own noise, sun and fog right down to the pool.
                    if (p.z < -33. && p.z > -50. && p.x > 6. && p.x < 21.) {
                        float dx = p.x - (14. + .25*max(p.z+40.,0.) - 2.87*smoothstep(41.,46.,-p.z));
                        float edge = abs(dx) + .53*mark + .48*stain;
                        float cliff = 1.-smoothstep(.27,.78,n.y+.23*mark);
                        float wet = 1.-smoothstep(.75,1.84,edge);
                        float shelf = sampleNoise(vec2(.78*p.x+stain,p.y*2.76+p.z*.36));
                        float grainy = sampleNoise(p.xy*vec2(2.7,12.)+mark);
                        float bank = (1.-smoothstep(1.43,2.48+cliff,edge+.31*shelf)) * smoothstep(33.,35.6,-p.z) * smoothstep(-50.,-47.,p.z);
                        bank*=1.-smoothstep(10.37,11.53,p.y+.32*stain+.35*mark);
                        vec3 layers = mix(vec3(.31,.36,.37),vec3(.58,.59,.52),.62+.52*shelf+.26*grainy+.38*mark+.27*stain);
                        vec3 moss = mix(layers,albedo*.79,smoothstep(.57,1.24,n.y+.54*stain+.41*mark)*(1.-wet));
                        albedo=mix(albedo,moss*mix(vec3(1.),vec3(.57,.72,.78),wet),bank);
                    }
                    if (p.y > 9.) {
                        // Angular coordinates carry gullies down the cliffs on every
                        // side of the valley, with no stretched side projections.
                        float bearing = atan(p.z,p.x) * 40.743665;
                        float bend = sampleNoise(vec2(bearing, p.y*.1));
                        vec2 plane = vec2(bearing*2. - p.y*.13 + bend*1.2, p.y*.31);
                        float fault = sampleNoise(plane);
                        float vein = sampleNoise(plane*3. + fault * .85);
                        float ledge = sampleNoise(vec2(bearing*8., p.y*1.6) + .85*vein);
                        float strata = .39 * fault + .28 * vein + .19 * ledge + .13 * mark;
                        float slope = n.y + strata;
                        float cliff = smoothstep(12., 24., p.y + 9.*(.63-slope) + 7.*stain);
                        float relief = clamp(.68*slope + .6*dot(n,sun) + .32 + .47*strata, 0., 1.);
                        vec3 shale = mix(vec3(.255,.265,.315), vec3(.775,.71,.645), relief);
                        float snow = smoothstep(36., 39., p.y + (slope-.68)*20. + 7.*stain + 7.*bend);
                        snow *= smoothstep(.06,.43,slope + (p.y-38.)*.024);
                        vec3 ice = mix(vec3(.71,.804,.92), vec3(1.), .54 + .46*dot(n,sun) + strata*.42);
                        albedo = mix(albedo, mix(shale, ice, snow), cliff);
                    }
                    if (climate.x > 0.) {
                        float sunBaked = climate.x * (1. - smoothstep(6., 18., p.y));
                        float straw = clamp(.73 + .58 * stain + .32 * mark, .0, 1.);
                        albedo = mix(albedo, vec3(.89,.66,.32) * (.94 + .22 * mark + .26 * stain),
                            sunBaked * straw * (1. - .63 * trail));
                    }
                    // Reuse the water's cellular texture for dried sediment.
                    // Cross-fade from silt to the original deep bed below the surface.
                    // At the shoreline only the drying cracks change, never a painted outline.
                    float exposedBed = 0.;
                    if (basin.x < 1. && p.y < 1.61) {
                        float uncovered = p.y - basinLevel(p.z);
                        float exposed = smoothstep(-.42,-.055,uncovered+.022*stain)
                            * (1.-smoothstep(1.39,1.61,p.y)) * smoothstep(0.,.12,1.-basin.x);
                        float dry = smoothstep(.025,.40,uncovered+.082*mark);
                        vec2 patchUV = p.xz * mat2(.26,.13,-.15,.32) + vec2(stain,mark)*.011;
                        float ridge = texture2D(bedGrain, patchUV).b;
                        float crack = smoothstep(.31,.86,ridge) * (.8+.4*stain);
                        float parched = 1. - smoothstep(.40,.98,basin.x) * (1.-basin.y);
                        vec3 clay = mix(vec3(.68,.56,.398), vec3(.736,.531,.344),parched);
                        clay *= 1. + .18*mark + .22*stain - .42*parched*dry*crack - .05*basin.y*(1.-dry);
                        albedo = mix(albedo,clay,exposed);
                        // Silt is dark even when dry. Exclude the underwater part
                        // of its blend and settle snow over the exposed surface.
                        exposedBed = exposed * smoothstep(-.02, .055, uncovered + .016 * stain);
                    }
                    if (weather.z > 0.) {
                        float blanket = .84 + .21 * mark + .32 * stain;
                        float snowCover = smoothstep(.04, .32, n.y + stain * .4);
                        // Trodden paths and the feet of the trees show through.
                        float settling = smoothstep(.0, 1., weather.z + weather.z * (1. - weather.z) * (stain + mark));
                        float cover = max(smoothstep(.28, .60, vColor.g), exposedBed);
                        float weight = settling * mix(1., .48, trail) * cover;
                        vec3 snow = mix(vec3(.71,.81,.92), vec3(.96,.99,1.), n.y + .09 * stain);
                        albedo = mix(albedo, snow, clamp(blanket * snowCover * weight, 0., .99));
                    }
                    if (weather.y > 0.) {
                        // Moist earth darkens before water collects in shallow depressions.
                        float wet = weather.y * (1. - weather.z);
                        albedo *= mix(vec3(1.), vec3(.66,.72,.78) * (1. - .13 * trail), wet);
                        float puddleField = stain + .22 * mark - (1. - wet) * .44;
                        float puddle = smoothstep(.055, .22, puddleField) * smoothstep(.89, .99, n.y);
                        vec3 eye = normalize(cameraPosition - p);
                        float angle = 1. - clamp(dot(eye, n), 0., 1.);
                        albedo = mix(albedo, mist, wet * trail * (.05 + .91 * puddle * angle * angle));
                    }
                    if (p.z < -45.60 && p.z > -48.2 && abs(p.x-11.18)<1.85) {
                        // Occlude only the recessed surfaces. Cool bounce from
                        // the water still lights the ceiling near the lip.
                        float recess=smoothstep(45.76,47.49,-p.z);
                        float ceiling=1.-smoothstep(10.8,11.22,p.y+.09*mark);
                        float lateral=1.-smoothstep(1.0,1.55,abs(p.x-11.18));
                        float shelter=ceiling*lateral;
                        // Leave the crown grassy. Broken ledges under the arch
                        // catch light along the exposed stone, down to the water.
                        float rim=length(vec2((p.x-11.18)*.74,(p.y-9.92)*.91));
                        float rock=(1.-smoothstep(.87,1.43,rim+.12*mark+.14*stain))*smoothstep(.08,.56,1.-n.y);
                        vec2 face=vec2(p.x-.52*p.z,p.y+.17*p.x);
                        float strata=sampleNoise(face*vec2(2.3,8.)+.47*mark);
                        albedo=mix(albedo,vec3(.41,.435,.402)+.23*strata+.15*mark+.13*stain,rock);
                        albedo*=1.-shelter*(.15+.63*recess);
                        vec2 stone=vec2(p.x-.59*p.z,p.y+.26*p.z+.095*p.x);
                        float grainy=sampleNoise(stone*vec2(4.,13.)+.33*mark);
                        albedo*=1.+shelter*(.22*grainy+.14*sampleNoise(stone*26.));
                        float bounce=.6+.36*mark+.23*sampleNoise(p.xy*3.6)+.2*grainy;
                        albedo+=vec3(.048,.125,.142)*shelter*(1.-recess)*(.21+max(0.,-n.y))*bounce;
                    }
                #else
                    if (weather.z > 0.) {
                        float cap = smoothstep(.11, .49, abs(n.y) + .21 * (vColor.g - .28));
                        albedo = mix(albedo, vec3(.79,.875,.96), .92 * cap * weather.z);
                    }
                    albedo *= 1. - .24 * weather.y;
                    albedo *= mix(vec3(1.), vec3(1.42,.95,.61), climate.x);
                #endif
                float day = energy.x;
                float beam = max(0., dot(n,sun));
                #if defined(MEADOW) && defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
                    if (beam > 0. && dot(p.xz,p.xz) < 2100.) {
                        DirectionalLightShadow ds = directionalLightShadows[0];
                        beam *= getShadow(directionalShadowMap[0], ds.shadowMapSize, ds.shadowBias, ds.shadowRadius, vDirectionalShadowCoord[0]);
                    }
                #endif
                vec3 fill = mix(vec3(.135,.19,.28), .59 * skyLight + vec3(.02,.04,.085), day);
                vec3 lit = albedo * (fill + tint * (.60 * energy.y * beam));
                // Match the legacy sRGB turf under dim lighting near the paths.
                float clearing = 1. - smoothstep(17., 49., length(p.xz));
                vec3 turf = sqrt(.91 * (skyLight * (.39 + .44 * day) + tint * energy.y * beam));
                lit = mix(lit, albedo * turf, clearing);
                lit += vec3(.43,.126,.011) * localFire(p);
                // Blue aerial perspective in the distance, warm reflected light at dusk.
                float haze = smoothstep(15. - 9. * weather.x, 142. - 45. * weather.x, vRange);
                vec3 air = mix(mist, skyLight, .27) * mix(vec3(.45,.54,.68), vec3(.82,.91,1.), day);
                air = mix(air, mist, .78 * weather.x);
                float high = smoothstep(9., 41., p.y);
                lit = mix(lit, air, haze * (.82 + .07 * weather.x - .23 * high));
                gl_FragColor = vec4(lit, 1.);
            }
        `;
        function material(land) {
            return new THREE.ShaderMaterial({
                vertexColors: true, side: THREE.DoubleSide, lights: land, vertexShader, fragmentShader,
                uniforms: land ? { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...uniforms } : uniforms,
                defines: land ? { MEADOW: 1 } : {}
            });
        }
        function makeGeometry(positions, colors, faces) {
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
            g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
            if (faces) g.setIndex(faces);
            g.computeVertexNormals();
            return g;
        }
        const leaves = material(false);
        const sample = new THREE.Object3D();
        const point = (x, y, z, w, h, d, turn, rgb) => {
            sample.position.set(x, y, z);
            sample.scale.set(w, h, d);
            sample.rotation.y = turn;
            sample.updateMatrix();
            return [sample.matrix.clone(), rgb.clone()];
        };
        // Cull entire sectors outside the walk camera, never individual trees
        // at a distance. All sectors of a species share one set of GPU buffers.
        const sectors = [];
        function plant(geometry, group, surface = leaves, count = 4) {
            const patches = Array.from({length: count}, () => []);
            for (const instance of group) {
                const matrix = instance[0].elements;
                const bearing = Math.atan2(matrix[14], matrix[12]) / (2 * PI);
                patches[floor((bearing + 1) * count) % count].push(instance);
            }
            geometry.computeBoundingBox();
            const part = new THREE.Box3();
            for (const patch of patches) {
                if (!patch.length) continue;
                const mesh = new THREE.InstancedMesh(geometry, surface, patch.length);
                if (group === trees || group === woods) mesh.userData.fuel = 'pine';
                if (group === grass || group === blooms) mesh.userData.fuel = 'meadow';
                const bounds = new THREE.Box3();
                patch.forEach(([transform, tint], i) => {
                    mesh.setMatrixAt(i, transform);
                    mesh.setColorAt(i, tint);
                    bounds.union(part.copy(geometry.boundingBox).applyMatrix4(transform));
                });
                mesh.frustumCulled = false;
                root.add(mesh);
                sectors.push({ mesh, bounds });
            }
        }
        const rocks = [], trees = [], woods = [], grass = [], blooms = [];
        const trunks = new Map();
        function shadeGround(x, z, radius) {
            // Paint the fine samples too, otherwise a canopy leaves isolated
            // dark spots on the coarse vertices of the hillside.
            for (const {west,north,detail,span,rows,points} of [stream,basin]) {
                const l=max(0,Math.ceil((x-west-radius)*detail)), r=min(span-1,(x-west+radius)*detail);
                const a=max(0,Math.ceil((z-north-radius)*detail)), b=min(rows,(z-north+radius)*detail);
                for(let j=a;j<=b;j++) for(let i=l;i<=r;i++) {
                    if(i%detail===0 && j%detail===0) continue;
                    if(points===basin.points && !j && i/detail+west>=stream.west && i/detail+west<=east) continue;
                    const k=points[j*span+i]*3;
                    const shadow=.48+.52*ramp(hypot(xyz[k]-x,xyz[k+2]-z),0,radius);
                    for(let c=0;c<3;c++) shades[k+c]*=shadow;
                }
            }
            for (let i = floor(x-radius); i <= x+radius; i++) for (let j = floor(z-radius); j <= z+radius; j++) {
                if (abs(i) > limit || abs(j) > limit) continue;
                const shadow = .48 + .52 * ramp(hypot(i-x, j-z), 0, radius);
                for (let c = 0; c < 3; c++) shades[3*index(i,j) + c] *= shadow;
            }
        }
        // A tree or boulder above a tunnel must not block the track below it.
        function obstacle(x, z, radius, bottom, top, race=false) {
            for (let i = floor(x-radius); i <= x+radius; i++) for (let j = floor(z-radius); j <= z+radius; j++) {
                const key = index(i, j);
                if (!trunks.has(key)) trunks.set(key, []);
                trunks.get(key).push({ x, z, radius, bottom, top, race });
            }
        }
        // Broad, swept lower boughs and an upright leader on highland firs.
        // Only two meshes for the entire forest. Keep a notched silhouette even
        // on the far ridges, where individual needle sprays are subpixel.
        function fir(distant) {
            const p = [], c = [];
            function face(a,b,d,tint,f,g,h) {
                p.push(...a,...b,...d);
                for (const level of [f,g,h]) c.push(tint[0]*level, tint[1]*level, tint[2]*level);
            }
            const radial = (t,r,h) => [cos(t)*r,h,sin(t)*r];
            const sides = distant ? 8 : 9;
            const angle = 2*PI/sides;
            for (let i=0; i<sides; i++) {
                const a = angle*i;
                face(radial(a+angle,.037,-.09),radial(a,.037,-.09),[0,.83,0],[.37,.255,.167],.72,1,.84);
            }
            const layers = distant ? 6 : 8;
            for (let k=0; k<layers; k++) {
                const t = k/(layers-1);
                const high = .44+.56*t;
                const length = (.286-.151*t) * (distant ? 1.10 : 1);
                const w = (.237-.194*t) * (k === 0 ? .91 : 1);
                const green = [.112+.084*t,.295+.18*t,.241+.11*t];
                const top = [0, high, 0];
                const ring = [];
                for (let i=0; i<sides; i++) {
                    const turn = i*angle + k*2.4;
                    const reach = w*(.85+.29*random());
                    const base = high - length * (.74+.28*random());
                    ring.push(radial(turn,reach,base));
                }
                for (let i=0; i<sides; i++) {
                    const a = ring[i], b = ring[(i+1)%sides];
                    const shade = .89 + .17*random();
                    if (distant) {
                        face(b,a,top,green,.71,shade,1.19);
                        if ((i+k)%2 === 0) {
                            const tip = radial((i+.42)*angle + k*2.4, w*1.08, a[1]-.037);
                            face(tip,a,top,green,.93,.71,1.09);
                        }
                        continue;
                    }
                    const turn = i*angle + k*2.4;
                    const r = hypot(a[0],a[2]);
                    const knee = radial(turn,.65*r,a[1]+.28*length);
                    const fork = radial(turn+.48*angle,.69*w,high-.66*length);
                    const left = radial(turn-.39*angle,.83*r,a[1]-.07*length);
                    const right = radial(turn+.44*angle,.92*r,a[1]-.12*length);
                    // A folded spray hangs from each ridge. Offset neighbouring
                    // whorls so light can pass through gaps between the tips.
                    face(fork,knee,top,green,.68,shade,1.18);
                    face(b,fork,top,green,.8,.64,1.13);
                    face(a,left,knee,green,1.07,.70,shade);
                    face(right,a,knee,green,.75,1.12,shade);
                    face(knee,left,top,green,shade,.64,1.1);
                    face(right,knee,fork,green,.86,shade,.61);
                }
            }
            return makeGeometry(p,c);
        }
        for (let i = 0; i < (touch ? 3470 : 4850); i++) {
            const angle = random()*PI*2, r = 17 + random()*68;
            const x = r*sin(angle), z = r*cos(angle), a = abs(x), b = abs(z);
            if ((r < 44 && (a < 16 || b < 15)) || inPasture(x,z) ||
                (a < 17 && z>10 && z<23)) continue;
            if (z > 0 && abs(x + z*.09) < z*.19) continue;
            if (noise(x*.082, z*.082) + .24*random() < lerp(.84,.47,ramp(r,22,66))) continue;
            const near = r < 43, y = slopeAt(x,z);
            if (!Number.isFinite(y)) continue;
            const h = near ? 3 + 5.1*random() : 2.8 + random()*5;
            const w = h*(.73 + random()*.54);
            const pine = color.setRGB(.79 + random()*.52, .83 + random()*.38, .81 + random()*.32);
            if (atFalls(x,z) || railway.reserved(x,z,1.5) || paths.onPath(x,z) || y<1.99) continue;
            (near ? trees : woods).push(point(x,y-(near ? .035 : .16),z,w,h,w,angle,pine));
            if (r < 50) {
                shadeGround(x,z,w*.47);
                obstacle(x,z,.22 + w*.028,y-.16,y+h);
            }
        }
        // A few young firs follow the new shoulder without hiding the outlet.
        for (const [x,z,h] of [[5.29,-42.74,3.14],[6.21,-43.3,4.65],[7.78,-44.9,3.15],[7.58,-41.4,2.96],
                [8.36,-44.13,2.31],[7.33,-40.66,1.94],[6.47,-41.49,1.72],[9.48,-39.46,1.20],
                [8.64,-48.29,3.63],[9.44,-48.72,2.95],[12.21,-48.61,2.27],[13.22,-48.29,3.94],
                [9.31,-41.67,1.67],[10.33,-39.72,2.13],[8.49,-39.23,1.54],
                [14.48,-46.5,2.63],[15.07,-44.87,2.35],[16.54,-41.68,1.46]]) {
            const y=heightAt(x,z);
            trees.push(point(x,y-.12,z,h*1.17,h,h*1.17,x*1.32,color.setRGB(.94,1.08,.93)));
            shadeGround(x,z,h*.44);
            obstacle(x,z,.18,y-.22,y+h);
        }
        // Frame the distant bank without obscuring the view down the valley.
        for (const [x,z,h] of [[-12.4,38.1,4.41],[-13.5,39.8,3.95],[-11.28,40.85,5.03],
                [-17.6,40.2,4.86],[-18.84,39.18,2.84],[12.34,42.93,4.34],[14.2,42.14,5.12],[15.4,41.92,3.3]]) {
            const y=heightAt(x,z);
            if (y<1.99) continue;
            trees.push(point(x,y-.1,z,h*1.04,h,h*1.04,x*.85,color.setRGB(.89,.99,.92)));
            shadeGround(x,z,h*.44);
            obstacle(x,z,.25,y-.22,y+h);
        }
        plant(fir(false), trees, leaves, 8);
        plant(fir(true), woods, leaves, 8);

        const stone = new THREE.IcosahedronGeometry(1, 1);
        const pos = stone.attributes.position;
        const faces = [];
        for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
            // Flatten ledges and shear the sides along the same bedding planes as the ridge.
            const ridge = .096 * sin(5*x + 2*z) + .061*cos(6*y - 2*x);
            const shade = .87 + .14 * y + ridge;
            pos.setX(i, x * (1 + ridge) + y*.14);
            pos.setZ(i, z * (1 + ridge) - y*.19);
            faces.push(shade, shade, shade);
            pos.setY(i, max(-.45, min(.77 + .07*z, y)) + x*.13 + .35*ridge);
        }
        stone.setAttribute('color', new THREE.Float32BufferAttribute(faces,3));
        stone.computeVertexNormals();
        for (let i=0; i<142; i++) {
            const a = random()*PI*2, r = 19 + random()*34;
            const cx = sin(a)*r, cz = cos(a)*r;
            if ((r < 44 && (abs(cx)<16 || abs(cz)<15)) || inPasture(cx,cz) || (abs(cx)<19 && cz>10 && cz<23)) continue;
            const size = .55 + random()*1.45;
            for (let j=0; j<5; j++) {
                const x = cx + (random()-.5)*3, z = cz + (random()-.5)*3;
                const s = size / (1+.75*j), h = s*(.5+random()*.55), y = heightAt(x,z);
                const gray = .43 + .23*random();
                const yaw = random()*6;
                if (!Number.isFinite(y) || y<1.99 || paths.onPath(x,z) || atFalls(x,z) || (x<20.6 && x>8 && z<-32 && z>-50) || railway.reserved(x,z,s)) continue;
                rocks.push(point(x,y,z,s,h,s*.8,yaw,color.setRGB(gray,gray+.028,gray+.02)));
                if (h > .29) obstacle(x,z,s*.85+.16,y-.6*h,y+h);
                shadeGround(x,z,s*1.8);
            }
        }
        // Clusters follow the actual waterline. Keep the shoulders at both
        // crossings clear and reuse the valley's existing stone and grass batches.
        for (let i=8; i<river.rows.length; i+=2) {
            const row=river.rows[i], z=row.z;
            if (bridges.some(b=>abs(z-b.z)<b.halfWidth+.61)) continue;
            for (const sign of [-1,1]) {
                const shore=sign<0 ? row.left : row.right;
                const group=noise(shore*.85,z*.8);
                if (group<.54) continue;
                for (let j=0; j<3; j++) {
                    const x=shore+sign*(noise(i+j,sign+j)-.46)*.67;
                    const v=z+.47*sin(j*2.4+i);
                    const y=heightAt(x,v);
                    if (y>1.94 || y<1.25 || paths.onPath(x,v)) continue;
                    const size=(.07+.22*noise(i*j,sign*4))* (j===0 ? 1 : .64);
                    const gray=.39+.2*noise(j,i);
                    rocks.push(point(x,y+.026,v,size,size*.68,size*.89,i+j,color.setRGB(gray,gray+.033,gray-.008)));
                }
                if (group>.67) continue;
                for (let j=0; j<5; j++) {
                    const u=shore+sign*(.27+.34*cos(j*2.4)), v=z+.33*sin(j*2.4);
                    const h=heightAt(u,v), size=.14+.19*noise(u*9,v*11);
                    if (h>1.99 || h<1.51 || paths.onPath(u,v)) continue;
                    grass.push(point(u,h-.031,v,size*.65,size*1.47,size*.65,i+j,color.set('#7a9747')));
                }
            }
        }
        // Small gravel bars and tufts at the water's edge share the river batches.
        for (const [x,z] of shoreSamples) {
            if (paths.onPath(x,z) || boardwalk.contains(x,z) || noise(x*.84,z*.84)<.51) continue;
            const n=noise(x*2.5,z*2.5);
            if (n>.73) {
                const s=.092+.25*noise(z,x);
                rocks.push(point(x,heightAt(x,z),z,s,s*.62,s*.81,n*7,color.set('#8c8975')));
            }
            if (n>.52) continue;
            for (let j=0;j<5;j++) {
                const a=n*5+2.4*j, u=x+.31*cos(a), v=z+.37*sin(a);
                const y=heightAt(u,v), h=.21+.28*noise(u*6,v*4);
                if (y<1.42 || y>1.86 || paths.onPath(u,v) || boardwalk.contains(u,v)) continue;
                grass.push(point(u,y-.02,v,h*.53,h*1.42,h*.53,a,color.set(j%2?'#849649':'#718f54')));
            }
        }
        shadeGround(terrain.pavilion.x,terrain.pavilion.z,3.92);
        plant(stone, rocks);
        // Low channel sides follow the terrain. Only the raised headworks
        // interrupt walking. Keep the route to the farm and wheel open.
        for (let i=1;i<spring.race.length;i++) {
            const [x,y,z] = spring.race[i], [a,b,c] = spring.race[i-1];
            const n = Math.ceil(hypot(x-a,z-c)/.24);
            for (let j=1;j<=n;j++) {
                const u=j/n, px=lerp(a,x,u), pz=lerp(c,z,u), h=lerp(b,y,u);
                const top = h+(abs(px-spring.race[1][0])<.26 ? .88 : .088);
                if (top>heightAt(px,pz)+.24) obstacle(px,pz,.485,h-1,top,top<h+.2);
            }
        }

        // Meadow clumps and small alpine flower heads are instanced separately so
        // colour variation costs no additional draw calls.
        const blades = [], green = [];
        for (let j=0; j<6; j++) {
            const a = j*2.4, x = .41*sin(a), z = .41*cos(a);
            const h=.65+random()*.62;
            const left = [x*1.28-z*.17, h*.65, z*1.28+x*.17];
            const right = [x*1.28+z*.17, h*.65, z*1.28-x*.17];
            const base = [x-z*.26,0,z+x*.26];
            blades.push(...base,x+z*.26,0,z-x*.26,...right, ...right,...left,...base, ...left,...right,x*2.1,h,z*2.1);
            green.push(.46,.54,.42, .63,.72,.58, 1,.93,.78, 1,.93,.78, .87,.89,.69, .46,.54,.42,
                .87,.89,.69, 1,.93,.78, 1.42,1.3,.92);
        }
        const meadow = makeGeometry(blades, green);
        const petals = [], bloom = [];
        // Give each petal a crease, a raised tip and a separate golden centre.
        const petal = (t,r,y) => [r*cos(t),y,r*sin(t)];
        for (let j=0; j<7; j++) {
            const t = j*2*PI/7, u=t+2*PI/7;
            const tip = petal(t,.91+.09*cos(3*t),.24+.10*sin(4*t));
            const root = petal(t,.18,.035);
            petals.push(...root,...petal(t-.42,.63,.06),...tip, ...tip,...petal(t+.42,.63,.07),...root);
            bloom.push(.94,.66,.45, .83,.83,.83, 1,1,1, 1,1,1, .98,.96,.96, .94,.66,.45);
            petals.push(...petal(t,.26,.03),0,.155,0,...petal(u,.26,.03));
            bloom.push(1,.54,.12, 1,.87,.28, 1,.54,.12);
        }
        for (const k of [-1,1]) {
            petals.push(0,-.64,0, .62*k,-.32,.12*k, .26*k,-.55,-.21*k);
            bloom.push(.18,.44,.21, .59,.81,.39, .33,.56,.24);
        }
        petals.push(-.11,0,0, .12,0,0, .02,-1,.05, 0,0,-.12, 0,0,.12, .02,-1,.05);
        for (let j=0; j<6; j++) bloom.push(.24,.53,.28);
        const blossom = makeGeometry(petals,bloom);
        const flowers = ['#fffbd7','#fffdf5','#ffbd34','#cba3ff','#ffd26a'];
        for (let i=0; i<(touch ? 5300 : 8000); i++) {
            const x = (random()-.5)*75, z = (random()-.5)*76, k = floor(x), l = floor(z);
            const type = block(k,l);
            if (type || terrain.structure.has(k+',2,'+l) || paths.onPath(x,z)) continue;
            if (abs(x-terrain.pavilion.x)<2.04 && abs(z-terrain.pavilion.z)<2.04) continue;
            if (abs(x)<7.8 && z<-20.7 && z>-30.3) continue;
            if (inPasture(x,z) && random() < .82) continue;
            if (terrain.blocks.has(k+',2,'+l)) continue;
            const patch = noise(x*.34,z*.34);
            if (patch < .42) continue;
            const y = heightAt(x,z) + terrain.moundHeight(x,z);
            if (y<1.91) continue;
            const size = (.073 + random()*.19) * (inPasture(x,z) ? .59 : 1.24);
            const tint = color.setRGB(.34+.32*random(),.585+.21*random(),.26);
            const clear = atFalls(x,z) || (x>8 && x<14 && z<-29.4 && z>-37.6) || railway.reserved(x,z,.13);
            if (!clear) grass.push(point(x,y-.018,z,size,size,size,i,tint));
            if (patch>.58 && random()<.68 && !inPasture(x,z)) {
                const w = .043 + size*.225;
                const pick = floor(noise(x*.22,z*.22+6)*flowers.length);
                if (!clear) blooms.push(point(x,y+size*.74,z,w,size*.82,w,i,color.set(flowers[pick])));
            }
        }
        // Scattered rushes on the slower bends. Do not seed the spillway.
        for (const [cx,cz] of [[9.23,-45.52],[13.21,-45.43],[9.27,-43.33],[8.67,-42.92],[9.33,-42.6],[11.16,-41.9],[11.67,-39.66],[15.89,-43.15],[16.37,-42.67],[10.94,-43.2],[14.93,-42.53],
                [12.22,-40.44],[15.91,-39.31],[16.53,-37.51],[12.42,-36.09],[12.58,-33.54],[17.35,-34.15]]) {
            for(let j=0;j<13;j++) {
                const a=j*2.4, size=.108+.16*noise(j*7,cx);
                const x=cx+cos(a)*.105*Math.sqrt(j), z=cz+sin(a)*.088*Math.sqrt(j);
                const y=heightAt(x,z);
                if (!Number.isFinite(y) || (z<south && y<spring.sample(z).y+.045)) continue;
                if (abs(heightAt(x+.08,z)-heightAt(x-.08,z))>.166 || abs(heightAt(x,z+.08)-heightAt(x,z-.08))>.166) continue;
                grass.push(point(x,y-.03,z,size*.85,size*1.16,size*.85,a,color.set(j%3 ? '#72993f':'#94ae54')));
                if (j%4===0) blooms.push(point(x,y+size*.8,z,.068,.071,.068,a,color.set(j ? '#ffcc53':'#fff7dc')));
            }
        }
        // Small drifts of alpine asters, poppies and buttercups beside the paths.
        const drifts = [[-8.9,4.8],[-10.1,8.7],[-2.4,8.4],[2.1,11.3],[3.6,8.2],[-3,13.2],
            [-7.8,15.6],[5.3,18.3],[12.9,9.6],[19,7.3],[-15,9.7],[-16.3,6.5],[-10.4,-7.2],
            [-3.45,-13.1],[4.8,-16.7],[15.1,-8.5],[-21,10.2],[-17.8,-7.4],[1.78,28.31],[-3.88,28.20],[-5.15,33.82],[2.84,34.77],[-9.3,17.7]];
        const accents = ['#fff4c7','#e97249','#c8a7ff','#f6b337','#eee8ff'];
        for (const [cx,cz] of drifts) {
            const tint = accents[floor(random()*accents.length)];
            for (let i=0; i<38; i++) {
                const a = random()*PI*2, radius = random()*1.67;
                const x = cx+radius*cos(a), z = cz+radius*sin(a)*.64;
                const y = heightAt(x,z) + terrain.moundHeight(x,z);
                if (!Number.isFinite(y) || y<1.91 || paths.onPath(x,z) || block(floor(x),floor(z)) || railway.reserved(x,z,.2)) continue;
                const h=.18+random()*.29, w=.075+random()*.065;
                grass.push(point(x,y-.012,z,.21,h*.69,.21,a,color.set('#639143')));
                blooms.push(point(x,y+h,z,w,h*1.06,w,a,color.set(i%5 ? tint : '#fff3c7')));
            }
        }
        const bladeMaterial = material(false);
        bladeMaterial.defines.GRASS = 1;
        plant(meadow, grass, bladeMaterial);
        plant(blossom, blooms);
        const geometry=makeGeometry(xyz, shades, indices);
        // Keep the inner wall normals from bleeding across the two narrow
        // seams where the overhang closes back onto the sunlit hillside.
        const normal=geometry.attributes.normal, axis=new THREE.Vector3();
        for(let i=archStart; i<archEnd; i++) {
            const offset=xyz[3*i]-springX;
            const weight=ramp(abs(offset),1.01,1.51)*ramp(xyz[3*i+2]-lipZ,-.27,.015);
            axis.fromBufferAttribute(normal,i).multiplyScalar(1-weight);
            axis.x-=offset*.18*weight;
            axis.y+=.32*weight;
            axis.z+=weight;
            axis.normalize();
            normal.setXYZ(i,axis.x,axis.y,axis.z);
        }
        const ground = new THREE.Mesh(geometry, material(true));
        ground.receiveShadow = true;
        root.add(ground);
        scene.add(root);
        return {
            root, heightAt, bedGrain: uniforms.bedGrain,
            bedAt(x,z) {
                const patch=inCut(x,z) ? stream : inBasin(x,z) ? basin : null;
                return groundSample(x,z,patch);
            },
            update(frustum, focusOffset = 0) {
                uniforms.focusOffset.value = focusOffset;
                // The overhead view folds down the foreground in the vertex shader.
                for (const {mesh, bounds} of sectors) mesh.visible = !frustum || frustum.intersectsBox(bounds);
                uniforms.energy.value.set(ramp(ambient.intensity, .39, .83), sun.intensity);
            },
            blocked(x, y, z) {
                if (x*x + z*z > 49*49 && !railway.onApproach(x,y,z)) return true;
                if (y < heightAt(x,z,y)) return true;
                const nearby = trunks.get(index(floor(x), floor(z)));
                return !!nearby && nearby.some(p => y < p.top && (!p.race || climate.value.y < .82 || thermal.spring < .45) && y + 1.66 > p.bottom && (x-p.x)**2 + (z-p.z)**2 < p.radius*p.radius);
            }
        };
    };
})();

