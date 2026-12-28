(() => {
    'use strict';

    // Each leaf pivots at its jamb. Render, picking and collision all follow
    // the same hinge angle, including a reversal halfway through a swing.
    window.createMyHomeDoors = (THREE, scene, house, ticketDoor) => {
        const wood = new THREE.MeshStandardMaterial({roughness:.54,metalness:.14});
        const glazing = new THREE.MeshPhongMaterial({color:0x9dbfc0, specular:0xc2e4e4, shininess:72,
            transparent:true, opacity:.23, depthWrite:false});
        const box = new THREE.BoxGeometry();
        const tint = new THREE.Color(), matrix = new THREE.Matrix4();
        const doors = [];
        // Blur the already rendered room behind the pane. Only copy the part of
        // the screen around the glass, never render a second scene for it.
        function frost(pane,width,height) {
            const texture=new THREE.DataTexture(null,1,1,THREE.RGBAFormat);
            texture.minFilter=texture.magFilter=THREE.LinearFilter;
            texture.needsUpdate=true;
            const area=new THREE.Vector4(), size=new THREE.Vector2(), origin=new THREE.Vector2();
            const point=new THREE.Vector3();
            const material=pane.material;
            material.onBeforeCompile=shader=>{
                shader.uniforms.frostImage={value:texture};
                shader.uniforms.frostArea={value:area};
                shader.fragmentShader='uniform sampler2D frostImage; uniform vec4 frostArea;\n'+
                    shader.fragmentShader.replace('#include <fog_fragment>',`
                        #include <fog_fragment>
                        if(frostArea.z>0.) {
                            vec2 pixel=gl_FragCoord.xy-frostArea.xy;
                            vec2 uv=pixel/frostArea.zw;
                            // Slightly vary the sample pattern to soften silhouettes
                            // without repeating the edges of the fittings behind the door.
                            float a=6.283185*fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
                            vec2 dir=vec2(cos(a),sin(a));
                            float radius=clamp(24.*gl_FragCoord.w,4.,24.);
                            vec3 light=vec3(0.);
                            for(int i=0;i<10;i++) {
                                vec2 delta=dir*radius*sqrt((float(i)+.5)*.1);
                                light+=texture2D(frostImage,uv+delta/frostArea.zw).rgb;
                                dir=mat2(-.737,.676,-.676,-.737)*dir;
                            }
                            gl_FragColor=vec4(mix(gl_FragColor.rgb,light*.1,.47),1.);
                        }
                    `);
            };
            pane.onBeforeRender=(renderer,scene,camera)=>{
                area.z=0;
                // Reflections, distant views and other floors use simple translucency.
                if(renderer.getRenderTarget() || !camera.isPerspectiveCamera) return;
                point.setFromMatrixPosition(pane.matrixWorld);
                if(Math.abs(camera.position.y-point.y)>1.5 || camera.position.distanceToSquared(point)>20) return;
                renderer.getDrawingBufferSize(size);
                let left=size.x,right=0,bottom=size.y,top=0;
                for(const x of [-width/2,width/2]) for(const y of [-height/2,height/2]) {
                    point.set(x,y,0).applyMatrix4(pane.matrixWorld).project(camera);
                    if(point.z>1) return;
                    const u=(point.x+1)*size.x/2, v=(point.y+1)*size.y/2;
                    left=Math.min(left,u); right=Math.max(right,u);
                    bottom=Math.min(bottom,v); top=Math.max(top,v);
                }
                if(right<=0 || top<=0 || left>=size.x || bottom>=size.y) return;
                origin.set(Math.max(0,Math.floor(left)-28),Math.max(0,Math.floor(bottom)-28));
                texture.image.width=Math.min(size.x,Math.ceil(right)+28)-origin.x;
                texture.image.height=Math.min(size.y,Math.ceil(top)+28)-origin.y;
                renderer.copyFramebufferToTexture(origin,texture);
                area.set(origin.x,origin.y,texture.image.width,texture.image.height);
            };
            material.addEventListener('dispose',()=>texture.dispose());
        }
        function leaf(x,z,angle,turn,entry) {
            const pivot = new THREE.Group();
            pivot.position.set(house.x+x, house.y, house.z+z);
            pivot.name = entry ? 'Porch door' : 'Washroom door';
            const w = entry ? .85 : .944, h = entry ? 2.545 : 2.08;
            const frame = entry ? '#2c3031' : '#343739';
            const pieces = [];
            function panel(x,y,z,width,height,depth,color) {
                pieces.push([x,y,z,width,height,depth,color]);
            }
            if (entry) {
                for (const side of [-1,1]) {
                    panel(w/2+side*(w/2-.034),h/2,0,.068,h,.073,frame);
                    panel(w/2,h/2+side*(h/2-.055),0,w-.136,.11,.073,frame);
                    panel(w-.108,1.075,.066*side,.028,.57,.029,'#ad8753');
                    for(const sign of [-1,1])
                        panel(w-.108,1.075+.218*sign,.046*side,.026,.022,.034,frame);
                }
                // Full-height rebated seal hides the joint at oblique viewing angles.
                if(x<0) for(const side of [-1,1]) panel(w,h/2,side*.039,.033,h,.008,frame);
                panel(w/2,.41,0,w-.136,.048,.073,frame);
                panel(w/2,.248,0,w-.136,.277,.043,'#845a3d');
                panel(w-.104,1.065,0,.079,1.27,.054,frame);
                const pane = new THREE.Mesh(new THREE.BoxGeometry(w-.136,h-.544,.016),glazing);
                pane.position.set(w/2,(h+.324)/2,0);
                pivot.add(pane);
            } else {
                // Fine vertical fluting catches light from either side of the pane.
                const rim=.036, width=w-2*rim, height=h-2*rim;
                const glass = new THREE.BoxGeometry(width,height,.018,96,4,1);
                const {position,normal}=glass.attributes;
                const tones=new Float32Array(position.count*3);
                for(let i=0;i<position.count;i++) {
                    const u=position.getX(i)/width+.5, v=position.getY(i)/height+.5;
                    const ripple=Math.sin(48*Math.PI*u);
                    const face=normal.getZ(i);
                    if(face) normal.setXYZ(i,.14*ripple,0,face);
                    const light=.68+.28*v+.13*Math.sin(Math.PI*u)+.028*ripple;
                    tones.fill(light,3*i,3*i+3);
                }
                glass.setAttribute('color',new THREE.BufferAttribute(tones,3));
                const pane=new THREE.Mesh(glass,new THREE.MeshPhongMaterial({
                    color:new THREE.Color('#c2d1cd').convertSRGBToLinear(),
                    vertexColors:true,specular:0x4a504f,shininess:24,
                    transparent:true,opacity:.72,depthWrite:false
                }));
                pane.position.set(w/2,h/2,0);
                // Include the house windows (order 4) in the blurred view from inside.
                pane.renderOrder=5;
                pane.receiveShadow=true;
                frost(pane,width,height);
                pivot.add(pane);
                for(const side of [-1,1]) {
                    panel(w/2+side*(w-rim)/2,h/2,0,rim,h,.055,frame);
                    panel(w/2,h/2+side*(h-rim)/2,0,width,rim,.055,frame);
                    // Recessed lock plate and a horizontal return lever on each face.
                    panel(w-.049,1.024,.029*side,.078,.228,.019,frame);
                    panel(w-.048,1.072,.059*side,.028,.031,.055,'#80796b');
                    panel(w-.119,1.072,.087*side,.17,.024,.029,'#292d2e');
                    panel(w-.119,1.086,.087*side,.17,.004,.029,'#b6ae9c');
                    panel(w-.048,.971,.044*side,.028,.012,.013,'#b6ae9c');
                }
            }
            const solid = new THREE.InstancedMesh(box,wood,pieces.length);
            pieces.forEach(([u,v,t,a,b,c,color],i)=>{
                matrix.makeScale(a,b,c).setPosition(u,v,t);
                solid.setMatrixAt(i,matrix);
                solid.setColorAt(i,tint.set(color).convertSRGBToLinear());
            });
            solid.castShadow=solid.receiveShadow=true;
            pivot.add(solid);
            pivot.position.y+=.044;
            pivot.rotation.y=angle;
            // The washroom return wall always hides the porch from the vanity mirror.
            if(!entry) pivot.traverse(part=>part.layers.enable(1));
            scene.add(pivot);
            return {pivot,angle,turn,w,h};
        }
        const swing = (part,t) => part.angle + part.turn * (Math.PI/2) * t*t*(3-2*t);
        function door(id,open,autoClose,...leaves) {
            const progress=Number(open);
            for(const part of leaves) part.pivot.rotation.y=swing(part,progress);
            doors.push({id,leaves,progress,open,autoClose,deadline:Infinity});
        }
        // Park the washroom leaf against the inside wall until the player moves it.
        door('house-entry',false,true,leaf(-.85,2.98,0,-1,true),leaf(.85,2.98,Math.PI,1,true));
        door('house-bath',true,false,leaf(-3.55,-2.335,Math.PI/2,1,false));
        if(ticketDoor) door('ticket-door',false,true,ticketDoor);
        function touches(part,x,y,z,angle) {
            const p=part.pivot.position;
            if(y>=p.y+part.h || y+1.66<=p.y) return false;
            const dx=x-p.x, dz=z-p.z;
            if(Math.abs(dx)>part.w+.33 || Math.abs(dz)>part.w+.33) return false;
            const u=Math.max(0,Math.min(part.w,dx*Math.cos(angle)-dz*Math.sin(angle)));
            return (dx-u*Math.cos(angle))**2+(dz+u*Math.sin(angle))**2 < .305**2;
        }
        const picker=new THREE.Raycaster(undefined,undefined,0,3.7);
        const walls=[
            [-6,-4.5,4,-4.3],[-6,-4.3,-5.8,3],[3.8,-4.3,4,3],
            [-6,2.8,-.92,3],[.92,2.8,4,3],[-5.8,-2.04,-3.5,-1.93],
            [-3.64,-4.3,-3.48,-3.29],[-3.64,-2.32,-3.48,-1.96]
        ].map(([x,z,a,b])=>new THREE.Box3(new THREE.Vector3(x+house.x,house.y,z+house.z),
            new THREE.Vector3(a+house.x,house.y+2.8,b+house.z)));
        const hit=new THREE.Vector3();
        return {
            at(ray) {
                picker.ray.copy(ray);
                for (const d of doors) {
                    for (const part of d.leaves) {
                        if(ray.origin.distanceToSquared(part.pivot.position)>36) continue;
                        part.pivot.updateMatrixWorld(true);
                        const target=picker.intersectObject(part.pivot,true)[0];
                        if (target && !(part.occluders || walls).some(w=>ray.intersectBox(w,hit) &&
                            hit.distanceTo(ray.origin)<target.distance-.01)) return d.id;
                    }
                }
            },
            toggle(id,player) {
                const d=doors.find(item=>item.id===id);
                if (!d) return;
                if (player && d.progress===0) {
                    if (id==='house-entry') {
                        const side=player.z>house.z+2.98 ? 1 : -1;
                        d.leaves[0].turn=side;
                        d.leaves[1].turn=-side;
                    } else if (id==='ticket-door') {
                        // Swing away from the person who clicked, from either side.
                        ticketDoor.turn=player.z>ticketDoor.pivot.position.z ? 1 : -1;
                    } else d.leaves[0].turn=player.x>house.x-3.55 ? 1 : -1;
                }
                d.open=!d.open;
                d.deadline=Infinity;
            },
            blocked(x,y,z) {
                for(const d of doors) for(const p of d.leaves) {
                    if(touches(p,x,y,z,p.pivot.rotation.y)) return true;
                }
                return false;
            },
            update(player,dt,instant,time) {
                let changed=false;
                for (const d of doors) {
                    if(time>=d.deadline) d.open=false;
                    const target=Number(d.open);
                    if (target===d.progress) continue;
                    // Keep the whole opening clear when someone pauses on the sill.
                    if (!d.open && d.progress===1 && d.leaves.some(p=>touches(p,player.x,player.y,player.z,p.angle))) continue;
                    const step=Math.min(Math.abs(target-d.progress),instant ? 1 : dt/.7);
                    const next=Math.abs(target-d.progress)<=step+1e-9 ? target : d.progress+(d.open ? step:-step);
                    // Check the entire swept arc even on skipped/reduced-motion frames.
                    const n=Math.max(1,Math.ceil(step*12));
                    let clear=true;
                    for(let i=1;i<=n && clear;i++) {
                        const t=d.progress+(next-d.progress)*i/n;
                        clear=!d.leaves.some(p=>touches(p,player.x,player.y,player.z,swing(p,t)));
                    }
                    if (!clear) continue;
                    d.progress=next;
                    for(const p of d.leaves) p.pivot.rotation.y=swing(p,next);
                    if(next===1 && d.autoClose) d.deadline=time+3000;
                    changed=true;
                }
                return changed;
            }
        };
    };
})();
