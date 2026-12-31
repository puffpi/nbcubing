(() => {
    'use strict';

    window.createMyHomeWorld = ({ keyOf, noise }) => {
        const blocks = new Map();
        const heights = new Map();
        const structure = new Set();
        const details = [];
        const railColliders = [];
        const fenceSegments = [];
        const furniture = [];
        const overhead = [];
        const trees = [];
        const lights = [];
        const water = new Map();
        const mounds = [
            { x: -9.45, z: 8.45, rx: 1.46, rz: 1.45, height: .56 },
            { x: 4.2, z: -8.3, rx: 2.2, rz: 1.45, height: .58 },
        ];
        const moundHeight = (x, z) => {
            let height = 0;
            for (const mound of mounds) {
                const dx = (x - mound.x) / mound.rx, dz = (z - mound.z) / mound.rz;
                if (Math.abs(dx) >= 1 || Math.abs(dz) >= 1) continue;
                const distance = Math.max(Math.abs(dx + .12 * dz), Math.abs(dz - .18 * dx)) * .56
                    + Math.hypot(dx, dz) * .44;
                if (distance >= 1) continue;
                const rise = (1 - distance) * 3.18;
                const tier = Math.floor(rise);
                const bevel = Math.max(0, Math.min(1, (rise - tier - .52) / .40));
                height = Math.max(height, mound.height * Math.min(1, (tier + bevel) / 3));
            }
            return height;
        };
        const put = (x, y, z, type) => blocks.set(keyOf(x, y, z), type);
        const surface = (x, z) => heights.get(`${x},${z}`) ?? 1;
        const detail = (x, y, z, width, height, depth, color, rotation = 0) =>
            details.push({ x, y, z, width, height, depth, color, rotation });

        // Keep only built surfaces in the tile collision map.
        function levelTile(x, z, type, height = 1) {
            put(x, height, z, type);
            heights.set(`${x},${z}`, height);
        }

        // Each cross section gives centre, water height and half width at a
        // one-metre interval down the north spur. Shared by rock, bed and flow.
        const spring = {
            start: -47,
            sections: [
                [11.18,9.94,.84],[11.23,9.81,1.11],[11.68,9.52,1.43],
                [12.31,7.44,1.12],[12.94,6.98,1.65],[13.72,6.68,1.33],
                [14.17,5.17,1.04],[14.07,4.84,1.47],[13.94,4.56,1.19],
                [14.31,3.50,1.22],[14.83,3.13,1.39],[15,3.01,1.08]
            ],
            // The surface and the hillside sample the same cross section.
            // Monotone slopes round the falls without backflow on the shelves.
            sample(z) {
                const rows = this.sections;
                const u = Math.max(0, Math.min(rows.length-1, z-this.start));
                const i = Math.min(rows.length-2, Math.floor(u));
                const t = u-i, a = t*t*(3-2*t);
                const [x,y,w] = rows[i], [nx,ny,nw] = rows[i+1];
                const drop = y-ny;
                const before = i ? rows[i-1][1]-y : drop;
                const after = i+2<rows.length ? ny-rows[i+2][1] : drop;
                const m = 2*drop*before/(before+drop), n = 2*drop*after/(after+drop);
                const height = y-drop*a + t*(1-t)*(n*t-m*(1-t));
                const slope = 6*drop*t*(1-t) + (1-t)*(1-3*t)*m + t*(3*t-2)*n;
                const bend = .45*a+.55*t;
                return { x:x+(nx-x)*bend, y:height, w:w+(nw-w)*bend, slope,
                    foam:Math.min(1,before*.52)*(1-a)+Math.min(1,drop*.5)*a };
            },
            impact: [15,-35.16],
            // Tap the west bank above the final drop. The pond itself is
            // lower than the wheel inlet. Position triples are [x, head, z].
            race: [
                [13.92,3.124,-37.02],[13.24,3.091,-37.02],[12.59,3.025,-37.02],
                [12.28,2.974,-37.02],[11.94,2.72,-36.95],[11.32,2.53,-36.77],
                [10.56,2.39,-36.43],[9.95,2.30,-35.89],[9.62,2.24,-35.27],
                [9.5,2.207,-34.3],[9.5,2.174,-32.13],[9.39,2.143,-30.83],
                [9.15,2.12,-30.24],[8.77,2.096,-29.86],[8.31,2.082,-29.7],
                [7.74,2.074,-29.7]
            ]
        };
        // Cross sections [z, west bank, east bank] at the waterline.
        // Keep the field path, wheel race and shop foundations on dry ground.
        const sections = [
            [-36,13.42,16.43],[-34.6,12.86,17.22],[-32.6,12.41,16.12],
            [-29.9,11.14,14.02],[-27.8,10.76,14.23],[-24.3,12.02,15.68],
            [-22.7,11.89,15.17],[-20,10.24,14.53],[-18.45,10.13,14.28],
            [-16.64,10.83,13.88],[-15.15,10.23,14.37],[-12.36,8.76,15.08],
            [-10.69,9.23,14.37],[-8.32,10.54,13.63],[-5.6,10.03,12.93],
            [-2.42,9.95,13.38],[.05,10.51,13.67],[2.48,10.02,13.19],
            [5.35,7.99,12.39],[7.5,6.98,12.25],[9.33,6.94,11.31],
            [11.74,7.64,10.78],[13.2,7.36,10.91],[14,6.94,10.77]
        ];
        const start = sections[0][0], end = sections[sections.length-1][0], step = .25;
        const rows = [];
        // Hermite tangents use the real distance between sections. Add small
        // independent scallops so the inside and outside of a bend differ.
        function section(z, i) {
            const a = sections[i], b = sections[i+1];
            const p = sections[Math.max(0,i-1)], q = sections[Math.min(sections.length-1,i+2)];
            const dz = b[0]-a[0], t = (z-a[0])/dz;
            function edge(k) {
                const m = dz*(b[k]-p[k])/(b[0]-p[0]), n = dz*(q[k]-a[k])/(q[0]-a[0]);
                return a[k]+(b[k]-a[k])*t*t*(3-2*t) + t*(1-t)*(m*(1-t)-n*t);
            }
            const left = edge(1) + .104*Math.sin(2.09*z) + .044*Math.sin(4.41*z);
            const right = edge(2) + .118*Math.cos(1.86*z) + .052*Math.sin(3.21*z);
            return { z, left, right };
        }
        for (let z=start,i=0; z<=end; z+=step) {
            while (i<sections.length-2 && z>sections[i+1][0]) i++;
            rows.push(section(z,i));
        }
        // Positive inside the stream. Terrain, water, shallows and plants
        // all use this same shoreline. The coarse map only locates nearby water.
        const river = {
            rows, start, end, step, level: 1.52,
            depth(x, row) {
                return Math.min(x-row.left, row.right-x);
            }
        };
        for (let z=start; z<end; z++) {
            const row=rows[(z+.5-start)/step];
            for (let x=Math.floor(row.left); x<row.right; x++) {
                if (river.depth(x+.5,row)>0) water.set(`${x},${z}`, { x, z, y:river.level, river:true });
            }
        }

        // The river opens into a sheltered eastern inlet. Signed distances
        // share the same waterline for the floor, walking, plants and ripples.
        const pavilion = {
            x:-1, z:32, postX:2.84, postZ:2.74, postHeight:2.59, table:1.8,
            // Shallow, overlapping cedar courses like the original garden shelter.
            roof:Array.from({length:9},(_,i)=>({
                z:(i-4)*.7, y:3.02-(i-4)**2*.019, width:6.56, depth:.78, thickness:.16
            })),
            // Local chair centres and facing, leaving the near side open.
            chairs:[
                [-1.41,-.49,Math.PI/2],[-1.5,.49,Math.PI/2],
                [1.48,-.49,-Math.PI/2],[1.41,.49,-Math.PI/2],
                [-.49,1.41,Math.PI],[.49,1.5,Math.PI]
            ]
        };
        const mouth = rows[rows.length-1];
        const join = (a,b,k) => Math.max(a,b) + Math.max(0,k-Math.abs(a-b))**2 / (4*k);
        const lake = {
            west:-25, east:22, north:river.end, south:46, step:.5,
            depth(x,z) {
                const u=x+.82*Math.sin(.43*z+.11*x)+.23*Math.sin(.96*z);
                const v=z+.56*Math.cos(.58*x-.14*z)+.29*Math.sin(1.07*x+.37*z);
                const bowl=13*(1-Math.hypot((u+.4)/19.6,(v-30.6)/13));
                const bay=8.3*(1-Math.hypot((u+12.5)/9.65,(v-27.75)/8.3));
                const t=z-mouth.z;
                const bend=.86*Math.sin(t*.49);
                const inlet=Math.min(x-mouth.left+bend+.04*t,mouth.right-x-bend+.13*t,22-z);
                const waterline=join(join(bowl,bay,2.5),inlet,2.25);
                // A wooded spit breaks up the long southern shore opposite the inlet.
                const spit=3.5*(Math.hypot((u+12.6)/3.85,(v-40.95)/4.72)-1);
                const island=6.28*(Math.hypot((x-pavilion.x)/7.31,(z-pavilion.z)/6.28)-1)
                    +.26*Math.sin(1.24*x+.45*z)+.21*Math.cos(1.36*z-.41*x);
                return Math.min(-join(-waterline,-spit,1.56),island);
            }
        };
        for (let z=lake.north; z<lake.south; z++) for (let x=lake.west; x<lake.east; x++) {
            if (lake.depth(x+.5,z+.5)>0) water.set(`${x},${z}`, {x,z,y:river.level,lake:true});
        }

        // The two footbridges share a gently cambered timber deck. Its
        // continuous walking surface follows the tops of the individual planks.
        const bridges = [];
        function bridge(start, end, z, halfWidth, rise, bays) {
            const length=end-start;
            const deck=x=>2.02 + rise*4*(x-start)*(end-x)/(length*length);
            bridges.push({start,end,z,halfWidth,deck});
            const beam=(a,ya,b,yb,offset,h,d,color)=>{
                details.push({x:(a+b)/2,y:(ya+yb)/2,z:z+offset,width:Math.hypot(b-a,yb-ya)+.003,
                    height:h,depth:d,color,tilt:Math.atan2(yb-ya,b-a)});
            };
            const boards=['#aa784e','#bb885a','#b88151','#b47b4f','#c18d60'];
            const count=Math.round(length/.245), pitch=length/count;
            for (let i=0; i<count; i++) {
                const a=start+i*pitch, b=a+pitch, x=(a+b)/2;
                const tint=boards[Math.floor(noise(i,56,bays)*boards.length)];
                beam(a+.006,deck(a)-.063,b-.006,deck(b)-.063,0,.126,halfWidth*2+.12,tint);
                for (const side of [-1,1]) detail(x,deck(x),z+side*(halfWidth-.31),.032,.012,.033,'#665442');
            }
            const timber='#734732', bronze='#b48047', iron='#374347';
            for (const side of [-1,1]) {
                const offset=side*(halfWidth-.095), rail=z+offset;
                railColliders.push({x:start,z:rail-.094,maxX:end,maxZ:rail+.094,deck});
                const spacing=(length-.48)/bays;
                for (let i=0; i<=bays; i++) {
                    const x=start+.24+i*spacing, y=deck(x), terminal=i===0 || i===bays;
                    const cap=(h,w,t,color)=>detail(x,y+h,rail,w,t,w,color);
                    if (i) {
                        const a=x-spacing, u=deck(a);
                        const run=(r,h,d,col)=>beam(a,u+r,x,y+r,offset,h,d,col);
                        run(-.216,.188,.196,'#573e30');
                        run(-.088,.098,.238,'#835637');
                        run(.196,.092,.093,timber);
                        run(.824,.118,.145,'#7b4931');
                        run(.904,.056,.183,'#cc945f');
                        // Two pieces of the lattice pass on opposite faces.
                        beam(a,u+.21,x,y+.81,offset-.034,.079,.059,'#a96e47');
                        beam(a,u+.81,x,y+.21,offset+.034,.079,.059,'#a96e47');
                    }
                    const w=terminal ? .215:.146;
                    cap(.396,w,1.174,timber);
                    cap(.064,w+.055,.134,iron);
                    cap(.786,w+.026,.054,bronze);
                    cap(.997,w+.076,.071,iron);
                    cap(1.042,w+.029,.034,bronze);
                    if (!terminal) continue;
                    const foot=x+(i===0 ? .42:-.42);
                    detail(foot,1.44,rail,.71,.83,.55,'#767771');
                    detail(foot,1.83,rail,.87,.142,.66,'#a39e89');
                    const toe=x+(i===0?1.55:-1.55);
                    beam(foot,1.51,toe,deck(toe)-.22,offset,.144,.146,timber);
                    cap(1.108,.305,.075,iron);
                    lights.push({x,y:y+1.283,z:rail,width:.206,height:.28,depth:.206,color:'#ffe099',bridgeLight:true});
                    for (const dx of [-.108,.108]) for (const dz of [-.108,.108])
                        detail(x+dx,y+1.28,rail+dz,.024,.303,.024,iron);
                    cap(1.439,.346,.059,iron);
                    cap(1.491,.249,.063,'#4a5554');
                    cap(1.541,.116,.044,bronze);
                }
            }
        }
        bridge(5.92,13.36,7.5,1.46,.35,5);
        bridge(9.06,15.82,-19.75,1.18,.285,4);

        // Same jamb and stair screen as build_my_home_house.py. The temporary
        // shell uses these slabs too, keeping the stairwell and entrance open.
        const stairEdge = -4.25, loftEdge = -.92, loftCentre = (stairEdge + loftEdge) / 2;
        const house = { x: -6, y: 2, z: -2, slabs: [
            [loftCentre,2.9,-.71,loftEdge-stairEdge,7.22,.2],
            [-5.045,2.9,-3.50,1.59,1.64,.2], [-5.045,2.9,2.375,1.59,1.05,.2]
        ] };
        for (let dx = -6; dx < 4; dx++) {
            for (let dz = -5; dz < (dx < 1 ? 5 : 3); dz++) {
                levelTile(house.x + dx, house.z + dz, 'plank');
            }
        }
        const ticketOffice = { x:20.2, z:-6.6, rear:-2.604, floor:2.213 };
        // The stairwell stays open above the entire flight. Walk a continuous
        // incline across the tread noses to keep eye height steady on descent.
        const stairHeight = (x, z, feet) => {
            // Step onto the rear stone tread, then the flush timber sill.
            if (Math.abs(x-ticketOffice.x) < 2.04) {
                const dz = z-ticketOffice.z;
                if (dz >= ticketOffice.rear-.18 && dz <= 2.7) return ticketOffice.floor;
                if (Math.abs(x-ticketOffice.x) < .713 && dz >= ticketOffice.rear-.77 && dz < ticketOffice.rear)
                    return dz >= ticketOffice.rear-.593 ? 2.176 : 2;
            }
            const u = x - house.x, v = z - house.z;
            if (u < -5.9 || u > -4.25 || v < -2.8 || v > 1.85) return -Infinity;
            // Walk beneath the bridge without snapping up onto the last steps.
            if (v < -1.93 && feet < house.y + 2) return -Infinity;
            return house.y + 3 * Math.min(1, (1.85 - v) / 4.2);
        };

        const collision = (x, z, width, depth, height) => furniture.push({
            x: x - width / 2, maxX: x + width / 2, z: z - depth / 2, maxZ: z + depth / 2, height
        });
        // Finite slabs follow the roof pitches without closing off the space beneath them.
        const cover = (x, y, z, width, depth, thickness, slope = 0, slopeX = 0) => overhead.push({
            x: x - width / 2, maxX: x + width / 2, z: z - depth / 2, maxZ: z + depth / 2,
            bottom: y - thickness / 2, thickness, centerZ: z, centerX: x, slope, slopeX
        });
        cover(ticketOffice.x,5.045,ticketOffice.z,3.914,5.295,.1);
        cover(ticketOffice.x,4.755,ticketOffice.z+ticketOffice.rear,1.34,.337,.57);
        // Local coordinates match the loft, door opening and fittings in build_my_home_house.py.
        for (const [x, z, width, depth, height] of [
            [-5.9,-.75,.20,7.50,5.62], [3.9,-.75,.20,7.50,4.18], [-1,-4.4,10,.20,6.2],
            [-3.46,2.90,5.08,.2,5.6], [2.46,2.90,3.08,.2,4.4], [-4.25,-.075,.10,3.67,4.0],
            [2.02,-3.26,2.79,1.17,2.08], [1.84,-1.98,.75,.68,1.22], [3.02,1.24,1.23,2.27,1.29],
            [3.36,-.44,.57,.55,2.26], [1.56,1.24,.73,1.5,.49],
            [-2.19,-3.86,2.59,.88,1.01], [-.46,-3.86,.84,.88,2.29],
            [-2.02,-.92,2.44,.9,1.03], [-2.02,-.13,1.62,.46,.77],
            // Hinged door, vanity and WC. The floor above spans this alcove.
            [-3.56,-3.79,.15,1.04,2.8], [-3.56,-2.11,.15,.36,2.8], [-4.68,-1.984,2.34,.104,2.32],
            [-5.367,-2.86,.67,1.36,1.16], [-4.405,-3.85,.39,.58,.50], [-4.66,-4.20,2.08,.20,1.14],
            [-5.58,4.64,.16,.16,2.7], [-3.46,3.50,2.7,.64,.56]
        ]) collision(house.x + x, house.z + z, width, depth, height);
        for (const [x, y, z, width, depth, thickness] of [
            ...house.slabs, [loftEdge,3.51,-.75,.09,7.4,1.02],
            [-5.1,3.51,1.85,1.7,.08,1.02], [-4.25,3.21,-2.15,.10,.52,1.58],
            [-4.68,2.354,-3.133,2.324,2.346,.115], [-3.56,2.494,-2.803,.15,1.08,.633],
            [loftCentre,3.58,-2.87,1.53,2.31,1.16], [loftCentre,4.06,-4.21,2.96,.135,2.1],
            [loftCentre-1.103,3.51,-3.864,.54,.61,.25], [loftCentre+1.103,3.51,-3.864,.54,.61,.25],
            [loftCentre,3.28,2.28,3.04,.68,.56],
            [-5.23,4.037,2.37,.86,.80,2.026],
            [0,4.03,2.90,1.85,.2,2.86],
            [-2.4,2.82,3.96,7.1,2.12,.18]
        ]) cover(house.x+x,house.y+y,house.z+z,width,depth,thickness);
        cover(house.x-4.25,house.y+6.29,house.z-.6,4.5,8.9,.22,0,.36);
        cover(house.x+1.25,house.y+5.54,house.z-.6,6.5,8.9,.22,0,-.48);

        // Shop fittings use local [x, z, width, depth, height]. Share their
        // footprints with the storefront, counter picking and line-of-sight tests.
        const shop = {
            x: 5.65, y: 2, z: -3.2, bounds: [2.22, -7.05, 9.08, -.40], top: 6.98,
            roof: { peak: 4.74, half: 3.38, slope: .49, depth: 5.98, z: -.81 },
            walls: [[0, -3.32, 5.96, .20, 3.4]],
            counter: [0, -.92, 3.16, .84, 1.63],
            shelves: [0, -2.95, 5.42, .54, 2.48],
            displays: [], planters: []
        };
        for (let x = 2; x <= 8; x++) for (let z = -7; z <= 1; z++) levelTile(x, z, z < -1 ? 'stone' : 'sand');
        for (const s of [-1, 1]) {
            shop.walls.push([s * 2.88, -.81, .2, 5.02, 3.4], [s * 1.99, 1.7, 1.98, .24, 2.85]);
            shop.displays.push([s * 1.99, 1.26, 1.65, .64, 1.18]);
            shop.planters.push([s * 1.99, 2.10, 1.48, .56, .54]);
            const { half, peak, slope, depth, z } = shop.roof;
            cover(shop.x + s * half / 2, shop.y + peak - half * slope / 2, shop.z + z,
                half, depth, .23, 0, -s * slope);
        }
        for (const [x, z, w, d, h] of [...shop.walls, shop.counter, shop.shelves, ...shop.displays, ...shop.planters]) {
            collision(shop.x + x, shop.z + z, w, d, h);
        }
        cover(shop.x, shop.y + 2.75, shop.z + 1.7, 5.96, .24, .54);
        cover(shop.x, shop.y + 2.68, shop.z + 2.28, 6.04, 1.02, .09, -.28);
        cover(shop.x, shop.y + 2.465, shop.z + 2.78, 6.04, .05, .16);

        const fountain = { x: 1.05, y: 2, z: 4.68 };
        for (let x = -2; x <= 4; x++) for (let z = 2; z <= 7; z++) {
            if (Math.hypot(x + .5 - fountain.x, z + .5 - fountain.z) < 3.1) levelTile(x, z, 'stone');
        }
        // Basin rim and waterline are sampled separately by the water controller.
        collision(fountain.x, fountain.z, .65, .65, 1.15);

        function tree(x, z, height, kind) {
            const top = surface(Math.floor(x), Math.floor(z));
            if (top == null) return;
            trees.push({ x, y: top + 1 + moundHeight(x, z), z, height, kind, seed: noise(Math.round(x * 10), 25, Math.round(z * 10)) });
            collision(x, z, .59, .59, top + height - 1);
        }

        // A low timber walk on piles leaves the island channel open.
        const boardwalk = {
            x:pavilion.x, start:16.18, end:pavilion.z-4.86, halfWidth:1.07, top:2.025,
            contains(x,z,margin=0) {
                return z>=this.start-margin && z<=this.end+margin && Math.abs(x-this.x)<=this.halfWidth;
            }
        };
        const { x:mid, start:near, end:far, halfWidth:w, top } = boardwalk;
        const length=far-near, pitch=length/48, center=(near+far)*.5;
        const planks=['#bf9268','#b98559','#b98b63','#c09366','#ac805a'];
        for (let i=0; i<48; i++) {
            const z=near+(i+.5)*pitch;
            detail(mid,top-.055,z,w*2,.11,pitch-.008,planks[Math.floor(noise(i,29,4)*planks.length)]);
        }
        for (const sign of [-1,1]) {
            const x=mid+sign*(w-.098);
            railColliders.push({x:x-.095,z:near+.12,maxX:x+.095,maxZ:far-.12,deck:()=>top});
            detail(x,top-.203,center,.18,.193,length,'#614432');
            detail(x,top+.112,center,.11,.134,length-.3,'#77513b');
            detail(x,top+.832,center,.145,.098,length-.3,'#70452e');
            detail(x,top+.894,center,.157,.032,length-.3,'#d5a673');
            for (const h of [.37,.61]) detail(x,top+h,center,.033,.032,length-.34,'#6c6756');
            for (let j=0; j<=6; j++) {
                const z=near+.21+(length-.42)*j/6;
                const cap=(y,width,h,c)=>detail(x,top+y,z,width,h,width,c);
                cap(-.81,.2,2.05,'#5d453a');
                cap(.49,.142,.91,'#825336');
                cap(.154,.183,.075,'#394349');
                cap(.958,.193,.054,'#473b30');
                if (j!==0 && j!==6) continue;
                cap(1.012,.224,.064,'#946439');
                lights.push({x,y:top+1.156,z,width:.183,height:.23,depth:.183,color:'#ffe0a3',bridgeLight:true});
                cap(1.29,.255,.046,'#433f39');
                cap(1.327,.163,.032,'#9a693b');
            }
        }

        const {x:px,z:pz,postX,postZ,postHeight,chairs,table}=pavilion;
        for (const side of [-1,1]) for (const end of [-1,1]) {
            collision(px+side*postX,pz+end*postZ,.4,.4,postHeight);
        }
        // Share the visible roof profile with rain, snow and jump clearance.
        for (const row of pavilion.roof) {
            cover(px,2+row.y,pz+row.z,row.width,row.depth,row.thickness);
        }
        pavilion.lamp={x:px,y:3.009,z:pz,width:.177,height:.23,depth:.177,color:'#fff1cb'};
        lights.push(pavilion.lamp);
        collision(px,pz,table,table,.784);
        for (const [x,z] of chairs) collision(px+x,pz+z,.65,.65,.93);

        const ranch = {
            x: -28.5, z: -.75, bounds: [-40, -15.5, -17, 13.5], top: 6.1,
            feeder: { x: -23.55, y: 2, z: 6.25 },
            stable: { x: -29, z: -13.42, posts: [-6, -3, 0, 3, 6] },
            pens: [
                { kind: 'horse', outline: [[-37.75,-15],[-20.25,-15],[-20.25,-6.2],[-21.6,-4.68],[-36.65,-4.68],[-37.75,-6.5]],
                    fallen: [[-35.74,-8.64,1.52],[-31.66,-8.59,4.69],[-27.62,-8.58,1.56],[-23.55,-8.65,4.77]],
                    animals: [[-34.85,-6.36],[-27.12,-6.42],[-22.38,-10.82],[-31.52,-10.71],
                        [-30.95,-6.48],[-22.96,-6.42],[-26.49,-10.71],[-35.44,-10.81]] },
                { kind: 'sheep', outline: [[-39.3,-.63],[-37.75,-2.86],[-30.1,-2.86],[-28.25,-1.3],[-28.6,1.36],[-30,2.62],[-37.8,2.58],[-39.3,1.1]],
                    fallen: [[-37.04,.04,1.51],[-34.48,.17,4.78],[-32.37,.03,1.62],[-30.05,-.08,4.76]],
                    animals: [[-32.49,-1.26],[-35.2,1.43],[-37.32,-1.27],[-29.98,1.16],
                        [-34.67,-1.07],[-32.58,1.33],[-37.28,1.37],[-30.29,-1.48]] },
                { kind: 'pig', outline: [[-38.4,6.78],[-36.55,5.52],[-30.52,5.66],[-28.3,7.4],[-28.58,11.9],[-31.35,13.16],[-37.11,12.51],[-38.73,10.52]],
                    fallen: [[-36.83,9.12,1.66],[-34.27,9.31,4.76],[-31.91,9.16,1.42],[-29.84,9.68,3.23]],
                    animals: [[-32.23,7.28],[-30.19,7.73],[-36.57,7.23],[-34.36,11.19],
                        [-30.17,11.39],[-36.81,10.97],[-32.03,11.38],[-34.43,7.07]] },
                { kind: 'chicken', outline: [[-25.9,-2.43],[-22.2,-3.03],[-18.7,-2.76],[-17.47,-.29],[-18.08,1.55],[-20.32,2.67],[-25.35,2.24]],
                    fallen: [[-23.56,.11,1.39],[-19.66,1.45,1.01],[-21.45,-.03,3.28],[-18.93,-1.41,2.96]],
                    animals: [[-24.52,1.21],[-20.09,-.46],[-22.42,-.34],[-21.29,1.45],
                        [-24.96,-.83],[-18.72,.24],[-21.62,-1.87],[-22.81,1.41]] }
            ]
        };
        collision(ranch.feeder.x, ranch.feeder.z - .08, 1.95, 1.88, 2.5);

        function fence(x, z, ex, ez) {
            const dx = ex - x, dz = ez - z;
            const length = Math.hypot(dx, dz);
            const angle = -Math.atan2(dz, dx);
            for (const y of [2.36, 2.76]) detail((x + ex) / 2, y, (z + ez) / 2, length + .15, .105, .138, '#ac815c', angle);
            const steps = Math.ceil(length / 1.65);
            for (let i = 0; i < steps; i++) {
                const t = i / steps;
                const px = x + dx * t, pz = z + dz * t;
                detail(px, 2.48, pz, .20, .96, .21, '#7f6049', angle);
                detail(px, 2.98, pz, .275, .12, .26, '#cba176', angle);
                if (i === 0) detail(px, 2.08, pz, .30, .16, .29, '#87887b');
            }
            fenceSegments.push({ x, z, dx, dz, lengthSquared: length * length });
        }
        for (const { outline } of ranch.pens) outline.forEach(([x, z], i) => {
            fence(x, z, ...outline[(i + 1) % outline.length]);
        });

        for (const [x, z, color] of [[-33.9, -2.38, '#ae9066'], [-33.2, 12.5, '#9d7b55'], [-19.94, -2.33, '#b79665']]) {
            detail(x, 2.18, z, 1.18, .34, .6, color);
            detail(x, 2.37, z, 1.09, .045, .51, '#d6bc7b');
            for(const side of [-1,1]) {
                detail(x,2.35,z+side*.287,1.2,.17,.064,'#8a6446');
                detail(x+side*.37,2.19,z,.101,.33,.628,'#6a5d50');
            }
            for(let i=0;i<18;i++) {
                const u=noise(i,5,x), v=noise(i,8,z);
                detail(x+u-.5,2.395,z+(v-.5)*.39,.081,.023+.039*u,.055,i%2?'#c69b53':'#edcf84',v*3);
            }
            for (const side of [-1, 1]) detail(x + side * .60, 2.31, z, .096, .23, .69, '#806b53');
            collision(x,z,1.27,.64,.4);
        }
        for (const [x, z, w, d] of [[-33.25, 9.1, 2.94, 1.58], [-34.08, 9.38, 1.71, 1.52], [-32.01, 9.31, 1.12, 1.18]]) {
            detail(x, 2.012, z, w, .038, d, '#887763');
        }
        detail(-23.45, 2.55, -2.13, 1.52, .98, 1.0, '#af8a65');
        // Planked henhouse with staggered shingles and a short cleated ramp.
        for (const side of [-1,1]) {
            for (let i=0; i<6; i++) {
                detail(-23.45+side*.764, 2.55, -2.55+i*.169, .027,.94,.156, i%2?'#b38a62':'#c39b72');
            }
            for (let i=0; i<3; i++) {
                detail(-23.45+side*(.355+.168*i), 2.55,-1.621,.153,.92,.035,i%2?'#bd9165':'#c39a6e');
            }
            detail(-23.45+side*.746,2.55,-1.61,.085,1,.079,'#715346');
            detail(-23.45+side*.295,2.46,-1.574,.069,.69,.066,'#886043');
            detail(-23.45+side*.68,2.18,-2.13,.15,.26,1.13,'#725342');
        }
        detail(-23.45,2.806,-1.57,.69,.077,.09,'#79553a');
        for (let row=0;row<5;row++) {
            const y=3.052+row*.069, z=-1.61-row*.263;
            detail(-23.45,y,z,1.77,.12,.30,'#785c48');
            for(let i=0;i<8;i++) detail(-24.22+.22*i,y+.064,z,.215,.051,.304,
                (row+i)%3 ? '#8e614c':'#a27459');
        }
        for (let i=0; i<4; i++) detail(-23.45,2.214,-1.55+.16*i,.56,.035,.037,'#714e39');
        detail(-23.45, 2.42, -1.606, .52, .61, .04, '#5f5445');
        detail(-23.45, 2.17, -1.32, .58, .068, .61, '#a48260');
        collision(-23.45,-2.13,1.69,1.18,1.23);
        for (const [x, y, z] of [[-35.42, 2.22, -2.41], [-36.01, 2.22, -2.35], [-35.75, 2.66, -2.38], [-25.5, 2.22, 6.9]]) {
            detail(x, y, z, .57, .43, .60, '#c6a56c');
            for (const strap of [-.16, .16]) detail(x + strap, y, z + .303, .035, .42, .028, '#9d835b');
            collision(x,z,.57,.60,y-1.78);
        }

        const stable = ranch.stable;
        collision(stable.x,stable.z-1.38,12.1,.2,2.5);
        collision(stable.x-4.5,stable.z,1.4,1.84,1.1);
        // The trough rim and recessed water share the water controller.
        for (const post of stable.posts) collision(stable.x+post,stable.z+1.24,.3,.3,2.66);
        for (const side of [-1,1]) {
            collision(stable.x+side*6,stable.z-.08,.14,2.64,1.19);
            cover(stable.x,5.18,stable.z+side*.99,12.94,1.98,.17,-.44*side);
        }
        collision(0,-29.7,2.2,1.4,2);
        for (const [x, z, height, kind] of [
            [-13.82, -2.85, 4.65, 'oak'], [-6.55, -8.55, 5.05, 'birch'], [6.6, -9.84, 5.20, 'pine'], [14.35, -6.0, 4.40, 'maple'],
            [-15.1, -6.6, 4.8, 'birch'], [-15.1, 8.6, 3.4, 'maple'], [-13.6, 10.65, 4.35, 'oak'],
            [-8.7, -29.3, 4.3, 'maple'], [-4.4, -32.3, 4.4, 'pine'], [3.5, -31.9, 3.7, 'birch'], [8.35, -26.95, 3.8, 'oak'],
            [15.1, -1.8, 4.3, 'oak'], [22.1, -12.4, 5.0, 'pine'], [21.2, 7.1, 4.5, 'maple'], [37.4, 5.65, 4.6, 'birch'],
            [pavilion.x-5.54,pavilion.z-.59,3.89,'maple'], [pavilion.x+5.74,pavilion.z+.15,4.22,'oak'],
            [3.95,15.1,4.2,'birch'], [-6.7,16.6,4.38,'pine']
        ]) tree(x, z, height, kind);

        function outcrop(x, z, scale) {
            const y = surface(Math.floor(x), Math.floor(z)) + 1;
            if (!Number.isFinite(y)) return;
            const pieces = [
                [0, .22, 0, 1.38, .48, .94, '#7b8980'], [-.35, .47, -.17, .61, .31, .64, '#8f9b87'],
                [.12, .52, -.17, .56, .43, .72, '#859485'], [.32, .29, .46, .71, .28, .38, '#6d827a'],
                [-.02, .75, -.22, .37, .095, .47, '#879367'], [.66, .13, -.38, .37, .23, .42, '#859384']
            ];
            for (const [dx, dy, dz, w, h, depth, color] of pieces) {
                detail(x + dx * scale, y + dy * scale, z + dz * scale, w * scale, h * scale, depth * scale, color);
            }
            if (y === 2) furniture.push({ x: x - .48 * scale, maxX: x + .57 * scale,
                z: z - .51 * scale, maxZ: z + .52 * scale, height: .64 * scale });
        }
        for (const [x, z, scale] of [
            [-14.65, -5.4, .83], [-14.3, 8.1, .71], [-8.6, 8.4, 1.11], [-9.95, 8.8, .57],
            [1.4, 9.9, .91], [5.26, 9.99, .69], [14.83, .62, .79], [7.51, -10.2, 1.05],
            [38.2, 6.4, 1.15], [20.1, 7.85, .9],
            [-9.2, -24.7, .81], [8.75, -23.6, 1.16]
        ]) outcrop(x, z, scale);

        const spawn = { x: house.x + .02, y: 2.01, z: house.z + 7.2, yaw: 0, pitch: 0, vy: 0, grounded: false };
        return {
            blocks, structure, details, railColliders, fenceSegments, furniture, overhead, lights, water: [...water.values()], spring, river, lake, bridges, boardwalk,
            house, stairHeight, spawn, ranch, shop, ticketOffice, fountain, trees, pavilion, mounds, moundHeight
        };
    };
})();
