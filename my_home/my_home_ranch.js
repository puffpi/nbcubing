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
        function mergeJoint(parent, id) {
            const boxes = parent.children.filter(child => child.geometry === geometry);
            if (!boxes.length) return;
            if (!packed.has(id)) {
                const positions = [], normals = [], tints = [], indices = [];
                const shape=geometry;
                const { position, normal } = shape.attributes;
                for (const part of boxes) {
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

        const flock = site.pens.flatMap(({ kind, animals }, speciesIndex) =>
            animals.map(([x, z], index) => ({
                kind, index, x, z, phase: speciesIndex * .26 + index * .37,
                ...(kind === 'chicken' ? chicken() : kind === 'horse' ? horse() : quadruped(kind))
            })));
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

        const stable = group(root,-28,2,-9);
        const timber='#74492e';
        for (const x of [-4.9,-1.65,1.65,4.9]) {
            for (const z of [-1.4,1.25]) box(stable,timber,x,1.27,z,.19,2.54,.19);
            box(stable,timber,x,2.44,0,.18,.16,3.1);
        }
        for(let i=0;i<9;i++) box(stable,i%2?'#b47b50':'#a97048',0,.15+i*.246,-1.42,10,.231,.17);
        for(const side of [-1,1]) {
            box(stable,timber,0,2.41,side*1.28,10.35,.23,.17);
            for(let i=0;i<7;i++) box(stable,i%2?'#566673':'#485c68',0,3.19-i*.11,side*(.15+i*.29),10.65,.11,.36).rotation.x=side*.36;
        }
        box(stable,'#34424b',0,3.28,0,10.75,.15,.23);
        for(const [x,y,z] of [[-4,.26,.36],[-4,.26,-.52],[-4,.78,-.12]]) {
            box(stable,'#e1b556',x,y,z,1.22,.5,.83);
            for(const dx of [-.34,.34]) box(stable,'#986a33',x+dx,y,z,.065,.52,.85);
        }
        box(stable,'#544134',4,.29,0,1.72,.58,.86);
        box(stable,'#63b2bf',4,.585,0,1.5,.022,.68);
        for(const x of [3.35,4.65]) box(stable,'#343f46',x,.3,0,.08,.6,.88);
        mergeJoint(stable,'stable');
        const { x, y, z } = site.feeder;
        const feeder = group(root, x, y, z);
        box(feeder, '#516e70', 0, .27, 0, 2.09, .54, 1.61);
        box(feeder, '#b88453', 0, 1.02, 0, 1.74, 1.17, 1.29);
        box(feeder, '#e0b278', 0, 1.71, 0, 1.93, .25, 1.48);
        box(feeder, '#7c9488', 0, 2.04, 0, 1.52, .44, 1.19);
        box(feeder, '#516e70', 0, 2.31, 0, 1.72, .12, 1.36);
        box(feeder, '#d2ae74', 0, 2.42, 0, 1.3, .11, 1.02);
        for (const side of [-1, 1]) {
            box(feeder, '#6f5746', side * .77, 1.06, .61, .17, 1.33, .15);
            box(feeder, '#eac183', side * .53, 1.60, .70, .13, .13, .095);
        }
        box(feeder, '#615747', 0, .54, .74, .64, .34, .34);
        box(feeder, '#af845b', 0, .16, .96, 1.18, .29, .61);
        box(feeder, '#cdb17b', 0, .32, .96, 1.04, .036, .44);
        for (const side of [-1, 1]) {
            box(feeder, '#6b7773', .58 * side, .326, .97, .072, .12, .64);
            box(feeder, '#92ada3', .71 * side, 1.875, .55, .081, .31, .074);
            for (let i = 0; i < 4; i++) box(feeder, '#86684e', .55 * side, .63 + .077 * i, .654, .22, .021, .051);
        }
        mergeJoint(feeder, 'feeder');

        const panel = document.createElement('canvas');
        panel.width = 384;
        panel.height = 192;
        const paint = panel.getContext('2d');
        const texture = new THREE.CanvasTexture(panel);
        texture.encoding = THREE.sRGBEncoding;
        texture.generateMipmaps = false;
        texture.minFilter = THREE.LinearFilter;
        const screenMaterial = new THREE.MeshBasicMaterial({ map: texture, side: THREE.FrontSide });
        const screenGeometry = new THREE.PlaneGeometry(1.46, .73);
        for (const side of [-1, 1]) {
            const screen = new THREE.Mesh(screenGeometry, screenMaterial);
            screen.position.set(0, 1.18, side * .658);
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
            paint.fillStyle = '#244148';
            paint.fillRect(0, 0, 384, 192);
            paint.strokeStyle = '#bbad7a';
            paint.lineWidth = 4;
            paint.strokeRect(8, 8, 368, 176);
            paint.textAlign = 'center';
            paint.fillStyle = '#d5eadc';
            paint.font = '500 29px sans-serif';
            paint.fillText('饲料余量', 192, 58);
            const ledger = window.MyHomeFeed;
            const number = ledger.formatFeed(state.feed);
            paint.fillStyle = '#c7f2b4';
            paint.font = `700 ${Math.min(76, Math.floor(330 / (number.length * .62)))}px sans-serif`;
            paint.fillText(number, 192, 144);
            texture.needsUpdate = true;
            for (const animal of flock) {
                const alive = ledger.living(state, animal.kind);
                animal.body.visible = animal.index < alive + state.dead[animal.kind];
                animal.dead = animal.index >= alive;
                tag(animal,animal.dead?'':state.names[animal.kind][animal.index]);
            }
        }

        function animate(time) {
            if (!root.visible) return;
            for (const { body, head, legs, kind, x, z, phase, dead } of flock) {
                if (!body.visible) continue;
                const t=time+phase*27;
                const blink=t%(3.6+phase);
                head.eyes.scale.y=dead ? .09:Math.min(1,.08+Math.abs(blink-.12)*11);
                const glance=.012*Math.sin(t*2.3)*Math.max(0,Math.cos(t*.83));
                if(kind==='horse') head.eyes.position.z=.66+glance;
                else head.eyes.position.x=glance;
                if(body.tail) body.tail.rotation.z=.57*Math.sin(t*6)*Math.pow(Math.max(0,Math.cos(t*.95)),3);
                if (dead) {
                    body.position.set(x, kind === 'chicken' ? 2.27 : 2.36, z);
                    body.rotation.set(0, phase * 5, Math.PI / 2);
                    head.rotation.x = .42;
                    legs.forEach((leg, index) => { leg.rotation.x = index % 2 ? .26 : -.43; });
                    continue;
                }
                const period = kind === 'horse' ? 19 + phase*2 : kind === 'sheep' ? 17 : kind === 'pig' ? 15 : 12;
                const cycle = (time / period + phase) % 1;
                const path = Math.min(cycle / .65, 1) * Math.PI * 2 + phase * 5.6;
                const walking = cycle < .65;
                const stride = kind === 'horse' ? 1.52 : 1;
                body.position.set(x + Math.cos(path) * .28 * stride, 2, z + Math.sin(path) * .35 * stride);
                body.rotation.set(0, Math.atan2(-Math.sin(path) * .82, Math.cos(path) * 1.1), 0);
                const feeding = Math.sin(Math.PI * Math.max(0, (cycle - .65) / .35));
                head.rotation.x = feeding * (kind === 'chicken' ? .72 + Math.sin(time * 16) * .25 : kind === 'horse' ? 1.94 : 1.28);
                legs.forEach((leg, index) => {
                    leg.rotation.x = walking ? Math.sin(time * 8.1 + (index === 1 || index === 2 ? Math.PI : 0)) * .32 : 0;
                });
            }
        }

        return { root, refresh, animate, feeder, flock };
    };
})();
