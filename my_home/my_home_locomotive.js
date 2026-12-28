(() => {
    'use strict';

    // The locomotive sits on the same rail centres as the two coaches.
    // All coordinates are local to the train, looking forward along +Z.
    window.createMyHomeLocomotive = (T,root,parts,gauge,railY,cabZ=9) => {
        // The original drawings use z=9 as the cab datum. Both instanced
        // fittings and the merged shell must move with the same bulkhead.
        const shiftZ=cabZ-9, rise=.2;
        let lift=0;
        const mounted=put=>(color,x,y,z,...shape)=>put(color,x,y+lift,z+shiftZ,...shape);
        const box=mounted(parts.box), drum=mounted(parts.drum);
        const round=mounted(parts.round), ball=mounted(parts.ball);
        const pi = Math.PI, right = pi/2, sides = [-1,1];
        const {ink:soot, lacquer:enamel, graphite:panel}=parts.paint;
        const edge='#454448';
        const gold='#bc965a', antique='#86643e', satin='#e1c38d', iron='#4c494a', chrome='#aeaba0';
        const light='!#ffebbf', axis=1.535;
        const vertices=[], normals=[], shades=[], indices=[], tint=new T.Color();

        // Join shaped metalwork and bent pipe runs in a single coloured mesh.
        function merge(geo,paint) {
            const offset=vertices.length/3, p=geo.attributes.position, n=geo.attributes.normal;
            tint.set(paint).convertSRGBToLinear();
            for (let i=0;i<p.count;i++) {
                vertices.push(p.getX(i),p.getY(i)+lift,p.getZ(i)+shiftZ);
                normals.push(n.getX(i),n.getY(i),n.getZ(i));
                shades.push(tint.r,tint.g,tint.b);
            }
            for (let i=0;i<geo.index.count;i++) indices.push(offset+geo.index.getX(i));
            geo.dispose();
        }

        // A series of elliptical cross sections [z, radius X, radius Y, axis Y].
        function shell(paint,profile,x=0,n=36) {
            const points=[], faces=[];
            for (const [row,[z,w,h,y]] of profile.entries()) {
                for (let i=0;i<n;i++) {
                    const a=i*2*pi/n;
                    points.push(x+Math.cos(a)*w,y+Math.sin(a)*h,z);
                    if (!row) continue;
                    const u=(row-1)*n+i, v=(row-1)*n+(i+1)%n;
                    faces.push(u,v,v+n, u,v+n,u+n);
                }
            }
            const geo=new T.BufferGeometry();
            geo.setAttribute('position',new T.Float32BufferAttribute(points,3));
            geo.setIndex(faces);
            geo.computeVertexNormals();
            merge(geo,paint);
        }

        function pipe(color,radius,nodes,segments=nodes.length*3) {
            const spline=new T.CatmullRomCurve3(nodes.map(p=>new T.Vector3(...p)));
            merge(new T.TubeGeometry(spline,segments,radius,radius>.065?10:7,false),color);
        }

        // Thin stamped metal facets on the smokebox door and pilot.
        function facet(paint,a,b,c,d) {
            const base=vertices.length/3;
            const origin=new T.Vector3(...a);
            const normal=new T.Vector3(...b).sub(origin).cross(new T.Vector3(...c).sub(origin)).normalize();
            tint.set(paint).convertSRGBToLinear();
            for(const p of d?[a,b,c,d]:[a,b,c]) {
                vertices.push(p[0],p[1]+lift,p[2]+shiftZ);
                normals.push(normal.x,normal.y,normal.z);
                shades.push(tint.r,tint.g,tint.b);
            }
            indices.push(base,base+1,base+2);
            if(d) indices.push(base,base+2,base+3);
        }

        // Turn a radial profile around an axle. Each [depth, radius, finish]
        // describes the next band, with a sharp lip and a smooth circumference.
        function turned(s,y,z,steps,profile) {
            for(let j=1;j<profile.length;j++) {
                const [a,r]=profile[j-1], [b,t,paint]=profile[j];
                const length=Math.hypot(b-a,t-r), base=vertices.length/3;
                tint.set(paint).convertSRGBToLinear();
                for(let i=0;i<steps;i++) {
                    const angle=2*pi*i/steps, c=Math.cos(angle), k=Math.sin(angle);
                    vertices.push(s*(gauge+a),y+r*c,z+shiftZ+r*k,
                                  s*(gauge+b),y+t*c,z+shiftZ+t*k);
                    for(let v=0;v<2;v++) {
                        normals.push(s*(r-t)/length,(b-a)*c/length,(b-a)*k/length);
                        shades.push(tint.r,tint.g,tint.b);
                    }
                    const p=base+i*2, q=base+((i+1)%steps)*2;
                    if (s>0) indices.push(p,q,q+1,p,q+1,p+1);
                    else indices.push(p,q+1,q,p,p+1,q+1);
                }
            }
        }

        const cast='#423e42', polished='#8c8580', bevel='#625b55';
        function locknut(s,x,y,z,r) {
            // A hexagonal head with a bright bevel on a dark round washer.
            turned(s,y,z,6,[[x,r],[x+.018,r,bevel],[x+.024,r*.81,chrome],
                [x+.024,r*.37,polished]]);
            drum(iron,s*(gauge+x+.02),y,z,.74*r,.014,.74*r,0,0,right);
        }

        function wheel(s,z,r,leading) {
            const y=railY+r;
            // The contact patch is centred over the rail. The inboard lip,
            // machined tyre, brass bead and cast rim surround actual openings.
            turned(s,y,z,leading?36:64,[
                [-.079,.82*r],[-.079,r,edge],[.066,r,iron],[.086,.977*r,chrome],
                [.086,.942*r,polished],[.078,.927*r,bevel],[.078,.854*r,panel],
                [.081,.841*r,antique],[.095,.821*r,cast],[.06,.802*r,bevel],[-.079,.82*r,soot]
            ]);
            const count=leading?10:16, faces=[panel,bevel,cast,bevel,panel,soot];
            for(let i=0;i<count;i++) {
                const a=i*2*pi/count, c=Math.cos(a), k=Math.sin(a);
                const point=(x,u,v)=>[s*(gauge+x),y+r*(c*u-k*v),z+r*(k*u+c*v)];
                // Each spoke has a flared root, a narrow waist and a raised face.
                const section=(u,w,depth)=>[point(-.054,u,-w),point(depth-.016,u,-w),
                    point(depth,u,-.64*w),point(depth,u,.64*w),point(depth-.016,u,w),point(-.054,u,w)];
                const rings=[section(.215,.064,.092),section(.39,.037,.067),section(.826,.052,.063)];
                for(let j=1;j<rings.length;j++) {
                    const lo=rings[j-1],hi=rings[j];
                    for(let t=0;t<6;t++) {
                        const n=(t+1)%6;
                        facet(faces[t],lo[t],hi[t],hi[n],lo[n]);
                    }
                }
            }
            turned(s,y,z,leading?20:36,[
                [-.076,.09*r],[-.076,.235*r,soot],[.085,.235*r,cast],
                [.117,.204*r,bevel],[.117,.163*r,iron],[.134,.149*r,gold],
                [.134,.114*r,antique],[.143,.107*r,soot],[.143,.062*r,panel]
            ]);
            locknut(s,.143,y,z,.082*r);
            if(leading) return;

            // Counterweights sit opposite the crankpins. The two sides are
            // quartered, while all four cranks on a side stay in phase.
            const weight=(i,radius,x)=>{
                const angle=s*pi/4+(i-5)*.137;
                return [s*(gauge+x),y+Math.cos(angle)*radius,z+Math.sin(angle)*radius];
            };
            const inner=j=>.365+.006*(j-5)**2;
            for (let i=0;i<10;i++) {
                facet(panel,weight(i,.556,.101),weight(i+1,.556,.101),
                    weight(i+1,inner(i+1),.101),weight(i,inner(i),.101));
                facet(bevel,weight(i,inner(i),.101),weight(i+1,inner(i+1),.101),
                    weight(i+1,inner(i+1)-.018,.071),weight(i,inner(i)-.018,.071));
                facet(soot,weight(i,inner(i)-.018,.071),weight(i+1,inner(i+1)-.018,.071),
                    weight(i+1,inner(i+1)-.018,-.04),weight(i,inner(i)-.018,-.04));
            }
            for(const i of [0,10]) facet(iron,weight(i,.555,-.04),weight(i,.555,.101),
                weight(i,.515,.101),weight(i,.497,-.04));
            for(const i of [2,5,8]) {
                const [x,h,p]=weight(i,.486,.105);
                drum(iron,x,h,p,.037,.019,.037,0,0,right);
            }
        }

        function drivers() {
            const r=.672, y=railY+r, hubs=[11.35,12.784,14.218,15.652];
            box(soot,0,.133+rise/2,13.735,1.54,.491+rise,6.58);
            for(const z of hubs) drum(iron,0,y,z,.179,2*gauge+.2,.179,0,0,right);
            for(const z of [16.69,17.37]) drum(iron,0,railY+.295,z,.092,2*gauge+.18,.092,0,0,right);
            for(const s of sides) {
                const pinY=y-.223, pins=hubs.map(z=>z-s*.223);
                const link=(x,h1,p1,h2,p2,size)=>{
                    const angle=-Math.atan2(h2-h1,p2-p1), d=Math.hypot(p2-p1,h2-h1);
                    const strip=(color,dx,width,h,inset)=>box(color,s*(gauge+x+dx),(h1+h2)/2,
                        (p1+p2)/2,width,h,d-inset,angle);
                    strip(polished,0,.055,size,0);
                    strip(chrome,.025,.018,size*.82,.087);
                    strip(iron,.035,.01,size*.43,.236);
                };
                // A side rod between each bearing and a separate, outboard
                // connecting rod from the second wheel to the crosshead.
                for(let i=0;i<hubs.length;i++) {
                    const z=hubs[i], p=pins[i];
                    wheel(s,z,r,false);
                    box(cast,s*(gauge+.093),(pinY+y)/2,(p+z)/2,.076,.162,.306,-s*pi/4);
                    if(i) link(.266,pinY,pins[i-1],pinY,p,.084);
                    turned(s,pinY,p,20,[[.076,.102],[.226,.102,iron],[.233,.111,bevel],
                        [.301,.111,polished],[.311,.101,chrome],[.311,.083,bevel],
                        [.332,.081,antique],[.337,.06,gold],[.338,.031,soot]]);
                    if(i!==1) locknut(s,.338,pinY,p,.046);
                }
                const pistonY=y+.061, crosshead=15.98;
                link(.393,pinY,pins[1],pistonY,crosshead,.118);
                for(const [h,z] of [[pinY,pins[1]],[pistonY,crosshead]]) {
                    turned(s,h,z,24,[[.336,.11],[.352,.123,bevel],[.425,.123,iron],
                        [.439,.111,polished],[.44,.089,chrome],[.461,.085,antique],
                        [.468,.069,gold],[.469,.036,soot]]);
                    locknut(s,.469,h,z,.053);
                }
                box(panel,s*(gauge+.332),pistonY,16.224,.217,.234,.938);
                for(const k of sides) {
                    box(polished,s*(gauge+.367),pistonY+k*.137,16.065,.135,.041,.849);
                    box(antique,s*(gauge+.333),pistonY,16.444+k*.152,.235,.256,.065);
                }
                for(const z of [16.69,17.37]) wheel(s,z,.295,true);
            }
        }

        function boiler() {
            shell(enamel,[[10.51,1.361,1.286,axis],[10.83,1.36,1.278,axis],
                [11.32,1.235,1.19,axis],[11.79,1.197,1.181,axis],[14.98,1.197,1.181,axis],
                [15.87,1.194,1.171,axis],[16.19,1.164,1.15,axis],[16.47,1.065,1.073,axis],
                [16.64,.914,.947,axis],[16.67,.12,.12,axis]],0,48);
            const band=(p,r,h,w,color)=>shell(color,[[p-w/2,r-.033,h-.033,axis],
                [p-w*.34,r,h,axis],[p+w*.34,r,h,axis],[p+w/2,r-.033,h-.033,axis]],0,48);
            band(10.82,1.391,1.308,.166,soot);
            band(10.95,1.361,1.283,.074,antique);
            band(11.58,1.258,1.224,.196,soot);
            band(11.68,1.243,1.209,.05,gold);
            for(const p of [13.38,15.47]) {
                band(p,1.221,1.202,.08,antique);
                band(p+.023,1.226,1.207,.02,satin);
            }
            // A low clerestory with a louvred induction slot and a faired lamp.
            shell(panel,[[10.57,.55,.2,2.745],[10.92,.548,.22,2.742],
                [11.48,.438,.217,2.72],[12.33,.319,.139,2.709],[14.23,.254,.099,2.706],
                [15.27,.32,.145,2.732],[16.04,.404,.25,2.773],
                [16.47,.402,.263,2.818],[16.69,.35,.203,2.864],[16.89,.258,.046,2.992],
                [16.93,.011,.003,3.016]],0,24);
            for(let i=0;i<6;i++) box(soot,0,2.983-i*.013,10.87+i*.147,.544,.045,.077,.059);
            for (const s of sides) {
                const trace=(paint,r,points)=>pipe(paint,r,points.map(([x,y,z])=>[s*x,y,z]));
                trace(gold,.026,[[.502,2.811,10.71],[.33,2.765,12.45],[.25,2.741,14.1],
                    [.328,2.785,15.25],[.408,2.843,16.31],[.358,2.91,16.68],[.232,2.979,16.877]]);
                // Long sweep from the shoulders into the lower cylinder covers.
                trace(gold,.03,[[1.337,1.353,11.05],[1.21,1.39,11.78],[1.211,1.42,13.6],
                    [1.222,1.438,15.45],[1.206,1.435,15.84],[1.17,1.283,16.14],
                    [1.069,1.029,16.406],[.921,.841,16.617],[.731,.643,16.83]]);
                for (const z of [11.7,12.55,13.38,14.49,15.5])
                    drum(antique,s*1.211,1.416,z,.074,.096,.074,right);
                // Tapered trim at the shoulders of the upper headlight.
                trace(gold,.042,[[.888,2.291,14.847],[.78,2.446,15.466],[.598,2.569,15.91],
                    [.362,2.655,16.392],[.22,2.711,16.684]]);
                trace(antique,.023,[[.741,2.456,15.391],[.746,2.449,15.814],[.553,2.553,16.205],
                    [.312,2.617,16.529]]);
                for (const z of [12.42,14.49]) {
                    const x=s*1.181;
                    box(soot,x,1.865,z,.046,.218,.887);
                    for(let i=-3;i<=3;i++) box(edge,s*1.21,1.867,z+i*.112,.035,.172,.05,-.31);
                    for(const y of [1.76,1.971]) box(antique,s*1.207,y,z,.033,.025,.922);
                }
                // Inlaid brass edge following the curve of the cylinder fairing.
                trace(antique,.027,[[1.474,.717,13.74],[1.581,.752,14.3],
                    [1.642,.732,15.4],[1.635,.693,16.22],[1.544,.659,16.72],[1.438,.603,16.83]]);
                // Longitudinal step, cylinder fairing, exposed steam lines.
                box(soot,s*1.086,.571,13.154,.811,.173,5.36);
                box(antique,s*1.492,.597,12.11,.027,.034,3.13);
                shell(panel,[[13.25,.045,.034,.692],[13.74,.159,.16,.701],[14.3,.261,.288,.686],
                    [15.4,.325,.354,.633],[16.22,.331,.337,.578],[16.78,.248,.252,.539],
                    [16.867,.03,.034,.534]],s*1.324,24);
                for (const k of [0,1]) {
                    const h=1.026-k*.267, z=12.946-k*.557, x=1.604+.027*k;
                    trace(k?antique:gold,.085,[[1.177,h+.248,11.219],[x-.057,h+.147,11.409],
                        [x,h,11.722],[x,h,z],[x+.027,h-.041,z+.215],[x+.082,h-.48,z+.761],
                        [1.717,.248-.213*k,z+1.129],[1.711,.217-.18*k,15.65],[1.526,.214-.18*k,16.54]],28);
                    for(const p of [11.828,12.228]) drum(antique,s*x,h,p,.225,.081,.225,right);
                    drum(iron,s*1.72,.217-.18*k,15.476,.243,.092,.243,right);
                    drum(antique,s*1.72,.217-.18*k,15.491,.246,.031,.246,right);
                }
                trace(iron,.045,[[1.256,1.227,11.58],[1.343,1.093,12],[1.34,1.09,14.64],
                    [1.263,1.025,15.06],[1.256,.742,15.444]]);
                for(let j=0;j<9;j++)box(iron,s*1.338,.961,13.72+j*.122,.041,.182,.037,-.31);
            }
        }

        function forwardLamp(x,y,z,r) {
            for (const [dz,d,h,c] of [[-.12,2.76,.29,soot],[-.018,2.39,.083,antique],
                [.026,2.06,.055,gold],[.064,1.8,.04,light]]) round(c,x,y,z+dz,r*d,h,r*d,right);
            ball('!#fff9e6',x,y,z+.083,1.432*r,1.432*r,.064);
        }

        function smokebox() {
            const face=(color,r,p,d)=>round(color,0,axis,p,r*2,d,r*2,right);
            face(soot,.998,16.623,.158);
            face(antique,.964,16.714,.084);
            face(gold,.949,16.747,.055);
            face(enamel,.906,16.777,.064);
            face(antique,.77,16.822,.056);
            face(soot,.745,16.862,.054);
            for(let i=0;i<24;i++) {
                const a=i*pi/12;
                ball(i%3?antique:satin,.842*Math.cos(a),axis+.842*Math.sin(a),16.814,.047,.047,.04);
            }
            // A pair of alpine ridges in relief, echoing the valley station.
            const point=(x,y,d=0)=>[x,axis+y,16.902+d];
            for(const s of sides) {
                facet(s>0?gold:satin,point(0,.437),point(s*.572,-.241),point(s*.362,-.241),point(0,.153,.062));
                facet(s>0?antique:gold,point(0,.153,.062),point(s*.362,-.241),point(s*.26,-.241),point(0,.04));
                facet(gold,point(0,-.097,.03),point(s*.154,-.26),point(0,-.442));
                facet(s>0?antique:satin,point(0,.654),point(s*.057,.541),point(0,.437));
                // Rolled brass rim tapering into a folded brow below the lamp.
                const rim=[];
                for(let i=0;i<=16;i++) {
                    const angle=.29+i*.16;
                    rim.push(point(s*.899*Math.sin(angle),.899*Math.cos(angle),-.082));
                }
                pipe(gold,.018,rim,24);
                const crest=point(0,.811,.045), fold=point(s*.262,.891,-.04);
                facet(s>0?antique:gold,point(0,1.037,.06),point(s*.183,1.06),fold,crest);
                facet(s>0?gold:satin,crest,fold,point(s*.343,.837,-.073));
                box(antique,s*.871,axis-.036,16.857,.134,.29,.111);
                drum(iron,s*.882,axis-.036,16.911,.076,.332,.076);
            }
            forwardLamp(0,2.768,16.824,.183);
        }

        function pilot() {
            // The tapered apron sweeps past the leading bogie towards the coupler.
            shell(enamel,[[15.62,1.257,.381,.073],[16.233,1.392,.476,.067],
                [16.832,1.337,.381,.014],[17.518,1.257,.225,-.285],
                [18.247,1.073,.104,-.556],[18.523,.855,.037,-.626],
                [18.595,.168,.029,-.634],[18.595,0,0,-.634]],0,32);
            for(const s of sides) {
                shell(enamel,[[15.779,.19,.265,.254],[16.25,.333,.53,.219],
                    [16.632,.389,.597,.147],[16.92,.399,.585,.082],
                    [17.457,.365,.351,-.252],[18.091,.282,.165,-.496],
                    [18.39,.155,.073,-.6],[18.469,0,0,-.636]],s*1.183,24);
                pipe(gold,.039,[[s*1.616,.057,16.26],[s*1.61,-.116,16.993],
                    [s*1.529,-.369,17.711],[s*1.399,-.575,18.167],[s*1.264,-.639,18.404],
                    [s*.861,-.651,18.516],[0,-.641,18.602]]);
                pipe(antique,.051,[[s*.724,.852+rise,16.448],[s*.731,.643+rise,16.83],
                    [s*.911,.506,17.2],[s*.919,.11,17.63],[s*.924,-.274,18.052],[s*.939,-.418,18.217]]);
                forwardLamp(s*1.317,.565+rise,16.846,.138);
                shell(panel,[[16.78,.077,.11,.105],[17.125,.175,.189,.026],
                    [17.478,.177,.158,-.038],[17.676,.149,.137,-.074]],s*1.453,18);
                forwardLamp(s*1.453,-.074,17.699,.115);
                // Folded plough with a recessed grille and a narrow brass sill.
                const a=[0,.521,17.549], b=[s*.915,.508,17.194];
                const c=[s*.915,-.411,18.195],d=[0,-.398,18.55];
                facet(soot,a,b,c,d);
                facet(enamel,b,c,[s*.947,-.65,18.326],[s*1.037,.258,16.985]);
                facet(enamel,c,d,[0,-.642,18.584],[s*.947,-.65,18.326]);
                facet(panel,a,b,[s*.766,.305,16.672],[0,.353,16.656]);
                const line=(p,q,t)=>p.map((n,i)=>n+(q[i]-n)*t);
                const panelPoint=(u,t,dz)=>{
                    const p=line(line(a,b,u),line(d,c,u),t);
                    p[2]+=dz;
                    return p;
                };
                for(let j=0;j<7;j++) {
                    const u=.064+j*.137;
                    facet(j===0?antique:edge,panelPoint(u,.058,.015),panelPoint(u+.046,.058,.015),
                        panelPoint(u+.046,.967,.018),panelPoint(u,.967,.018));
                    facet(iron,panelPoint(u+.046,.058,.015),panelPoint(u+.059,.058,0),
                        panelPoint(u+.059,.967,0),panelPoint(u+.046,.967,.018));
                }
                for (const [y,h,color] of [[0,.077,gold],[.084,.02,antique],[.887,.019,antique],[.95,.053,gold]]) {
                    facet(color,panelPoint(0,y,.038),panelPoint(1,y,.038),
                        panelPoint(1,y+h,.038),panelPoint(0,y+h,.038));
                }
            }
            box(soot,0,.435,17.011,.422,.306,.866);
            box(iron,0,.447,17.537,.367,.244,.263);
            box(soot,0,.446,17.682,.228,.109,.074);
        }

        drivers();
        pilot();
        // Raise the upper assembly as one rigid unit to retain round sections.
        lift=rise;
        boiler();
        smokebox();
        const geometry=new T.BufferGeometry();
        for(const [name,values] of [['position',vertices],['normal',normals],['color',shades]]) {
            geometry.setAttribute(name,new T.Float32BufferAttribute(values,3));
        }
        geometry.setIndex(indices);
        // Same paint and weather response as the car sides, with colour per vertex.
        const metal=parts.bodyMaterial.clone();
        metal.vertexColors=true;
        metal.side=T.DoubleSide;
        const cladding=new T.Mesh(geometry,metal);
        cladding.name='Locomotive shell';
        cladding.castShadow=cladding.receiveShadow=true;
        root.add(cladding);
        // Include the curved trim in the walking and camera bounds.
        geometry.computeBoundingBox();
        const {max}=geometry.boundingBox;
        return {nose:max.z, shoulder:max.x};
    };
})();
