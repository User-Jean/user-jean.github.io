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

    function cubic(p0, p1, p2, p3, t) {
        const u = 1 - t;
        return [
            u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
            u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
        ];
    }

    // Curva guía rota en tramos con codos (zigzag de roble), igual que en tree.js
    function sampleGnarly(rnd, curve, w0, w1, n, nodes, amp) {
        const knots = [];
        for (let i = 0; i <= nodes; i++) {
            const t = i / nodes;
            const [x, y] = cubic(...curve, t);
            const [ax, ay] = cubic(...curve, Math.max(t - 0.01, 0));
            const [bx, by] = cubic(...curve, Math.min(t + 0.01, 1));
            const l = Math.hypot(bx - ax, by - ay) || 1;
            const off = i === 0 ? 0 : (rnd() * 2 - 1) * amp;
            knots.push([x - (by - ay) / l * off, y + (bx - ax) / l * off]);
        }
        return polyline(knots, w0, w1, n, rnd);
    }

    // Roble del fondo: el árbol COMPLETO del que el roble principal (tree.js) es solo
    // la mitad derecha. Mismo tronco; a cada lado, la misma media copa — rama principal
    // que se arquea, rama media, ramas secundarias y ramitas con hojas — reflejada a la
    // izquierda. Variaciones: una mitad es la "principal" (tamaño completo) y la otra
    // algo más pequeña y alta; la rama que sube aparece una sola vez, hacia un lado.
    // Coordenadas base: las del roble principal (base del tronco en 95,960; el tronco
    // termina en 150,340, que hace de eje para reflejar).
    function drawOak(parts, rnd, bx, by, s) {
        const between = (a, b) => a + rnd() * (b - a);
        const leafLen = Math.max(13 * s * 1.8, 5);
        const major = rnd() < 0.5 ? 1 : -1;
        // Niveles de ramitas: 2 de cerca; 1 en los árboles lejanos (allí apenas se ven)
        const D = s < 0.25 ? 1 : 2;

        // Transformación de cada mitad: h = 1 (derecha) o -1 (izquierda), "size" encoge
        // la media copa respecto al eje del tronco y "lift" la sube.
        // (el ancho se reduce un 20 % para que la copa sea más redondeada y menos abierta)
        const half = (h, size, lift) => ({
            h,
            P: ([x, y]) => [bx + (55 + h * (x - 150) * size * 0.8) * s, by + (y - 960 - lift * (960 - y) / 1050) * s],
            ang: a => (h > 0 ? a : Math.PI - a),
            size,
            sx: size * 0.8,
        });

        // Racimo de follaje en la punta de una ramita: una pequeña masa irregular (unas
        // elipses solapadas) que da cuerpo a la copa, y hojas alrededor apuntando hacia
        // fuera que dan el detalle del contorno. Todo del mismo color. En los árboles
        // lejanos, menos hojas (allí son diminutas).
        function cluster(x, y, angle) {
            const far = s < 0.25;
            const r = leafLen * between(1.0, 1.5) * (far ? 1.3 : 1);
            const blobs = far ? 1 : 2;
            for (let i = 0; i < blobs; i++) {
                const cx = x + (rnd() - 0.5) * r, cy = y + (rnd() - 0.5) * r * 0.8;
                parts.mass.push(ellipse(cx, cy, r * between(0.55, 0.85), r * between(0.4, 0.65), rnd() * 180));
            }
            const n = far ? 2 : 4 + Math.floor(rnd() * 3);
            for (let i = 0; i < n; i++) {
                const t = rnd() * Math.PI * 2, d = r * between(0.5, 1.05);
                parts.leaves.push(leafPath(x + Math.cos(t) * d, y + Math.sin(t) * d * 0.8,
                    t + (rnd() - 0.5) * 1.2, leafLen * (0.8 + rnd() * 0.5)));
            }
        }

        function twig(x, y, angle, len, width, depth, target, pull) {
            const x2 = x + Math.cos(angle) * len, y2 = y + Math.sin(angle) * len;
            const kink = between(-0.18, 0.18) * len;
            const mx = (x + x2) / 2 + Math.cos(angle + Math.PI / 2) * kink;
            const my = (y + y2) / 2 + Math.sin(angle + Math.PI / 2) * kink;
            parts.twigs[width > 5 ? 0 : width > 2 ? 1 : 2].push(`M${f1(x)},${f1(y)} L${f1(mx)},${f1(my)} L${f1(x2)},${f1(y2)}`);
            if (depth === 0 || len < 4) {
                cluster(x2, y2, angle);
                return;
            }
            // y alguna hoja suelta a lo largo de la ramita
            if (s >= 0.25 && rnd() < 0.5) {
                const u = 0.3 + rnd() * 0.6;
                parts.leaves.push(leafPath(x + (x2 - x) * u, y + (y2 - y) * u, angle + (rnd() - 0.5) * 2.4, leafLen * (0.8 + rnd() * 0.4)));
            }
            const n = rnd() < 0.25 ? 1 : 2;
            for (let i = 0; i < n; i++) {
                const side = n === 1 ? between(-0.4, 0.4) : (i === 0 ? -1 : 1) * between(0.35, 0.8);
                twig(x2, y2, angle + side + pull * (target - angle), len * between(0.68, 0.82), width * 0.66, depth - 1, target, pull);
            }
        }

        // Sin las ramificaciones más finas: 2 niveles de ramitas (el roble principal usa 4-5)
        function sprout(H, pts, from, to, every, gravity) {
            if (s < 0.25) every *= 2; // árboles lejanos: la mitad de ramitas (no se distinguen)
            for (let i = Math.floor(pts.length * from); i < pts.length * to; i += every + Math.floor(rnd() * every)) {
                const p = pts[i];
                if (rnd() < 0.45) {
                    twig(p.x, p.y - p.w * 0.3, -Math.PI / 2 + between(-0.6, 0.6), between(60, 130) * s * H.size,
                        Math.min(p.w * 0.3, 12 * s), D, -Math.PI / 2, 0.35);
                } else {
                    const a = rnd() < 0.75 ? between(0.15, 0.9) : Math.PI - between(0.2, 0.8);
                    twig(p.x, p.y + p.w * 0.3, H.ang(a), between(40, 85) * s * H.size,
                        Math.min(p.w * 0.22, 8 * s), D, Math.PI / 2, gravity * 0.35);
                }
            }
        }

        const knot = p => parts.wood.push(circle(p.x, p.y, p.w / 2));

        function subLimb(H, p, angle, len, w) {
            const steps = 3 + Math.floor(rnd() * 3);
            const knots = [[p.x, p.y]];
            let x = p.x, y = p.y, a = H.ang(angle);
            for (let i = 0; i < steps; i++) {
                a += between(-0.5, 0.5) + 0.12 * (-Math.PI / 2 - a);
                x += Math.cos(a) * len * s * H.size / steps;
                y += Math.sin(a) * len * s * H.size / steps;
                knots.push([x, y]);
            }
            const pts = polyline(knots, w * s, Math.max(w * 0.25, 2) * s, steps * 8, rnd);
            parts.wood.push(taperedShape(pts));
            if (s >= 0.25) parts.spines.push(pts);
            knot(pts[0]);
            parts.wood.push(circle(x, y, pts[pts.length - 1].w / 2));
            sprout(H, pts, 0.3, 0.9, 5, 0.4);
            twig(x, y, a, between(35, 60) * s, Math.max(w * 0.25, 2) * s, 2, -Math.PI / 2, 0.15);
            twig(x, y, a + 0.6 * H.h, between(30, 50) * s, Math.max(w * 0.2, 1.5) * s, 2, Math.PI / 2, 0.15);
        }

        // Media copa: rama principal + rama media + ramas secundarias + ramitas
        function halfCrown(H, withTrunk) {
            const limb = sampleGnarly(rnd, [[150, 340], [172, 150], [430, 70], [860, -90]].map(H.P), 104 * s, 14 * s, 84, 7, 28 * s);
            if (withTrunk) {
                const trunk = sampleGnarly(rnd, [[95, 960], [80, 780], [130, 520], [150, 340]].map(H.P), 190 * s, 110 * s, 40, 5, 8 * s);
                parts.wood.push(taperedShape(trunk.concat(limb.slice(1))));
                if (s >= 0.25) parts.spines.push(trunk.concat(limb.slice(1)));
            } else {
                parts.wood.push(taperedShape(limb));
                if (s >= 0.25) parts.spines.push(limb);
                knot(limb[0]);
            }
            knot(limb[limb.length - 1]);

            const m = limb[31], o = (dx, dy) => [m.x + H.h * dx * s * H.sx, m.y + dy * s * H.size];
            const mid = sampleGnarly(rnd, [[m.x, m.y], o(180, 20), o(360, -40), o(520, -220)], 32 * s, 8 * s, 60, 6, 24 * s);
            parts.wood.push(taperedShape(mid));
            if (s >= 0.25) parts.spines.push(mid);
            knot(mid[0]); knot(mid[mid.length - 1]);

            subLimb(H, limb[20], -0.25, between(150, 210), 34);
            subLimb(H, limb[48], -0.05, between(140, 190), 22);
            subLimb(H, mid[22], 0.15, between(130, 180), 18);
            subLimb(H, mid[40], -0.4, between(110, 150), 12);

            sprout(H, limb, 0.12, 0.98, 4, 0.55);
            sprout(H, mid, 0.2, 0.95, 5, 0.5);
            for (const br of [limb, mid]) {
                const e = br[br.length - 1], q = br[br.length - 4];
                const a = Math.atan2(e.y - q.y, e.x - q.x);
                twig(e.x, e.y, a, between(50, 80) * s, e.w * 0.6, 2, -Math.PI / 2, 0.2);
                twig(e.x, e.y, a + 0.5 * H.h, between(40, 70) * s, e.w * 0.5, 2, Math.PI / 2, 0.2);
            }
        }

        const big = half(major, 1, 0);
        const small = half(-major, between(0.7, 0.9), between(40, 110));
        halfCrown(big, true);
        halfCrown(small, false);

        // Ramas centrales: llenan el hueco en "V" entre las dos medias copas. Salen de lo
        // alto del tronco hacia arriba, una inclinada a cada lado, con sus ramas
        // secundarias, ramitas y hojas.
        const [cx, cy] = big.P([150, 340]);
        for (const l of [-1, 1]) {
            const C = { h: l, ang: a => (l > 0 ? a : Math.PI - a), size: 1 };
            const tipX = cx + l * between(60, 150) * s, tipY = cy - between(380, 500) * s;
            const center = sampleGnarly(rnd, [[cx, cy + 40 * s], [cx + l * 15 * s, cy - 120 * s],
                [cx + l * 60 * s, cy - 280 * s], [tipX, tipY]], 70 * s, 12 * s, 50, 5, 16 * s);
            parts.wood.push(taperedShape(center));
            if (s >= 0.25) parts.spines.push(center);
            knot(center[center.length - 1]);
            subLimb(C, center[18], -0.7, between(110, 160), 26);
            subLimb(C, center[34], -0.9, between(90, 130), 16);
            subLimb({ ...C, h: -l, ang: a => (l > 0 ? Math.PI - a : a) }, center[26], -0.8, between(90, 140), 20);
            sprout(C, center, 0.2, 0.95, 4, 0.3);
            const e = center[center.length - 1];
            twig(e.x, e.y, -Math.PI / 2 + l * 0.2, between(50, 80) * s, e.w * 0.6, D, -Math.PI / 2, 0.2);
            twig(e.x, e.y, -Math.PI / 2 - l * 0.4, between(40, 70) * s, e.w * 0.5, D, -Math.PI / 2, 0.2);
        }

        // Rama que sube: una sola vez, hacia un lado al azar
        const U = rnd() < 0.5 ? big : small;
        const upper = sampleGnarly(rnd, [[145, 420], [175, 280], [230, 130], [260, -60]].map(U.P), 80 * s, 14 * s, 48, 4, 18 * s);
        parts.wood.push(taperedShape(upper));
        if (s >= 0.25) parts.spines.push(upper);
        knot(upper[0]); knot(upper[upper.length - 1]);
        subLimb(U, upper[24], 0.1, between(120, 160), 22);
        sprout(U, upper, 0.3, 0.95, 6, 0.4);
        const e = upper[upper.length - 1];
        twig(e.x, e.y, -Math.PI / 2, between(50, 80) * s, e.w * 0.6, 2, -Math.PI / 2, 0.2);
    }

    // Círculo como subtrazado (para juntar muchos en un solo "d")
    const circle = (cx, cy, r) =>
        `M${f1(cx - r)},${f1(cy)}a${f1(r)},${f1(r)} 0 1,0 ${f1(2 * r)},0a${f1(r)},${f1(r)} 0 1,0 ${f1(-2 * r)},0`;

    // Elipse girada como subtrazado (coordenadas enteras: trazados ligeros)
    function ellipse(cx, cy, rx, ry, rot) {
        const a = rot * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), r0 = Math.round;
        const p = (t) => [cx + rx * Math.cos(t) * c - ry * Math.sin(t) * s, cy + rx * Math.cos(t) * s + ry * Math.sin(t) * c];
        const [x0, y0] = p(0), [x1, y1] = p(Math.PI);
        return `M${r0(x0)},${r0(y0)}A${r0(rx)},${r0(ry)} ${r0(rot)} 1,1 ${r0(x1)},${r0(y1)}A${r0(rx)},${r0(ry)} ${r0(rot)} 1,1 ${r0(x0)},${r0(y0)}Z`;
    }

    // Volumen de la madera: franjas de luz (lado derecho, de donde viene la claridad) y de
    // sombra (lado contrario), en pocos pasos muy transparentes para que el cambio sea suave.
    function barkVolume(svg, spines) {
        const LIGHT = [0.85, -0.5], STEPS = 2;
        const shade = Array.from({ length: STEPS }, () => []), light = Array.from({ length: STEPS }, () => []);
        for (const full of spines) {
            // un punto de cada tres: franjas más ligeras, igual de suaves a esta distancia
            const pts = full.filter((_, i) => i % 3 === 0 || i === full.length - 1);
            if (pts.length < 3) continue;
            const ns = pts.map((p, i) => {
                const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, pts.length - 1)];
                const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
                return [-dy / l, dx / l];
            });
            const avg = ns.reduce((s, n) => s + n[0] * LIGHT[0] + n[1] * LIGHT[1], 0);
            const sign = avg >= 0 ? 1 : -1;
            const band = (side, off, wf) => taperedShape(pts.map((p, i) => ({
                x: p.x + ns[i][0] * side * p.w * off, y: p.y + ns[i][1] * side * p.w * off, w: p.w * wf })));
            for (let i = 0; i < STEPS; i++) {
                const d = 0.2 * (i + 1);
                shade[i].push(band(-sign, 0.5 - d / 2, d));
                light[i].push(band(sign, 0.22, 0.12 + 0.14 * i));
            }
        }
        shade.forEach(d => d.length && el("path", { d: d.join(" "), class: "forest__bark-shade" }, svg));
        light.forEach(d => d.length && el("path", { d: d.join(" "), class: "forest__bark-light" }, svg));
    }

    // Hoja suelta como subtrazado: base, punta y dos curvas laterales
    function leafPath(x, y, ang, len) {
        const tx = x + Math.cos(ang) * len, ty = y + Math.sin(ang) * len;
        const mx = (x + tx) / 2, my = (y + ty) / 2;
        const px = -Math.sin(ang) * len * 0.35, py = Math.cos(ang) * len * 0.35;
        const r0 = Math.round; // coordenadas enteras: trazados más ligeros
        return `M${r0(x)},${r0(y)}Q${r0(mx + px)},${r0(my + py)} ${r0(tx)},${r0(ty)}Q${r0(mx - px)},${r0(my - py)} ${r0(x)},${r0(y)}Z`;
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
        // El borde superior se difumina (de transparente a opaco en 0,3 m): sin franjas
        const fade = (0.3 * k) / Math.max(1.5 * k, 60);
        el("stop", { offset: 0, "stop-color": "#557A6C", "stop-opacity": 0 }, grad);
        el("stop", { offset: fade.toFixed(3), "stop-color": "#557A6C" }, grad);
        el("stop", { offset: 1, "stop-color": "#3C5752" }, grad);
        return () => {
            el("rect", { x: -W, y: f1(top), width: 3 * W, height: 2 * H, fill: `url(#${id})` }, svg);
            el("path", { d: grassStrip(rnd, top + 0.25 * k, k, 0.12, 0.4), class: "forest__grass" }, svg);
            el("path", { d: grassStrip(rnd, top + 0.35 * k, k, 0.06, 0.22), class: "forest__grass forest__grass--light" }, svg);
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
        const parts = { wood: [], spines: [], twigs: [[], [], []], mass: [], leaves: [] };
        const baseY = baseGround;
        const reach = 1400 / k; // metros a cada lado que caben en pantalla (con margen)
        for (const side of [-1, 1]) {
            let X = between(3, 6);
            while (X < reach) {
                const bx = VP.x + side * X * k + between(-0.5, 0.5) * k;
                // Tamaño relativo al roble principal (que está a 3,8 m, k ≈ 237): el mismo árbol
                // a esta distancia, entre 1,2 y 1,7 veces más grande para variar.
                // la base queda por debajo de donde el suelo ya es opaco: nunca flota
                drawOak(parts, rnd, bx, baseY + between(0.5, 0.8) * k, (k / 237) * between(1.0, 1.4));
                X += between(8, 13);
            }
        }
        // Un <path> para la madera, tres para las ramitas (por grosor) y uno para las hojas
        el("path", { d: parts.wood.join(" "), class: "tree__trunk" }, svg);
        barkVolume(svg, parts.spines);
        const twigs = el("g", { class: "tree__twigs" }, svg);
        [6, 3, 1.2].forEach((w, i) => {
            if (parts.twigs[i].length) el("path", { d: parts.twigs[i].join(" "), "stroke-width": w }, twigs);
        });
        // Follaje: un único <path> por capa, de un solo color
        el("path", { d: parts.mass.join(""), class: "forest__leaves forest__leaves--mass" }, svg);
        el("path", { d: parts.leaves.join(""), class: "forest__leaves" }, svg);
        drawGrass();
        return svg;
    }

    return { VP, W, H, buildLayer, buildGrassLayer };
})();
