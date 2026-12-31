(() => {
    'use strict';

    window.createMyHomeRanch = (THREE, scene, site) => {
        const geometry = new THREE.BoxGeometry();
        const woolGeometry = new THREE.BoxGeometry(1, 1, 1, 20, 20, 20);
        const woolColor = woolGeometry.attributes.position;
        const woolNormals = woolGeometry.attributes.normal;
        const woolTint = [];
        const core = new THREE.Vector3(), corner = new THREE.Vector3();
        for (let i = 0; i < woolColor.count; i++) {
            corner.fromBufferAttribute(woolColor, i);
            core.copy(corner).clampScalar(-.37, .37);
            corner.sub(core).normalize();
            const fold = Math.cos(core.x * 27 + Math.sin(core.z * 17) * 2.8) *
                Math.sin(core.y * 29 + core.z * 22 + Math.cos(core.x * 12) * 2.0);
            const ripple = Math.sin(core.z * 76 - core.x * 43 + core.y * 18);
            const tone = .96 + fold * .04 + ripple * .018;
            woolTint.push(tone, tone, tone);
            woolNormals.setXYZ(i, corner.x * (1 + fold * .16), corner.y * (1 + ripple * .08), corner.z * (1 - fold * .12));
            core.addScaledVector(corner, .13 + fold * .021 + ripple * .005);
            woolColor.setXYZ(i, core.x, core.y, core.z);
        }
        woolGeometry.setAttribute('color', new THREE.Float32BufferAttribute(woolTint, 3));
        woolGeometry.computeBoundingSphere();
        const colors = new Map();
        const packed = new Map();
        const jointMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .83 });
        const material = color => {
            if (!colors.has(color)) colors.set(color, new THREE.MeshStandardMaterial({
                color: new THREE.Color(color).convertSRGBToLinear(), roughness: .83
            }));
            return colors.get(color);
        };
        const box = (parent, color, x, y, z, w, h, d) => {
            const mesh = new THREE.Mesh(geometry, material(color));
            mesh.position.set(x, y, z);
            mesh.scale.set(w, h, d);
            mesh.receiveShadow = true;
            parent.add(mesh);
            return mesh;
        };
        const woolMaterial = material('#f4e8d6').clone();
        woolMaterial.vertexColors = true;
        function shapeFleece(parent, x, y, z, width, height, depth) {
            const fleece = new THREE.Mesh(woolGeometry, woolMaterial);
            fleece.position.set(x, y, z);
            fleece.scale.set(width, height, depth);
            fleece.receiveShadow = true;
            parent.add(fleece);
        }
        const group = (parent, x = 0, y = 0, z = 0) => {
            const item = new THREE.Group();
            item.position.set(x, y, z);
            parent.add(item);
            return item;
        };
        const root = group(scene);
        const point = new THREE.Vector3(), direction = new THREE.Vector3(), normalMatrix = new THREE.Matrix3();
        function mergeJoint(parent, id, boxes = parent.children.filter(child => child.geometry === geometry)) {
            if (!boxes.length) return;
            if (!packed.has(id)) {
                const positions = [], normals = [], tints = [], indices = [];
                for (const part of boxes) {
                    const shape = part.geometry;
                    const { position, normal } = shape.attributes;
                    part.updateMatrix();
                    normalMatrix.getNormalMatrix(part.matrix);
                    const offset = positions.length / 3;
                    const { r, g, b } = part.material.color;
                    for (let i = 0; i < position.count; i++) {
                        point.fromBufferAttribute(position, i).applyMatrix4(part.matrix);
                        direction.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize();
                        positions.push(point.x, point.y, point.z);
                        normals.push(direction.x, direction.y, direction.z);
                        tints.push(r, g, b);
                    }
                    for (const index of shape.index.array) indices.push(index + offset);
                }
                const joint = new THREE.BufferGeometry();
                joint.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
                joint.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
                joint.setAttribute('color', new THREE.Float32BufferAttribute(tints, 3));
                joint.setIndex(indices);
                packed.set(id, joint);
            }
            parent.remove(...boxes);
            const mesh = new THREE.Mesh(packed.get(id), jointMaterial);
            mesh.receiveShadow = true;
            parent.add(mesh);
        }
        const animalTypes = {
            sheep: { wool: '#f4e8d6', flank: '#e7d4b8', skin: '#8b776a', hoof: '#63544a' },
            pig: { wool: '#e9a99e', flank: '#e29b92', skin: '#f0b4ad', hoof: '#ae726d' }
        };

        function quadruped(kind) {
            const type = animalTypes[kind];
            const sheep = kind === 'sheep';
            const body = group(root);
            if (sheep) {
                shapeFleece(body, 0, .744, -.054, .78, .60, 1.03);
            } else {
                box(body, type.flank, 0, .66, -.06, .68, .52, .94);
                box(body, type.wool, 0, .84, -.08, .72, .31, .86);
                box(body, type.skin, 0, .67, -.57, .115, .13, .16);
                box(body, type.flank, .085, .78, -.64, .16, .12, .10);
                box(body, type.skin, .16, .83, -.637, .08, .14, .10);
                box(body, type.flank, .095, .91, -.636, .14, .075, .087);
            }
            const head = group(body, 0, .78, .38);
            box(head, type.skin, 0, .04, .11, .43, .36, .43);
            if (sheep) shapeFleece(head, 0, .23, .16, .44, .17, .42);
            else {
                box(head,'#d98685',0,-.05,.30,.32,.17,.185);
                box(head,'#f1a7a0',0,-.033,.391,.295,.125,.018);
                for(const side of [-1,1]) {
                    box(head,'#cc777a',side*.24,.16,.162,.102,.068,.017).rotation.z=side*.7;
                    box(head,'#e68e8c',side*.159,.018,.329,.075,.041,.012);
                }
                for(let n=0;n<6;n++) box(body,'#e69394',.06*Math.sin(n),.72+.06*Math.cos(n),-.54-n*.02,.048,.05,.065);
            }
            for (const side of [-1, 1]) {
                const ear = box(head, type.skin, side * .25, .14, .058, .21, .12, .19);
                ear.rotation.z = side * (sheep ? -.25 : .97);
                if (!sheep) box(head, '#a76965', side * .068, -.05, .405, .044, .05, .021);
            }
            const legs = [];
            for (const x of [-.218, .218]) {
                for (const z of [-.36, .25]) {
                    const leg = group(body, x, .52, z);
                    box(leg, type.skin, 0, -.22, 0, .145, .44, .15);
                    box(leg, type.hoof, 0, -.46, .015, .16, .14, .19);
                    legs.push(leg);
                }
            }
            return { body, head, legs };
        }

        function horse() {
            const body = group(root), head = group(body, 0, 1.08, .51), legs = [];
            const coat = '#965438', dark = '#422c29';
            box(body,coat,0,1,0,.69,.67,1.48);
            box(body,'#a66140',0,1.07,.43,.73,.68,.62);
            box(body,'#875037',0,1.05,-.52,.75,.72,.62);
            const tail=group(body,0,1.22,-.76);
            body.tail=tail;
            for(let i=0;i<8;i++) {
                box(head,i%2?'#38231e':dark,.07,.13+i*.093,-.19+i*.045,.21,.19,.17).rotation.z=.42;
                box(tail,dark,(i-3.5)*.023,-.49,-.18,.043,.87+i*.026,.065).rotation.x=.22+i*.02;
            }
            box(body,'#78402e',0,.92,-.55,.72,.58,.55);
            box(tail,dark,0,-.44,-.12,.17,.96,.18).rotation.x=.22;
            box(head,coat,0,.35,.18,.42,.99,.46).rotation.x=.47;
            box(head,dark,0,.49,-.035,.16,.94,.21).rotation.x=.47;
            box(head,coat,0,.79,.54,.4,.42,.66);
            box(head,'#e2c3a1',0,.69,.9,.36,.28,.3);
            box(head,'#f1e3c9',0,.87,.88,.087,.25,.04);
            for (const side of [-1,1]) {
                box(head,coat,side*.145,1.08,.355,.1,.24,.14).rotation.z=-side*.18;
                box(head,dark,side*.105,.72,1.055,.052,.044,.02);
                for (const z of [-.54,.51]) {
                    const leg=group(body,side*.22,.8,z);
                    legs.push(leg);
                    box(leg,'#693c2c',0,-.453,0,.185,.16,.206);
                    box(leg,coat,0,-.23,0,.185,.53,.19);
                    box(leg,'#eddabc',0,-.58,0,.145,.27,.15);
                    box(leg,dark,0,-.73,.02,.19,.14,.22);
                }
            }
            return {body,head,legs};
        }

        function chicken() {
            const body = group(root);
            box(body, '#e5ded0', 0, .42, -.025, .41, .37, .51);
            for (let i = 0; i < 3; i++) {
                box(body, i % 2 ? '#eee4d2' : '#f4e9d8', (i - 1) * .076, .51 + i * .048, -.30 - i * .05,
                    .105, .15, .22).rotation.x = .37 + i * .1;
            }
            for (const x of [-.17, .17]) {
                box(body, '#faf0dc', x, .42, -.07, .16, .22, .33);
                box(body, '#e9d7bd', x * 1.27, .385, -.139, .078, .11, .246);
            }
            const head = group(body, 0, .58, .17);
            box(head, '#fff2db', 0, .10, .03, .26, .30, .25);
            for (let i = 0; i < 3; i++) box(head, '#d66c51', 0, .267 + (2 - i) * .022, .081 - i * .058,
                .068, .10, .061);
            box(head, '#de7561', 0, -.064, .16, .078, .15, .08);
            box(head, '#e7a84e', 0, .078, .185, .15, .082, .12);
            const legs = [-.106, .106].map(x => {
                const leg = group(body, x, .29, .025);
                box(leg, '#dba55e', 0, -.13, 0, .056, .26, .068);
                box(leg, '#e8b671', 0, -.249, .058, .095, .055, .19);
                return leg;
            });
            body.scale.setScalar(1.16);
            return { body, head, legs };
        }

        // Keep the four resting spots out of the eight named, walking slots.
        // Both sets share the same geometry and draw batches.
        const { visibleAnimalLimit, visibleDeadLimit } = window.MyHomeFeed;
        const flock = site.pens.flatMap(({ kind, animals, fallen }, speciesIndex) => {
            const make = dead => ([x,z,yaw],index) => ({
                kind, index, x, z, dead, yaw, phase: speciesIndex * .26 + index * .37,
                ...(kind === 'chicken' ? chicken() : kind === 'horse' ? horse() : quadruped(kind))
            });
            return animals.slice(0,visibleAnimalLimit).map(make(false))
                .concat(fallen.slice(0,visibleDeadLimit).map(make(true)));
        });
        for (const { body, head, legs, kind } of flock) {
            if(body.tail) mergeJoint(body.tail,'tail');
            const horse=kind==='horse', bird=kind==='chicken';
            const eyes=group(head,0,horse ? .864:bird ? .148:.094,horse ? .66:bird ? .158:.334);
            head.eyes=eyes;
            const w=horse ? .082:bird ? .044:.063;
            for(const sign of [-1,1]) {
                const x=sign*(horse ? .21:bird ? .098:.123);
                box(eyes,'#35282a',x,0,0,horse ? .042:w,w,.032+(horse ? .055:0));
                box(eyes,'#fff4dd',x+(horse?sign*.022:-.008),w*.21,horse ? .012:.018,.015,.016,.012);
            }
            mergeJoint(eyes,kind+'-eyes');
            body.visible = false;
            mergeJoint(body, kind + '-body');
            mergeJoint(head, kind + '-head');
            for (const leg of legs) mergeJoint(leg, kind + '-leg');
        }

        // The original joints remain pickable for naming. Draw equal meshes together
        // across each herd instead of issuing a separate draw call per eye and leg.
        const batches = new Map();
        for (const animal of flock) {
            animal.body.traverse(part => {
                if (!part.isMesh) return;
                part.visible = false;
                const source = part.geometry;
                if (!batches.has(source)) batches.set(source,{ members: [], bounds: new THREE.Box3() });
                const batch = batches.get(source);
                batch.members.push({animal,part});
                batch.bounds.expandByPoint(point.set(animal.x,3,animal.z));
            });
        }
        for (const [source,batch] of batches) {
            // Share vertex and index buffers. In r128 bounds for instanced geometry
            // must cover every transform, independently of the picking geometry.
            const shape = new THREE.BufferGeometry();
            shape.setIndex(source.index);
            for (const [name,attribute] of Object.entries(source.attributes)) shape.setAttribute(name,attribute);
            shape.boundingSphere = batch.bounds.getBoundingSphere(new THREE.Sphere());
            shape.boundingSphere.radius += 3;
            const mesh = new THREE.InstancedMesh(shape,batch.members[0].part.material,batch.members.length);
            mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            mesh.frustumCulled = true;
            mesh.receiveShadow = true;
            mesh.count = 0;
            root.add(mesh);
            batch.mesh = mesh;
        }

        function updateInstances() {
            for (const animal of flock) if (animal.body.visible) animal.body.updateMatrixWorld();
            for (const {mesh,members} of batches.values()) {
                mesh.count = 0;
                for (const {animal,part} of members) {
                    if (animal.body.visible) mesh.setMatrixAt(mesh.count++, part.matrixWorld);
                }
                mesh.visible = mesh.count > 0;
                if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
            }
        }

        // Four open bays with continuous pitched roof, braces and standing seams.
        const stable = group(root,site.stable.x,2,site.stable.z);
        const timber = '#795238', trim = '#bd895a', iron = '#414942';
        const pitch = Math.atan(.44);
        for (const x of site.stable.posts) {
            for (const z of [-1.38,1.24]) {
                box(stable,timber,x,1.36,z,.21,2.72,.21);
                box(stable,'#83827a',x,.16,z,.36,.32,.36);
                for (const y of [.36,2.42]) box(stable,iron,x,y,z,.24,.08,.24);
                for (const side of [-1,1]) {
                    if (Math.abs(x+side) > 6) continue;
                    box(stable,trim,x+side*.35,2.21,z,.13,.95,.14).rotation.z=-side*.78;
                }
            }
            box(stable,timber,x,2.64,0,.17,.18,3.93);
            box(stable,trim,x,3,0,.15,.64,.14);
            for (const side of [-1,1]) {
                box(stable,timber,x,3.015,side*.97,.18,.15,2.17).rotation.x=side*pitch;
            }
        }
        for (let i=0;i<10;i++) {
            box(stable,i%2 ? '#b77d52' : '#ae7046',0,.13+i*.247,-1.38,12,.239,.14);
        }
        for (const side of [-1,1]) {
            box(stable,timber,0,2.58,side*1.31,12.32,.22,.18);
            box(stable,'#465d62',0,3.18,side*.99,12.94,.135,2.17).rotation.x=side*pitch;
            box(stable,trim,0,2.665,side*1.96,12.98,.2,.12);
            for (let i=-10; i<=10; i++) {
                box(stable,'#688082',i*.64,3.26,side*1.01,.047,.056,2.17).rotation.x=side*pitch;
            }
            for (const x of [-6.45,6.45]) {
                box(stable,trim,x,3.135,side*.995,.12,.23,2.23).rotation.x=side*pitch;
            }
            for (let i=0; i<5; i++) {
                box(stable,i%2 ? trim : '#996845',side*6,.13+i*.237,-.08,.11,.222,2.64);
            }
            const x=4.5*side;
            box(stable,iron,x,2.41,1.32,.06,.3,.06);
            for (const y of [2.28,1.92]) box(stable,iron,x,y,1.32,.31,.059,.31);
            box(stable,'#ffcc78',x,2.1,1.32,.225,.32,.225);
        }
        box(stable,'#35494c',0,3.635,0,13.06,.16,.25);
        for (const [y,z] of [[.26,.46],[.26,-.48],[.78,-.12]]) {
            box(stable,'#e1b556',-4.5,y,z,1.27,.5,.86);
            for(const dx of [-.34,.34]) box(stable,'#986a33',-4.5+dx,y,z,.065,.52,.88);
        }
        box(stable,'#544134',4.5,.29,0,1.72,.58,.86);
        for (const x of [3.85,5.15]) box(stable,iron,x,.295,0,.08,.59,.88);
        for (const side of [-1,1]) {
            box(stable,'#885c3b',4.5,.62,side*.385,1.72,.09,.09);
            box(stable,'#785039',4.5+side*.805,.62,0,.11,.09,.68);
        }
        mergeJoint(stable,'stable');
        stable.children[0].castShadow = true;
        const { x, y, z } = site.feeder;
        const feeder = group(root, x, y, z);
        feeder.name = 'Gravity hopper feeder';
        feeder.rotation.y = Math.PI;
        const steel = '#50656b', edge = '#a7b0a5', ironwork = '#34494e', enamel = '#748e85';
        const frame = (...args) => box(feeder, ...args);
        const roundPart = (color, height, top, bottom, depth, sides = 32) => {
            const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, depth, sides), material(color));
            mesh.position.y = height;
            feeder.add(mesh);
            return mesh;
        };
        // Galvanised feet, uprights and gussets around an open discharge area.
        frame('#898e82', 0, .041, .065, 1.91, .082, 1.62);
        for (const side of [-1, 1]) {
            const px = .69 * side;
            for (const face of [-1, 1]) {
                const pz = face * .405;
                frame(ironwork, px, .112, pz, .245, .06, .246);
                frame(steel, px, .799, pz, .096, 1.326, .096);
                frame('#81908b', px, .204, pz, .116, .12, .116);
                frame(steel, side * .544, 1.209, pz, .067, .469, .065).rotation.z = side * .704;
                for (const bolt of [-1, 1]) {
                    frame(edge, px + bolt * .083, .154, pz + .061, .032, .027, .032);
                }
            }
            frame(ironwork, px, 1.442, 0, .133, .091, 1.03);
            frame(steel, px, .336, 0, .066, .069, .832);
            frame(steel, px, .86, 0, .059, 1.308, .054).rotation.x = side * .638;
            frame(ironwork, 0, 1.442, side * .406, 1.394, .091, .118);
        }
        // Seamed grain bin, a sloped hopper, rolled seams and a capped fill port.
        roundPart('#88988c', 1.076, .683, .183, .712);
        roundPart(enamel, 1.764, .681, .681, .69);
        for (const h of [1.468, 1.568, 1.996, 2.087]) {
            roundPart(h === 1.468 ? steel : edge, h, .696, .696, .037);
        }
        roundPart('#465e62', 2.196, .209, .73, .184);
        roundPart(ironwork, 2.105, .735, .735, .043);
        roundPart(steel, 2.328, .205, .205, .098);
        roundPart('#c7833b', 2.381, .244, .244, .059);
        roundPart('#ebac5f', 2.418, .211, .246, .032);
        for (let i = 0; i < 12; i++) {
            const a = i * Math.PI / 6;
            frame('#617c7d', .47 * Math.sin(a), 2.206, .47 * Math.cos(a),
                .027, .02, .542).rotation.set(.338, a, 0, 'YXZ');
        }
        // Metering gate, drive unit and angled chute pointing into the trough.
        roundPart(ironwork, .698, .211, .211, .104, 20);
        frame('#cf873b', 0, .608, 0, .425, .193, .371);
        frame(steel, -.298, .614, 0, .207, .221, .247);
        for (let i = 0; i < 4; i++) frame(ironwork, -.22 - i * .047, .614, 0, .025, .237, .27);
        frame('#536668', 0, .472, .152, .302, .194, .522).rotation.x = .557;
        frame('#28383a', 0, .357, .372, .256, .143, .037).rotation.x = .557;
        frame(ironwork, 0, .128, .623, 1.57, .074, .709);
        for (const side of [-1, 1]) {
            frame(steel, 0, .22, .623 + side * .355, 1.585, .191, .051).rotation.x = side * .255;
            frame(edge, 0, .312, .623 + side * .378, 1.624, .042, .067);
            frame(steel, side * .793, .213, .623, .06, .195, .796);
            frame(edge, side * .793, .312, .623, .064, .042, .802);
        }
        for (const side of [-1, 1]) {
            frame(ironwork, 0, 1.776, side * .555, 1.107, .541, .261);
            frame('#c99759', 0, 1.776, side * .692, 1.051, .497, .026);
            frame(steel, 0, 2.061, side * .585, 1.153, .063, .33);
            for (const px of [-.497, .497]) {
                for (const py of [1.574, 1.978]) frame(ironwork, px, py, side * .706, .023, .023, .011);
            }
        }
        mergeJoint(feeder, 'feeder', feeder.children.slice());
        feeder.children[0].castShadow = true;

        // Three offset layers share one pellet mesh and a single matte finish.
        // Narrow the rear rows around the posts and crown the pile below the chute.
        const rows = [[10, 10, 13, 13, 13, 13, 13, 13], [9, 9, 12, 12, 12, 12, 12], [5, 8, 9, 8, 4]];
        const count = rows.flat().reduce((sum, n) => sum + n, 0);
        const feed = new THREE.InstancedMesh(new THREE.CylinderGeometry(.5, .5, 1, 8), material('#876044'), count);
        const pellet = new THREE.Object3D();
        let index = 0;
        rows.forEach((layer, level) => {
            layer.forEach((size, row) => {
                for (let column = 0; column < size; column++) {
                    const i = index++;
                    const px = (column - (size - 1) / 2) * .111;
                    const pz = (row - (layer.length - 1) / 2) * .068;
                    const width = .062 + .003 * Math.cos(i * 17);
                    const length = .101 + .009 * Math.sin(i * 5);
                    const tilt = (.1 + level * .13) * Math.cos(i);
                    const yaw = Math.PI / 2 + (.29 + level * .51) * Math.sin(i * 2.4);
                    const bottom = .165 + .5 * (width * Math.cos(tilt) + length * Math.abs(Math.sin(tilt)));
                    pellet.position.set(px + .007 * Math.sin(i * 13), level === 0 ? bottom :
                        .255 + (level - 1) * .052 + .006 * Math.cos(i * 11), .623 + pz + .004 * Math.cos(i * 3));
                    pellet.scale.set(width, length, width);
                    pellet.rotation.set(Math.PI / 2 + tilt, yaw, 0, 'YXZ');
                    pellet.updateMatrix();
                    feed.setMatrixAt(i, pellet.matrix);
                }
            });
        });
        feed.receiveShadow = feed.castShadow = true;
        feeder.add(feed);

        const display=window.createMyHomeDisplay(THREE,'饲料余量');
        const screenMaterial=display.material;
        const screenGeometry = new THREE.PlaneGeometry(.946, .451);
        for (const side of [-1, 1]) {
            const screen = new THREE.Mesh(screenGeometry, screenMaterial);
            screen.position.set(0, 1.776, side * .708);
            screen.rotation.y = side === 1 ? 0 : Math.PI;
            feeder.add(screen);
        }

        function tag(animal,name) {
            if (animal.title===name) return;
            animal.title=name;
            if(animal.label) {
                animal.body.remove(animal.label);
                animal.label.material.map.dispose();
                animal.label.material.dispose();
                animal.label=null;
            }
            if(!name) return;
            const canvas=document.createElement('canvas');
            canvas.width=512; canvas.height=128;
            const ctx=canvas.getContext('2d');
            ctx.scale(canvas.width/384,canvas.height/80);
            ctx.font='500 46px "Microsoft YaHei",sans-serif';
            ctx.textAlign='center';
            ctx.textBaseline='middle';
            const width=Math.min(380,ctx.measureText(name).width+30);
            ctx.fillStyle='#000';
            ctx.beginPath();
            ctx.roundRect(192-width/2,7,width,66,18);
            ctx.fill();
            ctx.fillStyle='#fff';
            ctx.fillText(name,192,42,340);
            const map=new THREE.CanvasTexture(canvas);
            map.minFilter=THREE.LinearMipmapNearestFilter;
            const label=new THREE.Sprite(new THREE.SpriteMaterial({map,depthWrite:false,toneMapped:false}));
            label.position.y=animal.kind==='horse'?2.76:animal.kind==='chicken'?1.28:1.88;
            label.scale.set(1.61,.335,1);
            animal.body.add(label);
            animal.label=label;
        }
        function refresh(state) {
            if (!state) return;
            const ledger = window.MyHomeFeed;
            const number = ledger.formatFeed(state.feed);
            feed.visible = state.feed > 0;
            display.set(number);
            for (const animal of flock) {
                animal.crowded = state.dead[animal.kind] > 0;
                const population = animal.dead ? state.dead[animal.kind] : ledger.living(state, animal.kind);
                animal.body.visible = animal.index < population;
                if (!animal.dead) tag(animal, state.names[animal.kind][animal.index]);
            }
        }

        // The body origin is at hoof height. Compensate for the pivot when
        // lying on one side, and keep the head, eyes and tail completely still.
        for (const {body,head,legs,kind,x,z,yaw,dead} of flock) {
            if (!dead) continue;
            const bird = kind === 'chicken', horse = kind === 'horse';
            const center = bird ? .49 : horse ? 1 : .72;
            const side = bird ? .25 : horse ? .37 : kind === 'pig' ? .36 : .39;
            body.position.set(x + center*Math.cos(yaw), 2 + side, z - center*Math.sin(yaw));
            body.rotation.set(0,yaw,Math.PI/2);
            head.eyes.scale.y = .08;
            head.rotation.x = .42;
            legs.forEach((leg,index) => { leg.rotation.x = index%2 ? .26 : -.43; });
        }

        function animate(time) {
            for (const { body, head, legs, kind, x, z, phase, dead, crowded } of flock) {
                if (!body.visible || dead) continue;
                const t=time+phase*27;
                const blink=t%(3.6+phase);
                head.eyes.scale.y=Math.min(1,.08+Math.abs(blink-.12)*11);
                const glance=.012*Math.sin(t*2.3)*Math.max(0,Math.cos(t*.83));
                if(kind==='horse') head.eyes.position.z=.66+glance;
                else head.eyes.position.x=glance;
                if(body.tail) body.tail.rotation.z=.57*Math.sin(t*6)*Math.pow(Math.max(0,Math.cos(t*.95)),3);
                const period = kind === 'horse' ? 19 + phase*2 : kind === 'sheep' ? 17 : kind === 'pig' ? 15 : 12;
                const cycle = (time / period + phase) % 1;
                const path = Math.min(cycle / .65, 1) * Math.PI * 2 + phase * 5.6;
                const walking = cycle < .65;
                const stride = (kind === 'horse' ? 1.52 : 1) * (crowded ? .48 : 1);
                body.position.set(x + Math.cos(path) * .28 * stride, 2, z + Math.sin(path) * .35 * stride);
                body.rotation.set(0, Math.atan2(-Math.sin(path) * .82, Math.cos(path) * 1.1), 0);
                const feeding = Math.sin(Math.PI * Math.max(0, (cycle - .65) / .35));
                head.rotation.x = feeding * (kind === 'chicken' ? .72 + Math.sin(time * 16) * .25 : kind === 'horse' ? 1.94 : 1.28);
                legs.forEach((leg, index) => {
                    leg.rotation.x = walking ? Math.sin(time * 8.1 + (index === 1 || index === 2 ? Math.PI : 0)) * .32 : 0;
                });
            }
            updateInstances();
        }

        return { root, refresh, animate, feeder, flock };
    };
})();
