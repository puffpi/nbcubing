(() => {
    'use strict';

    window.createMyHomeTrainCabins = ({ box, drum, ball, solid }, lounge, _headroom,
        windows = [-4.175, -2.505, -.835, .835, 2.505, 4.175]) => {
        // Both saloons use the same timber, velvet and aged brass. Keep the
        // lighter finishes for small trim, linen and crockery near the lamps.
        const walnut = '#50382f', veneer = '#745242', edge = '#352621', oak = '#926e54';
        const brass = '#b89561', bronze = '#836442', gold = '#d6b780', ivory = '#eadcc3';
        const claret = '#733344', velvetShade = '#512533', piping = '#935060';
        const lamp = '!#ffe6ba', china = '#f4ead8', linen = '#ceb89a', coffee = '#402820';
        const bindings = [claret, walnut, '#685751', oak, velvetShade, '#a18a6b'];
        const sides = [-1, 1], halfPi = Math.PI / 2;

        // Align the drapes with each shorter window.
        // The projecting cornice sits just above the 2.08 m window head.
        function windowDress(side, z) {
            const x = side * 1.374;
            box(velvetShade, x, 2.165, z, .118, .138, 1.424);
            box(brass, x, 2.107, z, .126, .022, 1.436);
            box(gold, side * 1.306, 2.173, z, .02, .064, .064, Math.PI / 4);
            for (const end of sides) {
                const tie = z + end * .624;
                // Anchor the upper and lower pleats to the same brass tieback.
                const pleat = (height, spread) => {
                    const angle = -end * Math.atan(spread / height);
                    const length = Math.hypot(height, spread);
                    const y = 1.414 + height / 2, p = tie - end * spread / 2;
                    box(claret, x, y, p, .083, length, .15, angle);
                    box(velvetShade, side * 1.329, y, p + end * .033, .026, length, .038, angle);
                    box(piping, side * 1.33, y, p - end * .035, .029, length, .021, angle);
                };
                pleat(.702, .099);
                pleat(-.365, .073);
                drum(brass, x, 1.414, tie, .15, .046, .196);
            }
        }

        function tableLamp(x, y, z) {
            drum(bronze, x, y + .016, z, .145, .032, .145);
            drum(gold, x, y + .142, z, .031, .249, .031);
            drum(brass, x, y + .248, z, .086, .064, .086);
            ball(lamp, x, y + .324, z, .228, .185, .228);
            drum(brass, x, y + .303, z, .229, .014, .229);
            drum(bronze, x, y + .422, z, .047, .027, .047);
        }

        function placeSetting(side, mid, end) {
            const x = side * .987, z = mid + end * .284;
            drum(brass, x, .789, z, .26, .015, .26);
            drum(china, x, .801, z, .245, .014, .245);
            drum(ivory, x, .811, z, .168, .008, .168);
            box(claret, x, .826, z, .066, .027, .154, 0, end * .41);
            box(gold, x, .829, z, .078, .035, .024, 0, end * .41);
            for (const hand of sides) {
                const utensil = x + hand * .168;
                box(brass, utensil, .789, z, .013, .012, .183);
                box(gold, utensil, .79, z - end * .06, hand === end ? .028 : .018, .013, .073);
            }
            const cx = side * 1.25, cz = mid + end * .192;
            drum(china, cx, .79, cz, .132, .016, .132);
            drum(china, cx, .835, cz, .087, .081, .087);
            drum(brass, cx, .876, cz, .09, .008, .09);
            drum(coffee, cx, .881, cz, .075, .005, .075);
            drum(ivory, cx, .839, cz + end * .047, .044, .012, .053, 0, 0, halfPi);
        }

        function diningBay(side, mid) {
            const x = side * 1.014;
            for (const end of sides) {
                const z = mid + end * .953;
                box(edge, x, .121, z, .667, .242, .48);
                box(veneer, x, .27, z, .746, .116, .554);
                box(brass, x, .321, z, .751, .018, .56);
                box(velvetShade, x, .392, z, .727, .136, .536);
                box(claret, x, .446, z, .733, .019, .541);
                box(walnut, x, .6, mid + end * 1.258, .754, .94, .113, end * .14);
                // The backs are the first things seen from the platform door.
                box(oak, x, .719, mid + end * 1.333, .61, .508, .011, end * .14);
                box(walnut, x, .719, mid + end * 1.339, .583, .484, .007, end * .14);
                box(brass, x, .719, mid + end * 1.344, .398, .019, .007, end * .14);
                box(brass, x, .719, mid + end * 1.351, .113, .113, .009, end * .14, 0, Math.PI / 4);
                box(velvetShade, x, .719, mid + end * 1.357, .081, .081, .008, end * .14, 0, Math.PI / 4);
                box(claret, x, .777, mid + end * 1.181, .724, .638, .136, end * .14);
                for (const fluting of [-.18, 0, .18]) {
                    box(piping, x + fluting, .765, mid + end * 1.113, .013, .56, .012, end * .14);
                }
                box(brass, x, 1.09, mid + end * 1.234, .754, .022, .145, end * .14);
                box(veneer, x, 1.118, mid + end * 1.234, .756, .043, .151, end * .14);
                box(walnut, side * .665, .506, z, .066, .19, .44);
                box(oak, side * .665, .615, z, .071, .034, .475);
                placeSetting(side, mid, end);
            }
            drum(bronze, x, .038, mid, .352, .076, .352);
            drum(walnut, x, .372, mid, .129, .61, .129);
            for (const y of [.112, .642]) drum(brass, x, y, mid, .162, .052, .162);
            box(veneer, x, .716, mid, .761, .082, .918);
            box(brass, x, .749, mid, .768, .019, .923);
            box(ivory, x, .766, mid, .769, .026, .923);
            box(ivory, side * .642, .66, mid, .026, .219, .923);
            box(claret, x, .78, mid, .77, .006, .194);
            box(claret, side * .625, .656, mid, .011, .253, .194);
            for (const sign of sides) {
                box(gold, x, .784, mid + sign * .073, .77, .005, .009);
                box(gold, side * .618, .656, mid + sign * .073, .005, .253, .009);
            }
            tableLamp(1.219 * side, .783, mid);
            solid(x, mid, .79, 2.786, 1.16);
        }

        // A brass hot-water urn, china stacks and a pair of leaf tea tins.
        function buffet() {
            box(edge, 1.125, .082, 0, .5, .164, 1.21);
            box(walnut, 1.125, .446, 0, .574, .657, 1.34);
            for (const end of sides) {
                const z = end * .308;
                box(veneer, .825, .434, z, .037, .553, .571);
                box(walnut, .801, .434, z, .018, .424, .44);
                box(brass, .781, .565, end * .119, .042, .077, .047);
                box(brass, .803, .206, z, .024, .014, .51);
            }
            box(brass, 1.106, .781, 0, .621, .036, 1.385);
            box(veneer, 1.106, .817, 0, .632, .049, 1.399);
            drum(bronze, 1.067, .88, 0, .29, .088, .29);
            drum(brass, 1.067, 1.113, 0, .239, .396, .239);
            for (const y of [.962, 1.275]) drum(gold, 1.067, y, 0, .248, .023, .248);
            drum(bronze, 1.067, 1.324, 0, .259, .031, .259);
            drum(brass, 1.067, 1.356, 0, .064, .04, .064);
            drum(bronze, .925, 1.036, 0, .044, .127, .044, 0, 0, halfPi);
            drum(gold, .878, 1.01, 0, .041, .081, .041);
            box(edge, .904, 1.078, 0, .024, .061, .088);
            for (const z of [-.472, -.291]) {
                drum(z < -.4 ? edge : claret, 1.132, .945, z, .152, .217, .152);
                drum(brass, 1.132, 1.054, z, .157, .026, .157);
                box(ivory, 1.057, .951, z, .007, .061, .096);
            }
            for (let i = 0; i < 5; i++) drum(china, 1.081, .855 + .031 * i, .383, .238, .024, .238);
            solid(1.103, 0, .648, 1.4, 1.38);
        }

        // Two-sided shelves sit on the piers between the outer windows.
        // The open backs let passengers see the books from either vestibule.
        function library(side, end) {
            const x = side * .915, z = end * 3.34;
            box(edge, x, .33, z + end * .153, .743, .66, .037);
            box(veneer, x, .334, z + end * .175, .581, .51, .021);
            box(walnut, x, .334, z + end * .19, .537, .469, .016);
            box(brass, x, .334, z + end * .205, .089, .089, .018, 0, 0, Math.PI / 4);
            for (const rail of sides) {
                box(walnut, x + rail * .348, .993, z, .055, 1.986, .337);
                box(oak, x + rail * .348, .993, z - end * .172, .018, 1.946, .014);
            }
            box(veneer, x, 2.01, z, .795, .078, .37);
            box(brass, x, 1.967, z, .781, .022, .364);
            box(walnut, x, .326, z, .646, .652, .311);
            box(veneer, x, .342, z - end * .16, .558, .508, .038);
            box(brass, x, .493, z - end * .196, .119, .024, .052);
            for (let row = 0; row < 3; row++) {
                const y = .646 + row * .437;
                box(veneer, x, y, z, .65, .048, .339);
                for (let i = 0; i < 6; i++) {
                    const index = (i + 2 * row + side + 3 * end + 6) % bindings.length;
                    const h = .247 + ((index * 3 + row) % 5) * .029;
                    const bx = x + (i - 2.5) * .101;
                    const bz = z + end * ((i % 3) - 1) * .009;
                    box(bindings[index], bx, y + .024 + h / 2, bz, .095, h, .247);
                    if (index % 2) box(gold, bx, y + h - .029, bz - end * .125, .078, .016, .009);
                }
            }
            solid(x, z, .787, .374, 2.05);
        }

        function sofa(side, end) {
            const x = 1.01 * side, z = 2.126 * end;
            box(edge, x, .116, z, .64, .232, 1.66);
            box(walnut, x, .266, z, .737, .132, 1.823);
            box(brass, x, .324, z, .742, .022, 1.827);
            box(velvetShade, side * 1.275, .652, z, .144, .719, 1.77, 0, 0, -.135 * side);
            for (const sign of sides) {
                const pad = z + sign * .406;
                box(claret, side * .965, .405, pad, .618, .163, .798);
                box(piping, side * .965, .458, pad, .622, .018, .803);
                box(claret, side * 1.185, .73, pad, .147, .485, .798, 0, 0, -.155 * side);
                for (const tuft of [-.191, .191]) {
                    drum(velvetShade, side * 1.112, .744, pad + tuft, .035, .022, .035, 0, 0, halfPi);
                }
                const arm = z + sign * .864;
                box(walnut, x, .483, arm, .708, .338, .095);
                drum(velvetShade, x, .652, arm, .127, .739, .127, 0, 0, halfPi);
                drum(brass, side * .638, .652, arm, .109, .018, .109, 0, 0, halfPi);
                box(veneer, side * .65, .488, arm, .021, .192, .072);
                box(brass, side * .637, .488, arm, .009, .134, .012);
                box(sign === end ? linen : ivory, side * .973, .652, z + sign * .603,
                    .184, .372, .352, sign * .137, -side * sign * .208, -side * .299);
                for (const band of [-.12, .12]) {
                    const dx = Math.sin(-side * sign * .208) * band;
                    const dz = Math.cos(-side * sign * .208) * band;
                    box(sign === end ? ivory : bronze, side * .973 + dx,
                        .652 - dz * Math.sin(sign * .137), z + sign * .603 + dz * Math.cos(sign * .137),
                        .19, .376, .012, sign * .137, -side * sign * .208, -side * .299);
                }
            }
            const table = end * .835;
            drum(bronze, x, .042, table, .334, .084, .334);
            drum(walnut, x, .314, table, .081, .479, .081);
            drum(brass, x, .553, table, .494, .045, .494);
            drum(veneer, x, .59, table, .503, .046, .503);
            tableLamp(x, .613, table);
            solid(x, z, .774, 1.875, 1.02);
            solid(x, table, .503, .503, 1.05);
        }

        function writingDesk(side, end) {
            const x = side * 1.173, z = end * 2.303;
            for (const sign of sides) {
                const foot = z + sign * .668;
                box(walnut, x, .36, foot, .392, .72, .071);
                box(bronze, x, .045, foot, .459, .09, .107);
                box(veneer, side * .949, .666, z + sign * .316, .052, .118, .61);
                box(brass, side * .911, .669, z + sign * .316, .039, .031, .106);
            }
            box(walnut, x, .704, z, .406, .059, 1.388);
            box(brass, x, .733, z, .498, .026, 1.521);
            box(veneer, x, .768, z, .516, .054, 1.529);
            box(velvetShade, x, .8, z, .404, .012, .711);

            // The book opens toward a low upholstered stool on the aisle side.
            for (const leaf of sides) {
                box(claret, x, .828, z + leaf * .117, .317, .016, .239, -leaf * .107);
                box(ivory, x, .855, z + leaf * .115, .299, .043, .224, -leaf * .107);
                for (let i = 0; i < 4; i++) {
                    box(oak, x + side * (.078 - .046 * i), .878, z + leaf * .115,
                        .006, .002, .143, -leaf * .107);
                }
            }
            box(brass, side * 1.135, .867, z, .365, .016, .012);
            tableLamp(x, .795, z + end * .519);
            for (let i = 0; i < 3; i++) {
                box(bindings[i], x, .824 + i * .057, z - end * .489, .304, .056, .243, 0, (i - 1) * .078);
            }
            const stool = side * .743;
            drum(bronze, stool, .038, z, .303, .076, .303);
            drum(walnut, stool, .214, z, .077, .298, .077);
            drum(brass, stool, .367, z, .319, .037, .319);
            drum(claret, stool, .424, z, .326, .094, .326);
            solid(x, z, .517, 1.531, .8);
            solid(stool, z, .326, .326, .474);
        }

        // The lens points through the first window beside the centre pier.
        function telescope(z) {
            for (const [dx, dz] of [[-.325, 0], [.208, .315], [.208, -.315]]) {
                const length = Math.hypot(dx, 1.023, dz);
                const pitch = Math.atan2(-dz, 1.023), roll = Math.asin(dx / length);
                box(veneer, 1 + dx / 2, .552, z + dz / 2, .045, length, .045, pitch, 0, roll);
                box(brass, 1 + dx * .77, .276, z + dz * .77, .058, .069, .058, pitch, 0, roll);
                drum(edge, 1 + dx, .038, z + dz, .068, .076, .068);
            }
            drum(bronze, 1, 1.06, z, .155, .058, .155);
            drum(brass, 1, 1.162, z, .059, .173, .059);
            drum(bronze, 1, 1.255, z, .128, .203, .128, halfPi);
            const angle = .328;
            function tube(color, offset, length, width) {
                drum(color, 1 + offset * Math.cos(angle), 1.329 + offset * Math.sin(angle), z,
                    width, length, width, 0, 0, angle - halfPi);
            }
            tube(brass, .036, .511, .13);
            tube(walnut, -.258, .102, .074);
            tube(bronze, -.329, .072, .055);
            tube(edge, -.369, .029, .082);
            tube(bronze, .314, .107, .162);
            tube('#393439', .368, .009, .134);
            for (const offset of [-.191, .018, .247, .358]) {
                tube(gold, offset, .021, offset > .3 ? .173 : .145);
            }
            solid(1, z, .79, .718, 1.54);
        }

        // A low luggage bench under the end window. Keep a clear approach
        // to each doorway, including player padding.
        function luggageBench(side, z, packed) {
            const x = side * 1.027;
            box(edge, x, .14, z, .508, .279, .848);
            box(veneer, x, .289, z, .638, .119, .987);
            box(brass, x, .35, z, .642, .019, .99);
            if (packed) {
                box(walnut, x, .563, z, .476, .407, .767);
                box(veneer, x, .737, z, .491, .083, .778);
                for (const end of sides) {
                    box(bronze, x, .574, z + end * .233, .497, .432, .041);
                    box(gold, side * .772, .667, z + end * .233, .027, .068, .06);
                    box(brass, x, .812, z + end * .091, .036, .057, .033);
                }
                box(edge, x, .849, z, .042, .032, .205);
            } else {
                box(claret, x, .426, z, .631, .138, .976);
                box(piping, x, .468, z, .64, .012, .977);
                box(velvetShade, side * 1.283, .697, z, .112, .469, .949, 0, 0, -side * .137);
                for (const end of sides) {
                    drum(brass, side * 1.234, .689, z + end * .205, .026, .024, .026, 0, 0, halfPi);
                }
            }
            solid(x, z, .64, .99, packed ? .867 : .94);
        }

        for (const side of sides) {
            for (const z of windows) windowDress(side, z);
            for (const end of sides) {
                if (lounge) {
                    library(side, end);
                    if (side === end) sofa(side, end);
                    else writingDesk(side, end);
                    luggageBench(side, end * 4.086, side !== end);
                } else {
                    // Leave room for the tea service on the right. Tables on
                    // the left share the mullions so diners face each window.
                    diningBay(side, end * (side < 0 ? 3.2 : 2.505));
                }
            }
        }
        if (lounge) telescope(-.835);
        else {
            diningBay(-1, 0);
            buffet();
        }
    };
})();
