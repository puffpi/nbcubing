(() => {
    'use strict';

    // Build paired, mitred masonry cheeks along the feeder. Return the
    // cross sections to the existing water mesh so its ice, rain and surface
    // normals match the field channels all the way to the wheel.
    function feeder(THREE, scene, race) {
        const xyz=[], rgb=[], water=[];
        const color = new THREE.Color();
        const quad = (tone,a,b,c,d)=>{
            color.set(tone).convertSRGBToLinear();
            xyz.push(...a,...b,...c,...a,...c,...d);
            for(let i=0;i<6;i++) rgb.push(color.r,color.g,color.b);
        };
        const normals = race.slice(1).map(([x,y,z],i)=>{
            const dx=x-race[i][0], dz=z-race[i][2], len=Math.hypot(dx,dz);
            return [dz/len,-dx/len];
        });
        const cross = race.map(([x,y,z],i)=>{
            const a=normals[Math.max(0,i-1)], b=normals[Math.min(i,normals.length-1)];
            const scale=1/(1+a[0]*b[0]+a[1]*b[1]);
            return (u,h=0)=>[x+u*scale*(a[0]+b[0]),y+h,z+u*scale*(a[1]+b[1])];
        });
        for(let i=0;i<cross.length;i++) {
            const b=cross[i];
            water.push([b(-.26),b(0),b(.26)]);
            if (!i) continue;
            const a=cross[i-1];
            quad('#44615b',a(-.26,-.05),a(.26,-.05),b(.26,-.05),b(-.26,-.05));
            // Terminate the lining inside the hewn notch, off the main flow.
            for(const sign of [-1,1]) {
                const u=sign*.26, v=sign*.369;
                quad('#7b7569',a(v,-.83),b(v,-.83),b(v,.017),a(v,.017));
                quad('#786f61',a(u,-.14),a(u,.017),b(u,.017),b(u,-.14));
                const [x,y,z]=race[i], [ax,ay,az]=race[i-1];
                const n=Math.ceil(Math.hypot(x-ax,z-az)/.58);
                for(let j=0;j<n;j++) {
                    const part=(f,r,h)=>{
                        const end=b(r,h);
                        return a(r,h).map((p,k)=>p+(end[k]-p)*(j+f)/n);
                    };
                    const tint=['#a59b84','#b4a689','#9d9584','#b3a790'][(i+j+(sign+1))%4];
                    for(const r of [u,v]) quad(tint,part(.012,r,.016),part(.988,r,.016),part(.988,r,.065),part(.012,r,.065));
                    quad(tint,part(.012,u,.065),part(.988,u,.065),part(.988,v,.065),part(.012,v,.065));
                    quad('#59534c',part(.988,u,.065),part(1.012,u,.065),part(1.012,v,.065),part(.988,v,.065));
                }
            }
        }
        // A raised slide gate and downstream trash rack on the branch only.
        function beam(tone,x,y,z,w,h,d) {
            const corner=(u,v,k)=>[x+u*w/2,y+v*h/2,z+k*d/2];
            for (const t of [-1,1]) {
                quad(tone,corner(t,-1,-1),corner(t,1,-1),corner(t,1,1),corner(t,-1,1));
                quad(tone,corner(-1,t,-1),corner(1,t,-1),corner(1,t,1),corner(-1,t,1));
                quad(tone,corner(-1,-1,t),corner(1,-1,t),corner(1,1,t),corner(-1,1,t));
            }
        }
        const [gx,gy,gz]=race[1];
        for(const side of [-1,1]){
            beam('#68513b',gx,gy+.32,gz+side*.307,.136,.91,.12);
            beam('#494545',gx,gy+.73,gz+side*.307,.145,.051,.13);
        }
        for(let i=0;i<3;i++) beam('#926743',gx,gy+.151+i*.097,gz,.079,.091,.52);
        beam('#413c36',gx,gy+.68,gz,.17,.082,.83);
        beam('#484846',gx,gy+.64,gz,.038,.595,.038);
        beam('#805437',gx,gy+.94,gz,.32,.042,.051);
        for(let i=-3;i<=3;i++) beam('#44494b',gx-.389,gy+.014,gz+i*.072,.415,.022,.016);
        const body = new THREE.BufferGeometry();
        body.setAttribute('position', new THREE.Float32BufferAttribute(xyz,3));
        body.setAttribute('color', new THREE.Float32BufferAttribute(rgb,3));
        body.computeVertexNormals();
        const lining = new THREE.Mesh(body, new THREE.MeshLambertMaterial({ vertexColors:true, side:THREE.DoubleSide }));
        lining.name='Irrigation intake';
        lining.receiveShadow=true;
        scene.add(lining);
        return water;
    }

    // One continuous sheet. A curved lip before each drop and a narrow,
    // faster chute below it keep the current connected around the bends.
    window.createMyHomeSpring = (THREE, scene, spring, uniforms, basin) => {
        const { start, sections, impact } = spring;
        const vertices = [], flow = [], indices = [];
        const across = 28, steps = 8;
        let travel = 0;
        function strip(x, y, z, width, speed, foam, turn=.082) {
            const first = vertices.length / 3;
            if (first) {
                const k = (first - across / 2 - 1) * 3;
                travel += Math.hypot(x-vertices[k],y-vertices[k+1],z-vertices[k+2]) / speed;
            }
            for (let j=0; j<=across; j++) {
                const u = j * 2 / across - 1;
                const ridge = Math.sin(u*11 + z*.72)*.023 + Math.cos(u*23 - z*.51)*.012;
                vertices.push(x + u*width, y + ridge - turn*u**8, z + .08*Math.sin(u*4.3 + z) * u*u + .077*Math.sin(u*2.3+z*1.58)*foam);
                flow.push(u, travel, foam, y);
                if (!first || !j) continue;
                const b=first+j, a=b-across-1;
                indices.push(a-1,b-1,b, a-1,b,a);
            }
        }
        // Start the water inside the spring recess. The shelf edges are
        // cut by the valley terrain, so the wet margins have no raised rim.
        const lip=start+sections.length-1;
        for(let j=-steps;j<(lip-start)*steps;j++) {
            const z=start+j/steps, p=spring.sample(z);
            const steep=THREE.MathUtils.smoothstep(p.slope,.49,2.75);
            strip(p.x,p.y,z,p.w+.14, .93+p.slope*1.04, .60*p.foam+.20*steep);
        }
        const [x,y,w] = sections[sections.length-1];
        for (let j=0;j<=steps*2;j++) {
            const t=j/(steps*2);
            strip(x+(impact[0]-x)*t, y-(y-1.528)*t*t, lip+(impact[1]-lip)*t,
                w*(1-.24*t+.26*t**3)+.07*(1-t), 1+3*t, .08+.92*t*t, .082*(1-t)**2);
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices,3));
        geometry.setAttribute('flow', new THREE.Float32BufferAttribute(flow,4));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();
        // Advect the existing river texture by travel time instead of world Z
        // to keep streaks running downstream on steep and nearly flat sections.
        const material = new THREE.ShaderMaterial({
            uniforms, side: THREE.DoubleSide, transparent: true, depthWrite: false,
            vertexShader: `
                ${basin.glsl}
                attribute vec4 flow;
                varying vec4 course;
                varying vec3 world, surfaceNormal;
                void main(){
                    course=flow;
                    world=position;
                    world.y-=basinDrop(position.z)*(1.-smoothstep(1.52,3.01,flow.w));
                    surfaceNormal=normal;
                    gl_Position=projectionMatrix*modelViewMatrix*vec4(world,1.);
                }`,
            fragmentShader: `
                ${basin.glsl}
                uniform sampler2D ripples;
                uniform float rippleTime, darkness;
                uniform vec2 climate;
                uniform vec3 weather, skyTone, lightDirection, eyeDirection;
                uniform float overview;
                varying vec4 course;
                varying vec3 world, surfaceNormal;
                void main(){
                    vec2 uv=course.xy;
                    // Match the brook's scale, depth tint and sun glints on
                    // the shelves. Only fast, aerated water forms white streaks.
                    vec2 st=vec2(uv.x*.55,(uv.y-rippleTime*.77)*.39);
                    vec4 a=texture2D(ripples,st);
                    vec4 b=texture2D(ripples,st*vec2(2.47,1.73)+a.rg*.055-rippleTime*.039);
                    vec2 slope=(a.rg-.5)*1.62+(b.gr-.5)*.76;
                    vec3 eye=normalize(mix(cameraPosition-world,-eyeDirection*80.,overview));
                    vec3 n=normalize(surfaceNormal+vec3(slope.x,.0,slope.y)*.104);
                    float fresnel=pow(1.-min(1.,abs(dot(eye,n))),3.);
                    float gloss=pow(max(.0,dot(n,normalize(eye+lightDirection))),84.);
                    float light=(1.-darkness)*(1.-.55*weather.x);
                    float edge=smoothstep(.58,1.,abs(uv.x)+.115*a.r);
                    vec4 lens=texture2D(ripples,st*.81+slope*.062);
                    float caustic=lens.b*(.28+.6*b.b+.38*a.r)+.25*b.b;
                    vec3 base=mix(vec3(.073,.224,.264),vec3(.11,.52,.58),light);
                    base*=.88+.17*edge+.10*slope.x+.074*slope.y;
                    base+=vec3(.18,.18,.06)*edge*(.25+.75*light);
                    base+=vec3(.17,.275,.24)*caustic*(.16+.84*light);
                    base=mix(base,skyTone,.095+.37*fresnel);
                    float stripes=texture2D(ripples,st*vec2(3.4,1.46)+.072*b.rg).r;
                    float white=smoothstep(.55,1.4,.29*a.b+.19*b.b+.30*a.r+.19*b.a+course.z*(.49+.52*stripes)+edge*.29);
                    float runout=smoothstep(.22,.55,course.z)*smoothstep(.72,.97,n.y);
                    white+=runout*(1.-white)*(.12+.50*stripes+.24*b.b);
                    vec3 lighting=mix(vec3(.27,.35,.49),vec3(1.),light);
                    vec3 tint=mix(base,vec3(.91,.99,1.)*lighting,white)+.45*gloss*light;
                    float frozen=smoothstep(.05,.89,climate.y);
                    float vein=texture2D(ripples,uv*vec2(.56,.27)).b;
                    tint=mix(tint,(vec3(.68,.85,.94)+vein*.18)*lighting,frozen);
                    // Recess shading also applies when the spring freezes.
                    tint*=mix(.12,1.,smoothstep(-47.32,-45.55,world.z));
                    // Feather the curtain into the moving foam on the pool,
                    // breaking its silhouette into finer strands in free fall.
                    float landing=smoothstep(1.50,1.665,course.w+.075*(b.r-.5));
                    float fringe=smoothstep(.67,1.,abs(uv.x));
                    float veil=1.-fringe*(.54+.44*a.g);
                    float alpha=mix((.74+.21*white)*veil,.97,frozen);
                    tint=mix(tint,vec3(.87,.97,1.) * lighting * (.77+.28*a.g),1.-smoothstep(1.58,1.92,course.w));
                    gl_FragColor=vec4(tint,alpha*landing*springStrength());
                }`
        });
        const water = new THREE.Mesh(geometry, material);
        water.name = 'North spring';
        water.renderOrder = 2;
        scene.add(water);
        return {branch:feeder(THREE,scene,spring.race),vertices,indices};
    };
})();
