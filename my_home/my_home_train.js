(() => {
    'use strict';

    // All stations and walkable openings follow the pitch of the two coaches.
    const deck = 3.07, railTop = 2.207, door = .59;
    const pitch = 14, half = pitch/2-.26, cabHalf = 4.24, cabZ = pitch+.26+cabHalf;
    const doorOffset = half-1, windows = [-4.175,-2.505,-.835,.835,2.505,4.175];
    const sides = [-1, 1], pi = Math.PI, right = pi / 2;
    const ink = '#111117', lacquer = '#20212a', graphite = '#2b2b34', gold = '#b89561';
    const brass = '#836442', burgundy = '#512533', crimson = '#733344', ivory = '#eadcc3';
    const oak = '#926e54', walnut = '#50382f', mahogany = '#745242', steel = '#343740', coal = '#14151c';
    const glow = '!#fff0c2';
    // Extra space belongs to the aisle, not to stretched seats or tableware.
    const aisleExtra = .36, headroom = .65;

    // Instance the fittings by primitive, not by car or by colour. Keep the
    // bulbs and the transparent panes out of the opaque shadow pass.
    function workshop(T, root) {
        const groups = new Map(), mark = new T.Object3D(), color = new T.Color();
        function place(shape, paint, x,y,z, w,h,d, rx=0,ry=0,rz=0) {
            const material = paint === 'glass' ? 'glass' : paint[0] === '!' ? 'light' : 'body';
            const id = material + shape;
            if (!groups.has(id)) groups.set(id, {shape,material,parts:[]});
            const part={paint,x,y,z,w,h,d,rx,ry,rz};
            groups.get(id).parts.push(part);
            return part;
        }
        const box = (...args) => place('box',...args);
        const slidingBox = (motion,...args) => { box(...args).motion=motion; };
        const drum = (...args) => place('drum',...args);
        const ball = (...args) => place('ball',...args);
        const round = (...args) => place('round',...args);
        const bodyMaterial = new T.MeshLambertMaterial({emissive:new T.Color(.0016,.0017,.0024)});
        const sliding=[];
        function syncDoors() {
            // All moving leaves share the existing body and glazing batches.
            // Upload only the changing tail, once even for simultaneous doors.
            for(const {matrix,items} of sliding) {
                for(const [index,p] of items) {
                    matrix.array[index]=p.x+p.motion.x;
                    matrix.array[index+2]=p.z+p.motion.z;
                }
                matrix.updateRange.offset=items[0][0];
                matrix.updateRange.count=items[items.length-1][0]-items[0][0]+3;
                matrix.needsUpdate=true;
            }
        }
        function finish() {
            const materials = {
                body: bodyMaterial,
                glass: new T.MeshPhongMaterial({color:0xafd9e6, shininess:70, transparent:true,
                    opacity:.125, depthWrite:false}),
                light: new T.MeshBasicMaterial()
            };
            for (const {shape,material,parts} of groups.values()) {
                const geo = shape==='box' ? new T.BoxGeometry() : shape==='ball'
                    ? new T.SphereGeometry(.5,8,6) : new T.CylinderGeometry(.5,.5,1,shape==='round'?32:12);
                const batch = new T.InstancedMesh(geo,materials[material],parts.length);
                const items=[];
                if(shape==='box') parts.sort((a,b)=>Boolean(a.motion)-Boolean(b.motion));
                for (let i=0;i<parts.length;i++) {
                    const p = parts[i];
                    mark.position.set(p.x,p.y,p.z);
                    if(p.motion) {
                        items.push([16*i+12,p]);
                        mark.position.x+=p.motion.x;
                        mark.position.z+=p.motion.z;
                    }
                    mark.rotation.set(p.rx,p.ry,p.rz);
                    mark.scale.set(p.w,p.h,p.d);
                    mark.updateMatrix();
                    batch.setMatrixAt(i,mark.matrix);
                    if (material!=='glass') batch.setColorAt(i,color.set(material==='light'?p.paint.slice(1):p.paint).convertSRGBToLinear());
                }
                if(items.length) sliding.push({matrix:batch.instanceMatrix,items});
                batch.castShadow = batch.receiveShadow = material==='body';
                // r128 culls an instanced mesh using its source geometry bounds.
                geo.boundingSphere = new T.Sphere(new T.Vector3(0,1,7),22.5);
                batch.frustumCulled = true;
                batch.name = 'Train ' + material + ' ' + shape;
                root.add(batch);
            }
        }
        return {box,slidingBox,syncDoors,drum,ball,round,finish,bodyMaterial,paint:{ink,lacquer,graphite}};
    }

    function runningGear({box,round,drum}, z, traction, gauge) {
        const axle = railTop - deck + .367;
        const z0=z-(traction?cabHalf:half), z1=z+(traction?1.59:half), mid=(z0+z1)/2;
        box(coal,0,-.245,mid,2.475+2*aisleExtra,.209,z1-z0-.46);
        box(steel,0,-.48,mid,1.88,.51,2.73);
        for (const s of sides) {
            if (!traction) {
                box(ink,s*1.334,-.426,mid,.404,.429,4.51);
                for(const k of sides) {
                    box(steel,s*1.562,-.429,mid+k*1.113,.047,.365,2.147);
                    box(graphite,s*1.592,-.425,mid+k*1.113,.03,.298,2.054);
                    box(brass,s*1.617,-.36,mid+k*.224,.023,.04,.133);
                }
            }
            box(ink,s*(1.384+aisleExtra),-.224,mid,.107,.21,z1-z0-.12);
            for (const center of traction?[z-2.74,z+.634]:[z-4.15,z+4.15]) {
                for (const offset of [-.616,.616]) {
                    const p = center+offset;
                    if (s===1) drum(steel,0,axle,p,.15,2*gauge+.34,.15,0,0,right);
                    round(coal,s*gauge,axle,p,.734,.185,.734,0,0,right);
                    round(steel,s*(gauge+0.102),axle,p,.69,.044,.69,0,0,right);
                    round(ink,s*(gauge+0.132),axle,p,.564,.05,.564,0,0,right);
                    for (let i=0;i<5;i++) box(steel,s*(gauge+0.164),axle,p,.032,.052,.52,pi*i/5);
                    drum(brass,s*(gauge+0.212),axle,p,.24,.16,.24,0,0,right);
                    drum(coal,s*(gauge+0.304),axle,p,.134,.048,.134,0,0,right);
                }
                box(steel,s*(gauge+0.331),axle+.102,center,.13,.098,1.89);
                box(coal,s*(gauge+0.348),axle-.052,center,.16,.22,.575);
                for (const k of [-1,0,1]) drum(steel,s*(gauge+0.446),axle-.11+k*.063,center,.138,.035,.138);
            }
        }
    }

    // A shallow barrel roof built up from continuous curved strips. The warm
    // soffit and brass ribs stay visible from inside, even from the vestibule.
    function roof(parts, z0,z1) {
        const box = (color,x,y,p,w,h,d,...rotation) =>
            parts.box(color,x,y+headroom,p,w,h,d,...rotation);
        const drum = (color,x,y,p,w,h,d) => parts.drum(color,x,y+headroom,p,w,h,d);
        const z=(z0+z1)/2, length=z1-z0;
        const rx=2.12+aisleExtra/.76;
        const point = t => [rx*Math.sin(t),.796+2.12*Math.cos(t)];
        for(let i=0;i<16;i++) {
            const a=(i-8)*.108, b=a+.108, [x,y]=point((a+b)/2);
            const [x0,y0]=point(a), [x1,y1]=point(b);
            const angle=Math.atan2(y1-y0,x1-x0), chord=Math.hypot(y1-y0,x1-x0);
            box(i%4 ? lacquer : graphite,x,y,z,chord+.009,.087,length,0,0,angle);
            for(const end of [z0+.045,z1-.045]) {
                box(gold,x,y,end,chord+.012,.125,.097,0,0,angle);
            }
        }
        box(ink,0,2.382,z,3.15+2*aisleExtra,.115,length);
        box(ivory,0,2.31,z,2.83+2*aisleExtra,.055,length-.10);
        for (const s of sides) {
            box(gold,s*(1.57+aisleExtra),2.336,z,.112,.056,length);
            box(brass,s*(1.28+aisleExtra),2.268,z,.125,.061,length-.12);
            box(glow,s*(1.167+aisleExtra),2.275,z,.05,.022,length-.14);
        }
        for (let p=z0+.18; p<z1; p+=1.58) box(walnut,0,2.25,p,2.89+2*aisleExtra,.072,.094);
        for (let p=z0+1.57;p<z1-.6;p+=2.65) {
            drum(brass,0,2.222,p,.53,.074,.53);
            drum(glow,0,2.165,p,.411,.063,.411);
            drum(gold,0,2.13,p,.116,.026,.116);
        }
        const ridge=length*.57;
        box(ink,0,2.965,z,1.03,.16,ridge);
        for(const s of sides) {
            box(brass,s*.52,3.003,z,.022,.032,ridge);
            box(gold,0,3.005,z+s*(ridge/2-.12),1.049,.108,.058);
        }
        box(graphite,0,3.078,z,.837,.142,1.11);
        for (let i=-5;i<=5;i++) box(ink,0,3.157,z+i*.09,.76,.044,.047);
        // Solid end caps above the clerestory.
        for (const p of [z0+.07,z1-.07]) {
            for (let i=-17;i<=17;i++) {
                const h=2.12*Math.sqrt(1-(i*.1/rx)**2)-1.602;
                if(h>0) box(lacquer,i*.1,2.38+h/2,p,.102,h,.118);
            }
        }
    }

    function flooring({box},z0,z1,entries) {
        const z=(z0+z1)/2, length=z1-z0;
        const edges=[];
        let start=z0;
        for(const entry of entries) {
            edges.push([start,entry-door]);
            start=entry+door;
        }
        edges.push([start,z1]);
        box(ink,.167,-.096,z,2.754+2*aisleExtra,.15,length);
        for (const [a,b] of edges) box(ink,-1.375-aisleExtra,-.096,(a+b)/2,.33,.15,b-a);
        const plank=(2.85+2*aisleExtra)/19;
        for(let i=-9;i<=9;i++) {
            const paint=[oak,'#815d47','#89654d'][(i+9)%3];
            if(i>=-7) box(paint,i*plank,-.022,z,plank-.002,.044,length);
            else for (const [a,b] of edges) box(paint,i*plank,-.022,(a+b)/2,plank-.002,.044,b-a);
        }
        for(const entry of entries) box(oak,-1.127-aisleExtra,-.022,entry,.163,.044,door*2);
        box('#3b2d31',0,.004,z,1.057+aisleExtra,.008,length);
        for(const s of sides) {
            box(gold,(.473+aisleExtra/2)*s,.009,z,.022,.004,length);
            box('#876748',(.412+aisleExtra/2)*s,.009,z,.013,.004,length);
        }
        for(let p=z0+.42;p<z1;p+=.71) {
            for (const s of sides) box('#af8c5c',s*(.374+aisleExtra/2),.009,p,.065,.004,.065,0,pi/4);
        }
    }

    // One observation light over the bench, and a driver's side light only
    // opposite the crew door. The other panels carry vents and walnut insets.
    function cabSide({box},s,center) {
        const panel=(paint,x,y,p,w,h,d,angle=0)=>box(paint,s*x,y,center+p,w,h,d,angle);
        const wall=(a,b,opening)=>{
            const span=b-a, mid=(a+b)/2, cap=2.33+headroom, sill=1.248, top=2.198;
            const skin=(lo,hi,y,h)=>{
                panel(lacquer,1.86,y,(lo+hi)/2,.132,h,hi-lo);
                panel(walnut,1.782,y,(lo+hi)/2,.04,h,hi-lo);
            };
            if (opening) {
                const [p,w]=opening, lo=p-w/2,hi=p+w/2;
                skin(a,lo,cap/2,cap);
                skin(hi,b,cap/2,cap);
                skin(lo,hi,sill/2,sill);
                skin(lo,hi,(top+cap)/2,cap-top);
                panel('glass',1.87,(top+sill)/2,p,.021,top-sill,w);
                for(const dir of sides) {
                    panel(brass,1.852,(top+sill)/2,p+dir*w/2,.214,top-sill+.057,.056);
                    panel(gold,1.851,dir===1?top:sill,p,.224,.052,w+.098);
                    for(const h of [sill+.05,top-.05])
                        panel(brass,1.851,h,p+dir*(w/2-.05),.205,.038,.146,h===top-.05?dir*.785:-dir*.785);
                }
            } else skin(a,b,cap/2,cap);
            panel(ink,1.926,.242,mid,.056,.693,span);
            panel(brass,1.958,.588,mid,.022,.07,span);
            panel(gold,1.957,.694,mid,.024,.019,span);
            panel(ink,1.936,2.53,mid,.067,.264,span);
            panel(brass,1.97,2.424,mid,.028,.025,span);
            for (const p of [a+.065,b-.065]) panel(graphite,1.93,1.54,p,.043,1.666,.095);
            panel(oak,1.748,1.168,mid,.077,.07,span);
            panel(mahogany,1.755,.388,mid,.039,.746,span);
            panel(brass,1.735,.765,mid,.043,.027,span);
            panel(mahogany,1.759,2.394,mid,.037,.253,span);
        };
        wall(-cabHalf,-door,[-2.83,1.274]);
        wall(s<0?door:-door,1.59,s>0?[.436,1.103]:null);
        panel(ink,1.934,1.585,-1.594,.045,1.043,.712);
        for(let i=0;i<8;i++) panel(steel,1.972,1.166+i*.114,-1.594,.078,.064,.641);
        for (const p of [-3.868,-1.609]) {
            panel(oak,1.74,1.801,p,.048,1.157,.072);
            panel(brass,1.714,1.784,p,.011,.832,.036);
        }
    }

    function cabFront({box},z) {
        // The boiler backs onto a solid bulkhead, with two sight lines past it.
        box(lacquer,0,1.332,z,2.732,2.811,.183);
        box(lacquer,0,2.855,z,3.86,.25,.186);
        box(walnut,0,1.342,z-.099,2.717,2.767,.045);
        box(mahogany,0,2.363,z-.137,2.427,.33,.054);
        for(const y of [2.195,2.531]) box(brass,0,y,z-.172,2.449,.028,.041);
        box(ink,0,2.368,z-.171,1.26,.218,.029);
        for(let i=-6;i<=6;i++) box(steel,i*.094,2.369,z-.189,.049,.162,.021);
        for (const sign of sides) {
            box(oak,sign*1.263,1.63,z-.154,.079,1.917,.088);
            box(brass,sign*1.263,1.63,z-.203,.021,1.893,.008);
            box(gold,sign*.906,2.362,z-.182,.109,.109,.022,0,0,pi/4);
        }
        for(const s of sides) {
            box(lacquer,s*1.648,.58,z,.572,1.397,.176);
            box(lacquer,s*1.648,2.479,z,.572,.572,.176);
            box(lacquer,s*1.863,1.722,z,.151,.946,.184);
            box('glass',s*1.578,1.74,z,.44,.94,.027);
            for(const x of [1.369,1.785])box(brass,s*x,1.74,z,.043,.989,.225);
            for(const y of [1.268,2.202])box(gold,s*1.577,y,z,.463,.045,.224);
            box(graphite,s*1.844,1.329,z+.06,.153,2.73,.125);
        }
    }

    // The long sill and cornice are continuous between the two single doors.
    // Keep the glazing inset, with solid piers and matching interior reveals.
    function wall({box},s,center) {
        const panel=(paint,x,y,p,w,h,d,angle=0)=>box(paint,s*x,y,center+p,w,h,d,angle);
        const inner=doorOffset-door, outer=doorOffset+door;
        const spans=s<0 ? [[-half,-outer],[-inner,inner],[outer,half]] : [[-half,half]];
        const sill=1.015, top=2.08, cap=2.33+headroom, mid=(sill+top)/2, h=top-sill;
        const skin=(a,b,low,high)=>{
            if (b<=a) return;
            panel(lacquer,1.86,(low+high)/2,(a+b)/2,.132,high-low,b-a);
            panel(walnut,1.78,(low+high)/2,(a+b)/2,.04,high-low,b-a);
        };
        for (const [a,b] of spans) {
            const p=(a+b)/2, d=b-a;
            skin(a,b,-.095,sill);
            skin(a,b,top,cap);
            panel(ink,1.928,.032,p,.052,.25,d);
            panel(graphite,1.934,2.648,p,.04,.41,d);
            for (const y of [.151,2.436,2.885]) panel(brass,1.956,y,p,.03,.029,d);
            panel(oak,1.732,.98,p,.115,.072,d);
            panel(mahogany,1.752,.429,p,.036,.84,d);
            panel(brass,1.725,.86,p,.032,.028,d);
            if (d<1) {
                skin(a,b,sill,top);
                continue;
            }
            let prev=a;
            for(const c of windows) {
                const w=.65;
                skin(prev,c-w,sill,top);
                prev=c+w;
                panel('glass',1.854,mid,c,.017,h,w*2);
                for(const t of sides) {
                    panel(ink,1.849,mid,c+t*w,.182,h+.076,.074);
                    panel(gold,1.948,mid,c+t*w,.024,h-.072,.033);
                    panel(oak,1.747,mid,c+t*w,.058,h+.078,.073);
                    panel(ink,1.849,mid+t*h/2,c,.182,.072,2*w+.04);
                    panel(gold,1.948,mid+t*h/2,c,.024,.031,2*w-.072);
                    for(const k of sides) {
                        panel(brass,1.863,mid+t*(h/2-.045),c+k*(w-.045),.19,.042,.14,-t*k*pi/4);
                    }
                    if (Math.abs(c)<1) panel(brass,1.884,mid,c+t*.459,.051,h,.038);
                }
            }
            skin(prev,b,sill,top);
        }
        // Raised brass dividers meet a recessed lower moulding at each pair of windows.
        const run=inner-.13;
        panel(graphite,1.936,.523,0,.033,.383,run*2);
        for (const y of [.337,.426,.714]) panel(brass,1.961,y,0,.019,.021,run*2);
        for (const t of sides) {
            panel(brass,1.962,.525,t*run,.026,.393,.026);
            panel(gold,1.966,.558,t*(run-.158),.026,.123,.123,pi/4);
            panel(gold,1.962,.558,t*(run-.548),.019,.017,.743);
        }
        for(const p of [-3.34,0,3.34]) {
            panel(brass,1.94,1.57,p,.026,1.716,.027);
            panel(gold,1.96,2.432,p,.074,.137,.137,pi/4);
            panel(ink,2.003,2.432,p,.026,.077,.077,pi/4);
            panel(gold,1.968,.715,p,.041,.082,.082,pi/4);
        }
    }

    const leafX=-1.858, leafHalf=door-.04, leafHeight=2.27;
    const buttonOffset=inside=>door+(inside ? .135 : .255);
    const buttonHeight=inside=>inside?1.3:1.18;
    const ease=t=>t*t*(3-2*t);
    // Platform plug doors: clear the grab rails before sliding towards the
    // centre of the coach. Reverse along exactly the same path on closing.
    function coachDoor(z,dir) {
        const travel=-dir*1.226, outset=-.292;
        const motion={x:outset,z:travel};
        let progress=1, open=true;
        const padX=.26+.055, padZ=.26+leafHalf;
        function blocks(x,y,p,dx=motion.x,dz=motion.z) {
            return y<deck+leafHeight && y+1.66>deck &&
                x>leafX+Math.min(dx,motion.x)-padX && x<leafX+Math.max(dx,motion.x)+padX &&
                p>z+Math.min(dz,motion.z)-padZ && p<z+Math.max(dz,motion.z)+padZ;
        }
        function update(x,y,p,dt,reduced) {
            const goal=Number(open);
            if(progress===goal) return false;
            const step=dt/1.2;
            const next=reduced ? goal : open ? Math.min(1,progress+step) : Math.max(0,progress-step);
            const dx=outset*ease(Math.min(1,next/.26));
            const dz=travel*ease(Math.max(0,(next-.26)/.74));
            // Wait for clearance instead of pushing someone on the steps.
            // Include the swept area even when reduced motion skips all frames.
            if(blocks(x,y,p,dx,dz)) return false;
            progress=next;
            motion.x=dx;
            motion.z=dz;
            return true;
        }
        function hit(x,y,p,d) {
            if(!d.x || x>1.76 || Math.abs(p-z)>5.4) return Infinity;
            // A brass push plate on either face of the outer jamb remains
            // reachable from the vestibule when the leaf is behind the wall.
            const inside=x>-1.85;
            const button=((inside?-1.706:-2.016)-x)/d.x;
            if(button>0 && button<=4.25 && Math.abs(y+d.y*button-buttonHeight(inside))<.28 &&
                Math.abs(p+d.z*button-z-dir*buttonOffset(inside))<.20) return button;
            const distance=(leafX+motion.x-x)/d.x;
            if(distance<=0 || distance>4.25) return Infinity;
            const h=y+d.y*distance;
            if(h<0 || h>leafHeight || Math.abs(p+d.z*distance-z-motion.z)>leafHalf) return Infinity;
            // Do not pick a parked door through the inside panelling.
            if(inside && Math.abs(p+(-1.76-x)*d.z/d.x-z)>leafHalf) return Infinity;
            return distance;
        }
        return {motion,hit,update,blocks,toggle(){open=!open;}};
    }

    // The crew's external service door, beyond the end of the platform,
    // stays fixed. The other four leaves and their hardware move as units.
    function vestibule({box,slidingBox,drum},z,dir,motion) {
        const height=leafHeight, cap=2.33+headroom;
        const panel=motion ? (...args)=>slidingBox(motion,...args) : box;
        const leaf=(paint,u,y,v,w,h,d)=>panel(paint,leafX-v,y,z+u,d,h,w);
        const width=2*leafHalf;
        leaf(lacquer,0,.447,0,width,.894,.077);
        leaf(lacquer,0,2.12,0,width,.30,.077);
        leaf('glass',0,1.432,0,.666,1.076,.023);
        leaf(ink,0,.458,.043,width-.192,.646,.021);
        for (const s of sides) {
            leaf(lacquer,s*(leafHalf+.333)/2,1.432,0,leafHalf-.333,1.076,.077);
            leaf(brass,s*.334,1.432,0,.04,1.118,.105);
            leaf(gold,0,1.432+s*.54,0,.705,.033,.105);
            leaf(brass,s*(leafHalf-.048),1.134,0,.025,2.19,.109);
            leaf(brass,(dir||1)*(leafHalf-.128),1.142,s*.092,.034,.38,.036);
            for (const y of [.962,1.322]) leaf(gold,(dir||1)*(leafHalf-.128),y,s*.06,.042,.039,.096);
            const p=z+s*door;
            box(ink,-1.855,1.125,p,.232,2.33,.068);
            box(brass,-1.984,1.123,p,.037,2.345,.039);
            drum(gold,-2.004,1.092,p+s*.111,.042,1.18,.042);
            for(const y of [.508,1.67]) box(brass,-1.95,y,p+s*.111,.131,.043,.046);
        }
        const header=motion ? 2.38 : height;
        box(lacquer,-1.86,(header+cap)/2,z,.14,cap-header,door*2+.008);
        box(walnut,-1.777,(height+cap)/2,z,.045,cap-height,door*2+.008);
        if (motion) {
            box(graphite,-1.934,2.648,z,.04,.41,door*2);
            box(brass,-1.956,2.885,z,.03,.029,door*2);
            // A shallow covered track and two hanger shoes above the glass.
            const mid=z+motion.z/2;
            box(steel,-1.854,2.383,z,.154,.031,door*2);
            box(graphite,-2.061,2.409,mid,.282,.084,2.39);
            box(brass,-2.206,2.427,mid,.014,.018,2.388);
            leaf(gold,0,2.237,.041,width,.025,.011);
            for(const side of sides) {
                leaf(steel,side*.382,2.317,0,.116,.108,.062);
                leaf(brass,side*.382,2.294,.034,.081,.041,.012);
                const x=side<0 ? -1.976 : -1.745, p=z+dir*buttonOffset(side>0), y=buttonHeight(side>0);
                if(side<0) box(steel,-1.94,y,p,.05,.268,.135);
                box(brass,x,y,p,.05,.301,.157);
                box(ink,x+side*.026,y,p,.01,.247,.122);
                drum(glow,x+side*.035,y,p,.077,.015,.077,0,0,right);
            }
        } else {
            box(ink,-1.936,2.53,z,.067,.264,door*2);
            box(brass,-1.97,2.424,z,.028,.025,door*2);
            box(gold,-1.968,height+.028,z,.096,.052,door*2+.161);
            box(glow,-1.935,height+.069,z,.039,.028,.536);
            box(steel,-1.92,-.064,z,.293,.117,width);
            for (const y of [-.304,-.548]) box(steel,-1.937,y,z,.276,.062,width-.12);
            for (const t of sides) box(ink,-1.876,-.31,z+t*(door-.12),.058,.585,.056);
            return;
        }
        for(let i=0;i<2;i++) {
            const x=-2.11+.27*(i+.5), h=-.30+.15*i;
            box(steel,x,h-.075,z,.272,.15,door*2);
            box(gold,x-.119,h-.02,z,.036,.046,door*2);
            for(const t of [-.04,.04]) box(ink,x+t,h+.003,z,.027,.009,door*2-.10);
        }
        box(brass,-1.57,-.075,z,.025,.15,door*2);
        box(gold,-1.545,.004,z,.062,.022,door*2);
    }

    function passage(parts,z) {
        // Widen only the gangway, leaving the bellows and oak frames intact.
        const box=(paint,x,y,p,w,h,d)=>parts.box(paint,x+Math.sign(x)*aisleExtra,y,p,
            x===0 ? w+2*aisleExtra : w,h,d);
        box(steel,0,-.14,z,1.56,.25,.54);
        for (let i=-3;i<=3;i++) box(i%2?lacquer:steel,0,-.006,z+i*.074,1.36,.038,.069);
        for(const s of sides) {
            const end=z+s*.31;
            box(walnut,0,2.247+headroom,end,2.94,.216,.112);
            box(gold,0,2.14+headroom,end,1.313,.041,.13);
            for (const k of sides) {
                box(walnut,k*1.032,1.086+headroom/2,end,.848,2.172+headroom,.109);
                box(oak,k*.616,1.073+headroom/2,end,.058,2.155+headroom,.131);
                box(gold,k*1.424,1.152+headroom/2,end,.048,2.327+headroom,.146);
                box(mahogany,k*1.039,1.086+headroom/2,end,.698,1.902+headroom,.125);
            }
            for(let i=-3;i<=3;i++) {
                const w=i%2 ? 1.198 : 1.099;
                box(i%2?ink:steel,s*w,1.09+headroom/2,z+i*.075,2*(w-.616),2.309+headroom,.076);
            }
        }
        box(ink,0,2.23+headroom,z,2.4,.197,.54);
        box(glow,0,2.112+headroom,z,.47,.044,.171);
    }

    // A pair of pocket doors between the cab and the passenger gangway.
    // Keep both faces clear of the bellows and the two reading lamps.
    function slidingCabDoor({box,slidingBox},centre) {
        const z=pitch+.43, half=.84, top=2.62, radius=.26;
        const leaves=[{x:0,z:0},{x:0,z:0}];
        box(graphite,0,.015,z,1.89,.02,.112);
        box(walnut,0,top+.099,z,1.92,.198,.113);
        for(const side of sides) {
            box(oak,side*.901,top/2,z,.122,top,.114);
            box(walnut,side*1.344,top/2,z+.039,.802,top,.014);
            box(mahogany,side*1.344,1.35,z+.048,.691,2.31,.013);
            const face=z+side*.061;
            box(gold,0,top+.015,face,1.84,.024,.013);
            box(ink,0,top+.081,face,.185,.06,.024);
            box(glow,0,top+.081,face+side*.014,.062,.014,.008);
        }
        for(const s of sides) {
            const motion=leaves[s<0?0:1];
            const leaf=(tone,x,y,w,h,d)=>slidingBox(motion,tone,s*x,y,z,w,h,d);
            // Full-height centre seals with brass edging and two tall lights.
            leaf(ink,.009,1.322,.018,2.584,.052);
            leaf(walnut,.429,.495,.822,.93,.043);
            leaf(walnut,.429,2.39,.822,.448,.043);
            for(const x of [.071,.787]) leaf(walnut,x,1.563,.106,1.206,.043);
            leaf('glass',.429,1.563,.61,1.206,.012);
            for(const x of [.119,.739]) leaf(gold,x,1.563,.024,1.236,.052);
            for(const y of [.96,2.166]) leaf(gold,.429,y,.644,.03,.052);
            leaf(brass,.039,1.322,.018,2.584,.054);
            leaf(graphite,.429,.101,.822,.11,.049);
            leaf(mahogany,.429,.551,.638,.582,.05);
            for(const y of [.249,.856,2.482]) leaf(brass,.429,y,.671,.018,.056);
            for(const x of [.097,.761]) leaf(brass,x,.552,.016,.62,.056);
            leaf(gold,.429,2.327,.117,.023,.055);
        }

        // Pick the double door from either aisle, including its glass panes.
        // Check the gangway opening so a click through the side wall cannot reach it.
        function doorAt({origin,direction}) {
            const x=origin.x-centre;
            if(Math.abs(x)>1.55 || origin.y<deck+1.3 || origin.y>deck+top || !direction.z) return false;
            const distance=(z-origin.z)/direction.z;
            if(distance<=0 || distance>4.25) return false;
            const hitY=origin.y+distance*direction.y-deck, hitX=Math.abs(x+distance*direction.x);
            if(hitY<0 || hitY>top || hitX<gap || hitX>half) return false;
            const frame=pitch-.31-.131/2, clearance=.616+aisleExtra-.058/2;
            return origin.z>=frame || Math.abs(x+(frame-origin.z)*direction.x/direction.z)<clearance;
        }

        // The three seconds run on the real clock, independent of the capped
        // physics timestep. Occupancy only protects a player in the doorway.
        let progress=0, gap=0, closeAt=0;
        function open(now=performance.now()) {
            closeAt=now+3000;
        }
        function update(player,dt,reducedMotion,now) {
            const dx=Math.abs(player.x-centre), dz=Math.abs(player.z-z);
            const inside=player.y>=deck-.2 && player.y<deck+top;
            const occupied=inside && dz<radius+.057 && dx<half;
            const opening=now<closeAt || occupied;
            const step=dt/.7;
            const next=occupied && dx+radius>gap ? 1 : reducedMotion ? Number(opening) :
                opening ? Math.min(1,progress+step) : Math.max(0,progress-step);
            if(next===progress) return false;
            progress=next;
            // Quintic easing clears the running path early enough without a hard stop at either jamb.
            gap=half*progress**3*(10+progress*(6*progress-15));
            leaves[0].x=-gap;
            leaves[1].x=gap;
            return true;
        }
        function blocks(x,y,p) {
            return Math.abs(p-z)<radius+.057 && (Math.abs(x)+radius>gap || y+1.66>deck+top);
        }
        return {doorAt,open,update,blocks};
    }

    function saloonEnd({box,round},z) {
        const sill=1.015, top=2.08, cap=2.33+headroom;
        box(lacquer,0,.46,z,3.834,1.11,.134);
        box(lacquer,0,(cap+top)/2,z,3.834,cap-top,.136);
        box(lacquer,0,1.548,z,.735,top-sill,.134);
        box(walnut,0,sill-.044,z+.068,3.54,.074,.127);
        box(graphite,0,.386,z-.081,3.765,.48,.038);
        for(const y of [.135,.643,2.436]) box(gold,0,y,z-.106,3.83,.04,.052);
        for(const s of sides) {
            box(lacquer,s*1.697,1.548,z,.44,top-sill,.134);
            box('glass',s*.922,1.548,z,1.111,top-sill,.028);
            for(const x of [.366,1.478]) box(brass,s*x,1.548,z,.065,top-sill,.182);
            for(const y of [sill,top]) box(gold,s*.922,y,z,1.173,.045,.186);
            round(ink,s*1.575,.392,z-.169,.355,.142,.355,right);
            round(gold,s*1.575,.392,z-.247,.257,.037,.257,right);
            round('!#ff5531',s*1.575,.392,z-.275,.189,.032,.189,right);
            box(steel,s*1.098,-.283,z-.213,.345,.26,.244);
        }
    }

    // Keep both runners and footrests parallel to the locomotive centreline.
    function crewSeat({box,drum,ball,solid},side) {
        const x=side*1.25, z=-.41, footZ=.07;
        // Scale the complete suspension and upholstery in seat coordinates.
        // Horizontal pins have their long axis along local X or Z.
        const mount=(part,across=1.18,rise=1.08,along=1.14,origin=z)=>
            (tone,u,y,p,w,h,d,tilt=0,roll=0)=>{
                part(tone,x+u*across,y*rise,origin+p*along,
                    w*(roll===right?rise:across),h*(roll===right?across:tilt===right?along:rise),
                    d*(tilt===right?rise:along),tilt,0,roll);
            };
        const pad=mount(box), pin=mount(drum), knob=mount(ball);
        const hide='#50252c', seam='#be8256', trim='#93515a', chrome='#aba49a';

        // Bolted floor runners, sliding carriage and a telescopic suspension
        // column. The lock and height lever face the aisle.
        for(const sign of sides) {
            pad(steel,sign*.139,.037,0,.072,.055,.56);
            pad(chrome,sign*.139,.068,0,.041,.018,.527);
            for(const end of sides) pin(brass,sign*.139,.082,end*.236,.031,.016,.031);
        }
        pad(ink,0,.102,0,.392,.058,.39);
        pin(brass,0,.143,0,.315,.035,.315);
        pin(coal,0,.225,0,.218,.162,.218);
        for(let i=0;i<4;i++) pin(steel,0,.171+i*.038,0,.247,.021,.247);
        pin(chrome,0,.371,0,.138,.171,.138);
        pin(brass,0,.444,0,.174,.038,.174);
        pad(steel,0,.478,0,.456,.052,.427);
        pin(chrome,-side*.198,.438,.061,.022,.332,.022,0,right);
        pad(coal,-side*.343,.435,.097,.059,.039,.116);
        pad(gold,-side*.345,.456,.12,.033,.006,.018);

        // Leather bucket with a rounded leading edge, lumbar roll, side
        // bolsters and independently supported head restraint.
        pad(hide,0,.553,.027,.533,.114,.485);
        pad(crimson,0,.614,.041,.427,.041,.443);
        pin(crimson,0,.571,.253,.114,.496,.114,0,right);
        pad(coal,0,.951,-.317,.495,.725,.088,-.138);
        pad(hide,0,.962,-.263,.514,.73,.107,-.138);
        for(let i=0;i<5;i++) {
            const y=.713+i*.122;
            pad(i%2?crimson:'#7d3947',0,y,-.176-i*.017,.393,.117,.091,-.138);
        }
        pin(crimson,0,.728,-.151,.124,.377,.124,0,right);
        for(const sign of sides) {
            pad(hide,sign*.23,.61,.035,.073,.084,.428,-.083);
            pad(seam,sign*.196,.65,.031,.009,.01,.423,-.083);
            pad(crimson,sign*.226,.95,-.189,.084,.642,.128,-.138,sign*.047);
            pad(trim,sign*.194,.956,-.124,.009,.635,.008,-.138,sign*.047);
            pad(steel,sign*.174,.916,-.358,.026,.597,.02,-.138);
            for(const y of [.69,1.176]) knob(brass,sign*.174,y,-.374-(y-.916)*.139,.026,.026,.019);
            pin(brass,sign*.174,1.118,-.423,.031,.082,.031,right);
            pin(chrome,sign*.126,1.344,-.333,.03,.176,.03);
            pin(brass,sign*.126,1.329,-.333,.052,.02,.052);
            pin(brass,sign*.276,.735,-.191,.099,.083,.099,0,right);
            pin(gold,sign*.323,.735,-.191,.05,.017,.05,0,right);
            pad(steel,sign*.3,.799,-.153,.037,.173,.061,.34);
            pad(brass,sign*.304,.866,.009,.076,.031,.41);
            pad(hide,sign*.304,.901,.009,.085,.053,.416);
            pin(hide,sign*.304,.901,.212,.053,.084,.053,0,right);
        }
        pin(steel,0,1.118,-.463,.04,.365,.04,0,right);
        pad(hide,0,1.475,-.333,.398,.165,.126,-.086);
        pad(crimson,0,1.476,-.266,.359,.133,.051,-.086);
        pin(hide,0,1.556,-.333,.118,.397,.118,0,right);
        solid(x,z-.095,.86,.924,1.75);

        // Keep both footrests under the desk. Only the driver's has a pedal.
        const plate=mount(box,1.08,1,1,footZ), hinge=mount(drum,1.08,1,1,footZ);
        plate(ink,0,.031,.521,.443,.044,.219);
        for(const sign of sides) {
            plate(steel,sign*.17,.086,.521,.027,.114,.158);
            hinge(brass,sign*.17,.124,.503,.06,.049,.06,0,right);
        }
        plate(steel,0,.151,.521,.535,.051,.272,-.255);
        for(let i=-2;i<=2;i++) plate(coal,0,.18+i*.012,.52+i*.046,.486,.014,.017,-.255);
        if(side>0) {
            plate(brass,-.11,.219,.519,.14,.035,.172,-.255);
            for(const r of [-1,0,1]) plate(ink,-.11,.241+r*.011,.51+r*.044,.119,.012,.019,-.255);
        }
        solid(x,footZ+.521,.58,.28,.26);
    }

    function drivingDesk({box,drum,ball,round}) {
        // Combined traction/brake controller, on the driver's right. Two
        // cheeks form a fore-and-aft gate with a recessed roller inside.
        const x=1.088, p=.851;
        box(walnut,1.268,.902,p,.77,.068,.402);
        box(brass,1.268,.941,p,.762,.018,.39);
        box(graphite,1.268,.953,p,.741,.016,.372);
        for(const dx of sides) for(const dz of sides)
            drum(gold,1.268+dx*.348,.962,p+dz*.162,.016,.005,.016);
        box(ink,x,.962,p,.121,.008,.298);
        for(const sign of sides) {
            box(steel,x+sign*.094,.97,p,.099,.02,.311);
            box(brass,x+sign*.047,.982,p,.007,.005,.303);
            box(steel,x,.97,p+sign*.145,.091,.02,.021);
        }
        for(let i=-4;i<=4;i++) {
            const tone=i===-4?'#d64d3f':i===0?gold:ivory;
            box(tone,x-.065,.982,p+i*.031,i%2?.021:.036,.005,i===0?.012:.006);
        }

        // Short pivoting stem, broad palm grip and a sprung unlock button.
        round(coal,x,.916,p,.18,.082,.18,0,0,right);
        box(steel,x,1.029,p,.058,.096,.061);
        box(coal,x,1.068,p,.076,.052,.081);
        box(ivory,x-.061,1.003,p,.071,.006,.009);
        drum(ink,x,1.115,p,.092,.174,.102,0,0,right);
        for(const sign of sides) {
            ball(ink,x+sign*.087,1.115,p,.087,.092,.102);
            drum(steel,x+sign*.067,1.115,p,.094,.007,.104,0,0,right);
        }
        drum(steel,x+.071,1.159,p,.05,.012,.05);
        round('#f9bd38',x+.071,1.168,p,.038,.011,.038);

        // Separate, much smaller rotary direction selector in neutral.
        const key=1.464;
        round(ink,key,.966,p,.203,.013,.203);
        round(brass,key,.975,p,.146,.012,.146);
        round(lacquer,key,.993,p,.126,.032,.126);
        for(const a of [-.79,0,.79])
            box(ivory,key+.087*Math.sin(a),.974,p+.087*Math.cos(a),.008,.004,.017,0,a);
        box(coal,key,1.027,p,.039,.041,.119);
        box(ivory,key,1.049,p+.038,.009,.004,.034);

        // Clipped working timetable on the assistant's side.
        box(burgundy,-1.35,.947,.93,.436,.017,.297);
        box(ivory,-1.35,.958,.93,.415,.007,.274);
        box(brass,-1.35,.967,1.059,.133,.011,.032);
        box(gold,-1.35,.974,1.049,.107,.006,.012);
        for(let i=0;i<7;i++) {
            const z=1.018-i*.033;
            box(i?mahogany:burgundy,-1.35,.962,z,.374,.002,i?.002:.01);
        }
        for(const u of [-.095,0,.117]) box(mahogany,-1.35+u,.962,.915,.002,.002,.217);
    }

    // An open observation gallery behind the driver's brass instrument panel.
    function cab(cabin) {
        const {box,drum,round,ball,solid}=cabin;
        const walnutRed='#512533', leather='#733344';
        box(walnut,0,.444,1.209,2.72+2*aisleExtra,.896,.624);
        box(oak,0,.904,1.161,2.80+2*aisleExtra,.069,.792);
        box(ink,0,1.012,1.242,2.581,.364,.136,.47);
        solid(0,1.161,2.80+2*aisleExtra,.792,1.22);
        // The backhead sits between two narrow forward windows. Mount the
        // steam gauge here so the back of the boiler isn't a blank disc.
        round(ink,0,1.051,1.514,2.04,.056,2.04,right);
        round(brass,0,1.051,1.473,1.94,.044,1.94,right);
        round(lacquer,0,1.051,1.443,1.855,.042,1.855,right);
        for(let i=-6;i<=6;i++){
            const a=i*.196;
            ball(gold,.877*Math.sin(a),1.051+.877*Math.cos(a),1.419,.056,.056,.038);
        }
        for(const s of sides) {
            const x=s*.57;
            drum(gold,x,1.379,1.375,.056,.463,.056);
            drum(brass,x,1.566,1.375,.097,.058,.097);
            drum(brass,x,1.271,1.375,.097,.058,.097);
            drum('!#ffdda1',x,1.424,1.36,.041,.234,.041);
            box(brass,s*.409,1.56,1.369,.354,.048,.051,0,0,-s*.36);
            box(gold,s*.371,1.335,1.366,.053,.39,.054);
            drum(crimson,s*.37,1.36,1.299,.177,.063,.177,right);
            drum(gold,s*.37,1.36,1.248,.078,.052,.078,right);
            box(oak,s*1.164,.433,.894,.063,.763,.039);
            for(const y of [.102,.798]) box(oak,s*.702,y,.894,.898,.054,.039);
            for(const p of [.166,.772]) box(brass,s*.68,p,.866,.791,.021,.018);
            for (let i=0;i<5;i++) box(ink,s*.686,.324+i*.054,.867,.543,.023,.018);
            box(brass,s*.697,.632,.835,.212,.029,.076);
            box(gold,s*1.06,1.502+headroom/2,1.519,.058,1.166+headroom,.067);
        }
        round(gold,0,1.569,1.366,.548,.155,.548,right);
        round(ink,0,1.569,1.267,.481,.052,.481,right);
        round('!#ffe3ac',0,1.569,1.233,.428,.026,.428,right);
        for(let i=-5;i<=5;i++) {
            const a=i*pi/7;
            box(i>3?burgundy:ink,.171*Math.sin(a),1.569+.171*Math.cos(a),1.211,.012,.046,.015,0,0,-a);
        }
        box(crimson,.042,1.618,1.189,.019,.211,.022,0,0,-.718);
        drum(coal,0,1.569,1.171,.045,.042,.045,right);
        for(let i=-3;i<=3;i++) {
            const x=i*.337, r=i?.209:.288;
            drum(gold,x,1.04,1.145,r,.08,r,right+.47);
            drum(ink,x,1.052,1.101,r*.84,.024,r*.84,right+.47);
            box(i?'!#ffdda1':glow,x,1.054,1.08,.014,r*.581,.022,.47,0,.45*i);
            if(Math.abs(i)<3) for(const t of sides) box(t>0?glow:'!#cc5337',x+t*.051,.968,.936,.052,.036,.066);
        }
        for(const s of sides) {
            // Paired couches, with a small travelling case and a reading lamp.
            box(walnut,s*1.069,.175,-2.28,.684,.35,2.55);
            box(gold,s*.72,.316,-2.28,.031,.042,2.44);
            for(const p of [-3.04,-2.28,-1.52]) {
                box(leather,s*1.062,.417,p,.677,.152,.735);
                box(leather,s*1.325,.713,p,.155,.524,.751,0,0,-s*.13);
                box('#935060',s*1.245,.908,p,.031,.038,.72);
                ball(brass,s*1.248,.649,p,.04,.058,.058);
            }
            for(const p of [-3.486,-1.077]) {
                box(walnut,s*1.06,.525,p,.724,.242,.106);
                box(oak,s*1.06,.656,p,.728,.044,.122);
            }
            solid(s*1.072,-2.28,.692,2.55,.78);
            box(walnutRed,s*1.176,.361,-3.826,.496,.715,.39);
            drum(brass,s*1.173,.993,-3.826,.033,.55,.033);
            drum(glow,s*1.173,1.28,-3.826,.264,.221,.264);
            drum(gold,s*1.173,1.4,-3.826,.284,.03,.284);
            solid(s*1.176,-3.826,.48,.39,1.43);
        }
        for(const side of sides) crewSeat(cabin,side);
        drivingDesk(cabin);
    }

    window.createMyHomeTrain = (T,scene,terrain,rail) => {
        const root=new T.Group();
        root.name='Station train';
        root.position.set(rail.centre,deck,0);
        const parts=workshop(T,root), fixtures=[], openings=[], coaches=[];
        const {box}=parts;
        for (const car of [-1,0,1]) {
            const front=car===1, z=front ? cabZ : car<0 ? -pitch/2 : pitch/2;
            const a=z-(front?cabHalf:half), b=z+(front?1.59:half);
            const entries=front ? [] : [z-doorOffset,z+doorOffset];
            runningGear(parts,z,front,rail.halfGauge);
            roof(parts,a,b);
            flooring(parts,a,b,entries);
            for (const s of sides) (front ? cabSide : wall)(parts,s,z);
            if (front) {
                vestibule(parts,z,0);
                cabFront(parts,b);
            } else {
                for(const entry of entries) {
                    const dir=Math.sign(entry-z), gate=coachDoor(entry,dir);
                    vestibule(parts,entry,dir,gate.motion);
                    coaches.push(gate);
                }
                openings.push(...entries);
                if (car<0) saloonEnd(parts, a);
                passage(parts,z+pitch/2);
            }
            // Keep seats, tableware and books to scale by moving each bank
            // of fittings out to its side wall instead of scaling the meshes.
            const cabinX=(x,p)=>!front || p< -1 ? x+Math.sign(x)*aisleExtra : x;
            const local=put=>(color,x,y,p,...shape)=>put(color,cabinX(x,p),y,z+p,...shape);
            const cabin={
                box:local(box),drum:local(parts.drum),round:local(parts.round),ball:local(parts.ball),
                solid(x,p,w,d,h) {
                    x=cabinX(x,p);
                    fixtures.push({x0:x-w/2-.26,x1:x+w/2+.26,z0:z+p-d/2-.26,z1:z+p+d/2+.26,top:deck+h});
                }
            };
            if (front) cab(cabin);
            else window.createMyHomeTrainCabins(cabin,car<0,headroom,windows);
        }
        const engine=window.createMyHomeLocomotive(T,root,parts,rail.halfGauge,railTop-deck,cabZ);
        const cabDoor=slidingCabDoor(parts,rail.centre);
        parts.finish();
        scene.add(root);
        const start=-pitch/2-half, end=cabZ+1.59;
        const eave=1.59+aisleExtra;
        terrain.overhead.push({x:rail.centre-eave,maxX:rail.centre+eave,z:start,maxZ:end,
            centerZ:0,bottom:deck+2.11+headroom,thickness:.64,slope:0});

        // Keep the top of each stair in sync with the actual treads. The
        // platform is on the -X side. Only that side has operable openings.
        const atDoor = (z,radius) => openings.some(p=>Math.abs(z-p)<radius);
        function floorAt(worldX,z) {
            const x=worldX-rail.centre+aisleExtra;
            if (worldX<rail.platformEdge || x>1.55+2*aisleExtra || z<start || z>end) return -Infinity;
            if(x< -1.21 && atDoor(z,door)) return x < -1.48 ? deck-.30 : deck-.15;
            return deck;
        }
        function blocked(worldX,y,z) {
            const x=worldX-rail.centre;
            if(x< -1.53 && x> -2.47 && coaches.some(gate=>gate.blocks(x,y,z))) return true;
            const side=Math.abs(x)-aisleExtra;
            if(side>1.88 || z<start-.32 || z>engine.nose+.26) return false;
            if(z>end-.31) return z<end+.26 ? side<1.82 : Math.abs(x)<engine.shoulder+.26;
            if(z<start+.32) return side<1.82;
            if(side>1.176) return side<1.82 && (x>0 || !atDoor(z,door-.30) || y+1.66>deck+leafHeight);
            if ((Math.abs(z)<.644 || Math.abs(z-pitch)<.644) && side>.323) return true;
            if (cabDoor.blocks(x,y,z)) return true;
            return fixtures.some(p=>x>p.x0 && x<p.x1 && z>p.z0 && z<p.z1 && y<p.top);
        }
        function doorAt(ray) {
            if(cabDoor.doorAt(ray)) return 'cab-door';
            const {origin,direction}=ray;
            let best=Infinity, target;
            for(let i=0;i<coaches.length;i++) {
                const d=coaches[i].hit(origin.x-rail.centre,origin.y-deck,origin.z,direction);
                if(d<best) { best=d; target='coach-door-'+i; }
            }
            return target;
        }
        function toggleDoor(target,now=performance.now()) {
            if(target==='cab-door') cabDoor.open(now);
            else coaches[Number(target.slice('coach-door-'.length))]?.toggle();
        }
        function updateDoor(player,dt,reducedMotion,now) {
            let changed=cabDoor.update(player,dt,reducedMotion,now);
            for(const gate of coaches) {
                if(gate.update(player.x-rail.centre,player.y,player.z,dt,reducedMotion)) changed=true;
            }
            if(changed) parts.syncDoors();
            return changed;
        }
        const bounds = new T.Box3(new T.Vector3(rail.centre-2.29,railTop-.01,start-.4),
            new T.Vector3(rail.centre+eave+.24,deck+3.2+headroom,engine.nose+.02));
        return {root,blocked,floorAt,bounds,doorAt,toggleDoor,updateDoor};
    };
})();
