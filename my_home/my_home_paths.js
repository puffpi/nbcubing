(() => {
    'use strict';

    // A turned iron shaft, brass collars and a four-pane lantern with a
    // rolled copper roof. The existing emissive panes are lit by my_home_daylight.js.
    function streetLamps(T,sites) {
        const xyz=[], colors=[], tint=new T.Color();
        const iron='#303039', lip='#51515a', brass='#bf8c4f', bronze='#82512f', stone='#887c71';
        function triangle(a,b,c,tone) {
            xyz.push(...a,...b,...c);
            tint.set(tone).convertSRGBToLinear();
            for(let i=0;i<3;i++) colors.push(tint.r,tint.g,tint.b);
        }
        // The tint of each ring belongs to the band directly below it.
        function turning(n,profile,x=0,z=0) {
            let prev, radius;
            for(const [y,r,tone] of profile) {
                const ring=Array.from({length:n},(_,j)=>{
                    const angle=(j+.5)*2*Math.PI/n;
                    return [x+r*Math.cos(angle),y,z+r*Math.sin(angle)];
                });
                if(prev) for(let j=0;j<n;j++) {
                    const k=(j+1)%n;
                    if(r) triangle(prev[j],ring[j],ring[k],tone);
                    if(radius) triangle(prev[j],ring[k],prev[k],tone);
                }
                prev=ring;
                radius=r;
            }
        }
        turning(8,[[0,.19],[.096,.19,stone],[.137,.153,'#b4a28a'],[.138,.127,stone],
            [.165,.13,iron],[.192,.105,lip],[.39,.098,iron],[.422,.108,brass],[.454,.094,bronze],
            [.56,.067,lip],[.59,.073,brass],[.62,.061,bronze],[2.10,.046,iron],
            [2.127,.061,brass],[2.17,.052,bronze],[2.218,.076,lip],[2.248,.078,brass],
            [2.316,.059,iron],[2.372,.093,lip],[2.393,.103,brass]]);
        turning(4,[[2.385,.132],[2.449,.264,iron],[2.473,.298,lip],[2.494,.298,brass],
            [2.496,0,bronze]]);
        for(const sx of [-1,1]) for(const sz of [-1,1]) {
            turning(4,[[2.494,.024],[2.524,.025,brass],[2.858,.019,iron],[2.926,.032,brass]],
                sx*.156,sz*.156);
        }
        // A narrow transom leaves the main panes clear.
        for(const y of [2.537,2.842]) turning(4,[[y,.239],[y+.014,.239,bronze]]);
        turning(4,[[2.904,0],[2.914,.262,iron],[2.955,.355,lip],[2.974,.355,brass],
            [3.012,.249,bronze],[3.108,.125,'#995a36'],[3.134,.117,brass],[3.136,0,iron]]);
        turning(8,[[3.13,.068],[3.163,.068,iron],[3.19,.028,brass],[3.237,.054,bronze],
            [3.263,.048,brass],[3.318,0,'#d3a15e']]);
        const geo=new T.BufferGeometry();
        geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
        geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
        geo.computeVertexNormals();
        const finish=new T.MeshStandardMaterial({vertexColors:true,roughness:.57,metalness:.16});
        const mesh=new T.InstancedMesh(geo,finish,sites.length), pose=new T.Matrix4();
        sites.forEach(({x,z},i)=>mesh.setMatrixAt(i,pose.makeTranslation(x,2,z)));
        mesh.castShadow=mesh.receiveShadow=true;
        mesh.frustumCulled=false;
        mesh.name='Wayside lanterns';
        return mesh;
    }

    // One distance mask for the meadow shader and the roadside plantings.
    // The paths curve around the clearings and straighten on the stream bridge.
    window.createMyHomePaths = (THREE, terrain) => {
        const map = document.createElement('canvas');
        map.width = map.height = 1024;
        const paint = map.getContext('2d');
        const units = map.width / 96;
        paint.fillStyle = 'black';
        paint.fillRect(0, 0, map.width, map.height);
        paint.translate(map.width / 2, map.height / 2);
        paint.scale(units, units);
        paint.lineJoin = paint.lineCap = 'round';
        // At a fork keep the strongest coverage, including where two verges overlap.
        paint.globalCompositeOperation = 'lighten';
        const routes = [];
        // Each lamp anchor specifies the fraction along the trail and preferred verge.
        function trail(width, points, lamps=[]) {
            const curve = new THREE.CatmullRomCurve3(points.map(([x,z]) => new THREE.Vector3(x,0,z)));
            routes.push({ width, curve, lamps });
            const steps = curve.getPoints(Math.ceil(curve.getLength() * 2));
            paint.beginPath();
            for (const p of steps) paint.lineTo(p.x, p.z);
            for (let layer=0; layer<7; layer++) {
                const brightness = 36 + 36*layer;
                paint.strokeStyle = 'rgb('+brightness+','+brightness+','+brightness+')';
                paint.lineWidth = width + .68 - layer * .214;
                paint.stroke();
            }
        }
        // Keep one through path between the pens and a short spur to the stable.
        trail(2.68, [[1,4.8],[-5.9,4.63],[-11.3,6.44],[-15.8,5.53],[-19.6,4.35],[-27.1,4.1]], [[.15,1],[.47,-1],[.68,1],[.93,1]]);
        trail(1.65, [[-27.1,4.1],[-31.8,4.04],[-35.97,4.21]]);
        trail(1.62, [[-27.1,4.1],[-27.05,.14],[-27.8,-3.68]]);
        // The station steps are on the village side, directly across the footbridge.
        trail(2.4, [[2.65,5.26],[5.8,7.44],[10,7.5],[13.5,7.48],[17.45,4.96],[20.82,1.25],[23.75,0]], [[.07,-1],[.594,1],[.72,-1]]);
        // The ticket window faces the passage between the lodge and platform.
        trail(1.6, [[21.14,.97],[22.68,-1.93],[23.56,-4.2],[23.67,-7.56]]);
        trail(1.44, [[20.82,1.25],[20.2,-1.7],[20.2,-3.06]]);
        const {boardwalk:walk,pavilion}=terrain;
        trail(2.06, [[-.29,6.26],[.15,10.5],[-1.15,13.56],[walk.x,walk.start],
            [walk.x,walk.end],[pavilion.x,pavilion.z-2.94]], [[.22,1]]);
        trail(2.35, [[.18,3.04],[.03,-1.31],[-.17,-6.35],[-1.54,-10.42],[.83,-15.73],[.1,-20.49],[0,-28.52]], [[.34,1],[.49,-1]]);
        // The headland path crosses the brook and joins the ticket-office walk.
        trail(1.66, [[-7.64,-20.03],[-3.76,-19.16],[.21,-19.37],[4.23,-19.47],[7.56,-19.93],
            [9.05,-19.75],[12.4,-19.75],[15.8,-19.75],[18.09,-18.39],[18.16,-14.68],
            [16.82,-10.48],[16.59,-6.27],[17.35,-3.11],[20.2,-1.7]], [[.04,-1],[.295,-1],[.758,1]]);
        trail(1.8, [[2,3.5],[4.79,1.12],[5.65,-.34]], [[.24,-1]]);

        trail(1.65, [[-6,3.15],[-6,4.68]]);

        const data = paint.getImageData(0,0,map.width,map.height).data;
        const texture = new THREE.CanvasTexture(map);
        texture.flipY = false;
        function onPath(x,z) {
            if (Math.abs(x) >= 48 || Math.abs(z) >= 48) return false;
            return data[4 * (Math.floor((z+48)*units)*map.width + Math.floor((x+48)*units))] > 28;
        }

        // Irregular gravel and small verge flowers share the existing static batches.
        const detail = (x,y,z,width,height,depth,color,rotation=0) =>
            terrain.details.push({ x,y,z,width,height,depth,color,rotation });
        const wet = new Set(terrain.water.map(p=>p.x+','+p.z));
        const blocked = (x,z) => walk.contains(x,z) ||
            terrain.bridges.some(b=>x>=b.start && x<=b.end && Math.abs(z-b.z)<b.halfWidth+.08) ||
            terrain.blocks.has(Math.floor(x)+',1,'+Math.floor(z)) || wet.has(Math.floor(x)+','+Math.floor(z));
        const seed = n => {
            const q = Math.sin(n * 76.171 + .217) * 4258.124;
            return q - Math.floor(q);
        };
        for (const {width,curve} of routes) {
            const count = Math.ceil(curve.getLength() * 1.25);
            for (let i=1; i<count; i++) {
                const t = (i-.6*seed(i))/count;
                const p = curve.getPointAt(t), tangent = curve.getTangentAt(t);
                const offset = (seed(3*i)<.5 ? -1 : 1) * width * (.2 + seed(i+7)*.38);
                const x = p.x + offset*tangent.z, z = p.z - offset*tangent.x;
                if (blocked(x,z)) continue;
                const angle = Math.atan2(tangent.x,tangent.z)+.87*seed(i+18);
                detail(x,2.01,z,.084+.15*seed(i+91),.035,.14+.32*seed(i+64),
                    i%3 ? '#b9a488' : '#dcc7a0',angle);
            }
        }
        // Timber fingerposts with copper caps. Follow the arms with two short colliders each.
        const signs=[[-10.75,4.38,-.24],[3.41,9.12,.5],[-1.74,-17.7,-.32],[16.28,3.98,.39]];
        for (const [x,z,yaw] of signs) {
            terrain.furniture.push({x:x-.125,maxX:x+.125,z:z-.125,maxZ:z+.125,height:1.69});
            detail(x,2.79,z,.125,1.58,.13,'#71573f',yaw);
            detail(x,3.63,z,.19,.117,.19,'#47595a',yaw);
            detail(x,2.14,z,.25,.28,.25,'#818479',yaw);
            for (const side of [-1,1]) {
                const turn = yaw + side*.34;
                const y = 3.22+side*.154;
                const plank = (t,dy,w,h,d,col) => detail(x+side*t*Math.cos(turn), y+dy,
                    z-side*t*Math.sin(turn),w,h,d,col,turn);
                for (const t of [.27,.72]) {
                    const cx=x+side*t*Math.cos(turn), cz=z-side*t*Math.sin(turn);
                    const c=Math.abs(Math.cos(turn)), s=Math.abs(Math.sin(turn));
                    const w=.24*c+.075*s, d=.24*s+.075*c;
                    terrain.furniture.push({x:cx-w,maxX:cx+w,z:cz-d,maxZ:cz+d,height:y-2+.112});
                }
                plank(.32,0,1.03,.225,.15,side>0?'#975b39':'#567467');
                for(let j=0;j<4;j++) plank(.85+j*.033,0,.038,.214-j*.05,.14,side>0?'#975b39':'#567467');
                plank(.35,0,.38,.034,.158,'#f8dfae');
            }
        }
        // Locate the foot of each lamp on the real shoulder. Keep a player's
        // clearance around the pedestal even at a bend or an intersecting trail.
        const sites=[];
        function clear(x,z) {
            if(x>19.5 || (x>-12.5 && x<-1.5 && z>-7 && z<3.82)) return false;
            if(Math.abs(x)<8.2 && z<-20.6 || terrain.moundHeight(x,z)>0) return false;
            for(const dx of [-.46,0,.46]) for(const dz of [-.46,0,.46]) {
                if(onPath(x+dx,z+dz) || blocked(x+dx,z+dz)) return false;
            }
            if(sites.some(p=>Math.hypot(x-p.x,z-p.z)<4.6)) return false;
            if(signs.some(([a,b])=>Math.hypot(x-a,z-b)<1.21)) return false;
            if(terrain.trees.some(p=>Math.hypot(x-p.x,z-p.z)<1.55)) return false;
            if(terrain.furniture.some(p=>x>p.x-.57 && x<p.maxX+.57 && z>p.z-.57 && z<p.maxZ+.57)) return false;
            for(const {x:a,z:b,dx,dz,lengthSquared} of terrain.fenceSegments) {
                const t=THREE.MathUtils.clamp(((x-a)*dx+(z-b)*dz)/lengthSquared,0,1);
                if(Math.hypot(x-a-dx*t,z-b-dz*t)<.78) return false;
            }
            return true;
        }
        for(const {width,curve,lamps} of routes) for(const [t,side] of lamps) {
            // Pick a nearby free patch on the opposite verge if needed.
            findSite: for(const sign of [side,-side]) for(const shift of [0,.64,-.64,1.28,-1.28]) {
                const u=t+shift/curve.getLength();
                if(u<0 || u>1) continue;
                const p=curve.getPointAt(u), dir=curve.getTangentAt(u);
                const setback=sign*(width*.5+.92);
                const x=p.x+setback*dir.z, z=p.z-setback*dir.x;
                if(!clear(x,z)) continue;
                sites.push({x,z});
                terrain.lights.push({x,y:4.7,z,width:.312,height:.42,depth:.312,color:'#f3d599',street:true});
                terrain.furniture.push({x:x-.18,maxX:x+.18,z:z-.18,maxZ:z+.18,height:3.318});
                break findSite;
            }
        }
        return { texture, onPath, streetLamps:streetLamps(THREE,sites) };
    };
})();
