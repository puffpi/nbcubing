(() => {
    'use strict';

    // Both directions follow the same curve. u = 0 is eye level, u = 1 the map.
    window.createMyHomeCamera = (game, mapDistance) => {
        const { THREE, canvas, walkCamera, overview } = game;
        const { lerp, smoothstep } = THREE.MathUtils;
        const travel = new THREE.Camera();
        const focus = new THREE.Vector3();
        const eyeDistance = 4.8;

        function pose(move, u) {
            const { yaw, pitch, turn, tilt } = move;
            const distance = eyeDistance * (mapDistance / eyeDistance) ** u;
            // Yaw and pitch only. Banking during a turn tilts the horizon.
            travel.rotation.set(lerp(pitch, -tilt, u), yaw + turn * u, 0, 'YXZ');
            travel.position.copy(focus).lerp(game.orbitTarget, u * u);
            travel.translateZ(distance);
            // Backing away while looking up would initially move the lens down.
            // Keep the vertical path above a gently rising floor instead.
            const rise = (distance - eyeDistance) / (mapDistance - eyeDistance);
            travel.position.y = Math.max(travel.position.y,
                lerp(walkCamera.position.y, overview.position.y, u * rise));
            return distance;
        }

        function begin(start, from) {
            const { yaw, pitch, x, z } = game.player;
            const delta = game.angle - yaw;
            const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
            const tilt = Math.max(game.tilt, .32, Math.asin(overview.top / 96));
            const move = { start, from, yaw, pitch, turn, tilt, duration: 1150 };
            focus.set(0, 0, -eyeDistance).applyQuaternion(walkCamera.quaternion).add(walkCamera.position);

            // Avoid sweeping through a roof, wall or hillside, or forcing the player
            // through a large turn. Test the close part of the path only once.
            let unsafe = Math.hypot(turn, pitch + tilt) > 1.15 || pitch > .48 ||
                Math.hypot(x - game.orbitTarget.x, z - game.orbitTarget.z) > overview.top * 1.2;
            for (let i = 1; !unsafe && i <= 60; i++) {
                const distance = eyeDistance + .34 * i;
                pose(move, Math.log(distance / eyeDistance) / Math.log(mapDistance / eyeDistance));
                const p = travel.position;
                if (p.y > 11) break;
                unsafe = game.blocked(p.x, p.y - .45, p.z);
            }
            if (unsafe) {
                move.short = true;
                move.duration = 560;
                // Centre the short move on the player's position on the map.
                overview.updateMatrixWorld();
                const point = walkCamera.position.clone().project(overview);
                const percent = n => 50 + 40 * THREE.MathUtils.clamp(n, -1, 1);
                move.origin = percent(point.x) + '% ' + percent(-point.y) + '%';
            }
            return move;
        }

        function camera(move, progress) {
            const t = progress * progress * (3 - 2 * progress);
            const entering = game.view === 'walk';
            if (move.short) {
                if (!move.layer) return move.from;
                move.layer.style.opacity = 1 - t;
                const map = entering ? move.layer : canvas;
                map.style.transformOrigin = move.origin;
                map.style.transform = 'scale(' + (1 + .36 * (entering ? t : 1 - t)) + ')';
                return entering ? walkCamera : overview;
            }
            const u = entering ? 1 - t : t;
            const distance = pose(move, u);
            // Change the apparent size on a shared focal plane at a logarithmic
            // rate. A raw lerp between projection matrices jumps near the player.
            const closeSpan = eyeDistance / walkCamera.projectionMatrix.elements[5];
            const span = closeSpan * (overview.top / closeSpan) ** u;
            const ortho = smoothstep(u, .13, .84);
            const k = 1 - ortho, offset = ortho * distance, scale = distance / span;
            const near = walkCamera.near, far = overview.far;
            // Clip w = k * depth + offset. Remap the near/far planes to -1/+1.
            const wNear = k * near + offset, wFar = k * far + offset;
            const depth = (wNear + wFar) / (far - near);
            travel.projectionMatrix.set(
                scale / walkCamera.aspect, 0, 0, 0,
                0, scale, 0, 0,
                0, 0, -depth, -wNear - near * depth,
                0, 0, -k, offset
            );
            travel.projectionMatrixInverse.copy(travel.projectionMatrix).invert();
            travel.userData.overhead = (distance - eyeDistance) / (mapDistance - eyeDistance);
            travel.userData.focusOffset = mapDistance - distance;
            travel.updateMatrixWorld();
            return travel;
        }

        // In enclosed spaces, blend a single outgoing frame over the incoming
        // scene while moving the map in the same direction. No second render loop.
        function capture(move) {
            const layer = document.createElement('canvas');
            layer.width = canvas.width;
            layer.height = canvas.height;
            layer.style.cssText = 'position:absolute;inset:0;pointer-events:none';
            const context = layer.getContext('2d');
            if (!context) return;
            context.drawImage(canvas, 0, 0);
            canvas.after(layer);
            move.layer = layer;
        }

        function end(move) {
            if (move?.layer) {
                move.layer.remove();
                canvas.style.removeProperty('transform');
                canvas.style.removeProperty('transform-origin');
            }
        }
        return { begin, camera, capture, end };
    };
})();
