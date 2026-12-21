(() => {
    const plots = Array.from({length:12}, (_,i) => ({
        x: [-5.7,-2.5,2.5,5.7][i%4], z: -22 - 2.65*Math.floor(i/4)
    }));
    window.myHomePlots = plots;

    window.createMyHomeFields = (T,scene) => {
        const root = new T.Group();
        scene.add(root);
        const geometry = new T.BoxGeometry(), material = new T.MeshStandardMaterial({roughness:.85});
        const pose = new T.Object3D(), color = new T.Color();
        function batch(capacity) {
            const mesh = new T.InstancedMesh(geometry,material,capacity);
            mesh.setColorAt(0,color);
            mesh.count = 0;
            mesh.receiveShadow = true;
            mesh.frustumCulled = false;
            root.add(mesh);
            return mesh;
        }
        const beds = batch(4900), plants = batch(2500);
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
        for (const {x,z} of plots) {
            block('#72442c',x,2.04,z,2.86,.09,2.04);
            for(const side of [-1,1]) block('#b98f61',x+side*1.445,2.095,z,.08,.16,2.13);
            block('#42554a',x,2.03,z-1.29,3.2,.06,.36);
            for(let a=0;a<24;a++) for(let b=0;b<16;b++) {
                const n=grain(x+a,z+b), ridge=[0,.5,1,.9,.55,0][a%6];
                const h=.014+.041*ridge+.021*n;
                block(soil[Math.floor(3*n+2.8*ridge)],x+(a-11.5)*.119,2.084+h/2,z+(b-7.5)*.126,.1192,h,.1262);
            }
            for(const edge of [-1,1]) block('#90816e',x,2.07,z-1.29+edge*.214,3.2,.15,.07);
        }
        for(const side of [-1,1]) {
            block('#485746',side*7.34,2.02,-25.9,.48,.08,7.96);
            for(const edge of [-1,1]) block('#afa88c',side*7.34+edge*.28,2.08,-25.9,.09,.16,8.1);
        }
        block('#44584e',0,2.02,-29.7,15,.08,.52);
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
        for(let i=0;i<16;i++) {
            const a=i*Math.PI/8;
            for(const side of [-1,1]) wheel('#71422c',side*.49,3.02+.85*Math.cos(a),-29.7+.85*Math.sin(a),.105,.11,.36,0,a);
            wheel(i%2?'#b87f48':'#99633b',0,3.02+.91*Math.cos(a),-29.7+.91*Math.sin(a),1.17,.23,.095,0,a);
            if(i<4) wheel('#895136',0,3.02,-29.7,.16,1.71,.11,0,a);
        }
        for(let k=0;k<6;k++) wheel('#976442',0,2.17+k*.17,-30.31,1.4,.15,.1);
        for(const side of [-1,1]) {
            block('#847660',side*1.34,2.044,-29.7,.69,.042,.44);
            block('#c1e9e3',side*1.55,2.18,-29.6,.21,.04,.1);
        }
        let last;
        function refresh(state) {
            const signature=state.plots.map(p=>p && p.id+p.size+(p.dry===3)).join('|');
            if(last===signature) return;
            last=signature;
            plants.count=0;
            state.plots.forEach((p,i)=>{
                if(!p) return;
                const dead=p.dry===3, bed=plots[i];
                for(let row=-1;row<=1;row++) for(let col=-1;col<=1;col++) {
                    if ((row+1)*3+col+1 >= p.size) continue;
                    const seed=grain(i+row*.1,col+1.42);
                    const x=bed.x+col*.91+(seed-.5)*.09,z=bed.z+row*.61+(grain(seed,i)-.5)*.06;
                    const yaw=(grain(i,seed)-.5)*Math.PI/15,c=Math.cos(yaw),s=Math.sin(yaw);
                    const part=(t,dx,y,dz,w,h,d,r=0)=>box(plants,dead?(y>.23?'#b29156':'#63442d'):t,
                        x+dx*c+dz*s,2.134+y*(dead ? .45:1),z+dz*c-dx*s,w,h*(dead ? .47:1),d,r+(dead ? .64:0),0,yaw);
                    if(p.id==='melon') {
                        // Stepped rind with bands wrapping over the crown.
                        for(let k=-3;k<=3;k++) {
                            const f=[1,.96,.81,.53][Math.abs(k)];
                            part(k%2?'#306335':'#709b3f',k*.072,.19,0,.073,.37*f,.398*f);
                            part(k%2?'#366934':'#85ac4a',k*.072,.19,0,.073,.414*f,.274*f);
                        }
                        part('#61772d',.26,.212,0,.069,.046,.035,-.38);
                        part('#497335',.31,.11,0,.05,.24,.038,.44);
                        part('#659b43',.35,.04,.05,.19,.05,.14);
                    } else if(p.id==='wheat') {
                        for(const k of [-1,0,1]) {
                            part('#c7993a',k*.14,.31,k*.064,.04,.62,.04,-k*.09);
                            part('#f1ce64',k*.18,.66,k*.064,.11,.25,.095,-k*.19);
                            part('#dfb441',k*.2,.827,k*.064,.04,.115,.04,-k*.2);
                        }
                    } else {
                        part('#eb7628',0,.076,0,.23,.16,.21);
                        part('#ff9b36',0,.155,0,.18,.045,.16);
                        for(const k of [-1,1]) part('#428634',k*.15,.34,0,.11,.16,.07,-k*.85);
                        for(const k of [-1,0,1]) part(k?'#579641':'#80b34c',k*.087,.29,k*.04,.08,.34,.094,-k*.55);
                    }
                }
            });
            plants.instanceMatrix.needsUpdate=true;
            if(plants.instanceColor) plants.instanceColor.needsUpdate=true;
        }
        return {root,refresh};
    };
})();
