(() => {
    'use strict';

    // Ribbon grass, broad rosettes and little whorls of milfoil. Only the
    // prototypes carry vertices. Seeded placements all share three batches.
    window.createMyHomeAquatics = (THREE,scene,terrain,valley,noise,uniforms,basin) => {
        const {water,river,boardwalk,bridges,spring,fountain,ranch}=terrain;
        const {sin,cos,PI,min,max}=Math;
        const root=new THREE.Group();
        root.name='Submerged meadows';
        const material = new THREE.MeshLambertMaterial({side:THREE.DoubleSide,vertexColors:true});
        // Sway only the tips and leave the roots anchored to sloping beds.
        material.onBeforeCompile = shader=>{
            shader.uniforms.plantTime=uniforms.rippleTime;
            shader.uniforms.plantClimate=uniforms.climate;
            shader.uniforms.basin=basin.state;
            shader.vertexShader=basin.glsl+'uniform float plantTime; uniform vec2 plantClimate; varying float wilt;\n'+shader.vertexShader.replace(
                '#include <begin_vertex>', `#include <begin_vertex>
                vec3 base = instanceMatrix[3].xyz;
                float loss = 1.-basin.w;
                float dryBed = smoothstep(-.05,.28,base.y+.15-basinLevel(base.z));
                if (base.y>1.55 || base.z< -36.) {
                    dryBed = base.z< -29.43 || base.y<2.1 ? 1.-springStrength() : 0.;
                    if (base.z >= -29.43 && base.y>2.1) loss = 0.;
                }
                // Only bend the leaves. Roots stay attached to the same bed vertex.
                wilt = clamp(max(dryBed * (1.-smoothstep(.85,1.,basin.x)),loss*(.68+.32*dryBed)),0.,1.);
                transformed.y *= 1.-.72*wilt*min(1.,position.y*1.35);
                transformed.x += .44*wilt*position.y*position.y;
                float flow = sin(1.84*plantTime+1.54*base.x+2.46*base.z+position.y);
                transformed.xz += (.068*position.y*position.y*(1.-plantClimate.y)*(1.-wilt))*vec2(flow,.64*flow+.56);`);
            shader.fragmentShader='varying float wilt;\n'+shader.fragmentShader.replace(
                '#include <color_fragment>', `#include <color_fragment>
                float leafLight = dot(diffuseColor.rgb, vec3(.24,.59,.17));
                diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.49,.24,.072)*(.48+leafLight*1.6),wilt);`);
        };
        function prototype(kind) {
            const xyz=[],colors=[],faces=[];
            const count=[9,7,22][kind];
            const n=kind===2 ? 3 : 7;
            for(let i=0;i<count;i++) {
                const seed=noise(i,kind,831);
                const angle=i*2.399+seed*.43, dx=cos(angle), dz=sin(angle);
                const size=.55+seed*.45, stem=kind===2;
                const base=stem ? .032+i*.038 : 0;
                const span=stem ? .15*(1-.64*base) : (.21+.19*seed)*(kind===0 ? .69 : 1.1);
                let head=xyz.length/3;
                for(let j=0;j<=n;j++) {
                    const t=j/n, arch=sin(PI*t);
                    const reach=stem ? t*span : .027+span*t*t;
                    const y=base+(stem ? .129*size*t : size*(t-(kind===1?.48:.17)*t**4));
                    const sway=stem ? .014*arch : .054*sin(4.9*t+seed)*t;
                    const x=dx*reach-dz*sway,z=dz*reach+dx*sway;
                    const w=.002+([.028,.086,.028][kind])*size*arch**.66;
                    const twist=angle+t*(kind===0?1.48:.68);
                    for(let k=-1;k<=1;k++) {
                        const ridge=k===0 ? .37*w : 0;
                        xyz.push(x+k*w*sin(twist)-dx*ridge,y+ridge*.28,z-k*w*cos(twist)-dz*ridge);
                        const tone=(.52+.43*y+.14*t)*(k===0 ? 1.2 : k===1 ? .82 : 1);
                        colors.push(tone*(.81+.21*t),tone,tone*.83);
                    }
                    if(j) for(let k=0;k<2;k++) {
                        const a=head+(j-1)*3+k;
                        faces.push(a,a+3,a+1,a+1,a+3,a+4);
                    }
                }
            }
            if(kind===2) {
                // The winding spray has an actual stalk under the paired leaflets.
                const k=xyz.length/3;
                for(let j=0;j<=5;j++) {
                    const a=2*PI*j/5;
                    for(let h=0;h<=1;h++) {
                        xyz.push(.009*cos(a),.885*h,.009*sin(a));
                        colors.push(.52,.65,.43);
                    }
                    const q=k+j*2;
                    if(j) faces.push(q-2,q-1,q,q,q-1,q+1);
                }
            }
            const g=new THREE.BufferGeometry();
            g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
            g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
            g.setIndex(faces);
            g.computeVertexNormals();
            return g;
        }
        const groups=new Map();
        const palettes=[['#588764','#749349','#447e62'],['#608a47','#82994e','#518054'],['#6b995a','#4f866a','#87a668']];
        function grow(kind,x,y,z,h,w,seed) {
            const sector=z>=14 ? (x<0 ? 0 : 1) : z<-32 ? 2 : z<-20 ? 3 : x<0 ? 4 : 5;
            const id=sector*3+kind;
            if(!groups.has(id)) groups.set(id,[]);
            groups.get(id).push([x,y,z,h,w,seed]);
        }
        for(const {x,z,river:stream} of water) {
            const patch=sin(x*1.31+z*.68)+cos(.51*x-.87*z)+noise(x,6,z);
            if (patch < (stream ? .48 : .91) || z<river.start+1) continue;
            const count=1+Math.floor(noise(x,77,z)*3);
            for(let i=0;i<count;i++) {
                const seed=noise(x,i+9,z);
                const u=x+.14+.72*noise(x,55+i,z), v=z+.14+.72*noise(x,59+i,z);
                if(boardwalk.contains(u,v) || bridges.some(b=>Math.abs(b.z-v)<b.halfWidth)) continue;
                const bed=valley.bedAt(u,v), depth=river.level-bed;
                if(depth<.19 || (depth>2.65 && seed<.72)) continue;
                const kind=seed<.29 ? 1 : seed<.54 ? 2 : 0;
                const h=min(depth*.86, .57+.93*noise(x,83+i,z))*(kind===1?.7:1);
                grow(kind,u,bed-.018,v,h,min(.94,h*.93),seed);
            }
        }
        // Plants cling to the slower margins of the spring and the feeder,
        // away from the plunging whitewater and the wheel.
        for(let i=0;i<32;i++) {
            const z=spring.start+1.62+i*.29;
            const p=spring.sample(z), seed=noise(11,i,16);
            if(p.slope>.69) continue;
            const x=p.x+(i%2?1:-1)*p.w*(.36+seed*.27);
            const bed=valley.bedAt(x,z);
            if(p.y-bed>.13) grow(i%3,x,bed-.02,z,min(.25,(p.y-bed)*.7),.18,seed);
        }
        for(const [a,b,c,d] of window.myHomeIrrigation.cells) {
            const n=Math.ceil(max(c-a,d-b)*1.3);
            for(let i=0;i<n;i++) {
                const seed=noise(a*37,i,c*61);
                if (seed<.42) continue;
                const t=(i+.5)/n;
                grow(1,a+(c-a)*(c-a>d-b ? t : .21),2.034,b+(d-b)*(c-a>d-b ? .78 : t),.045,.124,seed);
            }
        }
        for(const [i,[x,y,z]] of spring.race.entries()) {
            if(i>2) grow(1,x-.108,y-.052,z+.096,.056,.123,noise(i,16,73));
        }
        // Man-made basins have a much thinner band of growth at their rims.
        for(let i=0;i<24;i++) {
            const a=i*2*PI/24, seed=noise(i,13,86);
            if(seed<.42) continue;
            grow(1,fountain.x+1.29*cos(a),2.509,fountain.z+1.29*sin(a),.051,.19,seed);
        }
        for(let i=0;i<8;i++) grow(1,ranch.stable.x+3.95+.153*i,2.579,ranch.stable.z-.31,.018,.085,noise(i,43,22));

        const obj=new THREE.Object3D(), color=new THREE.Color();
        const shapes=[0,1,2].map(prototype),bounds=new THREE.Vector3();
        groups.forEach((plants,id)=>{
            const kind=id%3;
            const batch=new THREE.InstancedMesh(shapes[kind],material,plants.length);
            batch.userData.bounds=new THREE.Box3();
            plants.forEach(([x,y,z,h,w,seed],i)=>{
                batch.userData.bounds.expandByPoint(bounds.set(x,y,z));
                obj.position.set(x,y,z);
                obj.rotation.y=seed*2*PI;
                obj.scale.set(w,h,w);
                obj.updateMatrix();
                batch.setMatrixAt(i,obj.matrix);
                const tone=palettes[kind][Math.floor(seed*13)%3];
                batch.setColorAt(i,color.set(tone).convertSRGBToLinear().multiplyScalar(.91+.38*seed));
            });
            batch.userData.bounds.expandByScalar(1.6);
            batch.frustumCulled=false;
            batch.receiveShadow=true;
            root.add(batch);
        });
        scene.add(root);
        return frustum=>{
            root.visible=uniforms.climate.value.y<.99 || basin.state.value.x<.999;
            if(root.visible) for(const batch of root.children) batch.visible=frustum.intersectsBox(batch.userData.bounds);
        };
    };
})();
