(() => {
    // Shared finishes on the canopy, ticket office and station furniture.
    const roofSheet = '#414959', standingSeam = '#606674', ridge = '#2b303b';
    const cladding = '#583b30', battens = '#754e38', lacquer = '#642b32';
    const leather = '#78363b', iron = '#323139', brass = '#ad8652';

    // Shared artwork for the enamel signs, clock dials and moving hands.
    // No font download, external texture or timer is needed for the station.
    function stationSigns(T, root, {x:officeX,z:officeZ}) {
        const canvas = document.createElement('canvas');
        canvas.width = 1024;
        canvas.height = 512;
        const ctx = canvas.getContext('2d');
        const lettering = '#f8eddb', gilt = '#d9b67b';
        const title = [0, 0, 768, 208], clock = [776, 0, 248, 248];
        const ticket = [0, 220, 432, 120];

        function frame([x, y, w, h]) {
            ctx.fillStyle = lacquer;
            ctx.fillRect(x, y, w, h);
            ctx.strokeStyle = gilt;
            ctx.lineWidth = 4;
            ctx.strokeRect(x + 7, y + 7, w - 14, h - 14);
            ctx.lineWidth = 1.5;
            ctx.strokeRect(x + 15, y + 15, w - 30, h - 30);
            for (const cx of [x+26, x+w-26]) {
                for (const cy of [y+26, y+h-26]) disk(cx, cy, 4, gilt);
            }
        }
        function text(value, x, y, size, color = lettering) {
            ctx.fillStyle = color;
            ctx.font = 'bold ' + size + 'px "Microsoft YaHei", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(value, x, y);
        }
        function disk(x, y, radius, color) {
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, Math.PI * 2);
            ctx.fill();
        }
        function polygon(points, color) {
            ctx.fillStyle = color;
            ctx.beginPath();
            for (const [x, y] of points) ctx.lineTo(x, y);
            ctx.closePath();
            ctx.fill();
        }
        [title, ticket].forEach(frame);
        text('山 谷 站', 384, 103, 100);
        for (const x of [112, 656]) {
            disk(x + 31, 86, 14, gilt);
            polygon([[x-66, 131], [x-8, 69], [x+26, 109], [x+42, 92], [x+69, 131]], lettering);
            polygon([[x-50, 132], [x-10, 92], [x-16, 117], [x+2, 109], [x+23, 132]], lacquer);
        }
        // A punched ticket on the separate kiosk, without another wordmark.
        ctx.fillStyle = lettering;
        ctx.fillRect(144,247,144,66);
        for (const x of [144,288]) disk(x,280,11,lacquer);
        for (let i=0;i<5;i++) disk(244,256+i*12,3,lacquer);
        ctx.fillStyle = lacquer;
        ctx.fillRect(171,269,55,6);
        ctx.fillRect(171,282,36,6);

        ctx.save();
        ctx.translate(900, 124);
        disk(0, 0, 124, lettering);
        for (let i = 0; i < 60; i++) {
            ctx.fillStyle = ridge;
            ctx.fillRect(i % 5 ? -1 : -2.5, -115, i % 5 ? 2 : 5, i % 5 ? 6 : 14);
            ctx.rotate(Math.PI / 30);
        }
        for (let n = 1; n <= 12; n++) {
            const a = Math.PI * n / 6;
            text(n, 83 * Math.sin(a), -83 * Math.cos(a) + 2, 25, ridge);
        }
        ctx.restore();

        const vertices = [], uvs = [], indices = [], dials = [];
        // Reserve solid colours for the 3D hands, keeping the atlas immutable.
        for (const [x, color] of [[480, ridge], [544, lacquer], [608, brass]]) {
            ctx.fillStyle = color;
            ctx.fillRect(x, 288, 48, 48);
        }
        // Local +U follows the reader's right hand, for both sides of a sign.
        function place(rect, x, y, z, w, h, nx, nz) {
            const [left, top, width, height] = rect;
            const start = vertices.length / 3;
            const point = (u, v) => {
                vertices.push(x + nz * u * w, y + v * h, z - nx * u * w);
                uvs.push((left + width / 2 + u * (width - 2)) / canvas.width,
                    1 - (top + height / 2 - v * (height - 2)) / canvas.height);
            };
            if (rect === clock) {
                dials.push({ x, y, z, w, nx, nz });
                point(0, 0);
                for (let i = 0; i < 40; i++) {
                    point(.5 * Math.cos(i * Math.PI / 20), .5 * Math.sin(i * Math.PI / 20));
                    indices.push(start, start + 1 + i, start + 1 + (i+1) % 40);
                }
            } else {
                point(-.5, -.5); point(.5, -.5); point(.5, .5); point(-.5, .5);
                indices.push(start, start+1, start+2, start, start+2, start+3);
            }
        }
        place(title, 27.13 - 2.942, 6.08, 0, 3.06, .83, -1, 0);
        for (const s of [-1, 1]) {
            place(ticket, officeX + s * 2.112, 4.817, officeZ, 1.66, .46, s, 0);
        }
        place(clock, officeX - 2.195, 5.85, officeZ, .94, .94, -1, 0);
        place(ticket, officeX, 4.817, officeZ+2.731, 1.66, .46, 0, 1);

        // Only the exterior clock on the ticket-office gable remains.
        const hands = [];
        function hand(dial, period, length, halfWidth, depth, inkX) {
            const start = vertices.length / 3;
            const profile = [[-halfWidth, -.055], [halfWidth, -.055],
                [halfWidth, length-.055], [0, length], [-halfWidth, length-.055]];
            for (let i = 0; i < profile.length; i++) {
                vertices.push(0, 0, 0);
                uvs.push(inkX / canvas.width, 1 - 312 / canvas.height);
            }
            indices.push(start, start+1, start+2, start, start+2, start+3, start, start+3, start+4);
            hands.push({ dial, start, profile, period, depth });
        }
        for (const dial of dials) {
            hand(dial, 720, .254, .023, .008, 504);
            hand(dial, 60, .387, .014, .016, 568);
            const { x, y, z, w, nx, nz } = dial;
            place([616, 296, 32, 32], x+nx*.024, y, z+nz*.024, .054*w, .054*w, nx, nz);
        }
        const geometry = new T.BufferGeometry();
        const positions = new T.Float32BufferAttribute(vertices, 3).setUsage(T.DynamicDrawUsage);
        geometry.setAttribute('position', positions);
        let lastMinute;
        root.userData.setHour = hour => {
            if (!Number.isFinite(hour)) return;
            const minute = Math.floor(hour * 60 + 1e-6);
            if (minute === lastMinute) return;
            lastMinute = minute;
            for (const { dial, start, profile, period, depth } of hands) {
                const { x, y, z, w, nx, nz } = dial;
                const angle = minute * Math.PI * 2 / period;
                const sin = Math.sin(angle), cos = Math.cos(angle);
                for (let i = 0; i < profile.length; i++) {
                    const [u, v] = profile[i];
                    const right = w * (u*cos + v*sin), up = w * (v*cos - u*sin);
                    positions.setXYZ(start+i, x+nz*right+nx*depth, y+up, z-nx*right+nz*depth);
                }
            }
            positions.needsUpdate = true;
        };
        root.userData.setHour(0);
        geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();
        const map = new T.CanvasTexture(canvas);
        map.encoding = T.sRGBEncoding;
        const enamel = new T.MeshLambertMaterial({ map, emissive: '#34322e', emissiveMap: map });
        root.add(new T.Mesh(geometry, enamel));
    }

    // One transparent mesh for all three service windows. Leave the centre of
    // the sill open so tickets can actually pass underneath the glass.
    function serviceWindows(T,root,box,{x:officeX,z:officeZ}) {
        const vertices=[],uvs=[],indices=[];
        const sill=3.10, top=4.556, opening=.37, lip=3.55;
        function screen(x,z,nx,nz,half) {
            // In-plane distances are measured along the counter, facing the clerk.
            function pane(left,right,bottom,upper) {
                const i=vertices.length/3;
                for (const [u,y] of [[left,bottom],[right,bottom],[right,upper],[left,upper]]) {
                    vertices.push(x+nz*u,y,z-nx*u);
                    uvs.push(.5+u/(2*half),(y-sill)/(top-sill));
                }
                indices.push(i,i+1,i+2,i,i+2,i+3);
            }
            const trim=(paint,u,y,w,h,d)=>box(paint,x+nz*u,y,z-nx*u,nx?d:w,h,nx?w:d);
            pane(-half,half,lip,top);
            for (const s of [-1,1]) {
                pane(s<0?-half:opening,s<0?-opening:half,sill,lip);
                trim(iron,s*half,(sill+top)/2,.042,top-sill,.067);
                trim(iron,s*(half+opening)/2,sill+.02,half-opening,.046,.071);
                trim(brass,s*opening,(sill+lip)/2,.034,lip-sill,.057);
            }
            trim(iron,0,top-.018,half*2,.046,.062);
            trim(brass,0,lip,opening*2+.034,.034,.057);
            trim(iron,0,sill+.009,opening*2,.018,.465);
            trim(brass,0,sill+.02,opening*2-.031,.008,.414);
        }
        for (const s of [-1,1]) screen(officeX+s*2.015,officeZ,s,0,1.799);
        screen(officeX,officeZ+2.641,0,1,1.304);
        const geometry=new T.BufferGeometry();
        geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
        geometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();
        // A soft sky sheen keeps the panes legible without a reflection pass.
        const canvas=document.createElement('canvas');
        canvas.width=256; canvas.height=128;
        const ctx=canvas.getContext('2d');
        const sheen=ctx.createLinearGradient(0,0,229,110);
        for (const [offset,alpha] of [[0,.26],[.18,.18],[.185,.32],[.28,.28],[.285,.15],
            [.315,.16],[.318,.26],[.34,.25],[.344,.14],[.78,.21],[1,.3]]) {
            sheen.addColorStop(offset,'rgba(179,210,229,'+alpha+')');
        }
        ctx.fillStyle=sheen;
        ctx.fillRect(0,0,canvas.width,canvas.height);
        const map=new T.CanvasTexture(canvas);
        map.encoding=T.sRGBEncoding;
        const glass=new T.Mesh(geometry,new T.MeshPhongMaterial({
            map,side:T.DoubleSide,transparent:true,depthWrite:false,shininess:80,specular:0x141414
        }));
        glass.name='Ticket office glazing';
        root.add(glass);
    }

    window.createMyHomeStation = (T, scene, terrain, platformHalf) => {
        const root = new T.Group();
        root.name = '山谷站';
        scene.add(root);
        const wood = '#56382d', beam = '#724a35', bark = '#3b2825', oak = '#a36d46';
        const plaster = '#d9c9b1', cream = '#ecddc5', slate = '#686363', stone = '#948879';
        const sides = [-1, 1], deck = 2.62;
        const boxes = [], drums = [];
        const box = (...piece) => boxes.push(piece);
        const drum = (...piece) => drums.push(piece);
        // The collision list stores the top relative to the valley ground.
        function block(x, z, w, d, top) {
            terrain.furniture.push({ x: x - w/2, maxX: x + w/2, z: z - d/2, maxZ: z + d/2,
                height: top - 2 });
        }
        function light(x, y, z, width, height, depth, color, street = false) {
            terrain.lights.push({ x, y, z, width, height, depth, color, street });
        }
        // A beam along a pitched line in the YZ plane. Slabs use exactly the
        // same endpoints for the rain shelter map and head clearance test.
        function pitch(color, x, w, h, z0, y0, z1, y1, roof = false) {
            const rise = y1 - y0, run = z1 - z0;
            const slope = rise / run, y = (y0 + y1) / 2, z = (z0 + z1) / 2;
            const angle = -Math.atan(slope);
            box(color, x, y, z, w, h, Math.hypot(rise, run), angle);
            if (roof) {
                const thickness = h / Math.cos(angle);
                terrain.overhead.push({ x: x - w/2, maxX: x + w/2,
                    z: Math.min(z0, z1), maxZ: Math.max(z0, z1), centerZ: z,
                    bottom: y - thickness/2, thickness, slope });
            }
        }

        // Courses of fieldstone and sandstone pavers.
        box('#716860', 27.85, 2.276, 0, 5.64, .56, platformHalf*2-.06);
        const rock = ['#948a7f', '#9c9287', '#887d73', '#a3988b'];
        const tiles = ['#afa496', '#a79e93', '#ada699', '#a59a8d', '#b4ab9e'];
        for (const side of sides) {
            for (let row = 0; row < 2; row++) {
                for (let i = 0; i < platformHalf*2 + row; i++) {
                    const a = Math.max(0, i - .5*row), b = Math.min(platformHalf*2, i + 1 - .5*row);
                    box(rock[(i+row)%4], 27.85 + side*2.795, 2.14 + row*.266,
                        (a+b)*.5 - platformHalf, .105, .254, b-a-.018);
                }
            }
            for (let i = 0; i < 6; i++) {
                box(rock[i%4], 25.475 + i*.95, 2.27, side*(platformHalf-.054), .934, .52, .1);
            }
        }
        for (let row = 0; row < platformHalf*2; row++) {
            for (let col = 0; col < 5; col++) {
                box(tiles[(row*3 + col + Math.floor(row/3)) % 5], 25.48 + col*.96,
                    2.58, row - platformHalf + .5, .951, .08, .991);
            }
            box('#c3b6a4', 30.25, 2.566, row - platformHalf + .5, .898, .108, .99);
            box('#c4913b', 29.99, 2.624, row - platformHalf + .5, .288, .009, .99);
            for (let i = 0; i < 6; i++) {
                box('#e3ad55', 29.99, 2.634, row - platformHalf + .085 + i/6, .2, .013, .046);
            }
            box(cream, 30.64, 2.627, row - platformHalf + .5, .11, .014, .992);
        }
        for (let step = 0; step < 4; step++) {
            const x = 23.5 + (step+.5) * .375, h = .155 * (step + 1);
            box(stone, x, 2 + (h-.048)/2, 0, .375, h-.048, 4);
            box('#c6b9a7', x, 2 + h-.024, 0, .38, .048, 4.01);
        }
        for (const s of sides) {
            for (const i of [0, 1]) {
                const x = 23.69 + 1.125*i;
                box(iron, x, 2.55 + .45*i, 2.065*s, .105, 1.07, .105);
                box(brass, x, 3.09 + .45*i, 2.065*s, .145, .072, .145);
            }
            box(wood, 24.26, 3.32, 2.065*s, 1.49, .095, .14, 0, 0, .392);
            block(24.26, 2.065*s, 1.4, .11, 3.61);
        }

        // Two deep eaves flank a taller gable over the approach stairs.
        // The open timber trusses keep the central path clear.
        for (const s of sides) {
            pitch(roofSheet, 27.13, 6.06, .144, 0, 7.52, s*2.93, 6.44, true);
            pitch(roofSheet, 27.43, 5.46, .133, s*2.55, 6.36, s*11.10, 5.92, true);
            for (let i = 0; i <= 14; i++) {
                pitch(standingSeam, 24.16 + i*.424, .041, .04, 0, 7.60, s*2.93, 6.52);
                pitch(standingSeam, 24.775 + i*.379, .04, .04, s*2.55, 6.43, s*11.10, 5.99);
            }
            for (const side of sides) {
                const x = 27.13 + side*3.005;
                pitch(wood, x, .16, .21, 0, 7.45, s*2.96, 6.36);
                pitch(brass, x + side*.087, .023, .067, 0, 7.43, s*2.96, 6.34);
                pitch(wood, 27.43 + side*2.66, .17, .172, s*2.56, 6.28, s*11.12, 5.84);
                for (const z of [2.59, 6.62, 10.65]) {
                    const px = 27.43 + side*1.77, pz = s*z;
                    const top = 6.24 - (z-2.59)*.052;
                    box(slate, px, deck + .14, pz, .44, .28, .44);
                    box(stone, px, deck + .31, pz, .39, .066, .39);
                    box(wood, px, (top + deck)/2, pz, .211, top-deck, .211);
                    for (const y of [deck+.39, top-.33]) box(brass, px, y, pz, .24, .064, .24);
                    box(beam, px, top-.165, pz, .318, .25, .302);
                    for (const d of sides) {
                        box(beam, px+d*.363, top-.46, pz, 1.044, .133, .124, 0, 0, d*.738);
                    }
                    pitch(wood, px, .118, .116, pz, top-.812,
                        pz + s*(z < 3 ? 1 : -1)*.793, top-.12);
                    block(px, pz, .39, .39, top);
                }
                pitch(beam, 27.43+side*1.77, .17, .18, s*2.5, 6.205, s*11.08, 5.765);
                const edge = 27.13 + side*2.84;
                pitch(beam, edge, .136, .135, 0, 7.23, s*2.59, 6.35);
                pitch(beam, edge, .127, .118, s*.53, 6.42, s*1.31, 6.84);
                box(iron, edge, 6.49, s*1.07, .073, .45, .049);
            }
            box(wood, 27.13, 6.337, s*2.79, 6.09, .205, .17);
            box(beam, 27.43, 5.80, s*11.01, 5.513, .193, .199);
            box(brass, 27.43, 5.818, s*11.116, 5.38, .042, .023);
            for (const z of [2.59, 4.605, 6.62, 8.635, 10.65]) {
                box(wood, 27.43, 6.20 - (z-2.59)*.052, s*z, 5.23, .142, .133);
            }
            const end = 27.13 + s*2.84;
            box(wood, end, 6.39, 0, .141, .162, 5.62);
            box(wood, end, 6.881, 0, .156, 1.02, .16);
            box(brass, end, 6.69, 0, .182, .079, .18);
            if (s < 0) {
                box(bark, end, 6.08, 0, .171, .925, 3.17);
                // A narrow bronze drip cap stops short of the open sides.
                box(brass, end-.05, 6.546, 0, .209, .036, 3.21);
            }
        }
        box(ridge, 27.13, 7.61, 0, 6.26, .161, .209);
        for (const s of sides) {
            box(brass, 27.13 + s*3.10, 7.61, 0, .10, .185, .238);
        }
        // The central aisle is walkable. Use the same walls and fittings
        // to block both movement and picking the rear door through a counter.
        const triangles = [], officeStart = terrain.furniture.length;
        const {x,z,rear:rearOffset,floor} = terrain.ticketOffice;
        box(stone, x, 2.075, z, 4.074, .15, 5.407);
        box(wood, x, 2.17, z, 4.01, .063, 5.34);
        for (let i = -6; i <= 6; i++) {
            box(i%2 ? '#936543' : '#9c6c4c', x+i*.295, 2.193, z, .291, .04, 5.24);
        }
        box('#c6ac8e', x, 5.045, z, 3.914, .1, 5.295);
        for (let i = -2; i <= 2; i++) box(beam, x, 4.944, z+i*1.11, 3.92, .129, .126);
        for (const s of sides) {
            const fx = x+s*1.943, fz = z+s*2.646;
            const tri = [[fx, 5.13, z-2.67], [fx, 5.13, z+2.67], [fx, 6.81, z]];
            triangles.push(...(s < 0 ? tri : tri.reverse()).flat());
            for (const end of sides) {
                box(wood, fx, 3.655, z+end*2.61, .185, 3.068, .185);
                pitch(wood, fx+s*.08, .16, .166, z, 6.79, z+end*2.73, 5.11);
                box(beam, fx+s*.045, 5.514, z+end*1.256, .114, .815, .115);
                // Turned-out shutters and narrow piers frame a 3.7 m opening.
                const pier = z+end*2.198;
                box(plaster, fx, 3.837, pier, .173, 1.603, .706);
                box(beam, fx, 3.82, z+end*1.846, .215, 1.573, .106);
                box(lacquer, fx+s*.113, 3.835, pier, .08, 1.514, .549);
                for (let i = -4; i <= 4; i++) {
                    box(leather, fx+s*.151, 3.836+i*.143, pier, .087, .099, .467, 0, 0, s*.28);
                }
                box(beam, fx+s*.181, 2.815, z+end*1.324, .412, .087, .102, 0, 0, s*.755);
            }
            box(beam, fx, 5.116, z, .184, .146, 5.44);
            box(wood, x, 5.105, fz, 4.50, .174, .146);
            box(cladding, fx, 2.597, z, .159, .878, 5.181);
            for (let i = -9; i <= 9; i++) box(battens, fx+s*.088, 2.60, z+i*.264, .032, .808, .044);
            box(wood, fx, 2.25, z, .224, .135, 5.194);
            box(wood, fx, 4.812, z, .204, .513, 5.214);
            box(oak, fx+s*.117, 4.556, z, .081, .06, 5.207);
            box(brass, fx+s*.108, 4.947, z, .034, .038, 5.17);
            box(wood, fx+s*.099, 4.817, z, .102, .541, 1.75);
            box(wood, fx-s*.069, 2.984, z, .998, .132, 3.706);
            box(oak, fx-s*.069, 3.066, z, 1.032, .057, 3.744);
            box(brass, fx+s*.454, 3.043, z, .034, .052, 3.741);
            block(fx, z, .19, 5.42, 5.1);
            block(fx-s*.069, z, 1.032, 3.744, 3.10);
            // Folded sheet metal wraps the eaves. Match the spacing of the
            // ribs on the main canopy, with a copper lip visible from below.
            pitch(roofSheet, x, 4.88, .183, z, 6.98, z+s*3.094, 5.046, true);
            for (let i = -6; i <= 6; i++) {
                pitch(standingSeam, x+i*.39, .04, .05, z, 7.095, z+s*3.094, 5.161);
            }
            box(ridge, x, 5.04, z+s*3.112, 4.925, .19, .085);
            box(brass, x, 5.097, z+s*3.157, 4.915, .03, .017);
            pitch(wood, x+s*2.448, .124, .225, z, 6.98, z+3.13, 5.018);
            pitch(wood, x+s*2.448, .124, .225, z, 6.98, z-3.13, 5.018);
        }
        box(ridge, x, 7.1, z, 5.048, .166, .258);
        const flueX = x+.96, flueZ = z-1.28;
        box('#774839', flueX, 6.731, flueZ, .48, 1.768, .535);
        for (let i = 0; i < 8; i++) box('#965845', flueX, 6.48+i*.15, flueZ, .493, .138, .547);
        box(slate, flueX, 7.65, flueZ, .62, .133, .683);
        box(iron, flueX, 7.728, flueZ, .413, .03, .47);
        drum(wood, x-2.055, 5.85, z, 1.138, .211, 1.138, 0, 0, Math.PI/2);
        drum(brass, x-2.151, 5.85, z, 1.027, .057, 1.027, 0, 0, Math.PI/2);

        // A third window on the approach path looks through to the dispatch
        // door and shelves. Keep the two corners open above the counters.
        const front = z+2.621, rear = z+rearOffset;
        // Keep the jambs on the building. All six lights, the lock and
        // both handles move as one unit about the left stile.
        const pivot = new T.Group(), w=1.088, h=2.24, doorBoxes=[], doorDrums=[];
        pivot.name='Ticket office door';
        pivot.position.set(x-w/2,floor+.01,rear);
        root.add(pivot);
        function doorPart(parts,color,dx,y,dz,width,height,depth,...rotation) {
            parts.push([color,dx+w/2,y-pivot.position.y,dz,width,height,depth,...rotation]);
        }
        box(plaster, x, 4.755, rear, 1.132, .541, .169);
        doorPart(doorBoxes,lacquer,0,2.817,0,w,1.188,.109);
        doorPart(doorBoxes,lacquer,0,4.369,0,w,.188,.109);
        doorPart(doorBoxes,wood,0,3.845,0,.036,.883,.068);
        block(x,front,3.94,.19,5.1);
        for (const s of sides) {
            box(plaster, x+s*1.242, 3.597, rear, 1.358, 2.858, .169);
            box(wood, x+s*.609, 3.357, rear, .123, 2.366, .329);
            block(x+s*1.294,rear,1.493,.329,5.1);
            doorPart(doorBoxes,lacquer,s*.456,3.846,0,.176,.882,.109);
            doorPart(doorBoxes,wood,0,3.845+s*.146,0,.762,.033,.066);
            doorPart(doorBoxes,wood,0,3.845+s*.434,0,.814,.057,.146);
            doorPart(doorBoxes,wood,s*.381,3.845,0,.046,.861,.149);
            box(oak, x+s*.627, 3.357, rear-.163, .032, 2.366, .051);
            drum(brass, x-.533, 3.349+s*.794, rear-.078, .042, .17, .042);
            for (const side of sides) {
                doorPart(doorBoxes,bark,s*.207,2.788,side*.061, .37, .857, .026);
                doorPart(doorBoxes,leather,s*.207,2.788,side*.075, .312, .795, .046);
            }
            box(cladding, x+s*1.205, 2.564, rear+.102, 1.234, .733, .105);
            box(plaster, x+s*1.623, 3.823, front, .518, 1.525, .165);
            box(wood, x+s*1.359, 3.823, front, .111, 1.525, .22);
            box(beam, x+s*1.31, 2.777, front+.178, .105, .445, .097);
            box(brass, x+s*1.354, 3.251, front, .133, .065, .232);
        }
        box(wood, x, 4.534, rear, 1.392, .124, .337);
        box(oak, x, 4.616, rear-.043, 1.49, .055, .403);
        box(brass, x, 4.564, rear-.173, 1.308, .022, .025);
        box(stone, x, 2.088, rear-.32, 1.426, .176, .546);
        box(oak, x, 2.197, rear-.089, 1.118, .042, .338);
        for (const s of sides) {
            doorPart(doorBoxes,brass,.464,3.216,s*.074,.078,.218,.039);
            doorPart(doorDrums,brass,.464,3.268,s*.128,.062,.097,.062,Math.PI/2);
            doorPart(doorBoxes,brass,.404,3.268,s*.175,.183,.042,.044);
        }
        box(cladding, x, 2.594, front, 3.877, .876, .162);
        for (let i = -7; i <= 7; i++) box(battens, x+i*.246, 2.602, front+.094, .041, .824, .036);
        box(wood, x, 2.25, front, 3.905, .135, .214);
        box(wood, x, 4.812, front, 3.878, .513, .198);
        box(oak, x, 4.555, front+.118, 3.91, .063, .084);
        box(wood, x, 2.984, front-.033, 3.031, .132, .818);
        box(oak, x, 3.066, front-.033, 3.082, .057, .873);
        box(brass, x, 3.043, front+.401, 3.09, .053, .027);
        block(x, front-.033, 3.1, .873, 3.10);
        // Keep the bell on the customer side and the plant behind the glass.
        drum(bark, x+.516, 3.12, front+.228, .273, .048, .273);
        drum(brass, x+.516, 3.161, front+.228, .215, .042, .215);
        drum('#d7b678', x+.516, 3.204, front+.228, .162, .053, .162);
        drum(brass, x+.516, 3.257, front+.228, .057, .065, .057);
        box(wood, x-.046, 3.133, front+.15, .53, .081, .212);
        for (let i = -1; i <= 1; i++) {
            box(i ? cream : '#c7bac1', x-.046+i*.163, 3.175, front+.15, .138, .039, .183);
        }
        drum('#a0553d', x-.865, 3.205, front-.256, .272, .224, .272);
        drum('#bd7755', x-.865, 3.319, front-.256, .312, .065, .312);
        for (let i = 0; i < 9; i++) {
            const a = i*2.4;
            box(i%2 ? '#567743' : '#849744', x-.865+.09*Math.cos(a), 3.429+.05*Math.sin(i),
                front-.256+.09*Math.sin(a), .086, .261, .039, .596*Math.sin(a), 0, -.75*Math.cos(a));
        }
        // The pendant uses the valley's nearest-light pool. Its pool centre
        // is level with the floor and needs no additional dynamic point light.
        light(x, 4.907, z, .379, .146, .379, '#ffdda9', true);
        box(iron, x, 4.984, z, .554, .071, .554);
        box(brass, x, 4.833, z, .437, .037, .437);

        // Double-sided sorting cabinet. Different stacks, brass label plates,
        // and a raised retaining strip keep the slots legible at eye level.
        // Leave the full width of the staff door clear up to the centre aisle.
        const rackX = x+.986, rack = z-1.326;
        block(rackX,rack+.05,.721,1.47,4.512);
        box(wood, rackX, 3.307, rack, .456, 2.203, 1.226);
        box(bark, rackX, 3.801, rack, .509, 1.197, 1.219);
        // A shallow dispenser faces the front window, with a row of wooden
        // ticket drawers below. Keep both side counters and the rear aisle clear.
        const face = rack+.635;
        box(beam, rackX, 3.771, face, .468, .878, .124);
        for (let i = 0; i < 4; i++) {
            const y = 3.449+i*.196;
            box(wood, rackX, y, face+.075, .416, .165, .041);
            box(brass, rackX, y, face+.102, .195, .087, .026);
            box(cream, rackX, y+.008, face+.116, .151, .043, .009);
        }
        box(brass, rackX, 4.107, face+.091, .407, .08, .085);
        box(bark, rackX, 4.105, face+.134, .341, .037, .012);
        box(cream, rackX, 4.081, face+.176, .179, .011, .138, .37);
        for (const s of sides) {
            const shelf = x+s*1.175;
            block(shelf,rear+.211,.928,.34,3.5);
            box(wood, shelf, 3.021, rear+.211, .928, .084, .34);
            for (const k of sides) box(brass, shelf+k*.32, 2.891, rear+.178, .039, .201, .169);
            for (let i = 0; i < 7; i++) {
                const book = shelf+(i-3)*.106, height = .387+.033*(i%3);
                box([leather, roofSheet, beam][i%3], book, 3.063+height/2, rear+.217, .098, height, .211);
                box(brass, book, 3.135, rear+.325, .099, .024, .011);
                box(cream, book, 3.317, rear+.325, .051, .088, .011);
            }
        }
        for (const y of [2.335, 3.15, 4.463]) box(oak, rackX, y, rack, .721, .098, 1.367);
        for (let i = -2; i <= 2; i++) box(beam, rackX, 3.801, rack+i*.304, .663, 1.251, .029);
        for (let i = 0; i < 6; i++) box(oak, rackX, 3.204+i*.24, rack, .657, .036, 1.233);
        const paper = ['#dbc5a5', cream, '#b58671', '#9a9bad'];
        for (const s of sides) {
            for (let row = 0; row < 5; row++) {
                for (let col = 0; col < 4; col++) {
                    const n = 4*row+col, slot = rack + (col-1.5)*.304;
                    const y = 3.246 + row*.24, height = .062 + .019*((n*3+row)%5);
                    if (n !== 14 && n !== 3) {
                        box(paper[(n+row)%4], rackX+s*.283, y+height/2, slot, .055, height, .215);
                    }
                    box(brass, rackX+s*.337, y-.013, slot, .029, .063, .166);
                }
            }
            for (let i = -1; i <= 1; i++) {
                box(beam, rackX+s*.239, 2.752+i*.215, rack, .05, .191, 1.066);
                box(brass, rackX+s*.285, 2.752+i*.215, rack, .059, .041, .252);
            }
            // Leather-backed clerk's chair, one at each counter.
            const seat = x+s*.967, aisle = z+.288;
            block(seat,aisle,.665,.59,3.61);
            for (const leg of sides) {
                box(wood, seat+s*.213, 2.469, aisle+leg*.211, .061, .519, .059);
                box(wood, seat-s*.244, 2.846, aisle+leg*.211, .059, 1.277, .059);
            }
            box(beam, seat, 2.719, aisle, .58, .089, .557);
            box(leather, seat, 2.793, aisle, .527, .089, .543);
            box(wood, seat-s*.248, 3.324, aisle, .113, .463, .555);
            box(leather, seat-s*.195, 3.325, aisle, .082, .366, .482);
            box(oak, seat-s*.245, 3.568, aisle, .163, .071, .587);
            // A brass lamp, paper ledger, red hand stamp and a wooden tray.
            const lamp = x+s*1.733, lampZ = z-.927;
            drum(iron, lamp, 3.118, lampZ, .249, .044, .249);
            drum(brass, lamp, 3.152, lampZ, .181, .039, .181);
            box(brass, lamp, 3.344, lampZ, .045, .383, .043);
            drum(lacquer, lamp+s*.071, 3.577, lampZ, .268, .439, .199, Math.PI/2);
            for (const t of sides) {
                drum(brass, lamp+s*.071, 3.577, lampZ+t*.217, .26, .018, .189, Math.PI/2);
            }
            light(lamp+s*.101, 3.484, lampZ, .204, .047, .366, '#ffda89');
            box(lacquer, lamp, 3.114, z+.105, .405, .038, .534, 0, .11);
            box(cream, lamp, 3.139, z+.105, .372, .026, .504, 0, .11);
            box(brass, lamp, 3.159, z+.105, .371, .014, .013, 0, .11);
            box(bark, lamp+s*.03, 3.142, z+1.16, .353, .09, .449);
            for (let i = 0; i < 3; i++) {
                box(paper[i], lamp+s*.03, 3.202, z+1.03+i*.126, .259, .044, .105);
            }
            box(bark, lamp-s*.04, 3.119, z+.611, .135, .047, .134);
            box(leather, lamp-s*.04, 3.196, z+.611, .083, .117, .081);
            box(leather, lamp-s*.04, 3.265, z+.611, .141, .056, .132);
        }

        const occluders=terrain.furniture.slice(officeStart).map(b=>new T.Box3(
            new T.Vector3(b.x,2,b.z),new T.Vector3(b.maxX,2+b.height,b.maxZ)));
        root.userData.ticketDoor={pivot,w,h,angle:0,turn:-1,occluders};

        function lantern(x, y, z, street) {
            light(x, y, z, .298, .386, .298, '#ddbc87', street);
            for (const s of sides) {
                box(iron, x, y+s*.213, z, .367, .057, .367);
                for (const t of sides) box(iron, x+s*.15, y, z+t*.15, .029, .42, .029);
            }
            box(ridge, x, y+.263, z, .451, .068, .451);
            box(iron, x, y+.329, z, .27, .081, .27);
            box(brass, x, y+.414, z, .089, .102, .089);
        }
        function bench(z) {
            const x = 26.19;
            for (let i = 0; i < 4; i++) {
                box(i%2 ? oak : '#976340', x-.20 + i*.14, 3.107, z, .128, .084, 2.71);
            }
            for (let i = 0; i < 3; i++) {
                box(oak, x-.282-i*.021, 3.28+i*.157, z, .081, .129, 2.71, 0, 0, .124);
            }
            for (const s of sides) {
                const end = z+s*1.147;
                box(iron, x, 3.027, end, .615, .074, .087);
                box(iron, x-.284, 3.18, end, .066, 1.085, .074, 0, 0, .12);
                box(iron, x+.23, 2.954, end, .072, .656, .074);
                box(wood, x, 3.323, end, .553, .086, .103);
                for (const dx of [-.233, .23]) box(iron, x+dx, 2.655, end, .154, .076, .123);
                for (let i = 0; i < 3; i++) box(brass, x-.237-i*.021, 3.28+i*.157, end, .027, .035, .035);
            }
            block(x, z, .63, 2.71, 3.67);
        }
        for (const s of sides) {
            const z = (platformHalf-1.16)*s;
            box(slate, 28.15, deck+.136, z, .442, .272, .442);
            drum(iron, 28.15, 3.947, z, .119, 2.279, .119);
            for (const y of [2.932, 3.028, 4.967]) drum(brass, 28.15, y, z, .181, .063, .181);
            lantern(28.15, deck+2.7, z, true);
            block(28.15, z, .436, .436, 5.77);
            lantern(27.43, 5.42, s*4.605, false);
            box(iron, 27.43, 5.973, s*4.605, .044, .243, .044);
            bench(s*4.77);
            bench(s*8.77);
        }
        // A pair of buckled travelling cases.
        for (const i of [0, 1]) {
            const x = 26.13, z = -6.80 + i*.047, y = 2.752 + i*.248, d = .735 - i*.161;
            box(i ? leather : roofSheet, x, y, z, .474-i*.046, .252, d);
            for (const s of sides) {
                box('#b88d61', x, y, z+s*d*.322, .486-i*.046, .263, .047);
                box(brass, x+.25-i*.023, y, z+s*d*.322, .04, .068, .068);
                box(wood, x+.251-i*.023, y, z+s*.084, .076, .037, .031);
            }
            box(bark, x+.30-i*.023, y, z, .029, .036, .198);
        }
        block(26.14, -6.81, .51, .75, 3.14);

        function planter(x, y, z) {
            box(wood, x, y+.2, z, .546, .4, 1.342);
            for (const side of sides) {
                box(oak, x+side*.281, y+.221, z, .041, .323, 1.343);
                for (const dz of [-.579, .579]) box(wood, x+side*.308, y+.218, z+dz, .039, .386, .093);
            }
            box(beam, x, y+.412, z, .653, .079, 1.428);
            box('#5c4836', x, y+.45, z, .51, .039, 1.269);
            for (let i = 0; i < 13; i++) {
                const px = x+.115*Math.sin(i*2), pz = z-.578+i*.096, a = i*2.41;
                const height = .195+.095*Math.cos(a);
                box(i%2 ? '#63814a' : '#517044', px, y+.522, pz, .107, .305, .122, .41, a, .47);
                box('#668b4a', px, y+.493+height/2, pz, .025, height, .025);
                const shade = i % 3 === 0 ? '#af4c44' : cream;
                box(shade, px, y+.502+height, pz, .127, .062, .064, .24, a);
                box(shade, px, y+.502+height, pz, .064, .063, .128, .24, a);
                box('#d0963e', px, y+.542+height, pz, .044, .031, .044);
            }
            block(x, z, .645, 1.413, y+.54);
        }
        planter(23.97, 2, -2.997);
        planter(23.97, 2, 2.997);
        for (const s of sides) planter(25.67, deck, s*(platformHalf-1.42));

        serviceWindows(T,root,box,terrain.ticketOffice);

        // Each solid family is one draw. Three r128 culls instances against
        // the shared geometry bounds, so give those bounds the whole station.
        const material = new T.MeshLambertMaterial();
        const pose = new T.Object3D(), color = new T.Color();
        function batch(shape, pieces, parent=root) {
            const mesh = new T.InstancedMesh(shape, material, pieces.length);
            pieces.forEach(([shade, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0], i) => {
                pose.position.set(x, y, z);
                pose.scale.set(w, h, d);
                pose.rotation.set(rx, ry, rz);
                pose.updateMatrix();
                mesh.setMatrixAt(i, pose.matrix);
                mesh.setColorAt(i, color.set(shade).convertSRGBToLinear());
            });
            shape.boundingSphere = parent===root
                ? new T.Sphere(new T.Vector3(25.4, 4.7, 0), platformHalf+1.6)
                : new T.Sphere(new T.Vector3(w/2,h/2,0),2.08);
            mesh.frustumCulled = true;
            mesh.castShadow = mesh.receiveShadow = true;
            parent.add(mesh);
        }
        batch(new T.BoxGeometry(), doorBoxes, pivot);
        batch(new T.CylinderGeometry(.5,.5,1,12), doorDrums, pivot);
        const pane=new T.Mesh(new T.BoxGeometry(.744,.859,.012),new T.MeshPhongMaterial({
            color:0xb3d2db,transparent:true,opacity:.16,depthWrite:false,shininess:65
        }));
        pane.position.set(w/2,3.845-pivot.position.y,0);
        pivot.add(pane);
        batch(new T.BoxGeometry(), boxes);
        batch(new T.CylinderGeometry(.5, .5, 1, 32), drums);
        const gables = new T.BufferGeometry();
        gables.setAttribute('position', new T.Float32BufferAttribute(triangles, 3));
        gables.computeVertexNormals();
        const panels = new T.Mesh(gables, new T.MeshLambertMaterial({
            color: new T.Color(plaster).convertSRGBToLinear()
        }));
        panels.castShadow = panels.receiveShadow = true;
        root.add(panels);
        stationSigns(T, root, terrain.ticketOffice);
        return root;
    };
})();
