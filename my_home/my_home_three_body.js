(() => {
    'use strict';

    // Integrate at a fixed rate, independent of rendering FPS. G and each mass
    // are 1 in orbital units. The initial state is close to the figure eight.
    const tick = 1 / 120;
    const step = tick * .085;
    const year = 138;
    const normalOffset = .27, closestOffset = .25;
    const up = Math.sin(.54), front = Math.cos(.54);
    const spin = -2 * Math.PI / 151;

    window.createMyHomeThreeBody = initial => {
        // Start with the original framed composition. Copy it before writing
        // the live projection back into the sky renderer's shared vectors.
        const opening = initial?.map(sun => sun.clone());
        let hold = opening ? 2 : 0;
        // Scale separation and speed together (v proportional to 1/sqrt(r)).
        // This changes the period each session without destabilising close passes.
        const radius = 1 + .032 * (Math.random() - .5);
        const p = [-.97000436, .24308753, 0, 0, .97000436, -.24308753].map(x => x * radius);
        const heading = .00036 * (Math.random() - .5);
        const vx = (.466203685 * Math.cos(heading) - .43236573 * Math.sin(heading)) / Math.sqrt(radius);
        const vz = (.43236573 * Math.cos(heading) + .466203685 * Math.sin(heading)) / Math.sqrt(radius);
        const v = [vx, vz, -2 * vx, -2 * vz, vx, vz];
        const a = [0, 0, 0, 0, 0, 0];
        let remainder = 0, elapsed = 0;

        function accelerate() {
            a.fill(0);
            for (let i = 0; i < 6; i += 2) for (let j = i + 2; j < 6; j += 2) {
                const x = p[j] - p[i], z = p[j + 1] - p[i + 1];
                const r2 = x * x + z * z;
                const inv = 1 / (r2 * Math.sqrt(r2));
                a[i] += x * inv;
                a[i + 1] += z * inv;
                a[j] -= x * inv;
                a[j + 1] -= z * inv;
            }
        }
        accelerate();

        function integrate() {
            // Velocity Verlet. Apply the two half kicks around the drift.
            for (let i = 0; i < 6; i++) {
                v[i] += a[i] * step * .5;
                p[i] += v[i] * step;
            }
            accelerate();
            for (let i = 0; i < 6; i++) v[i] += a[i] * step * .5;
        }

        return (seconds, suns, scale) => {
            // Do not try to catch up a long background pause in one frame.
            let dt = Number.isFinite(seconds) ? Math.max(0, Math.min(.1, seconds)) : 0;
            if (hold > 0) {
                const pause = Math.min(dt, hold);
                dt -= pause;
                hold -= pause;
            }
            elapsed += dt;
            const t = Math.min(1, elapsed / 6);
            const blend = t*t*(3 - 2*t);
            remainder += dt;
            while (remainder >= tick) {
                integrate();
                remainder -= tick;
            }
            const partial = remainder * step / tick;
            // View the orbital plane from an inclined, moving observation point.
            // The observer has no mass and does not perturb the three orbits.
            const phase = elapsed * 2 * Math.PI / year;
            const eyeX = .97 * Math.sin(phase), eyeZ = -1.28 * Math.cos(phase);
            const roll = .45 * Math.sin(phase);
            const cosRoll = Math.cos(roll), sinRoll = Math.sin(roll);
            const yaw = spin * elapsed - .105;
            const sin = Math.sin(yaw), cos = Math.cos(yaw);
            let closestSq = Infinity;
            for (let i = 0; i < 3; i++) {
                const j = i * 2;
                const x = p[j] + partial * (v[j] + a[j] * partial * .5) - eyeX;
                const z = p[j + 1] + partial * (v[j + 1] + a[j + 1] * partial * .5) - eyeZ;
                suns[i].set(x, 0, z);
                closestSq = Math.min(closestSq, x*x + z*z);
            }
            // Dip toward the orbital plane only within half an orbital unit.
            // Use one common observer for all three stars and keep at least
            // .25 units clear of the plane even directly under a star.
            const rise = Math.max(0, Math.min(1, (closestSq - .04) / (.25 - .04)));
            const clearance = closestOffset + (normalOffset - closestOffset) * rise*rise*(3 - 2*rise);
            for (let i = 0; i < 3; i++) {
                const { x, z } = suns[i];
                const vertical = clearance * front + z * up;
                const height = vertical * cosRoll - x * sinRoll;
                const east = x * cosRoll + vertical * sinRoll;
                const depth = z * front - clearance * up;
                const sun = suns[i].set(east * cos + depth * sin, height, depth * cos - east * sin);
                const distance = sun.length();
                scale[i] = .64 / distance;
                sun.divideScalar(distance);
                if (opening) {
                    // Keep the orange and blue suns on their respective sides
                    // during the handoff, without crossing through the middle.
                    sun.x = -sun.x;
                    if (blend < 1) {
                        sun.lerp(opening[i], 1 - blend).normalize();
                        scale[i] = 1 + (scale[i] - 1) * blend;
                    }
                }
            }
        };
    };
})();
