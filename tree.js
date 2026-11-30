// Árbol estático en SVG: tronco a la izquierda (bajo el menú) y una rama principal
// que cruza la parte superior, con ramitas colgantes y pocas hojas.
// Semilla fija => siempre el mismo dibujo.
(function () {
    const svg = document.getElementById("tree");
    if (!svg) return;

    const NS = "http://www.w3.org/2000/svg";
    const LEAF_COLORS = ["#82B398", "#6FA386", "#9CC5AE", "#5E8F75", "#A9C98F"];
    const LEAF_PATH = "M0,0 Q6,-5 13,0 Q6,5 0,0Z";

    // PRNG determinista (mulberry32)
    let seed = 20211106;
    function rand() {
        seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    const between = (a, b) => a + rand() * (b - a);

    function el(name, attrs, parent) {
        const node = document.createElementNS(NS, name);
        for (const k in attrs) node.setAttribute(k, attrs[k]);
        if (parent) parent.appendChild(node);
        return node;
    }

    const wood = el("g", { class: "tree__wood" }, svg);
    const twigs = el("g", { class: "tree__twigs" }, svg);
    const leaves = el("g", { class: "tree__leaves" }, svg);

    // --- Utilidades de curvas ---
    function cubic(p0, p1, p2, p3, t) {
        const u = 1 - t;
        return [
            u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
            u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
        ];
    }

    // Muestrea una curva con anchura variable (w0 -> w1)
    function sample(curve, w0, w1, n) {
        const pts = [];
        for (let i = 0; i <= n; i++) {
            const t = i / n;
            const [x, y] = cubic(...curve, t);
            pts.push({ x, y, w: w0 + (w1 - w0) * t + between(-1.5, 1.5) });
        }
        return pts;
    }

    // Igual que sample(), pero la curva se rompe en "nodes" tramos con codos desplazados
    // hasta "amp" a los lados: ramas en zigzag, como las de un roble.
    function sampleGnarly(curve, w0, w1, n, nodes, amp) {
        const knots = [];
        for (let k = 0; k <= nodes; k++) {
            const t = k / nodes;
            const [x, y] = cubic(...curve, t);
            const [ax, ay] = cubic(...curve, Math.max(t - 0.01, 0));
            const [bx, by] = cubic(...curve, Math.min(t + 0.01, 1));
            const l = Math.hypot(bx - ax, by - ay) || 1;
            const off = k === 0 ? 0 : between(-amp, amp);
            knots.push([x - (by - ay) / l * off, y + (bx - ax) / l * off]);
        }
        return polyline(knots, w0, w1, n);
    }

    // Reparte n puntos a lo largo de una polilínea, con anchura w0 -> w1
    function polyline(knots, w0, w1, n) {
        const pts = [];
        const segs = knots.length - 1;
        for (let i = 0; i <= n; i++) {
            const t = i / n;
            const k = Math.min(Math.floor(t * segs), segs - 1);
            const u = t * segs - k;
            pts.push({
                x: knots[k][0] + (knots[k + 1][0] - knots[k][0]) * u,
                y: knots[k][1] + (knots[k + 1][1] - knots[k][1]) * u,
                w: w0 + (w1 - w0) * t + between(-1.5, 1.5),
            });
        }
        return pts;
    }

    // Convierte una "columna vertebral" con anchuras en una forma rellena y afilada
    function taperedShape(pts) {
        const left = [], right = [];
        for (let i = 0; i < pts.length; i++) {
            const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, pts.length - 1)];
            const dx = b.x - a.x, dy = b.y - a.y;
            const len = Math.hypot(dx, dy) || 1;
            const nx = -dy / len, ny = dx / len;
            const h = pts[i].w / 2;
            left.push(`${(pts[i].x + nx * h).toFixed(1)},${(pts[i].y + ny * h).toFixed(1)}`);
            right.push(`${(pts[i].x - nx * h).toFixed(1)},${(pts[i].y - ny * h).toFixed(1)}`);
        }
        return "M" + left.join(" L") + " L" + right.reverse().join(" L") + "Z";
    }

    function addLeaf(x, y, angle) {
        const rot = angle * 180 / Math.PI + between(-70, 70);
        const g = el("g", {
            transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(0)}) scale(${between(0.9, 1.5).toFixed(2)})`,
        }, leaves);
        el("path", {
            d: LEAF_PATH,
            fill: LEAF_COLORS[Math.floor(rand() * LEAF_COLORS.length)],
            opacity: between(0.45, 0.85).toFixed(2),
        }, g);
    }

    // Ramitas recursivas. Cada nivel se acerca a "target" (arriba o abajo) con fuerza "pull",
    // así las ramas no se enroscan y las colgantes caen por su peso.
    function twig(x, y, angle, len, width, depth, target, pull) {
        const x2 = x + Math.cos(angle) * len;
        const y2 = y + Math.sin(angle) * len;
        const kink = between(-0.18, 0.18) * len;
        const mx = (x + x2) / 2 + Math.cos(angle + Math.PI / 2) * kink;
        const my = (y + y2) / 2 + Math.sin(angle + Math.PI / 2) * kink;
        el("path", {
            d: `M${x.toFixed(1)},${y.toFixed(1)} L${mx.toFixed(1)},${my.toFixed(1)} L${x2.toFixed(1)},${y2.toFixed(1)}`,
            "stroke-width": Math.max(width, 0.6).toFixed(2),
        }, twigs);

        if (depth === 0 || len < 7) {
            if (rand() < 0.6) addLeaf(x2, y2, angle);
            return;
        }
        if (depth <= 2 && rand() < 0.15) addLeaf((x + x2) / 2, (y + y2) / 2, angle);

        const n = rand() < 0.25 ? 1 : 2;
        for (let i = 0; i < n; i++) {
            const side = n === 1 ? between(-0.4, 0.4) : (i === 0 ? -1 : 1) * between(0.35, 0.8);
            const next = angle + side + pull * (target - angle);
            twig(x2, y2, next, len * between(0.68, 0.82), width * 0.66, depth - 1, target, pull);
        }
    }

    // Lanza ramas desde una rama gruesa
    function sprout(pts, from, to, every, opts) {
        for (let i = Math.floor(pts.length * from); i < pts.length * to; i += every + Math.floor(rand() * every)) {
            const p = pts[i];
            if (rand() < opts.upChance) {
                twig(p.x, p.y - p.w * 0.3, -Math.PI / 2 + between(-0.6, 0.6), between(60, 130),
                    Math.min(p.w * 0.3, 12), 5, -Math.PI / 2, 0.35);
            } else {
                const angle = rand() < 0.75 ? between(0.15, 0.9) : Math.PI - between(0.2, 0.8);
                twig(p.x, p.y + p.w * 0.3, angle, between(40, 85),
                    Math.min(p.w * 0.22, 8), 4, Math.PI / 2, opts.gravity * 0.35);
            }
        }
    }

    // Une una rama con un "nudo" redondo para que no asome el corte recto
    function knot(p) {
        el("circle", { cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: (p.w / 2).toFixed(1), class: "tree__trunk" }, wood);
    }

    // Rama gruesa secundaria (sólida), en zigzag, que se va afinando y acaba en ramitas
    function subLimb(p, angle, len, w) {
        const steps = 3 + Math.floor(rand() * 3);
        const knots = [[p.x, p.y]];
        let x = p.x, y = p.y, a = angle;
        for (let i = 0; i < steps; i++) {
            a += between(-0.5, 0.5) + 0.12 * (-Math.PI / 2 - a);
            x += Math.cos(a) * len / steps;
            y += Math.sin(a) * len / steps;
            knots.push([x, y]);
        }
        const pts = polyline(knots, w, Math.max(w * 0.25, 2), steps * 8);
        el("path", { d: taperedShape(pts), class: "tree__trunk" }, wood);
        knot(pts[0]);
        sprout(pts, 0.3, 0.9, 5, { upChance: 0.5, gravity: 0.4 });
        twig(x, y, a, between(35, 60), Math.max(w * 0.25, 2), 4, -Math.PI / 2, 0.15);
        twig(x, y, a + 0.6, between(30, 50), Math.max(w * 0.2, 1.5), 3, Math.PI / 2, 0.15);
    }

    // --- Tronco + rama principal (una sola forma continua) ---
    const trunk = sampleGnarly([[95, 960], [80, 780], [130, 520], [150, 340]], 190, 110, 40, 5, 8);
    const limb = sampleGnarly([[150, 340], [172, 150], [430, 70], [860, -90]], 104, 38, 84, 7, 28);
    el("path", { d: taperedShape(trunk.concat(limb.slice(1))), class: "tree__trunk" }, wood);

    // --- Rama secundaria que sube y sale por arriba ---
    const upper = sampleGnarly([[145, 420], [175, 280], [230, 130], [260, -60]], 80, 34, 48, 4, 18);
    el("path", { d: taperedShape(upper), class: "tree__trunk" }, wood);
    knot(upper[0]);

    // --- Rama media: nace de la rama principal y sube hasta salir por arriba ---
    const s = limb[31];
    const mid = sampleGnarly([[s.x, s.y], [s.x + 180, s.y + 20], [s.x + 360, s.y - 40], [s.x + 520, s.y - 220]], 32, 12, 60, 6, 24);
    el("path", { d: taperedShape(mid), class: "tree__trunk" }, wood);
    knot(mid[0]);

    // --- Sub-ramas sólidas que se separan de las ramas gruesas ---
    subLimb(limb[20], -0.25, between(150, 210), 34);
    subLimb(limb[48], -0.05, between(140, 190), 22);
    subLimb(mid[22], 0.15, between(130, 180), 18);
    subLimb(mid[40], -0.4, between(110, 150), 12);
    subLimb(upper[24], 0.1, between(120, 160), 22);

    sprout(limb, 0.12, 0.98, 4, { upChance: 0.4, gravity: 0.55 });
    sprout(upper, 0.3, 0.95, 6, { upChance: 0.6, gravity: 0.4 });
    sprout(mid, 0.2, 0.95, 5, { upChance: 0.45, gravity: 0.5 });
})();
