(() => {
    'use strict';

    // Both directions follow the same curve. u = 0 is eye level, u = 1 the map.
    window.createMyHomeCamera = (game, mapDistance) => {
        const { THREE, walkCamera, overview } = game;
        const { lerp, smoothstep } = THREE.MathUtils;
        const travel = new THREE.Camera();
        const focus = new THREE.Vector3();
        const back = new THREE.Vector3();
        const eyeDistance = 4.8;

        function pose(move, u) {
            const { yaw, pitch, turn, tilt } = move;
            const distance = eyeDistance * (mapDistance / eyeDistance) ** u;
            // Start a wide turn a little later on the ascent. Look down during
            // the arc so nearby scenery doesn't whip across the horizon.
            const heading = u - .42 * move.sweep * u * (1 - u);
            const arc = 4 * u * (1 - u);
            const pitchProgress = u + .13 * arc * smoothstep(pitch, 0, .85);
            const straight = lerp(pitch, -tilt, pitchProgress);
            const curve = Math.max(move.sweep, move.sheltered ? .74 : 0);
            const elevation = lerp(straight, Math.min(straight, -1.05), .26 * curve * arc);
            travel.rotation.set(elevation, yaw + turn * heading, 0, 'YXZ');
            travel.position.copy(focus).lerp(game.orbitTarget, u * u * lerp(1, u, move.pan));
            travel.translateZ(distance);
            // Decouple the climb from pitch. Even a player looking straight up
            // must gain altitude steadily as the lens backs out of a room.
            const rise = (overview.position.y - walkCamera.position.y) / (mapDistance - eyeDistance);
            const launch = Math.max(.09 + .52 * curve, -Math.sin(pitch));
            travel.position.y = walkCamera.position.y + (distance - eyeDistance) * lerp(launch, rise, u);
            return distance;
        }

        function begin(start) {
            const { yaw, pitch, x, z } = game.player;
            const delta = game.angle - yaw;
            const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
            const tilt = Math.max(game.tilt, .32, Math.asin(overview.top / 96));
            const sweep = smoothstep(Math.abs(turn), .65, Math.PI);
            const pan = smoothstep(Math.hypot(x - game.orbitTarget.x, z - game.orbitTarget.z) / overview.top, .8, 2);
            const duration = Math.max(1150 + 800 * Math.max(sweep, .55 * pan),
                630 * Math.hypot(turn, pitch + tilt) + 310 * smoothstep(pitch, .3, 1.2));
            const move = { start, yaw, pitch, turn, tilt, sweep, pan, duration, sheltered: false };
            focus.set(0, 0, -eyeDistance).applyQuaternion(walkCamera.quaternion).add(walkCamera.position);

            // Check the low part of the flight once, in either direction.
            // A wall or roof behind the player needs a temporary cutaway.
            for (let i = 1; i <= 60; i++) {
                const distance = eyeDistance + .34 * i;
                pose(move, Math.log(distance / eyeDistance) / Math.log(mapDistance / eyeDistance));
                const p = travel.position;
                if (p.y > 11) break;
                if (game.blocked(p.x, p.y - .45, p.z)) {
                    move.sheltered = true;
                    break;
                }
            }
            return move;
        }

        function camera(move, progress) {
            const t = progress * progress * (3 - 2 * progress);
            const u = game.view === 'walk' ? 1 - t : t;
            const distance = pose(move, u);
            // Change the apparent size on a shared focal plane at a logarithmic
            // rate. A raw lerp between projection matrices jumps near the player.
            const closeSpan = eyeDistance / walkCamera.projectionMatrix.elements[5];
            const span = closeSpan * (overview.top / closeSpan) ** u;
            const ortho = smoothstep(u, .13, .84);
            const k = 1 - ortho, offset = ortho * distance, scale = distance / span;
            let near = lerp(walkCamera.near, overview.near, u);
            const far = lerp(walkCamera.far, overview.far, u);
            if (move.sheltered && u < .57) {
                // Move the clip plane forward to the original eye position, then
                // smoothly reveal the outside once clear of the building.
                back.set(0, 0, 1).applyQuaternion(travel.quaternion);
                const depthToEye = travel.position.dot(back) - walkCamera.position.dot(back);
                // Keep the lower edge above the valley floor. The projection
                // gradually becomes orthographic, so include its fixed span.
                const cos = Math.cos(travel.rotation.x), sin = Math.sin(travel.rotation.x);
                const floor = (travel.position.y - 2.08 - cos * offset / scale) /
                    Math.max(.001, cos * k / scale - sin);
                const cut = Math.min(depthToEye, floor);
                near = lerp(near, Math.max(near, cut), 1 - smoothstep(u, .24, .57));
            }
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
            travel.userData.eyeField = closeSpan / eyeDistance;
            travel.userData.overhead = (distance - eyeDistance) / (mapDistance - eyeDistance);
            travel.userData.focusOffset = mapDistance - distance;
            travel.updateMatrixWorld();
            return travel;
        }

        return { begin, camera };
    };
})();
