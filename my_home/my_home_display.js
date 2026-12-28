(() => {
    'use strict';

    // A shared black-glass LCD. Only redraw the phosphor mask on value changes.
    const digits=['abcdef','bc','abdeg','abcdg','bcfg','acdfg','acdefg','abc','abcdefg','abcdfg','adef'];
    const segments=[
        [8,0,58,0],[66,8,66,56],[66,72,66,120],[8,128,58,128],
        [0,72,0,120],[0,8,0,56],[8,64,58,64]
    ];
    window.createMyHomeDisplay = (THREE,label='')=>{
        const panel=document.createElement('canvas');
        panel.width=512;
        panel.height=256;
        const ctx=panel.getContext('2d');
        const texture=new THREE.CanvasTexture(panel);
        texture.encoding=THREE.sRGBEncoding;
        texture.anisotropy=2;
        const material=new THREE.MeshBasicMaterial({map:texture});
        // Reflect a broad window and a narrow highlight on the cover glass.
        // A local normal keeps the grazing reflection correct on rotated units.
        material.onBeforeCompile=shader=>{
            const varying='varying vec3 panelReflection; varying float panelEdge;\n';
            shader.vertexShader=varying+shader.vertexShader.replace('#include <project_vertex>',`
                #include <project_vertex>
                vec3 face=normalize(mat3(modelMatrix)*normal);
                vec3 incident=normalize((isOrthographic?vec3(0.,0.,-1.):mvPosition.xyz)*mat3(viewMatrix));
                panelReflection=reflect(incident,face);
                panelEdge=1.-abs(dot(incident,face));
            `);
            shader.fragmentShader=varying+shader.fragmentShader.replace('#include <map_fragment>',`
                #include <map_fragment>
                vec3 ray=normalize(panelReflection);
                float band=ray.y+.36*ray.x-.12*ray.z;
                float streak=1.-smoothstep(.0,.065,abs(band-.115));
                float sheen=smoothstep(-.13,.29,band)*(1.-smoothstep(.29,.45,band));
                float fresnel=panelEdge*panelEdge;
                float light=.007*smoothstep(-.05,.18,ray.y)+.043*sheen+.034*streak+.14*fresnel;
                vec3 reflectionColor=vec3(.66,.82,1.);
                #ifdef USE_FOG
                    reflectionColor*=.14+.86*fogColor;
                #endif
                diffuseColor.rgb += (1.-diffuseColor.rgb)*reflectionColor*light;
            `);
        };
        function bar(x,y,u,v) {
            const len=Math.hypot(u-x,v-y);
            ctx.save();
            ctx.translate(x,y);
            ctx.rotate(Math.atan2(v-y,u-x));
            ctx.beginPath();
            ctx.moveTo(-4,0);ctx.lineTo(3,-6);ctx.lineTo(len-3,-6);
            ctx.lineTo(len+4,0);ctx.lineTo(len-3,6);ctx.lineTo(3,6);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        }
        const advance=c=>c==='.'||c===','?28:c==='°'?42:94;
        let last;
        function set(value) {
            if(value===last) return;
            last=value;
            ctx.fillStyle='#05090d';
            ctx.fillRect(0,0,512,256);
            ctx.save();
            ctx.shadowColor='rgba(194,231,255,.94)';
            ctx.shadowBlur=10;
            ctx.fillStyle='#f5fcff';
            if(label) {
                ctx.font='600 42px "Microsoft YaHei", sans-serif';
                ctx.textAlign='center';
                ctx.fillText(label,256,57);
            }
            const width=[...value].reduce((n,c)=>n+advance(c),0);
            const scale=Math.min(label ? 1.06 : 1.29,458/width);
            ctx.translate(256-(width/2-14)*scale,(label ? 157 : 128)-64*scale);
            ctx.scale(scale,scale);
            for(const c of value) {
                if(c==='.'||c===',') {
                    ctx.beginPath();ctx.arc(-2,126,7.2,0,Math.PI*2);ctx.fill();
                    if(c===',')bar(-2,132,-7,143);
                } else if(c==='°') {
                    ctx.beginPath();ctx.arc(7,12,13,0,Math.PI*2);
                    ctx.strokeStyle='#f5fcff';ctx.lineWidth=8;ctx.stroke();
                } else {
                    const mask=digits[c==='C'?10:Number(c)];
                    for(const segment of mask) bar(...segments[segment.charCodeAt(0)-97]);
                }
                ctx.translate(advance(c),0);
            }
            ctx.restore();
            texture.needsUpdate=true;
        }
        return {material,set};
    };
})();
