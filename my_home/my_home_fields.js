(() => {
    'use strict';
    const plots = Array.from({length:12}, (_,i) => ({
        x: [-5.7,-2.5,2.5,5.7][i%4], z: -22 - 2.65*Math.floor(i/4)
    }));
    window.myHomePlots = plots;

    // The millrace, side ditches and six feeder runs form one rectilinear
    // surface. Split at each junction so edging never crosses a waterway.
    const runs=[[-7.74,-29.96,7.74,-29.44],[-1.52,-30.34,1.52,-29.06]];
    for(const side of [-1,1]) {
        const run=(x0,x1,z0,z1)=>runs.push(side<0 ? [-x1,z0,-x0,z1] : [x0,z0,x1,z1]);
        run(7.31,7.74,-29.96,-21.07);
        for(let row=0;row<3;row++) {
            const z=plots[row*4].z-1.325;
            run(.97,7.31,z-.155,z+.155);
        }
    }
    const cuts=axis=>[...new Set(runs.flatMap(r=>[r[axis],r[axis+2]]))].sort((a,b)=>a-b);
    const xs=cuts(0), zs=cuts(1), cells=[], banks=[];
    const wet=(i,j)=>runs.some(([a,b,c,d])=>xs[i]>=a && zs[j]>=b && xs[i+1]<=c && zs[j+1]<=d);
    for(let i=0;i<xs.length-1;i++) for(let j=0;j<zs.length-1;j++) {
        if(!wet(i,j)) continue;
        const a=xs[i], b=zs[j], c=xs[i+1], d=zs[j+1];
        cells.push([a,b,c,d]);
        for(const s of [-1,1]) {
            // Keep the east end of the headrace open for the hillside flume.
            const inflow=s>0 && c===7.74 && b>=-29.96 && d<=-29.44;
            if(!wet(i+s,j) && !inflow) banks.push([s<0?a:c,(b+d)/2,0,(d-b)/2,s,0]);
            if(!wet(i,j+s)) banks.push([(a+c)/2,s<0?b:d,(c-a)/2,0,0,s]);
        }
    }
    window.myHomeIrrigation={cells,banks};

    // One small, deterministic albedo atlas. Keep the centre band white for
    // leaves and stems. Surface detail needn't cost another ring of triangles.
    function cropSkin(T) {
        const size=128, pixels=new Uint8Array(size*size*4).fill(255);
        let seed=71831;
        const random=()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296;
        for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
            const a=2*Math.PI*x/size, i=(y*size+x)*4, fleck=random();
            if(y<56) {
                // Ripple the stripe edges independently along each meridian.
                const ripple=.43*Math.sin(a*4+y*.27)+.25*Math.sin(a*13-y*.69)+.34*fleck;
                const band=Math.cos(8*a+ripple)+.25*Math.sin(a*16+y*.17);
                const light=T.MathUtils.smoothstep(band,-.66,.07)*(.74+.26*fleck);
                pixels[i]=8+light*48;
                pixels[i+1]=35+light*74;
                pixels[i+2]=9+light*6;
            } else if(y>=72) {
                // Broken, shallow lateral scars on the shoulders of the root.
                const line=Math.sin(y*.92+.87*Math.sin(a*3)+.16*fleck);
                const scar=line>.88 && Math.cos(6*a+.61*y)>.14;
                const shade=scar ? .54 : .88+fleck*.12;
                pixels[i]=255*(.78+.22*shade);
                pixels[i+1]=255*shade;
                pixels[i+2]=255*shade*shade;
            }
        }
        const map=new T.DataTexture(pixels,size,size);
        map.wrapS=T.RepeatWrapping;
        map.magFilter=T.LinearFilter;
        map.minFilter=T.LinearMipmapLinearFilter;
        map.generateMipmaps=true;
        map.needsUpdate=true;
        return map;
    }

    // Build a single reusable, vertex-coloured plant per species. Tubes taper
    // between cross sections, and folded leaves catch light on both faces.
    function cropGeometry(T,id) {
        const xyz=[], shades=[], faces=[], uv=[], tint=new T.Color();
        function vertex(p,tone,value=1) {
            tint.set(tone).convertSRGBToLinear().multiplyScalar(value);
            shades.push(tint.r,tint.g,tint.b);
            if(id==='melon' || id==='carrot') uv.push(.5,.5);
            xyz.push(...p);
            return xyz.length/3-1;
        }
        const {sin,cos,PI}=Math;
        const offset=([x,y,z],angle,r,h)=>[x+r*cos(angle),y+h,z+r*sin(angle)];
        // Join rings, or a ring and a single point at a stem or grain tip.
        function join(a,b) {
            const n=Math.max(a.length,b.length);
            for(let i=0;i<n;i++) {
                const j=(i+1)%n, ai=a[i]??a[0], bi=b[i]??b[0];
                if(b.length>1) faces.push(ai,bi,b[j]);
                if(a.length>1) faces.push(ai,b[j]??b[0],a[j]);
            }
        }
        function stalk(tone,sections,n=4) {
            let prev;
            for(const [p,r,shade=tone] of sections) {
                const ring=r ? Array.from({length:n},(_,k)=>vertex(offset(p,2*PI*k/n,r,0),shade))
                    : [vertex(p,shade)];
                if(prev) join(prev,ring);
                prev=ring;
            }
        }
        function leaf(tone,p,angle,length,height,width,bend) {
            const base=vertex(p,tone,.62);
            const mid=offset(p,angle,length*.46,height*.57+bend);
            const a=vertex(offset(mid,angle+PI/2,width,0),tone,.88);
            const b=vertex(offset(mid,angle-PI/2,width,0),tone,.81);
            const vein=vertex([mid[0],mid[1]+width*.45,mid[2]],tone,1.12);
            const tip=vertex(offset(p,angle,length,height),tone,1.15);
            faces.push(base,a,vein,base,vein,b,a,tip,vein,vein,tip,b);
        }
        // Build the peel on low-resolution cross sections. Duplicate only
        // the UV seam, averaging the end normals below to keep it invisible.
        const seams=[];
        function skin(n,profile,roundedSquare=false) {
            let previous;
            for(const [y,r,tone,v] of profile) {
                const ring=[];
                for(let j=0;j<=n;j++) {
                    const a=j*2*PI/n, x=cos(a), z=sin(a);
                    const radius=roundedSquare ? r/(x**4+z**4)**.25 : r;
                    const idx=vertex([radius*x,y,radius*z*(roundedSquare ? .91 : 1)],tone);
                    uv[2*idx]=j/n;
                    uv[2*idx+1]=v/128;
                    ring.push(idx);
                    if(previous && j) faces.push(previous[j-1],idx-1,idx,previous[j-1],idx,previous[j]);
                }
                seams.push([ring[0],ring[n]]);
                previous=ring;
            }
        }
        // A creased leaflet or grain needs only two faces to read in relief.
        function fold(tone,p,a,w,h,r) {
            const mid=offset(p,a,r*.48+w*.42,h*.54);
            const base=vertex(p,tone,.66), tip=vertex(offset(p,a,r,h),tone,1.14);
            const left=vertex(offset(mid,a+PI/2,w,0),tone);
            const right=vertex(offset(mid,a-PI/2,w,w*.45),tone,.85);
            faces.push(base,left,tip,base,tip,right);
        }
        const foot=[0,-.055,0];
        if(id==='carrot') {
            const crown=[0,.214,0];
            skin(8,[[-.05,.044,'#b24313',75],[.122,.108,'#ed6317',104],
                [.18,.116,'#ff8526',116],[.215,.071,'#ffa337',120],[.222,.009,'#d79a35',122]]);
            for(let k=0;k<5;k++) {
                const a=k*2.4, h=.246+.09*(k%3), w=.218-.064*(k%3);
                const tone=['#388132','#5f9a39','#82b945'][k%3];
                stalk(tone,[[crown,.016],[offset(crown,a,w*.85,h*.85),.006]],3);
                for(let j=0;j<3;j++) {
                    const t=.31+j*.22, p=offset(crown,a,t*w,t*h);
                    for(const s of [-1,1]) fold(tone,p,a+s*1.1,.046-j*.007,.05+.014*j,.125-j*.015);
                }
                fold(tone,offset(crown,a,w*.71,h*.71),a,.043,.131,.09);
            }
        } else if(id==='melon') {
            skin(16,[[-.04,.132,'#928c4e',5],[.045,.216,'#ccc780',12],
                [.18,.232,'#ffffff',27],[.304,.212,'#ffffff',39],
                [.37,.142,'#f9ffde',47],[.389,.014,'#d3d492',51]],true);
            stalk('#607a31',[[[0,.372,0],.021],[[.022,.432,0],.015],[[.086,.451,.022],.006]]);
            stalk('#52762a',[[foot,.015],[[.213,.026,.128],.013],[[.302,.042,.139],.01]],3);
            for(let k=-1;k<=1;k++) leaf('#599237',[.28,.035,.135],k*.78+.46,.162,.05,.063,.022);
        } else {
            // Interleave three columns of main shoots with two columns of
            // shorter tillers. A whole clump still occupies one seed slot.
            const rice=id==='rice';
            const blades=rice ? ['#438339','#629a37','#a7b742'] : ['#919130','#c4a83d','#e3ba52'];
            for(let k=0;k<17;k++) {
                const secondary=k>=9;
                const x=secondary ? ((k-9)%2-.5)*.318 : (k%3-1)*.318;
                const z=secondary ? (Math.floor((k-9)/2)-1.5)*.147 : (Math.floor(k/3)-1)*.186;
                const a=k*2.4+5.16, height=(rice ? .735 : .63)+.061*sin(5*a)-(secondary ? .081 : 0);
                const p=[x+.03*sin(a),-.055,z+.023*cos(2*a)];
                const top=offset(p,a,.066,height+.055);
                stalk(rice ? '#81983b' : '#bc9034',[[p,.017],[top,secondary ? 0 : .011]],3);
                for(let j=0;j<(secondary ? 2 : 3);j++) {
                    const t=.15+j*(secondary ? .32 : .22);
                    leaf(blades[j],offset(p,a,.066*t,(height+.055)*t),a+j*2.23,rice ? .205 : .185,
                        rice ? .34-.043*j : .246,.037,rice ? .123 : .057);
                }
                if(secondary) {
                    // Folded spikelets suggest the smaller ears inside the
                    // canopy, without duplicating the full multi-node stems.
                    if(rice) {
                        const bend=offset(top,a,.078,.056);
                        fold('#bd9e37',top,a,.016,.056,.078);
                        for(const s of [-1,0,1])
                            fold(s ? '#e7b347' : '#f8d97d',bend,a+s*.52,.025,-.147+.038*s,.12);
                    } else {
                        for(let j=0;j<3;j++) {
                            fold(j===1?'#eab241':'#ffd568',top,a+j*2.4,.043-.005*j,.17+.035*j,.06-.021*j);
                        }
                    }
                } else if(rice) {
                    // Two drooping, grain-laden branchlets per node on a
                    // bowed stem. The lower leaves stay green at maturity.
                    const nodes=Array.from({length:4},(_,j)=>{
                        const t=.25*(j+1);
                        return offset(top,a,.204*t,.245*t-.405*t*t);
                    });
                    stalk('#c7a642',[[top,.012],...nodes.map((p,j)=>[p,.009-j*.002])],3);
                    for(const [j,node] of nodes.entries()) for(const s of [-1,1])
                        fold(s<0?'#edbd50':'#ffe18d',node,a+s*1.03,.023-j*.001,-.101+j*.008,.066);
                } else {
                    const ear=t=>offset(top,a,.052*t,.233*t);
                    stalk('#e0ad3b',[[top,.022],[ear(.57),.033],[ear(1.21),0]],3);
                    for(let j=0;j<5;j++) for(const s of [-1,1]) {
                        const angle=a+(s<0?PI:0)+j*.47;
                        fold(j%2?'#ffdb6e':'#f3c14d',ear(.172*j),angle,.032-j*.003,.098,.053-.005*j);
                    }
                    for(const s of [-1,1]) {
                        const p=ear(.83);
                        faces.push(vertex(p,'#dbaf46'),vertex(offset(p,a,s*.038,.041),'#f7ce5d'),
                            vertex(offset(p,a,s*.06,.123),'#ffdf87'));
                    }
                }
            }
        }
        const shape=new T.BufferGeometry();
        shape.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
        shape.setAttribute('color',new T.Float32BufferAttribute(shades,3));
        shape.setIndex(faces);
        shape.computeVertexNormals();
        if(uv.length) {
            shape.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
            const normal=shape.attributes.normal;
            for(const [a,b] of seams) {
                const shared=new T.Vector3().fromBufferAttribute(normal,a)
                    .add(new T.Vector3().fromBufferAttribute(normal,b)).normalize();
                normal.setXYZ(a,shared.x,shared.y,shared.z);
                normal.setXYZ(b,shared.x,shared.y,shared.z);
            }
        }
        return shape;
    }

    window.createMyHomeFields = (T,scene) => {
        const root = new T.Group();
        scene.add(root);
        const geometry = new T.BoxGeometry(), material = new T.MeshStandardMaterial({roughness:.85});
        const pose = new T.Object3D(), color = new T.Color();
        function batch(capacity,shape=geometry,finish=material) {
            const mesh = new T.InstancedMesh(shape,finish,capacity);
            mesh.setColorAt(0,color);
            mesh.count = 0;
            mesh.receiveShadow = true;
            mesh.frustumCulled = false;
            root.add(mesh);
            return mesh;
        }
        const beds = batch(576);
        const foliage = new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
        const produce=foliage.clone();
        produce.map=cropSkin(T);
        const plants = new Map();
        for(const id of ['wheat','carrot','melon','rice']) {
            const shape=cropGeometry(T,id);
            const mesh=batch(plots.length*9,shape,shape.attributes.uv ? produce : foliage);
            mesh.name=id;
            plants.set(id,mesh);
        }
        function box(mesh,tint,x,y,z,w,h,d,rz=0,rx=0,ry=0) {
            pose.position.set(x,y,z);
            pose.rotation.set(rx,ry,rz);
            pose.scale.set(w,h,d);
            pose.updateMatrix();
            mesh.setMatrixAt(mesh.count,pose.matrix);
            mesh.setColorAt(mesh.count++,color.set(tint).convertSRGBToLinear());
        }
        const block = (...args) => box(beds,...args);
        const grain=(x,z)=>{const n=Math.sin(x*127.1+z*311.7)*43758.5453;return n-Math.floor(n)};
        const soil=['#75452e','#835035','#895538','#925b3d','#9c6744','#a97049'];
        // Sample all twelve furrows as continuous slopes instead of drawing
        // thousands of buried cube walls. Edge vertices meet the wooden boards.
        const vertices=[], indices=[], shades=[];
        const rows=18, cols=36;
        for (const {x,z} of plots) {
            block('#72442c',x,2.04,z,2.86,.09,2.04);
            for(const side of [-1,1]) block('#b98f61',x+side*1.445,2.095,z,.08,.16,2.13);
            for(const side of [-1,1]) block('#a07952',x,2.067,z+side*1.043,2.82,.132,.056);
            const start=vertices.length/3;
            for(let b=0;b<=rows;b++) for(let a=0;a<=cols;a++) {
                const n=grain(x+a,z+b);
                const ridge=.5-.5*Math.cos(a*6*Math.PI/cols);
                const edge=a===0 || a===cols || b===0 || b===rows;
                const h=edge ? .0 : .008+.07*ridge+.026*n;
                vertices.push(x+(a/cols-.5)*2.855,2.086+h,z+(b/rows-.5)*2.033);
                color.set(soil[Math.floor(3*n+2.8*ridge)]).convertSRGBToLinear();
                shades.push(color.r,color.g,color.b);
                if (a<cols && b<rows) {
                    const j=start+b*(cols+1)+a, next=j+cols+1;
                    indices.push(j,next,next+1,j,next+1,j+1);
                }
            }
        }
        const furrows = new T.BufferGeometry();
        furrows.setAttribute('position', new T.Float32BufferAttribute(vertices,3));
        furrows.setAttribute('color', new T.Float32BufferAttribute(shades,3));
        furrows.setIndex(indices);
        furrows.computeVertexNormals();
        const groundTint=furrows.attributes.color;
        const soilMaterial = material.clone();
        soilMaterial.vertexColors = true;
        const soilMesh = new T.Mesh(furrows,soilMaterial);
        soilMesh.receiveShadow = true;
        root.add(soilMesh);
        // Recess the gravel below a single waterline. Short pieces of dressed
        // stone share a level coping, with darker mortar visible in the joints.
        for(const [a,b,c,d] of cells) block('#51675e',(a+c)/2,2.006,(b+d)/2,c-a,.058,d-b);
        const stone=['#a59b84','#b4a689','#9d9584','#b3a790'];
        const coping=.10;
        const inside=(x,z)=>runs.some(([a,b,c,d])=>x>a && x<c && z>b && z<d);
        for(const [cx,cz,half,d,nx,nz] of banks) {
            const z=cz+nz*coping/2;
            // Trim horizontal stones at inner bends, extend them around outer
            // bends. This avoids overlapping coplanar faces at the corners.
            const trim=s=>{
                if(!half) return 0;
                const x=cx+s*(half+coping/2);
                if(inside(x,z)) return -coping;
                return inside(x,cz-nz*coping/2) ? 0 : coping;
            };
            const lo=trim(-1), hi=trim(1), w=half+(lo+hi)/2;
            const x=cx+nx*coping/2+(hi-lo)/2;
            const n=Math.ceil(2*(w+d)/.62);
            block('#756f60',x,2.045,z,2*w+Math.abs(nx)*.094,.125,2*d+Math.abs(nz)*.094);
            for(let i=0;i<n;i++) {
                const t=(2*i+1)/n-1;
                block(stone[Math.floor(grain(x+i,z)*4)],x+w*t,2.092,z+d*t,
                    w ? 2*w/n-.008 : coping,.094,d ? 2*d/n-.008 : coping);
            }
        }
        // Close the square ends abutting the footpath, with a short iron grate
        // over each outlet. The central walking lane stays unobstructed.
        for(const s of [-1,1]) for(let row=0;row<3;row++) {
            const z=plots[row*4].z-1.325;
            for(const dz of [-.183,.183]) block('#534e46',s*1.12,2.142,z+dz,.316,.02,.05);
            for(let i=0;i<5;i++) block('#645f52',s*(.992+i*.063),2.119,z,.028,.043,.37);
        }
        // Twin stone piers, sluice gate, spoked undershot wheel and outlet channel.
        // Face the wheel toward the bridge so its rim and spokes are visible.
        const wheel = (t,x,y,z,w,h,d,rz=0,rx=0) => block(t,z+29.7,y,-29.7-x,d,h,w,-rx);
        for(const side of [-1,1]) {
            wheel('#827e70',side*.89,2.51,-29.7,.32,1.02,.31);
            wheel('#988d77',side*.89,2.12,-29.7,.5,.24,.81);
            wheel('#b5aa91',side*.89,3.08,-29.7,.42,.16,.47);
            wheel('#72523e',side*.7,2.54,-30.27,.12,1.09,.12);
        }
        wheel('#44555b',0,3.02,-29.7,2.41,.19,.19);
        // The axle runs along Z. Keep the stone piers and sluice fixed, with
        // all moving pieces in one axle-local instance batch.
        const rotor = batch(256);
        rotor.name = 'Irrigation wheel';
        rotor.position.set(0, 3.02, -29.7);
        const spoke = (tint, angle, radius, z, w, h, d) => {
            box(rotor, tint, Math.sin(angle)*radius, Math.cos(angle)*radius, z, w,h,d,-angle);
        };
        const step = Math.PI/24;
        for (let i=0; i<48; i++) {
            const a = i*step;
            for (const side of [-1,1]) {
                spoke(i%3 ? '#72432f' : '#804b31',a,.84,side*.485,.117,.106,.088);
                spoke('#4c4840',a,.878,side*.535,.119,.027,.017);
                if (i%6===0) {
                    spoke('#905234',a,.443,side*.41,.085,.835,.082);
                    spoke('#4a4740',a,.839,side*.537,.054,.054,.033);
                }
            }
            if (i%4===0) {
                spoke(i%8 ? '#bf8751' : '#a1673b',a,.92,0,.071,.211,1.148);
                spoke('#e2b679',a,1.019,0,.09,.025,1.155);
            }
        }
        for(const side of [-1,1]) {
            for (let k=0;k<3;k++) spoke('#633c26', k*Math.PI/3, 0,side*.50,.185,.36,.157);
            spoke('#b5834d',0,0,side*.591,.142,.142,.035);
        }
        const axle = new T.Mesh(new T.CylinderGeometry(.116,.116,1.237,24),
            new T.MeshStandardMaterial({color:new T.Color('#8e6743').convertSRGBToLinear(),roughness:.64}));
        axle.rotation.x = Math.PI/2;
        rotor.add(axle);
        function animate(seconds) {
            // Clockwise as seen from the fields. The lower buckets move downstream.
            rotor.rotation.z = -seconds * (Math.PI / 9);
        }
        for(let k=0;k<6;k++) wheel('#976442',0,2.17+k*.17,-30.31,1.4,.15,.1);
        let last;
        function refresh(state) {
            const signature=state.plots.map(p=>p && p.id+p.size+(p.dry===3)).join('|');
            if(last===signature) return;
            last=signature;
            for(const mesh of plants.values()) mesh.count=0;
            groundTint.array.set(shades);
            state.plots.forEach((p,i)=>{
                const mesh=plants.get(p?.id), bed=plots[i];
                if(!mesh || !bed) return;
                const dead=p.dry===3, cereal=p.id==='wheat'||p.id==='rice';
                for(let k=0;k<Math.min(p.size,9);k++) {
                    const col=k%3-1, row=Math.floor(k/3)-1;
                    const seed=grain(i+row*.1,col+1.42), scale=.91+.13*grain(seed,i);
                    pose.position.set(bed.x+col*.95+(seed-.5)*.08,2.166,bed.z+row*.61+(grain(seed,i)-.5)*.064);
                    // Bake contact shade into the furrow vertices only when
                    // planting changes, including where two leaves overlap.
                    const radius=cereal || p.id==='melon' ? .39 : .286;
                    const midA=Math.round(cols*(.5+col/3)), midB=Math.round(rows*(.5+row*.3));
                    for(let b=Math.max(0,midB-4);b<=Math.min(rows,midB+4);b++) {
                        for(let a=midA-5;a<=midA+5;a++) {
                            const j=3*((i*(rows+1)+b)*(cols+1)+a);
                            const dx=vertices[j]-pose.position.x,dz=vertices[j+2]-pose.position.z;
                            const shade=1-.54*Math.max(0,1-(dx*dx+dz*dz)/(radius*radius))**2;
                            for(let c=0;c<3;c++) groundTint.array[j+c]*=shade;
                        }
                    }
                    const yaw=grain(i,seed)*(p.id==='melon' ? .33 : 2*Math.PI);
                    pose.rotation.set(0,cereal ? Math.round(yaw/Math.PI)*Math.PI+.2*(seed-.5) : yaw,dead ? .36 : 0);
                    pose.scale.set(scale,scale*(dead ? .36 : 1),scale);
                    pose.updateMatrix();
                    mesh.setMatrixAt(mesh.count,pose.matrix);
                    color.set(dead?'#d68851':'#ffffff').convertSRGBToLinear().multiplyScalar(.87+.13*seed);
                    mesh.setColorAt(mesh.count++,color);
                }
            });
            groundTint.needsUpdate=true;
            for(const mesh of plants.values()) {
                mesh.visible=mesh.count>0;
                if(!mesh.visible) continue;
                mesh.instanceMatrix.needsUpdate=true;
                mesh.instanceColor.needsUpdate=true;
            }
        }
        return {root,refresh,animate};
    };
})();
