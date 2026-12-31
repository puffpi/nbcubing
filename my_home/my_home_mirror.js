(() => {
    'use strict';

    // The vanity faces +X. Match the glass inside the walnut frame in
    // build_my_home_house.py. Its original backing remains for the far model.
    window.createMyHomeMirror = (THREE, scene, house, coarse) => {
        const width = 1.064, height = .995;
        const centre = house.position.clone().add(new THREE.Vector3(-5.623, 1.589, -2.859));
        const bounds = new THREE.Box3().setFromCenterAndSize(centre, new THREE.Vector3(.01, height, width));
        const eye = new THREE.PerspectiveCamera();
        eye.rotation.y = -Math.PI / 2;
        eye.layers.set(1);
        // Limit the extra pass to the interior, sharing its existing batches
        // and lights. The mirror plane itself stays on layer zero.
        house.traverse(part => { if (part.isMesh) part.layers.enable(1); });
        scene.traverse(part => { if (part.isLight) part.layers.enable(1); });
        const last = new THREE.Vector3(Infinity, Infinity, Infinity);
        const lastLook = new THREE.Quaternion();
        const door = scene.getObjectByName('Washroom door');
        let target, lastUpdate = -Infinity, lastAngle;
        function setup() {
            const w = coarse ? 448 : 640;
            target = new THREE.WebGLRenderTarget(w, Math.round(w * height / width));
            target.texture.generateMipmaps = false;
            target.texture.minFilter = THREE.LinearFilter;
            const surface = new THREE.Mesh(new THREE.PlaneGeometry(width, height),
                new THREE.MeshBasicMaterial({ map: target.texture, color: 0xf3f8fa }));
            surface.name = 'Vanity reflection';
            surface.position.copy(centre).sub(house.position);
            surface.rotation.y = Math.PI / 2;
            // The virtual eye looks toward +X, so its right is the mirror's left.
            target.texture.repeat.x = -1;
            target.texture.offset.x = 1;
            house.add(surface);
        }

        function visible(p, frustum) {
            if (!frustum.intersectsBox(bounds)) return false;
            const x = p.x - house.position.x, y = p.y - house.position.y, z = p.z - house.position.z;
            if (p.x <= centre.x + .08 || x > 3.8 || y < 0 || y > 2.8 || z < -4.3 || z > 2.8) return false;
            if (x <= -3.56) return z < -2.03 && y < 2.3;
            // Only sightlines through the open washroom door can reach the glass.
            const t = (x + 3.56) / (p.x - centre.x);
            return z + (-3.391 - z) * t < -2.28 && z + (-2.327 - z) * t > -3.24 &&
                y + (1.091 - y) * t < 2.16;
        }

        return (renderer, camera, frustum, time, busy) => {
            const p = camera.position;
            if (!visible(p, frustum)) return;
            // A stationary viewer still sees every frame of a moving door,
            // including the final angle and instant reduced-motion changes.
            const angle = door.rotation.y;
            const still = last.distanceToSquared(p) < .000004 && lastLook.angleTo(camera.quaternion) < .001;
            if (angle === lastAngle &&
                time - lastUpdate < (still ? 420 : busy ? 64 : 32)) return;
            lastAngle = angle;
            lastLook.copy(camera.quaternion);
            if (!target) setup();
            lastUpdate = time;
            last.copy(p);
            const d = p.x - centre.x;
            eye.position.set(centre.x - d, p.y, p.z);
            const x = centre.z - p.z, y = centre.y - p.y;
            eye.projectionMatrix.makePerspective(x-width/2, x+width/2, y+height/2, y-height/2, d, d+15);
            eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
            const previous = renderer.getRenderTarget(), shadow = renderer.shadowMap;
            const pending = shadow.needsUpdate, background = scene.background;
            try {
                shadow.needsUpdate = false;
                scene.background = scene.fog.color;
                renderer.setRenderTarget(target);
                renderer.render(scene, eye);
            } finally {
                renderer.setRenderTarget(previous);
                scene.background = background;
                shadow.needsUpdate = pending;
            }
        };
    };
})();
