// Bosque en capas de profundidad. Cada capa es un SVG con árboles dibujados
// "a una distancia z" de la cámara. Al avanzar, journey.js escala cada capa
// desde el punto de fuga según su nueva distancia, lo que da la sensación de entrar
// en el bosque. Semillas fijas => siempre el mismo bosque.
window.Forest = (function () {
    const NS = "http://www.w3.org/2000/svg";
    const W = 1600, H = 900;
    // Punto de fuga (centro del sendero) y proyección
    const VP = { x: 980, y: 560 };
    const F = 900;          // "distancia focal" en unidades del viewBox
    const EYE = 1.7;        // altura de los ojos, en metros

    function makeRng(seed) {
        return function () {
            seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
            let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function el(name, attrs, parent) {
        const node = document.createElementNS(NS, name);
        for (const k in attrs) node.setAttribute(k, attrs[k]);
        if (parent) parent.appendChild(node);
        return node;
    }

    const f1 = n => n.toFixed(1);

    // Polilínea con anchura variable -> forma rellena
    function polyline(knots, w0, w1, n, rnd) {
        const pts = [], segs = knots.length - 1;
        for (let i = 0; i <= n; i++) {
            const t = i / n;
            const k = Math.min(Math.floor(t * segs), segs - 1);
            const u = t * segs - k;
            pts.push({
                x: knots[k][0] + (knots[k + 1][0] - knots[k][0]) * u,
                y: knots[k][1] + (knots[k + 1][1] - knots[k][1]) * u,
                w: Math.max(w0 + (w1 - w0) * t + (rnd() - 0.5) * w0 * 0.04, 0.4),
            });
        }
        return pts;
    }

    function taperedShape(pts) {
        const left = [], right = [];
        for (let i = 0; i < pts.length; i++) {
            const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, pts.length - 1)];
            const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
            const nx = -dy / l, ny = dx / l, h = pts[i].w / 2;
            left.push(`${f1(pts[i].x + nx * h)},${f1(pts[i].y + ny * h)}`);
            right.push(`${f1(pts[i].x - nx * h)},${f1(pts[i].y - ny * h)}`);
        }
        return "M" + left.join(" L") + " L" + right.reverse().join(" L") + "Z";
    }

    // Un árbol tipo roble: tronco nudoso, 2-4 ramas gruesas en zigzag y ramitas finas.
    // k = píxeles (del viewBox) por metro a esa distancia.
    function drawTree(parts, rnd, bx, by, k, detail) {
        const between = (a, b) => a + rnd() * (b - a);
        const height = between(10, 15), trunkH = height * between(0.35, 0.5), trunkW = between(0.55, 0.95);

        // Tronco
        const lean = between(-0.4, 0.4) * k;
        const tk = [[bx, by + 0.3 * k]];
        for (let i = 1; i <= 3; i++) {
            tk.push([bx + lean * i / 3 + between(-0.12, 0.12) * k, by - trunkH * k * i / 3]);
        }
        const trunk = polyline(tk, trunkW * k * 1.25, trunkW * k * 0.75, 18, rnd);
        parts.wood.push(taperedShape(trunk));
        const top = tk[tk.length - 1];

        // Ramas gruesas
        const limbs = 2 + Math.floor(rnd() * 3);
        for (let j = 0; j < limbs; j++) {
            const side = j % 2 === 0 ? -1 : 1;
            let a = -Math.PI / 2 + side * between(0.25, 0.85);
            const len = (height - trunkH) * between(0.55, 0.95) * k;
            const steps = 3 + Math.floor(rnd() * 2);
            let x = top[0], y = top[1] + between(0, 0.25) * trunkH * k;
            const knots = [[x, y]];
            for (let s = 0; s < steps; s++) {
                a += between(-0.45, 0.45) + 0.15 * (-Math.PI / 2 - a);
                x += Math.cos(a) * len / steps;
                y += Math.sin(a) * len / steps;
                knots.push([x, y]);
            }
            const w0 = trunkW * k * between(0.3, 0.42);
            const pts = polyline(knots, w0, w0 * 0.25, steps * 6, rnd);
            parts.wood.push(taperedShape(pts));
            if (detail > 0) {
                // ramitas a lo largo de la rama y en la punta
                for (let i = 6; i < pts.length; i += 5 + Math.floor(rnd() * 4)) {
                    const up = rnd() < 0.55;
                    twig(parts, rnd, pts[i].x, pts[i].y, up ? -Math.PI / 2 + between(-0.7, 0.7) : between(0.2, 1) * (rnd() < 0.5 ? 1 : -1) + (rnd() < 0.5 ? 0 : Math.PI),
                        between(0.9, 1.6) * k, pts[i].w * 0.35, detail - 1, up ? -Math.PI / 2 : Math.PI / 2, up ? 0.3 : 0.2, k);
                }
                twig(parts, rnd, x, y, a, between(1.2, 2) * k, w0 * 0.25, detail, -Math.PI / 2, 0.15, k);
            }
        }
    }

    function twig(parts, rnd, x, y, angle, len, width, depth, target, pull, k) {
        const between = (a, b) => a + rnd() * (b - a);
        const x2 = x + Math.cos(angle) * len, y2 = y + Math.sin(angle) * len;
        const kink = between(-0.18, 0.18) * len;
        const mx = (x + x2) / 2 + Math.cos(angle + Math.PI / 2) * kink;
        const my = (y + y2) / 2 + Math.sin(angle + Math.PI / 2) * kink;
        const seg = `M${f1(x)},${f1(y)} L${f1(mx)},${f1(my)} L${f1(x2)},${f1(y2)}`;
        parts.twigs[width > 6 ? 0 : width > 2.5 ? 1 : 2].push(seg);
        if (depth <= 0) return;
        const n = rnd() < 0.25 ? 1 : 2;
        for (let i = 0; i < n; i++) {
            const side = n === 1 ? between(-0.4, 0.4) : (i === 0 ? -1 : 1) * between(0.35, 0.8);
            twig(parts, rnd, x2, y2, angle + side + pull * (target - angle), len * between(0.66, 0.8), width * 0.66, depth - 1, target, pull, k);
        }
    }

    // Hierba: una franja de briznas (triángulos finos y algo inclinados) a lo largo de y,
    // todas en un único "d". hMin/hMax en metros.
    function grassStrip(rnd, y, k, hMin, hMax) {
        const between = (a, b) => a + rnd() * (b - a);
        const d = [];
        let x = -20;
        while (x < W + 20) {
            const w = between(0.03, 0.07) * k + 0.8;
            const h = between(hMin, hMax) * k;
            const tilt = between(-0.4, 0.4) * h;
            d.push(`M${f1(x)},${f1(y)} Q${f1(x + w * 0.4 + tilt * 0.3)},${f1(y - h * 0.6)} ${f1(x + w / 2 + tilt)},${f1(y - h)} Q${f1(x + w * 0.6 + tilt * 0.3)},${f1(y - h * 0.6)} ${f1(x + w)},${f1(y)}Z`);
            x += between(0.35, 0.8) * w;
        }
        return d.join("");
    }

    // Suelo de una capa: banda con degradado + dos filas de hierba en su borde.
    // Devuelve una función que lo dibuja; se llama al final para que el suelo tape
    // la base de los troncos.
    function ground(svg, rnd, baseGround, k, id) {
        const top = baseGround + 0.15 * k;
        const defs = el("defs", {}, svg);
        const grad = el("linearGradient", { id, gradientUnits: "userSpaceOnUse", x1: 0, y1: f1(top), x2: 0, y2: f1(top + Math.max(1.5 * k, 60)) }, defs);
        el("stop", { offset: 0, "stop-color": "#557A6C" }, grad);
        el("stop", { offset: 1, "stop-color": "#3C5752" }, grad);
        return () => {
            el("rect", { x: -W, y: f1(top), width: 3 * W, height: 2 * H, fill: `url(#${id})` }, svg);
            el("path", { d: grassStrip(rnd, top + 0.5, k, 0.12, 0.4), class: "forest__grass" }, svg);
            el("path", { d: grassStrip(rnd, top + 0.12 * k, k, 0.06, 0.22), class: "forest__grass forest__grass--light" }, svg);
        };
    }

    // Capa solo de pasto, para el primer plano
    function buildGrassLayer(z, seed) {
        const rnd = makeRng(seed);
        const k = F / z;
        const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "xMinYMin slice", "aria-hidden": "true" });
        const top = VP.y + EYE * k;
        ground(svg, rnd, top, k, `ground-${seed}`)();
        // briznas altas por delante: un prado que asoma por la parte de abajo
        el("path", { d: grassStrip(rnd, top + 0.25 * k, k, 0.3, 0.9), class: "forest__grass" }, svg);
        el("path", { d: grassStrip(rnd, top + 0.45 * k, k, 0.2, 0.6), class: "forest__grass forest__grass--light" }, svg);
        return svg;
    }

    // Crea una capa: árboles a ambos lados del sendero, a distancia z
    function buildLayer(z, seed) {
        const rnd = makeRng(seed);
        const between = (a, b) => a + rnd() * (b - a);
        const k = F / z;
        const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "xMinYMin slice", "aria-hidden": "true" });
        const baseGround = VP.y + EYE * k;
        const drawGrass = ground(svg, rnd, baseGround, k, `ground-${seed}`);
        const parts = { wood: [], twigs: [[], [], []] };
        const detail = z < 16 ? 2 : 1;
        const baseY = baseGround;
        const reach = 1400 / k; // metros a cada lado que caben en pantalla (con margen)
        for (const side of [-1, 1]) {
            let X = between(2.5, 5);
            while (X < reach) {
                const bx = VP.x + side * X * k + between(-0.5, 0.5) * k;
                drawTree(parts, rnd, bx, baseY + between(-0.3, 0.3) * k, k, detail);
                X += between(5, 9);
            }
        }
        // Un solo <path> para la madera y tres para las ramitas (por grosor):
        // muchos menos elementos que dibujar al escalar las capas.
        el("path", { d: parts.wood.join(" "), class: "tree__trunk" }, svg);
        const twigs = el("g", { class: "tree__twigs" }, svg);
        [8, 4, 1.5].forEach((w, i) => {
            if (parts.twigs[i].length) el("path", { d: parts.twigs[i].join(" "), "stroke-width": w }, twigs);
        });
        drawGrass();
        return svg;
    }

    return { VP, W, H, buildLayer, buildGrassLayer };
})();
