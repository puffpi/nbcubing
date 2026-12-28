(() => {
    'use strict';

    // One skinned draw. Measurements in cm, facing +Z. The eye pivot
    // coincides with the 1.52 m first-person camera.
    const joints = {
        torso:[0,0,0], head:[0,143,0],
        armL:[-15,131,0], armR:[15,131,0], forearmL:[-18.2,105,0], forearmR:[18.2,105,0],
        legL:[-7.8,86,0], legR:[7.8,86,0], shinL:[-7.9,47,0], shinR:[7.9,47,0],
        lockL:[-9,141,4], lockR:[9,141,4]
    };

    // Both eyelids share the top half of one atlas. The irises are separate
    // so a glance or blink only changes two uniforms, never the bitmap.
    function eyeAtlas(T,female) {
        const canvas=document.createElement('canvas');
        canvas.width=canvas.height=512;
        const c=canvas.getContext('2d');
        const ink=female?'#371d3d':'#172035';
        const ramp=(y,h,stops)=>{
            const g=c.createLinearGradient(0,y,0,y+h);
            for(const [pos,color] of stops) g.addColorStop(pos,color);
            return g;
        };
        const draw=(path,fill)=>{ c.fillStyle=fill;c.fill(new Path2D(path)); };
        function dot(x,y,r,color,ry=r) {
            c.fillStyle=color;
            c.beginPath();
            c.ellipse(x,y,r,ry,0,0,Math.PI*2);
            c.fill();
        }
        for(const side of [-1,1]) {
            c.save();
            // 20 cm across. Drawing coordinates here are tenths of a cm.
            c.setTransform(side*2.56,0,0,2.56,256+side*98,128);
            c.scale(.965,female?1:.84);
            draw('M-27 6 Q-14 -25 24 -16 Q32 -14 33 -13 Q-6 -27 -27 6','#b05960a0');
            draw('M-27 5 Q-17 -19 14 -17 Q24 -16 30 -8 Q17 18 -3 16 Q-19 15 -27 5',
                ramp(-16,30,[[0,'#a69cb6'],[.38,'#e5dce8'],[.68,'#fffdfa'],[1,'#fff7f1']]));
            draw('M-28 6 C-22 -11 -1 -22 15 -19 Q27 -16 34 -20 L30 -14 L36 -15 Q32 -9 25 -5 C20 -19 -13 -20 -28 6',ink);
            draw('M26 -7 L32 -13 Q29 -6 22 1 Z',ink);
            if(female) {
                draw('M17 -16 Q26 -19 29 -24 L27 -16 Z M24 -7 L34 -9 L25 -4 Z',ink);
                draw('M-18 12 Q-11 15 -6 15 L-10 16 Z M14 11 L18 9 L22 10 L19 10 L22 12 Z','#84434e');
            }
            draw('M10 14 Q18 9 27 -5 Q23 7 17 11 Z','#602c45');
            c.restore();
            c.save();
            c.setTransform(2.56,0,0,2.56,256+side*96,384);
            c.scale(female?1:.95,female?1:.83);
            dot(0,-1,15.5,ink,18.4);
            dot(0,-.5,13.65,ramp(-17,34,[[0,ink],[.32,female?'#452959':'#152a50'],
                [.69,female?'#a464b7':'#087d96'],[1,female?'#ffaca6':'#5de7da']]),16.4);
            dot(0,-4,6.5,ink,10);
            draw('M-10 7 Q0 19 10 7 Q4 19 0 14 Q-4 18 -10 7',female?'#ffdcaf':'#b0fff3');
            draw('M0 -7 L1 -3 L4 -2 L1 -1 L0 4 L-1 -1 L-4 -2 L-1 -3 Z','#fff3cba6');
            dot(-6,-7,3.55,'#fff');
            dot(-11,-3,1.15,'#fff');
            dot(7,6,1.86,'#fffceb');
            c.restore();
        }
        // The smile occupies the unused strip below the iris pair. Keeping it
        // in the atlas lets mip filtering preserve it in the small mirror.
        c.setTransform(2.56,0,0,2.56,256,474);
        draw('M-15 -1 Q-6 -2 0 -1 Q7 -2 15 -2 Q8 2 0 3 Q-8 2 -15 -1',female?'#ffb6ac':'#f1b19a');
        draw('M-17 -1.8 Q-10 -.4 -2 -1.2 Q9 -.45 16 -2.7 Q10 1.15 -1 .86 Q-12 .24 -17 -1.8','#913f51');
        dot(0,3,3.45,'#fff4df',.64);
        return new T.CanvasTexture(canvas);
    }

    function schoolMaterial(T) {
        const material=new T.MeshToonMaterial({vertexColors:true,skinning:true});
        const gaze=material.userData.gaze=new T.Vector2(0,1);
        const eyes=material.userData.eyes={value:null};
        const faceScale=material.userData.faceScale=new T.Vector2(1,1);
        material.onBeforeCompile=shader=>{
            shader.uniforms.faceScale={value:faceScale};
            shader.uniforms.eyes=eyes;
            shader.uniforms.gaze={value:gaze};
            shader.vertexShader=`
                attribute float finish;
                uniform vec2 faceScale;
                varying vec3 detail;
            `+shader.vertexShader.replace('#include <begin_vertex>',`
                #include <begin_vertex>
                detail=vec3(position.x,position.y-1.52,finish);
                if(finish==1.) detail.xy*=faceScale;
            `);
            shader.fragmentShader=`
                varying vec3 detail;
                uniform sampler2D eyes;
                uniform vec2 gaze;
            `+shader.fragmentShader.replace('#include <gradientmap_pars_fragment>',`
                // Softer fill in shade, a narrow transition on folds of fabric.
                vec3 getGradientIrradiance(vec3 n, vec3 l) {
                    float facing=dot(n,l);
                    float lit=smoothstep(-.09,.045,facing);
                    return mix(vec3(.08,.085,.16),vec3(.52+.26*max(0.,facing)),lit);
                }
            `).replace('#include <color_fragment>',`
                #include <color_fragment>
                if(detail.z>2.5) {
                    // Fine tartan follows the rest pose through skinning.
                    vec2 q=abs(fract(detail.xy*11.)-.5);
                    vec2 stripe=1.-smoothstep(vec2(.045),vec2(.11),q);
                    float crossLine=1.-smoothstep(.012,.031,min(abs(q.x-.22),abs(q.y-.22)));
                    diffuseColor.rgb*=1.-.24*(stripe.x+stripe.y);
                    diffuseColor.rgb+=vec3(.045,.036,.037)*crossLine;
                }
                if(detail.z>.5 && detail.z<1.5) {
                    if(abs(detail.x)<.024 && abs(detail.y+.073)<.011) {
                        vec4 lip=texture2D(eyes,vec2(.5+detail.x*5.,.07422+(detail.y+.073)*5.));
                        diffuseColor.rgb=mix(diffuseColor.rgb,pow(lip.rgb,vec3(2.2)),lip.a);
                    }
                    vec2 uv=vec2(.5+detail.x*5.,.75+detail.y*5./gaze.y);
                    if(uv.y>.51 && uv.y<.99 && uv.x>.0 && uv.x<1.) {
                        vec4 lid=texture2D(eyes,uv);
                        vec4 iris=texture2D(eyes,uv-vec2(gaze.x*5.,.5));
                        vec3 tint=mix(lid.rgb,lid.rgb*iris.rgb,iris.a*smoothstep(.35,.7,lid.r));
                        diffuseColor.rgb=mix(diffuseColor.rgb,pow(tint,vec3(2.2)),lid.a);
                    }
                }
            `).replace('#include <aomap_fragment>',`
                #include <aomap_fragment>
                // A small amount of sky fill stays on the face when turning
                // away from the sun. Lamp and time-of-day colours still apply.
                vec3 fillLight=reflectedLight.indirectDiffuse;
                vec3 keyLight=reflectedLight.directDiffuse;
                float edge=1.0-abs(dot(normal,normalize(vViewPosition)));
                float rim=smoothstep(.57,.96,edge);
                float skylight=1.;
                #if NUM_HEMI_LIGHTS > 0
                    skylight=clamp(length(hemisphereLights[0].skyColor)*.94,.19,1.);
                #endif
                if(detail.z>.5 && detail.z<1.5) {
                    keyLight*=.39;
                    fillLight=fillLight*.52+diffuseColor.rgb*vec3(.44,.39,.415)*skylight;
                } else if(detail.z>1.5 && detail.z<2.5) {
                    keyLight*=.76;
                    fillLight=fillLight*.91+diffuseColor.rgb*.13*skylight;
                    fillLight+=vec3(.037,.043,.075)*rim*skylight;
                } else {
                    keyLight*=.72;
                    fillLight=fillLight*.9+diffuseColor.rgb*.075*skylight;
                }
                // Model thin facets with a cool half-tone on the shadow side
                // and a narrow, softer highlight along the turned edge.
                float key=dot(normal,vec3(-.55,.44,.71));
                float shadowBand=1.-smoothstep(.03,.14,key);
                float softShade=clamp(.55-key,0.,1.);
                float weight=detail.z>.5 && detail.z<1.5?.42:1.;
                vec3 tone=vec3(1.)-weight*(vec3(.20,.23,.16)*shadowBand+vec3(.21,.21,.17)*softShade);
                tone+=weight*.18*smoothstep(.68,.99,key);
                tone+=weight*.18*rim;
                float contour=1.-.63*smoothstep(.80,.999,edge);
                reflectedLight.indirectDiffuse=fillLight*contour*tone;
                reflectedLight.directDiffuse=keyLight*contour*tone;
            `);
        };
        return material;
    }

    function build(T,female) {
        const positions=[], colors=[], indices=[], bones=[], weights=[], finishes=[];
        const paint=new T.Color(), names=Object.keys(joints);
        const armStart=names.indexOf('armL'), legStart=names.indexOf('legL');
        let joint=0, finish=0;
        const headWidth=female?.902:.888, headHeight=female?.875:.828;
        function part(id) {
            joint=names.indexOf(id);
            if(joint<0 && id!=='skirt') throw new Error('Unknown avatar joint: '+id);
        }
        function vertex(x,y,z) {
            if(joint===1) {
                // Eye level stays fixed. Below the neck the long hair rests on
                // the shoulders, which do not share the head's scale.
                const h=female && finish===2 ? T.MathUtils.smoothstep(y,126,145) : 1;
                x*=1+(headWidth-1)*h;
                y+=(y-152)*(headHeight-1)*h;
                z*=1-.081*h;
            }
            // Lower the outside of the shoulder and relax the elbows away
            // from the hips, keeping the collar and the wrist cuffs aligned.
            if(joint===0 || joint>=armStart && joint<legStart) {
                y-=2.47*T.MathUtils.smoothstep(y,119,135)*T.MathUtils.smoothstep(Math.abs(x),6,17);
                if(joint!==0) x+=Math.sign(x)*(female?1.04:1.55)*T.MathUtils.smoothstep(125-y,0,23);
            }
            finishes.push(finish);
            positions.push(x*.01,y*.01,z*.01);
            colors.push(paint.r,paint.g,paint.b);
            if(joint===-1) {
                // Fade pleats from the waistband into the two thighs.
                const f=T.MathUtils.smoothstep(92-y,0,27), right=T.MathUtils.smoothstep(x,-12,12);
                bones.push(0,names.indexOf('legL'),names.indexOf('legR'),0);
                weights.push(1-f,(1-right)*f,right*f,0);
            } else if(joint===armStart || joint===armStart+1) {
                // The paired child joints are two slots after their parents.
                const elbow=1-T.MathUtils.smoothstep(y,100,110);
                const shoulder=T.MathUtils.smoothstep(y,125,134)*(1-T.MathUtils.smoothstep(Math.abs(x),10,18));
                bones.push(joint,joint+2,0,0);
                weights.push(1-elbow-shoulder,elbow,shoulder,0);
            } else if(joint===legStart || joint===legStart+1) {
                const knee=1-T.MathUtils.smoothstep(y,41,53);
                const hip=T.MathUtils.smoothstep(y,81,94);
                bones.push(joint,joint+2,0,0);
                weights.push(1-knee-hip,knee,hip,0);
            } else if(female && finish===2 && y<147) {
                // Anchor the ends of the long locks to the shoulders.
                const f=T.MathUtils.smoothstep(y,135,147);
                const loose=T.MathUtils.smoothstep(144-y,0,14);
                const lock=names.indexOf(x<0?'lockL':'lockR');
                bones.push(0,1,lock,0);
                weights.push((1-f)*(1-loose),f,(1-f)*loose,0);
            } else {
                bones.push(joint,0,0,0);
                weights.push(1,0,0,0);
            }
        }

        // Each cross section is [height, half width, half depth, x, z].
        // Lower powers keep flat sides but round the edges of the silhouette.
        const curve=(v,p)=>Math.sign(v)*Math.pow(Math.abs(v),p);
        function loft(color,rows,p=.65,n=12) {
            const base=positions.length/3;
            paint.set(color).convertSRGBToLinear();
            function ring([y,w,d,x=0,z=0],j=0) {
                for(let i=0;i<n;i++) {
                    const a=i*2*Math.PI/n;
                    vertex(x+w*curve(Math.sin(a),p),y,z+d*curve(Math.cos(a),p));
                    if(j) {
                        const u=base+j*n+i,v=i+1===n?u+1-n:u+1;
                        indices.push(u-n,v-n,u,v-n,v,u);
                    }
                }
            }
            rows.forEach(ring);
            // Keep flat cap normals separate from the curved sides.
            const bottom=positions.length/3, top=bottom+n;
            ring(rows[0]);
            ring(rows[rows.length-1]);
            for(let i=1;i<n-1;i++) indices.push(bottom,bottom+i+1,bottom+i,top,top+i,top+i+1);
        }
        // Small convex features follow a curved front surface. Build the
        // front cap only for small details such as buttons.
        function oval(color,x,y,z,w,h,depth=0,slope=0,n=16) {
            const base=positions.length/3;
            paint.set(color).convertSRGBToLinear();
            vertex(x,y,z+depth);
            for(let i=0;i<n;i++) {
                const a=i*2*Math.PI/n;
                vertex(x+w*Math.cos(a),y+h*Math.sin(a),z+slope*w*Math.cos(a));
                indices.push(base,base+1+i,base+1+(i+1)%n);
            }
        }
        function stroke(color,points) {
            let index=positions.length/3;
            paint.set(color).convertSRGBToLinear();
            for(const [x,y,z,r] of points) {
                vertex(x,y-r,z);
                vertex(x,y+r,z);
                index+=2;
            }
            for(let i=1;i<points.length;i++){
                const k=index-i*2;
                indices.push(k-2,k,k-1,k-1,k,k+1);
            }
        }

        const skin=female?'#ffe4d8':'#fed5c1';
        part('head');
        function grid(rows,columns,point) {
            const start=positions.length/3;
            for(let j=0;j<=rows;j++) for(let i=0;i<=columns;i++) {
                point(i/columns,j/rows,i,j);
                if(i && j) {
                    const k=start+j*(columns+1)+i;
                    indices.push(k-columns-2,k-columns-1,k-1,k-1,k-columns-1,k);
                }
            }
        }
        // A narrower lower jaw and a flatter plane around the eyes. The UVs
        // are taken from the unposed face, so the gaze turns with the head.
        finish=1;
        const face=[
            [139.95,.52,.67,5.27],[140.34,2.1,2.42,4.51],[141.67,4.82,4.92,2.78],
            [143.5,6.59,6.24,1.98],[144.7,7.52,7.14,1.45],[145.7,8.12,7.83,.97],[148,9.28,8.61,.47],
            [149.65,9.5,8.94,.21],[151,9.55,9.16],[153.2,9.54,9.17],
            [155.6,9.42,9.29],[158.7,9.05,9.36],[161.7,8.22,8.85],[164.65,6.1,7],[165.6,2,3]
        ];
        const blush=new T.Color(female?'#f2a2a3':'#f4a48b').convertSRGBToLinear();
        const complexion=new T.Color(skin).convertSRGBToLinear();
        const browShadow=new T.Color('#ca7f88').convertSRGBToLinear();
        grid(face.length-1,48,(u,v,i,j)=>{
            const [y,w,d,z=0]=face[j], a=(u-.5)*2*Math.PI;
            const x=w*curve(Math.sin(a),.805)*(female?1:1.015);
            const front=Math.cos(a)>0;
            const tint=Math.exp(-(((Math.abs(x)-5.9)/2.45)**2+((y-148.2)/1.4)**2));
            const shade=Math.exp(-(((Math.abs(x)-4.2)/2.8)**2+((y-153.8)/1.25)**2));
            paint.copy(complexion).lerp(blush,front?tint*(female?.46:.22):0)
                .lerp(browShadow,front?shade*.38:0);
            if(y>155.6) paint.lerp(browShadow,Math.min(.38,(y-155.6)*.105));
            const bridge=front?Math.exp(-((x/1.1)**2)-((y-148.15)/2.21)**2):0;
            vertex(x,y,z+d*curve(Math.cos(a),.805)+bridge*(female?.81:1.04));
        });
        finish=0;
        for(const side of [-1,1]){
            loft(skin,[[146,.36,.48,9.2*side],[147.5,1.14,1.12,side*9.6],
                [150,1.45,1.48,9.52*side],[151.65,.65,.78,9.62*side]],1);
            oval('#e5978c',side*9.92,149,1.39,.54,1.27,.07);
            const eyebrow=female?[[1.76,155.26,.06],[2.6,155.52,.18],[4.07,155.78,.19],
                [5.45,155.77,.13],[6.44,155.47,.012]]:
                [[1.54,154.61,.09],[2.55,154.82,.24],[4.26,155.34,.29],
                 [5.49,155.56,.18],[6.43,155.44,.015]];
            const line=eyebrow.map(([x,y,r])=>[x*side,y,9.58-.031*x*x,r]);
            stroke(female?'#925f7b':'#242440',side>0?line:line.reverse());
        }
        oval('#da8979',-.06,147.57,10.08,.19,.074,.04);
        oval('#fff2da',-.12,148.8,10.13,.115,.22,.024);
        // Tapered locks follow the crown rather than pointing straight down.
        // Each strand has a painted ridge, a dark edge and a soft band of
        // reflected light around the temples.
        finish=2;
        const dark=female?'#382538':'#151526', base=female?'#664153':'#242638';
        const mid=female?'#85596a':'#34394f', bright=female?'#a8767f':'#47526c';
        const glint=new T.Color(female?'#ebbaad':'#93a2c2').convertSRGBToLinear();
        const tip=new T.Color(female?'#bb687b':'#394871').convertSRGBToLinear();
        loft(dark,[[142,5,4,0,-5.4],[146,9.8,6.4,0,-5.2],[153,10.8,8.4,0,-3.6],
            [158,11.1,9.6,0,-1.9],[163,9.4,9.2,0,-1],[166,6,6.7],[167.3,1.9,2]],.92,24);
        loft(base,[[158,10.3,9.9],[161,10.85,10.45],[164,9.7,9.78],[166.6,7,7.4],
            [168.2,3.1,3.9],[168.56,.43,.6]],.97,28);
        function strand(color,points,accent=0) {
            // Tip to root, each knot is [x, y, z, width].
            const path=new T.CatmullRomCurve3(points.map(([x,y,z])=>new T.Vector3(x,y,z)));
            const tone=new T.Color(color).convertSRGBToLinear();
            const arc=path.getPoints((points.length-1)*3);
            const edge=tone.clone().lerp(new T.Color(dark).convertSRGBToLinear(),.7);
            grid(arc.length-1,8,(u,v,i,j)=>{
                const k=Math.min(points.length-2,Math.floor(j/3));
                const r=T.MathUtils.lerp(points[k][3],points[k+1][3],j/3-k);
                const a=(u-.5)*Math.PI*2, p=arc[j];
                const flash=Math.max(0,1-Math.abs(p.y-160.5-.58*Math.cos(p.x*.87))/1.32);
                const shine=[0,.06,.01,.77,.96,.58,.04,.2,0][i];
                paint.copy(edge).lerp(tone,shine).lerp(tip,accent*(1-v)**1.42)
                    .lerp(glint,flash*(i===3?.23:i===4?.16:.008));
                const lift=Math.max(0,1-Math.abs(p.y-163)/6.5)*T.MathUtils.smoothstep(p.z,3,8);
                vertex(p.x+r*Math.sin(a),p.y,p.z+lift*1.26+r*.62*Math.cos(a));
            });
        }
        for(const s of [-1,1]) {
            const side=(color,points,dy=0)=>strand(color,points.map(([x,y,z,r])=>[s*x,y+dy,z,r]));
            if(female){
                side(base,[[4,108,-9,.06],[4,114,-8,5.4],[5,132,-7,6.44],[5,145,-7,6.9],
                    [5,157,-6,6.4],[3,164,-4,4.5],[2,166,-2,.5]]);
                for(let i=1;i<4;i++) {
                    const x=7.2+i*1.88;
                    side([mid,base,bright,mid][i],[[x-3,107+i*3,-10+i,.06],[x+.5,111+i*3,-12+i*2,1.55],
                        [x+.4,124,-12+i*2,2.87],[x-1.4,140,-11+i*2,2.74],[x-1.55,154,-8+i*1.5,2.39],
                        [x-2.82,161,-4,1.8],[4,166,-2,.1]],i===3?s:0);
                }
                side(mid,[[9.5,115,10,.03],[12.8,119,11.6,1.26],[12.5,130,9.46,2.15],
                    [9.4,142,6.1,1.65],[9.9,152,5,2.1],[9.5,158,4,1.9],[6,163,3,.15]],s*1.5);
                side(bright,[[14.9,120,9,.02],[14,126,10,1.13],[11.6,136,7,1.3],
                    [10.6,145,4.6,1.66],[10.5,153,3,1.51],[8.9,161,2.5,1.48],[5.4,165,2,.12]]);

            } else {
                for(let i=0;i<4;i++) {
                    const z=-8+i*3.3;
                    side(i%2?base:dark,[[7.8+i,141.5+i*1.7,z-2,.025],[8.7+i*.65,149+i,z,1.9],
                        [9.2+i*.69,156,z+1,2.28],[7.55+i*.5,163,z+1,2.8],[4,166,z/2,.03]]);
                }
                side(mid,[[13.55,151,-1,.02],[11.45,155,0,1.26],[9,161,1,2.52],[4,166.5,0,.05]]);
                side(base,[[14,159,-4,.06],[10.9,160,-3,1.8],[7,164,-1,2.4],[1,167,0,.05]]);
            }
            side(dark,[[7.83,144.5,6.5,.035],[9,150,6,1.18],[9.2,157,5.7,2.34],
                [7.4,162,4.2,2.45],[4,166,3,.05]]);
            side(base,[[7.55,146.5,7,.03],[8.4,154,7.3,1.38],[7.8,160,6.8,2.4],[5,165,4.4,2.6],[2,167,1,.1]]);
            side(mid,[[10.76,151,4,.024],[10.2,157,5.2,1.31],[7.7,163,5,1.95],[5,166,3,.12]]);
        }
        if(female) {
            strand(base,[[-8.65,150.4,7,.02],[-6.7,156,8,1.74],[-4,161,8.6,3.18],[0,165,5,3.24],[2,167,3,.1]]);
            strand(mid,[[-7,154.2,8.1,.01],[-3.5,157,9.1,1.8],[-1,161,9.5,2.86],[1,165,6.4,2.9],[2,167,3,.2]]);
            strand(bright,[[-4.92,155,9.3,.024],[-2,157,10.18,.765],[.5,162,10,1.22],[2.2,166,6.3,1.46],[2,168,2,.2]]);
            strand(mid,[[-1.12,151.64,9.64,.018],[.54,156.8,10.15,1.31],[1.7,161.7,9.14,2.3],[2,166,5.73,2.18],[1,168.3,2,.11]]);
            strand(base,[[2.93,156.3,9.6,.018],[2.91,160,9.55,.89],[2,164,7.23,1.71],[1.4,167,4,.11]]);
            strand(mid,[[7.8,153.3,7.1,.06],[6,157,8.5,2.07],[4.4,161,8.7,2.52],[3.1,165,6.5,2.32],[1,167.9,3,.05]]);
            strand(bright,[[8.65,154.87,7.95,.02],[6.7,159.8,8.62,1.21],[4.2,164,7,1.5],[2,167,3,.05]]);
            strand(bright,[[7.4,165.3,3.4,.015],[5.46,168.4,4,.42],[2.6,168.98,3.2,.47],[-1,167.63,2.5,.15]]);
        } else {
            strand(base,[[-9.37,151.4,6.8,.02],[-7,158,8,1.96],[-5,162,8,3.37],[-1.5,166,5,3.24],[2,167.7,2,.04]]);
            strand(mid,[[-7.4,154.5,8.1,.01],[-4.5,156.7,9,1.58],[-2,161.3,9.4,2.87],[.5,165,7,2.86],[5.56,169,3,.06]]);
            strand(base,[[-3.28,154.48,9.56,.04],[-1,156.9,10,1.47],[.3,161,9.3,2.63],[1,165,6,2.68],[4,167.8,1,.04]]);
            strand(mid,[[-1.57,151.75,10,.03],[1,157.9,10.4,1.4],[2.6,162,9.15,2.13],[2.4,165,6.6,1.88],[1,167.7,2,.08]],.42);
            strand(dark,[[3.4,154.5,9.26,.04],[3.4,158.2,9.5,1.55],[4.1,162,8.8,1.66],[3.8,165,5.95,1.62],[1,167,2,.08]]);
            strand(base,[[7.52,150.6,7.4,.03],[6.5,156.7,8.6,1.72],[5.5,160.6,8.7,2.38],
                [6.15,164,6.17,2.38],[3,167,2,.11]]);
            strand(mid,[[10.2,153.2,6.18,.015],[8.22,158.5,7.25,1.6],[7.03,162.4,7.18,1.87],[4.61,166,4.47,1.56],[1,167.8,2,.11]],.86);
            strand(base,[[-12.9,157,3.3,.015],[-10.61,161.3,3.6,1.89],[-6.1,165.6,4.6,2.95],[-2.4,167.5,2.7,.12]]);
            strand(mid,[[-6.61,165.1,4.3,.06],[-2.6,167.4,2.1,1.74],[.4,169.17,1.3,1.82],[5.66,170.54,1,.025]]);
            strand(bright,[[-9.45,153.41,8.5,.01],[-7.5,158.2,9,.74],[-4,163.8,8,1.24],[1,166.2,3,.02]],1);
        }
        // Lighter locks sweep across the parting, breaking up the silhouette.
        if(female) {
            strand(mid,[[-9.5,154.1,7,.04],[-7.7,159.3,8.4,1.76],[-4.1,164.5,8.5,3.39],
                [1.25,167.6,5.74,2.1],[4.86,167.9,2.08,.05]]);
            strand(bright,[[-5.23,159.2,10.21,.03],[-3.27,162.1,10.43,.86],[-.35,165.41,9.33,1.15],
                [2.83,167.55,5.56,.1]]);
            strand(mid,[[10,156.5,5.8,.03],[8.13,161.5,7.95,1.94],[5.48,165.85,7.94,2.36],[1.9,168.7,3.72,.11]]);
            strand(base,[[11.4,150.1,3.62,.04],[10.4,157.86,5,1.55],[9.8,161.78,5,1.64],[7.14,164.6,4,.1]]);
            strand(mid,[[-15.1,119,9.26,.02],[-14.35,123,9.87,.49],[-14.16,129,8.35,.71],[-11.5,137,6.68,.62],[-10.9,143,5,.04]]);
        } else {
            strand(mid,[[-11.85,155.34,4.38,.018],[-9.46,160.52,6.94,1.63],[-5.26,165.34,7.75,2.27],
                [-.21,168.1,5.6,1.92],[4.45,169.34,1.7,.02]]);
            strand(base,[[-6.9,156.65,9.02,.014],[-4.68,161.45,9.58,1.57],[.58,166.72,7.87,2.66],[6.6,169.04,3.45,.04]]);
            strand(mid,[[11.69,158,3,.04],[8.85,162.12,6.12,1.85],[5.5,165.93,7.12,2.17],[.57,168.49,3.6,.015]]);
            strand(bright,[[9.7,147.3,7,.018],[9.5,151.83,6.8,.45],[8.52,156.1,7.77,.67],[7.95,159.5,7.36,.07]],.98);
            strand(base,[[-2.6,167.34,3.96,.02],[-3.1,168.74,3.45,.84],[-5.22,169.68,2.33,.53],[-7.56,169.22,1.41,.017]]);
        }
        // Layer the nape over the rounded skull. Each strip follows the
        // head in azimuth and falls into its own curved tip.
        const nape=female?
            [[105.9,8.1,8.8,-5],[112,11.4,9.8,-4.6],[119,11.9,10.5,-4.2],[132,11.3,10.35,-3.6],
             [142,11.2,9.6,-3.4],[151,11.7,9.64,-3.23],[156,11.8,10.46,-2.56],[162,10.63,10.6,-1.17],
             [166,8.11,8.34,0],[167.86,4.48,4.71,0],[168.3,1,1,0]]:
            [[140.2,7,5.7,-4.68],[145,9.03,7.89,-4.8],[150,10.79,8.86,-4.3],
             [155,11.48,9.91,-3.28],[159,11.72,10.72,-1.86],[163.4,10.38,10.53,-.88],
             [166.21,7.85,8.48,.02],[167.62,4.12,4.64,0],[168.2,.9,1,0]];
        if(female) loft(base,[[109,1.67,.65,0,-12.2],[113.5,5.7,2,0,-11.14],
            [122,8,2.1,0,-11.17],[137,8,2.36,0,-10.75],[148,5.38,2.1,0,-8.5]],.96,14);
        const under=new T.Color(dark).convertSRGBToLinear();
        for(let k=-6;k<=6;k++) {
            const a=k*.219, offset=Math.cos(k*2.73), high=k%2===0;
            const color=new T.Color(high?mid:base).convertSRGBToLinear();
            grid(nape.length-1,6,(u,v,i,j)=>{
                const [y,w,d,z]=nape[j], across=(.5-u)*2;
                const t=a+.19*Math.sin(5.2*v+.52*k)+.052*offset;
                const taper=T.MathUtils.smoothstep(v,0,.28);
                const b=t+across*(.008+.158*Math.sqrt(taper));
                const depth=((high?.64:.06)+taper*.57*(1-across*across))*(1-T.MathUtils.smoothstep(v,.66,1));
                const drop=(female?6:3)*(1-taper)*(offset*.6+.6*Math.abs(a));
                paint.copy(under).lerp(color,[.18,.62,.91,1,.84,.48,.16][i])
                    .lerp(glint,j===nape.length-4 && i===3?.109:0);
                vertex((w+depth)*Math.sin(b),y+drop,z-(d+depth)*Math.cos(b));
            });
        }
        if(female) {
            // Two fine enamel clips cross the sweep of the fringe.
            stroke('#693048',[[6.59,157.88,10.68,.16],[8.55,158.74,9.71,.27],[10.5,159.77,8.01,.13]]);
            stroke('#ffcd99',[[6.59,157.98,10.73,.11],[8.55,158.84,9.76,.19],[10.5,159.87,8.06,.11]]);
            stroke('#ffcd99',[[7.25,156.93,10.26,.09],[8.8,157.43,9.66,.165],[10.7,158.26,8.22,.12]]);
        }
        finish=0;

        // Trousers and stockings are continuous across the knee. The cuff,
        // welt and uppers sit on the same shin as the sole.
        const leather=female?'#412e34':'#282536', sole='#171622';
        const graphite=female?'#303043':'#383a4c';
        function onSide(s) {
            return (color,rows,p=.94,n=14)=>loft(color,rows.map(([y,x,w,d,z])=>[y,w,d,s*x,z]),p,n);
        }
        part('torso');
        loft(graphite,[[81.6,9.6,6.1],[84,13.35,8.8],[88,14.55,9.7],[94,13.74,9.2],[98,12,8.4]],.88,22);
        for(const s of [-1,1]) {
            const side=s<0?'L':'R', limb=onSide(s);
            part('leg'+side);
            if(female) {
                // Charcoal tights with a soft highlight along the shins.
                limb('#40394b',[[7,7.8,3.14,3.96,0],[13,7.87,2.87,3.36,-.4],[17,8.02,2.94,3.3,-.65],
                    [24,8.28,3.62,4.38,-1.03],[32,8.34,4.45,5.07,-1.2],[37,8.26,4.51,5.26,-.53],
                    [43,8.09,4.19,4.77,.3],[46,7.94,4.3,4.99,.57],[49,7.91,4.41,5.05,.67],
                    [53,7.89,4.72,5.36,.4],[63,7.88,5.89,6.85],[75,7.7,6.84,7.43],[86,7.42,6.83,8.04]],.98);
            } else {
                limb(graphite,[[10.6,8.91,5.69,6,0],[11.8,8.99,5.77,6.27,.1],[15.6,9,5.55,5.91,-.3],
                    [17.7,9.05,5.83,6.31,-.18],[18.6,8.82,5.55,5.98,-.53],[23,8.94,5.51,6.04,-.76],
                    [36,8.62,5.76,6.35,-.71],[43,8.42,5.72,6.34,.13],[45.1,8.31,6.01,6.13,.17],
                    [48,8.18,5.85,6.52,.45],[51,8.12,6.14,6.67,.62],[66,8,6.78,7.81,.22],
                    [79,7.85,7.12,8.45,0],[85,7.32,7.1,8.45,-.08],[91,7.29,6.8,7.6,-.01]],.79,16);
                limb('#2c2d40',[[10.2,8.92,5.78,6.19,.07],[12.1,8.94,5.9,6.43,.12]],.81);
                limb(sole,[[6,8.91,3.72,4.62],[12,8.91,3.65,4.35]]);
            }
            part('shin'+side);
            const x=female?7.88:8.91;
            limb(sole,[[0,x,4.18,10.95,4.84],[.6,x,4.56,11.4,4.84],[2.07,x,4.68,11.57,4.84]],.71,18);
            limb('#664d44',[[2.05,x,4.69,11.61,4.84],[2.53,x,4.63,11.52,4.84]],.71,18);
            limb(leather,[[2.51,x,4.57,11.42,4.81],[4.44,x,4.53,11.17,4.66],[5.32,x,4.37,10.64,4.53],
                [6.18,x,4.21,9.44,3.49],[7.16,x,4.02,7.47,1.67],[8.95,x,3.96,5.64,.15],[9.54,x,3.84,5.25,0]],.79,18);
            limb(female?'#614449':'#3c3b50',[[6.3,x,4.24,1.05,8.14],[7.63,x,3.95,1,6.34],[8.38,x,3.32,.78,5.45]],.79,12);
            if(female) {
                stroke('#deb284',[[s*x-2,7.36,8.3,.23],[s*x,7.35,8.58,.19],[s*x+2,7.36,8.3,.23]]);
            } else {
                for(const y of [6.91,7.68,8.45]) stroke('#797586',[[s*x-2.1,y,17.17-y*1.21,.12],[s*x,y,17.5-y*1.21,.16],[s*x+2.1,y,17.17-y*1.21,.12]]);
            }
        }
        if(female) {
            part('skirt');
            // Pressed knife pleats. A narrow weave of muted blue, rose
            // and ivory follows each fold and bends with the skirt.
            const rows=[[60.8,21.22,16.72],[61.65,21.14,16.61],[66,20.48,15.91],
                [76,18.41,13.51],[85,16.43,11.87],[92,15.32,10.71],[101,12.21,8.43]];
            const folds=18;
            finish=3;
            grid(rows.length-1,folds*4,(u,v,i,j)=>{
                const [y,w,d]=rows[j], k=i%4;
                const angle=(Math.floor(i/4)+[0,.07,.18,.94][k])*2*Math.PI/folds;
                const reveal=(1-v*v)*[0,.09,.075,0][k];
                const col=['#505371','#202436','#343850','#565976'][k];
                paint.set(col).convertSRGBToLinear();
                const flutter=.45*Math.sin(angle*4+.35)+.2*Math.sin(angle*7);
                vertex(w*(1-reveal)*Math.sin(angle),y+(flutter+reveal*4)*(1-v),d*(1-reveal)*Math.cos(angle));
            });
            finish=0;
        }

        part('torso');
        const knit=female?'#e4d1ba':'#2e405e', rib=female?'#c8aa91':'#23324c';
        const trim=female?'#fce9d4':'#b0b8cb', white='#eef0f6', oxford='#bdc1d0';
        const wine='#872f47', red='#b44859';
        loft(skin,[[129,6,5],[135,4.22,4.21],[139,3.62,3.91],[145.5,4.06,4.26,0,-.58]],1,16);
        const cardigan=female?
            [[93,14.67,10.32],[96.77,14.06,9.95],[98.27,14.52,10.43],[100,14.62,10.33],
                [104.52,13.34,9.44],[109,12.98,9.46],[116,13.9,10.37],[121.32,14.47,10.78],
                [125,14.54,10.01],[129,14.39,8.86],[132.28,13.91,7.33],[134.47,11.97,5.92],[136.64,5.7,5.16]]:
            [[86.3,15.78,10.86],[90.4,15.57,10.63],[92.3,16.1,10.8],[95,16.36,10.91],
                [99,15.7,10.65],[105,15.16,10.02],[111,15.31,9.98],[120,16.48,10.91],
                [126,16.51,10.07],[130.2,16.34,8.87],[132.62,15.43,7.36],[134.8,11.9,6.26],[136.76,6.1,5.5]];
        function sweater(color,profile) {
            const start=positions.length/3;
            loft(color,profile,.86,32);
            // Wrinkles above the ribbed hem and softer underarm shadows.
            for(let i=start;i<positions.length/3;i++) {
                const x=positions[i*3]*100, y=positions[i*3+1]*100, z=positions[i*3+2]*100;
                const side=Math.abs(x)/16, h=y-profile[0][0];
                const fold=Math.sin(h*.93+.61*x)*T.MathUtils.smoothstep(side,.31,.65)*
                    T.MathUtils.smoothstep(h,3,6)*(1-T.MathUtils.smoothstep(h,8,16));
                positions[i*3+2]+=.006*fold*Math.sign(z);
                const light=1+.149*fold-.32*Math.pow(side,4);
                for(let c=0;c<3;c++) colors[i*3+c]*=light;
            }
        }
        sweater(knit,cardigan);
        const bottom=cardigan[0][0], vNeck=female?111:108, width=female?14.75:15.92;
        loft(rib,[[bottom-.25,width,cardigan[0][2]+.16],[bottom+3.82,width+(female?-.48:.18),female?10.61:10.83]],.86,26);

        // Follow the actual cross-sections of the cardigan so the shirt,
        // ribbing and folded points of the collar stay on its surface.
        function front(x,y) {
            const i=cardigan.findIndex(([h])=>h>=y), b=cardigan[i<0?cardigan.length-1:i];
            const a=i>0?cardigan[i-1]:b, t=a===b?0:(y-a[0])/(b[0]-a[0]);
            const w=T.MathUtils.lerp(a[1],b[1],t), d=T.MathUtils.lerp(a[2],b[2],t);
            return d*Math.pow(Math.max(.04,1-Math.pow(Math.abs(x)/w,2/.86)),.43);
        }
        function panel(color,s,rows,depth=.22,n=5) {
            paint.set(color).convertSRGBToLinear();
            grid(rows.length-1,n,(u,v,i,j)=>{
                const [y,a,b,offset=0]=rows[j], x=s*T.MathUtils.lerp(a,b,s>0?u:1-u);
                vertex(x,y,front(x,y)+depth+offset);
            });
        }
        const neckline=[[vNeck,.1],[116,2.81],[121,4.35],[125,5.62],[129,6.14],[132,6.22],[134.62,5.62],[136.4,4.49]];
        panel(white,1,neckline.map(([y,w])=>[y,-w,w]),.26,10);
        loft(oxford,[[132,5.68,5.22],[136.72,5.01,4.86],[137.72,4.46,4.25]],.95,18);
        panel(female?'#fbdcce':'#f8d0b8',1,[[133.25,-.45,.45],[136,-3.42,3.42],[137.77,-3.67,3.67]],.82);
        panel(rib,1,[bottom,bottom+3.82,...cardigan.slice(2).filter(([y])=>y<vNeck).map(([y])=>y),vNeck+.6]
            .map(y=>[y,-1.2,1.15,y<bottom+4?.52:0]),.31,4);
        const button=female?'#7f5746':'#151d2f';
        for(let y=vNeck-1;y>bottom+.52;y-=6.55) {
            const z=front(0,y)+(y<bottom+4.6?.88:0);
            oval(button,0,y,z+.61,.72,.72,.15);
            oval(female?'#efdfbe':'#8790a5',-.15,y+.21,z+.79,.24,.13);
        }
        for(const s of [-1,1]) {
            panel(rib,s,neckline.map(([y,w])=>[y,w-.17,w+(y===vNeck?1.08:1.63)]),.54,3);
            panel(trim,s,neckline.map(([y,w])=>[y,w+.84,w+1.18]),.66,2);
            const collar=[[128.85,4.92,5.12,.48],[132.23,.48,6.82,.39],[134.8,1.92,5.76,.39],[137.94,3.46,4.22,-.33]];
            panel('#a4aabd',s,collar,.95);
            panel('#fffefc',s,collar.map(([y,a,b,d])=>[y+.19,a+.18,b-.06,d]),1.38);
            const py=bottom+9.43;
            panel(rib,s,[[py,5.2,11.02],[py+1.4,5.2,11.09]],.79);
        }
        if(female) {
            // Soft grosgrain ribbon with a shallow crease in each loop.
            for(const s of [-1,1]) {
                const ribbon=onSide(s);
                const limb=(c,rows,...opts)=>ribbon(c,rows.map(([y,x,w,d,z])=>[y+2.2,x*.91,w*.92,d,z-.93]),...opts);
                limb(wine,[[117.5,3.32,1.27,.32,11.29],[119,3.08,1.47,.42,11.57],
                    [124,2.13,1.48,.7,11.61],[129.82,.54,1,.35,10.59]]);
                limb(red,[[125.7,4.93,.36,.26,11.7],[126.83,4.37,1.96,.74,11.98],
                    [129.48,3.59,2.71,1.1,11.69],[131.56,4.36,1.76,.91,10.65],[132.53,4.72,.57,.28,10.19]],.71,10);
                limb(wine,[[127.3,4.03,.33,.11,12.67],[128.89,3.49,2.08,.24,12.74],[130.02,4.87,.22,.08,12.14]],.87,8);
            }
            loft(wine,[[129.4,1.11,.65,0,11.5],[130.34,1.45,1.16,0,11.54],[132.86,1.3,1,0,10.96],[133.22,1,.75,0,10.69]],.59);
        } else {
            panel(wine,1,[[109,-.25,.25],[114,-1.72,1.72],[120,-1.65,1.65],[126,-1.4,1.4],[131.12,-1.22,1.22]],.7);
            for(const h of [116.42,122.16,127.64]) {
                const w=h>125?1.34:1.55;
                stroke('#dfb7a6',[[-w,h-.85,front(w,h-.85)+.86,.36],[0,h,front(0,h)+.93,.36],[w,h+.85,front(w,h+.85)+.88,.36]]);
            }
            loft('#7a3047',[[129.97,1.1,.6,0,10.09],[132.83,1.95,.93,0,9.05],[133.68,1.73,.85,0,8.03]],.68,10);
        }
        for(const s of [-1,1]) {
            const side=s<0?'L':'R', limb=onSide(s);
            const shoulder=female?13.45:14.82, elbow=female?17.13:18.2, wrist=female?19.6:19.32;
            const ease=female?.16:.56;
            part('arm'+side);
            limb(knit,[[83.41,wrist,3.92,4.2,3.36],[84.33,wrist,4.82,5.06,3.39],
                [87.1,wrist,4.96,5.46,3.21],[90.8,wrist-.35,4.91,5.42,2.62],
                [92.08,wrist-.58,4.58,5.04,2.45],[93.6,wrist-.56,4.96,5.2,2.25],
                [100,elbow+.41,4.62,5.15,.73],[104,elbow,4.56,5.31,.21],
                [105.5,elbow+.21,4.81,5.56,-.29],[108.2,elbow-.29,4.49,5.22,-.19],
                [113.7,elbow-.73,4.35+ease,5.36],[122,shoulder+1.64,4.78+ease,5.9],
                [128,shoulder+.53,4.92+ease,6.26],[131.3,shoulder-.18,4.21+ease,5.41],
                [133.45,shoulder-1.23,3.45,4.24],[134.6,shoulder-2.34,1.82,2.85],[135,shoulder-3.1,.6,1.6]],.97,14);
            part('forearm'+side);
            limb(white,[[78.42,wrist,3.47,3.85,3.77],[80.12,wrist,3.48,3.99,3.66]]);
            limb(rib,[[79.77,wrist,3.9,4.19,3.61],[83.82,wrist,4.11,4.46,3.31]]);
            limb(trim,[[80.8,wrist,3.99,4.32,3.59],[81.43,wrist,4.04,4.35,3.56]]);
            // A relaxed palm. Taper the four fingers and curl the tips in.
            const hand=wrist+.02;
            limb(skin,[[70.9,hand-.04,1.64,3.08,4.65],[74.3,hand,2.08,3.34,4.26],
                [78.5,hand,2.1,2.66,3.73],[80.5,hand,2.38,2.8,3.58]]);
            for(let f=0;f<4;f++){
                const z=2.41+f*1.45, y=[66.4,64.96,64.43,65.34][f];
                limb(skin,[[y,hand-1.24,.49,.51,z+.27],[y+.71,hand-1,.69,.68,z+.26],
                    [68.7,hand-.06,.78,.72,z+.17],[71.89,hand,.83,.81,z]],.91,7);
            }
            limb(skin,[[70.06,hand-1.82,.52,.63,8.35],[71.9,hand-1.49,.95,.86,8.13],
                [74.07,hand-.69,1.31,1.48,6.65],[76.58,hand,1.3,1.47,5.2]],.95,8);
        }
        const geometry=new T.BufferGeometry();
        geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
        geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
        geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute(bones,4));
        geometry.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
        geometry.setAttribute('finish',new T.Uint8BufferAttribute(finishes,1));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();
        return {geometry,eyes:eyeAtlas(T,female),faceScale:new T.Vector2(1/headWidth,1/headHeight)};
    }

    window.createMyHomeAvatar=(T,scene,overview)=>{
        const styles=new Map();
        const material=schoolMaterial(T);
        const pose={};
        let mesh,style,phase=0,amplitude=0,lastX,lastZ;
        function change(next) {
            style=next;
            if(!styles.has(style)) styles.set(style,build(T,style==='female'));
            const {geometry,eyes,faceScale}=styles.get(style);
            material.userData.faceScale.copy(faceScale);
            material.userData.eyes.value=eyes;
            if(mesh) {
                mesh.geometry=geometry;
                return;
            }
            mesh=new T.SkinnedMesh(geometry,material);
            mesh.name='Home player';
            for(const [name,p] of Object.entries(joints)) {
                const bone=pose[name]=new T.Bone();
                bone.name=name;
                bone.position.fromArray(p).multiplyScalar(.01);
                mesh.add(bone);
            }
            for(const s of ['L','R']) {
                pose['arm'+s].attach(pose['forearm'+s]);
                pose['leg'+s].attach(pose['shin'+s]);
            }
            mesh.bind(new T.Skeleton(Object.values(pose)));
            mesh.layers.set(1); // Vanity mirror
            mesh.layers.enable(2); // Free view only
            overview.layers.enable(2);
            scene.add(mesh);
        }

        // Only advance the idle timers on live frames. A short glance eases
        // out, holds for a moment and returns to centre before the next one.
        let glanceIn=1.2, direction=Math.random()<.5?-1:1, blinkIn=2.8;
        function expression(dt,reduced) {
            if (!reduced) {
                glanceIn-=dt;
                blinkIn-=dt;
                if(glanceIn<-.95) {
                    direction=-direction;
                    glanceIn=1.8+Math.random()*3.2;
                }
                if(blinkIn<-.16) blinkIn=2.7+Math.random()*3;
            }
            const t=reduced?0:T.MathUtils.clamp(Math.min(-glanceIn,.95+glanceIn)/.15,0,1);
            const x=direction*.0044*t*t*(3-2*t);
            const height=reduced?1:Math.min(1,.12+Math.abs(blinkIn+.08)*11);
            const {gaze}=material.userData;
            const changed=gaze.x!==x || gaze.y!==height;
            gaze.set(x,height);
            return changed;
        }

        return (player,selection,dt,reduced)=>{
            const changed=!mesh || selection!==style;
            if(changed) change(selection);
            const distance=Math.hypot(player.x-lastX,player.z-lastZ)||0;
            lastX=player.x;
            lastZ=player.z;
            const moving=!reduced && distance>.0001 && distance<.5 && player.grounded;
            if(moving) phase+=Math.min(distance*4.5,dt*12);
            amplitude+=(Number(moving)-amplitude)*Math.min(1,dt*14);
            if(reduced || amplitude<.001) amplitude=0;
            const swing=Math.sin(phase)*amplitude;
            const stride=style==='female'?.32:.41;
            const bend=.48*Math.cos(phase)*amplitude;
            const movingPose=amplitude!==0 || pose.armL.rotation.x!==0 || pose.legL.rotation.y!==-.155;
            pose.armL.rotation.x=.37*swing;
            pose.armR.rotation.x=-.37*swing;
            pose.forearmL.rotation.x=-.045-.16*Math.max(0,-swing);
            pose.forearmR.rotation.x=-.045-.16*Math.max(0,swing);
            // Keep a small, asymmetric stance at rest. The forward foot
            // straightens as the gait takes over.
            const rest=1-amplitude;
            pose.legL.rotation.y=-.155*rest;
            pose.legR.rotation.y=.065*rest;
            pose.legL.rotation.z=-(style==='female'?.012:.026)*rest;
            pose.legR.rotation.z=.004*rest;
            pose.legL.rotation.x=-stride*swing-.049*rest;
            pose.legR.rotation.x=stride*swing+.028*rest;
            pose.shinL.rotation.x=Math.max(0,bend)+.049*rest;
            pose.shinR.rotation.x=Math.max(0,-bend)+.008*rest;
            pose.head.rotation.x=-T.MathUtils.clamp(player.pitch,-.46,.43);
            // The body settles slightly as the legs extend, without moving
            // the first-person camera or the collision capsule.
            mesh.rotation.y=player.yaw+Math.PI+.045*swing;
            mesh.position.set(player.x,player.y-.24*(stride*swing)**2,player.z);
            const glance=expression(dt,reduced);
            pose.head.rotation.y=material.userData.gaze.x*13;
            pose.head.rotation.z=-.025*swing;
            if(style==='female') {
                const sway=.057*Math.sin(phase-.72)*amplitude;
                pose.lockL.rotation.z=sway;
                pose.lockR.rotation.z=sway;
                pose.lockL.rotation.x=.018*swing;
                pose.lockR.rotation.x=-.018*swing;
            }
            return glance || changed || movingPose;
        };
    };
})();
