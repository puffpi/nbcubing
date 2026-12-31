(() => {
    'use strict';

    // The basin belongs to the running sky simulation, never to farm/save data.
    window.createMyHomeBasin = (THREE, river) => {
        const { clamp, smoothstep, lerp } = THREE.MathUtils;
        // Supply, boiling, fire intensity and plant vitality. Shared by all water passes.
        const state = { value: new THREE.Vector4(1, 0, 0, 1) };
        const v = state.value;
        // Local firelight is baked once from the actual emitters. A texture
        // lookup replaces hundreds of dynamic lights and their shadow passes.
        const lighting = { heatMap: { value: null }, heatTime: { value: 0 }, basin: state };
        const glow = `
            uniform sampler2D heatMap;
            uniform float heatTime;
            float localFire(vec3 p) {
                if (basin.z < .008 || max(abs(p.x),abs(p.z)) > 56.) return 0.;
                vec3 heat = texture2D(heatMap, p.xz / 112. + .5).rgb;
                if (heat.r < .016) return 0.;
                vec2 fuel = heat.gb / heat.r;
                float delta = abs(p.y-20.*fuel.x);
                float fade = (1.-smoothstep(.12,1.83,delta)) * smoothstep(fuel.y,fuel.y+.31,basin.z);
                float phase = dot(p.xz,vec2(.51,.82));
                float pulse = .86 + .085*sin(heatTime*6.2+phase) + .055*sin(heatTime*11.73+phase*2.);
                return pulse * fade * heat.r;
            }
        `;
        let temperature = 16, mildSeconds = 0, recharging = false;
        // Leaving the three-sun sky cools the same basin in place. Returning
        // before it settles resumes from the actual water level and plant state.
        function recover(dt) {
            if (dt <= 0) return;
            mildSeconds = 0;
            recharging = false;
            temperature += (16 - temperature) * (1 - Math.exp(-dt / 2.6));
            if (Math.abs(temperature - 16) < .01) temperature = 16;
            v.z = Math.max(0, v.z - dt / 3.6);
            v.y = Math.max(0, v.y - dt / 3);
            v.x = Math.min(1, v.x + dt / 14 * (1 - smoothstep(Math.max(v.y,v.z),0,.72)));
            const vitality = smoothstep(v.x, .015, .9);
            if (v.w < vitality) v.w = Math.min(vitality, v.w + dt / 10);
        }

        function evolve(dt, irradiance) {
            if (dt <= 0) return temperature;
            const target = -22 + 93 * (1 - Math.exp(-.76 * irradiance));
            // Meltwater buffers brief warm spells during recovery. Never delay a cold snap.
            const inertia = recharging && target > temperature ? 18 : 5;
            temperature += (target - temperature) * (1 - Math.exp(-dt / inertia));
            // A plunge from extreme heat into winter crosses the mild range too.
            // Require a sustained favourable sun position before admitting any new water.
            const mild = temperature > 3 && temperature < 46 && target > 0 && target < 53;
            mildSeconds = clamp(mildSeconds + (mild ? dt : -2 * dt), 0, 4);
            if (v.x < 1 && mildSeconds >= 4) recharging = true;
            if (temperature <= 1 || temperature >= 52) recharging = false;

            const boil = smoothstep(temperature, 46, 60);
            const fire = smoothstep(temperature, 52, 65);
            v.y += (boil - v.y) * (1 - Math.exp(-dt / (boil > v.y ? 1.65 : 1.1)));
            v.z += (fire - v.z) * (1 - Math.exp(-dt / (fire > v.z ? 1.35 : 1.85)));
            if (v.y < .001 && !boil) v.y = 0;
            if (v.z < .001 && !fire) v.z = 0;
            const loss = smoothstep(temperature, 54, 65) * smoothstep(v.y, .36, .94);
            const gain = recharging ? smoothstep(temperature, 1, 7) * (1 - smoothstep(temperature, 45, 52)) : 0;
            v.x = clamp(v.x + dt * (gain / 14 - loss / 12), 0, 1);
            if (v.x === 1) recharging = false;
            const vitality = smoothstep(v.x, .025, .83) * (1 - .38 * v.y);
            v.w += (vitality - v.w) * (1 - Math.exp(-dt / (vitality > v.w ? 3.5 : 1.8)));
            if (Math.abs(v.w - vitality) < .001) v.w = vitality;
            return temperature;
        }

        // One continuous profile for the spring, the river and the deeper lake.
        // A finite travel time lets the river fill first and the lower lake fill last.
        const start = river.start, end = river.end, span = end - start;
        const head = .36, cut = 1.59, lakeCut = 3.92;
        function level(z) {
            const delay = head * clamp((z - start) / span, 0, 1);
            const depth = lerp(cut, lakeCut, smoothstep(z, end, end + 5));
            return river.level - depth * clamp(1 - (1 + head) * v.x + delay, 0, 1);
        }
        const glsl = `
            uniform vec4 basin;
            float basinDrop(float z) {
                float delay = ${head} * clamp((z - (${start.toFixed(2)})) / ${span.toFixed(2)}, 0., 1.);
                float depth = mix(${cut}, ${lakeCut}, smoothstep(${end.toFixed(2)}, ${(end + 5).toFixed(2)}, z));
                return depth * clamp(1. - ${(1+head).toFixed(2)} * basin.x + delay, 0., 1.);
            }
            float basinLevel(float z) { return ${river.level.toFixed(3)} - basinDrop(z); }
            float springStrength() { return smoothstep(0., .39, basin.x); }
        `;
        return { state, glsl, lighting, glow, level, evolve, recover,
            get spring() { return smoothstep(v.x, 0, .39); },
            get temperature() { return temperature; },
            get recharging() { return recharging; }
        };
    };
})();
