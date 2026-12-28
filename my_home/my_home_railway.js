(() => {
    'use strict';

    // One alignment drives the two rails, the sleeper normals, the cut through
    // the foothills and the clearances used by planting and walking.
    // The widened aisle goes away from the platform edge. Keep wheel
    // centres, sleepers and the two tunnel bores on this same alignment.
    const platformEdge = 30.7, centre = platformEdge + 2.11, halfGauge = .915;
    const platformHalf = 15, straight = 29.2, mouth = 40, spring = 4.85, radius = 2.49, cornice = 8.35;
    const ramp = (lo, hi, t) => {
        t = Math.max(0, Math.min(1, (t-lo)/(hi-lo)));
        return t*t*(3-2*t);
    };
    const portalX = z => z < 0 ? 26 : 36;
    const straightEnd = z => z < 0 ? 17.5 : straight;
    const alignment = z => centre + (portalX(z) - centre) * ramp(straightEnd(z), mouth-1, Math.abs(z));
    const clearance = (x,z) => Math.abs(x - alignment(z));

    function terrainHeight(x, z, original, noise) {
        if (x < 12) return original;
        const depth = Math.abs(z) - mouth;
        const lateral = Math.abs(x - portalX(z));
        const offset = clearance(x,z);
        // The flat formation widens into the forecourt at the station.
        const flat = Math.min(ramp(2.7, 7, offset),
            ramp(platformHalf+.5, platformHalf+5, Math.max(Math.abs(z), Math.abs(x-28))));
        // Blend back to the uncut mountain beyond the tunnel entrance.
        let height = 2 + (original-2)*Math.max(flat, ramp(1, 10, depth));
        if (depth < -11 || depth > 32 || lateral >= 19) return height;
        // A raised spur carries the existing mountain over the tunnel roof.
        // Snap the first row to the coping so there is no gap at the seam.
        const fold = noise(.16*x,.17*z);
        const side = ramp(4, 12, lateral);
        const cliff = ramp(-side*(4+6*fold), 1+side*2, depth);
        const shoulder = 1-ramp(8, 17+2*fold, lateral);
        const crag = 3.4 + 7.2*fold + 2.8*noise(.47*x,.3*z);
        const ridge = (cornice-2 + ramp(1,11,depth)*crag) * (1-ramp(16,32,depth));
        height = Math.max(height, 2 + ridge*cliff*shoulder);
        if (lateral <= 4 && depth <= 1) return depth === 1 ? cornice : 2;
        return height;
    }

    // Only the eight cells behind each masonry face are opened. The rest of
    // the hillside remains continuous above the tunnel lining.
    function portalCell(x,z) {
        const center = portalX(z);
        return (z === mouth || z === -mouth-1) && x >= center-4 && x < center+4;
    }
    function reserved(x,z,pad) {
        return x >= 16 && ((z>platformHalf && z<straight+3 && clearance(x,z)<5+pad) ||
            (x > 17.5-pad && x < 30.8+pad && Math.abs(z)<platformHalf+.25+pad) ||
            (Math.abs(z)<mouth+2 && clearance(x,z) < (Math.abs(z)>mouth-4 ? 5.4 : 2.2)+pad));
    }
    // The new curves extend just beyond the valley's normal walking radius.
    // Only the cut and the shallow entrance to each bore are walkable there.
    const entryDepth = 2.55;
    function onApproach(x,feet,z) {
        return feet < cornice-.15 && Math.abs(z) <= mouth+entryDepth && clearance(x,z) <= radius-.27;
    }
    function floorAt(x, z, feet, natural) {
        if (x < 21) return natural;
        if (Math.abs(z)<=platformHalf && x>=25 && x<=platformEdge) return 2.62;
        if (Math.abs(z)<=2 && x>=23.5 && x<25) return 2 + .155*(1+Math.floor((x-23.5)/.375));
        const d = Math.abs(z)-mouth, u = clearance(x,z);
        if (d >= -.64 && d < 11 && u <= 4.45 && feet < cornice-.15) {
            // Allow a short look inside, with no exit through the mountain.
            if (u > radius-.27 || d > entryDepth) return cornice;
            natural = 2;
        }
        if (d > 3 || u > 1.91) return natural;
        return Math.max(natural, 2.207 - .207*ramp(1.21,1.91,u));
    }

    window.createMyHomeRailway = (THREE, scene, terrain) => {
        const root = new THREE.Group();
        root.name = 'Valley railway';
        const positions = [], shades = [], indices = [];
        const tint = new THREE.Color();
        let seed = 32356;
        const random = () => ((seed = Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
        const box = (x,y,z,width,height,depth,color,rotation=0) =>
            terrain.details.push({x,y,z,width,height,depth,color,rotation});
        function quad(a,b,c,d,color,shade=1) {
            const v = positions.length/3;
            positions.push(...a,...b,...c,...d);
            tint.set(color).convertSRGBToLinear().multiplyScalar(shade);
            for (let i=0;i<4;i++) shades.push(tint.r,tint.g,tint.b);
            indices.push(v,v+1,v+2, v,v+2,v+3);
        }
        function frame(z) {
            const x = alignment(z);
            const turn = Math.atan2(alignment(z+.01)-alignment(z-.01),.02);
            const dx = Math.cos(turn), dz = -Math.sin(turn);
            return {x,z,turn,at:(u,y)=>[x+u*dx,y,z+u*dz]};
        }
        // Project both profiles on the normal, so the gauge is constant in the bends.
        const profile = [[-.09,2.135],[-.09,2.15],[-.03,2.15],[-.03,2.174],
            [-.054,2.174],[-.054,2.207],[.054,2.207],[.054,2.174],[.03,2.174],[.03,2.15],[.09,2.15],[.09,2.135]];
        const tiePalette = ['#695241','#775e49','#765743','#58473b'];
        const ballast = ['#928d82','#706e69','#827d78','#87857d','#78746b','#99938a'];
        const depthShade = z => .008 + .992*(1-ramp(mouth-.5,mouth+6,Math.abs(z)));
        const darken = (color, k) => k === 1 ? color : tint.set(color).convertSRGBToLinear()
            .multiplyScalar(k).convertLinearToSRGB().getHex();
        function sleeper({at,turn,z}) {
            const fade = depthShade(z);
            box(...at(0,2.098),2.83,.092,.235,darken(tiePalette[Math.floor(random()*4)],fade),turn);
            for (const side of [-1,1]) {
                box(...at(side*halfGauge,2.146),.39,.019,.205,darken('#453d34',fade),turn);
                if (fade > .35) for (const key of [-1,1]) {
                    box(...at(side*halfGauge+key*.146,2.167),.055,.034,.078,'#876f55',turn);
                }
            }
        }
        function bedRow(f) {
            const row = [];
            for (let i=-8;i<=8;i++) {
                const edge = Math.abs(i)===8;
                const x = i*.201 + (random()-.5)*.068 + (edge ? Math.sign(i)*(.14+random()*.13) : 0);
                row.push(f.at(x,edge ? 1.988 : 2.064+random()*.026));
            }
            return row;
        }
        const trackEnd = mouth + 11;
        let prev = frame(-trackEnd), lastBed = bedRow(prev), travelled = 0;
        for (let n=1;n<=trackEnd*8;n++) {
            const f = frame(-trackEnd+n*.25), row = bedRow(f), fade = depthShade(f.z);
            for (let i=1;i<row.length;i++) quad(lastBed[i-1],row[i-1],row[i],lastBed[i],
                ballast[Math.floor(random()*ballast.length)],fade);
            travelled += Math.hypot(f.x-prev.x,f.z-prev.z);
            if (travelled >= .63) {
                sleeper(frame(f.z-(travelled-.63)*Math.cos(f.turn)));
                travelled -= .63;
            }
            for (const side of [-1,1]) {
                const u = side*halfGauge;
                for (let i=1;i<profile.length;i++) {
                    const [a,y] = profile[i-1], [b,h] = profile[i];
                    quad(prev.at(u+a,y),f.at(u+a,y),f.at(u+b,h),prev.at(u+b,h),
                        i===6 ? '#cbd2d0' : i===5 || i===7 ? '#788184' : '#694837',fade);
                }
            }
            prev = f;
            lastBed = row;
        }

        const archStone = ['#ae9f8a','#c2b5a1','#b8ad9d','#a99c8d'];
        function tunnel(sign) {
            const cx=portalX(sign);
            const point=(x,y,d)=>[cx+x,y,sign*(mouth+d)];
            const block=(x,y,d,w,h,t,color)=>box(...point(x,y,d),w,h,t,color);
            const arc=(a,r,d)=>point(Math.cos(a)*r,spring+Math.sin(a)*r,d);
            const face='#766e66', stone='#90887a';
            // The vertical spandrels, semicircular intrados and dark barrel are
            // real surfaces. There is no landscape plane across the opening.
            quad(point(-4,cornice,-.4),point(-4,cornice,1.04),point(4,cornice,1.04),point(4,cornice,-.4),stone);
            quad(point(-radius,2,0),point(-radius,2,11.1),point(radius,2,11.1),point(radius,2,0),'#423a34');
            for (const side of [-1,1]) {
                const s = side*radius;
                quad(point(s,2,-.32),point(side*4,2,-.32),point(side*4,cornice,-.32),point(s,cornice,-.32),face);
                quad(point(side*4,2,-.32),point(side*4,2,1),point(side*4,cornice,1),point(side*4,cornice,-.32),face);
                // Return the jamb into the lining, including the joints between stones.
                const joint = s + side*.012;
                quad(point(joint,2,-.57),point(s,2,0),point(s,spring,0),point(joint,spring,-.57),face,.67);
                // Stepped wing walls hold back the cut, with a lighter coping.
                for (let i=0;i<5;i++) {
                    const height=5.58-i*.92;
                    const off=side*(4.02+i*.32), depth=.06-i*.60;
                    block(off,2+height/2,depth,.59,height,.72,stone);
                    block(off,2+height,depth,.70,.15,.79,'#b4b09f');
                }
                for (let i=0;i<12;i++) {
                    const h=.515, y=2.25+i*h;
                    const inner = i<6 ? radius+.53 : Math.sqrt(Math.max(0,(radius+.53)**2-(y-spring-h*.51)**2));
                    const span = 4-inner;
                    const pieces = Math.ceil(span/1.03);
                    for (let j=0;j<pieces;j++) block(side*(inner+span*(j+.5)/pieces),y,-.34,
                        span/pieces-.018,h-.018,.096,random()>.45?'#90908a':'#848680');
                }
                block(side*3.76,5.09,-.423,.45,6.18,.38,'#847f75');
                block(side*3.76,2.46,-.51,.68,.92,.49,'#726e66');
                for (let i=0;i<6;i++) block(side*(radius+.25),2+(i+.5)*(spring-2)/6,-.376,
                    .5,(spring-2)/6-.019,.44,archStone[i%4]);
                block(side*(radius+.25),spring,-.41,.75,.175,.61,'#c7bda8');
            }
            const voussoirs=19;
            for (let i=0;i<voussoirs;i++) {
                const start=i*Math.PI/voussoirs, end=(i+1)*Math.PI/voussoirs;
                const a=start+.004, b=end-.004;
                const key=i===9, r=radius+(key ? .67 : .52), front=key?-.70:-.589;
                const shade=key?'#e0cba4':archStone[i%4];
                quad(arc(start,radius,-.32),arc(end,radius,-.32),
                    point(radius*Math.cos(end),cornice,-.32),point(radius*Math.cos(start),cornice,-.32),face);
                quad(arc(a,radius,front),arc(b,radius,front),arc(b,r,front),arc(a,r,front),shade);
                quad(arc(a,r,front),arc(b,r,front),arc(b,r,-.31),arc(a,r,-.31),shade,.84);
                quad(arc(start,radius,-.60),arc(end,radius,-.60),arc(end,radius,0),arc(start,radius,0),shade,.60);
            }
            block(0,8.13,-.175,8.65,.28,.99,'#aba28e');
            block(0,8.33,-.08,8.83,.16,1.073,'#6e7777');
            
            // Recessed barrel segments fade into shade. The outer terrain
            // continues across the roof while rails and ties run inside.
            for (let k=0;k<13;k++) {
                const d=k*.9, next=d+.901, value=.005+.58*(1-ramp(-1,5.8,d));
                const lining=k%3===0?'#665f55':'#847c70';
                for (const side of [-radius,radius]) {
                    quad(point(side,2,d),point(side,2,next),point(side,spring,next),point(side,spring,d),lining,value);
                }
                for (let i=0;i<voussoirs;i++) {
                    const a=i*Math.PI/voussoirs,b=(i+1)*Math.PI/voussoirs;
                    quad(arc(a,radius,d),arc(a,radius,next),arc(b,radius,next),arc(b,radius,d),lining,value);
                }
            }
            block(0,4.71,11.15,2*radius+.05,5.56,.1,'#050505');
            terrain.overhead.push({x:cx-radius,maxX:cx+radius,z:sign*mouth+(sign<0?-11:0),
                maxZ:sign*mouth+(sign>0?11:0),bottom:spring+radius-.1,thickness:.42,centerZ:sign*mouth,slope:0});
            for (const side of [-1,1]) {
                block(side*3.274,5.18,-.59,.36,.56,.26,'#3b4645');
                block(side*3.274,5.51,-.68,.52,.12,.53,'#464e47');
                terrain.lights.push({x:cx+side*3.274,y:5.19,z:sign*(mouth-.78),
                    width:.28,height:.42,depth:.21,color:'#ffd98f'});
            }
        }
        for (const side of [-1,1]) tunnel(side);

        // Slender, two-aspect signal heads on the far side of the line.
        for (const sign of [-1,1]) {
            const [x,,z] = frame(sign*(straightEnd(sign)+1.6)).at(2.68,2);
            box(x,2.24,z,.54,.48,.54,'#8b877b');
            box(x,3.67,z,.14,2.7,.145,'#354342');
            for (let i=0;i<3;i++) box(x,2.77+.52*i,z,.15,.225,.15,'#eee9d9');
            box(x,5.15,z,.53,1.04,.23,'#283435');
            terrain.furniture.push({ x:x-.27,maxX:x+.27,z:z-.27,maxZ:z+.27,height:3.68 });
            for (const y of [4.94,5.36]) {
                box(x,y+.167,z-sign*.17,.43,.043,.32,'#243330');
                box(x,y,z-sign*.13,.28,.28,.053,'#15201f');
                // An octagonal lens with a reflective centre.
                const lens=y>5?'#ff5643':'#295046';
                const p=j=>[x+.123*Math.cos(j*Math.PI/4),y+.123*Math.sin(j*Math.PI/4),z-sign*.172];
                for (let i=1;i<7;i+=2) quad(p(0),p(i),p(i+1),p(i+2),lens,y>5?1.85:1);
            }
        }
        const geo=new THREE.BufferGeometry();
        geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
        geo.setAttribute('color',new THREE.Float32BufferAttribute(shades,3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        const mesh=new THREE.Mesh(geo,new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide}));
        mesh.name='Twin portals and permanent way';
        mesh.receiveShadow=true;
        root.add(mesh);
        scene.add(root);
        return {root,centre,platformEdge,platformHalf,halfGauge,mouth,straight,straightEnd,terrainHeight,portalCell,reserved,floorAt,onApproach};
    };
})();
