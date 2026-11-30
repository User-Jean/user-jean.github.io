// Recorrido por el bosque. No hay scroll libre: cada gesto (rueda, trackpad, swipe,
// teclado o menú) lleva de una parada a la siguiente con una transición completa,
// así nunca se queda a medio camino.
(function () {
    // Profundidad (metros) de cada parada. El cielo es fijo: cambiarlo obligaba a
    // repintar toda la pantalla en cada fotograma.
    const STOPS = [
        { depth: 0 },   // 0 · Entrada (Home)
        { depth: 12 },  // 1 · Raíces (About)
    ];
    // Capas de árboles del fondo (distancia z en metros) y semilla de cada una
    const LAYERS = [
        { z: 10, seed: 11 }, { z: 18, seed: 37 }, { z: 30, seed: 41 },
    ];
    const HERO_Z = 3.8;          // el roble de la portada está a ~3,8 m
    const GRASS_Z = 4.2;         // franja de pasto en primer plano
    const FOREST_VIS = 0.4;      // cuánto se ven los árboles del fondo (0-1); solo el roble es nítido
    const DURATION = 1600;       // ms por tramo entre paradas

    const scene = document.getElementById("scene");
    const panels = Array.from(document.querySelectorAll("[data-stop-panel]"));
    const navItems = Array.from(document.querySelectorAll("[data-goto]"));
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Construir capas, de la más lejana a la más cercana (orden de pintado)
    const layers = [];
    const hero = scene.querySelector(".layer--hero");
    // Los árboles del fondo son SÓLIDOS (lo cercano tapa a lo lejano). La niebla se hace
    // con un velo del color del cielo delante de cada capa: lo lejano queda detrás de
    // más velos y se ve más claro.
    const forest = [];
    LAYERS.slice().reverse().forEach(({ z, seed }) => {
        const div = document.createElement("div");
        div.className = "layer";
        div.appendChild(Forest.buildLayer(z, seed));
        scene.insertBefore(div, hero);
        const veil = document.createElement("div");
        veil.className = "veil";
        scene.insertBefore(veil, hero);
        const layer = { el: div, z, veil, forest: true };
        layers.push(layer);
        forest.unshift(layer); // forest queda ordenado de cerca a lejos
    });
    // Pasto en primer plano, justo detrás del roble (el tronco queda delante)
    const grass = document.createElement("div");
    grass.className = "layer";
    grass.appendChild(Forest.buildGrassLayer(GRASS_Z, 7));
    scene.insertBefore(grass, hero);
    layers.push({ el: grass, z: GRASS_Z, alpha: 0.9 });
    layers.push({ el: hero, z: HERO_Z, alpha: 1 });

    const lerp = (a, b, t) => a + (b - a) * t;
    const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
    // Arranca en cuanto se hace el gesto y frena suave al llegar (ease-out)
    const ease = t => 1 - Math.pow(1 - t, 3);

    function setOrigin() {
        const s = Math.max(window.innerWidth / Forest.W, window.innerHeight / Forest.H);
        const origin = `${(Forest.VP.x * s).toFixed(0)}px ${(Forest.VP.y * s).toFixed(0)}px`;
        layers.forEach(l => { l.el.style.transformOrigin = origin; });
    }

    // p = posición en el recorrido (0 = primera parada, 1 = segunda…)
    let p = 0, current = 0, animating = false;

    function render() {
        const i = clamp(Math.floor(p), 0, STOPS.length - 2);
        const a = STOPS[i], b = STOPS[i + 1], t = clamp(p - i, 0, 1);
        const d = lerp(a.depth, b.depth, t);

        // Capas: escala según la nueva distancia; se desvanecen al pasar y con la niebla.
        // Nunca se ocultan con visibility/display: así el navegador conserva su dibujo y
        // al volver no tiene que rehacerlo a trozos. Al pasar, se quedan a opacidad 0 y
        // con la escala congelada en su máximo (r = 1).
        const vis = r => 1 - 0.85 * (1 - Math.exp(-Math.max(r - 3, 0) / 10)); // niebla por distancia
        for (const l of layers) {
            const r = Math.max(l.z - d, 1);
            l.pass = clamp((r - 1) / 1.2, 0, 1);
            l.r = r;
            l.el.style.transform = `scale(${(l.z / r).toFixed(4)})`;
            if (!l.forest) l.el.style.opacity = (l.alpha * l.pass * vis(r)).toFixed(3);
            else l.el.style.opacity = l.pass.toFixed(3);
        }
        // Velos: cada capa debe verse con intensidad FOREST_VIS * vis(r). Como la tapan su
        // velo y todos los velos de las capas más cercanas, cada velo aporta solo lo que
        // falta respecto a lo que ya taparon los anteriores (transmitancia acumulada).
        let through = 1;
        for (const l of forest) {
            const target = FOREST_VIS * vis(l.r);
            const alpha = clamp(1 - target / through, 0, 1) * l.pass;
            l.veil.style.opacity = alpha.toFixed(3);
            through *= 1 - alpha;
        }

        // Paneles de contenido
        panels.forEach((panel, k) => {
            const o = clamp(1 - Math.abs(p - k) * 2.5, 0, 1);
            panel.style.opacity = o.toFixed(3);
            panel.style.transform = `translateY(${((k - p) * 40).toFixed(1)}px)`;
            panel.style.visibility = o > 0 ? "visible" : "hidden";
            panel.toggleAttribute("inert", o < 0.5);
        });
    }

    function goTo(target) {
        target = clamp(target, 0, STOPS.length - 1);
        if (animating || target === current) return;
        current = target;
        navItems.forEach(n => n.classList.toggle("is-active", Number(n.dataset.goto) === current));

        if (reduceMotion) { p = target; render(); return; }

        animating = true;
        const from = p, start = performance.now();
        const duration = DURATION * Math.abs(target - from);
        (function step(now) {
            const t = clamp((now - start) / duration, 0, 1);
            p = lerp(from, target, ease(t));
            render();
            if (t < 1) requestAnimationFrame(step);
            else animating = false;
        })(start);
    }

    // --- Entradas ---
    // Rueda / trackpad: un gesto = una parada. Se acumula el desplazamiento del gesto y,
    // al superar el umbral, se dispara una sola transición; el resto (y su inercia) se
    // ignora. Un gesto NUEVO empieza cuando:
    //   - hay una pausa de más de 200 ms entre eventos, o
    //   - cambia la dirección, o
    //   - los eventos vuelven a crecer: la inercia del trackpad siempre decae, así que
    //     si sube es que el usuario ha vuelto a deslizar (aunque la inercia no acabara).
    const WHEEL_THRESHOLD = 25;
    let lastWheel = -Infinity, wheelAcc = 0, gestureUsed = false, gestureSign = 0, recent = [];
    window.addEventListener("wheel", e => {
        e.preventDefault();
        const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY; // deltaMode 1 = líneas
        const sign = Math.sign(d), mag = Math.abs(d);
        if (!sign) return;
        const now = performance.now();

        recent.push(mag);
        if (recent.length > 6) recent.shift();
        let fresh = now - lastWheel > 200 || sign !== gestureSign;
        if (!fresh && gestureUsed && recent.length === 6) {
            const older = (recent[0] + recent[1] + recent[2]) / 3;
            const newer = (recent[3] + recent[4] + recent[5]) / 3;
            fresh = newer > older * 1.5 && newer > 8;
        }
        lastWheel = now;
        if (fresh) { wheelAcc = 0; gestureUsed = false; gestureSign = sign; recent = [mag]; }

        if (animating) { gestureUsed = true; return; }
        if (gestureUsed) return;
        wheelAcc += d;
        if (Math.abs(wheelAcc) >= WHEEL_THRESHOLD) {
            gestureUsed = true;
            goTo(current + sign);
        }
    }, { passive: false });

    // Swipe en móvil
    let touchY = null;
    window.addEventListener("touchstart", e => { touchY = e.touches[0].clientY; }, { passive: true });
    window.addEventListener("touchmove", e => e.preventDefault(), { passive: false });
    window.addEventListener("touchend", e => {
        if (touchY === null) return;
        const dy = touchY - e.changedTouches[0].clientY;
        touchY = null;
        if (Math.abs(dy) > 50) goTo(current + Math.sign(dy));
    });

    // Teclado
    window.addEventListener("keydown", e => {
        const next = ["ArrowDown", "PageDown", " "], prev = ["ArrowUp", "PageUp"];
        if (next.includes(e.key)) { e.preventDefault(); goTo(current + 1); }
        else if (prev.includes(e.key)) { e.preventDefault(); goTo(current - 1); }
        else if (e.key === "Home") { e.preventDefault(); goTo(0); }
        else if (e.key === "End") { e.preventDefault(); goTo(STOPS.length - 1); }
    });

    // Menú
    navItems.forEach(n => n.addEventListener("click", () => goTo(Number(n.dataset.goto))));

    window.addEventListener("resize", () => { setOrigin(); render(); });
    setOrigin();
    render();
    navItems.forEach(n => n.classList.toggle("is-active", Number(n.dataset.goto) === current));

    // Para pruebas: Journey.jump(0.5) coloca la cámara en un punto concreto sin animar
    window.Journey = { goTo, jump(x) { p = x; render(); } };
})();
