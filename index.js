// Recorrido por el bosque. No hay scroll libre: cada gesto (rueda, trackpad, swipe,
// teclado o menú) lleva de una parada a la siguiente con una transición completa,
// así nunca se queda a medio camino.
(function () {
    // Profundidad (metros) de cada parada. El cielo es fijo: cambiarlo obligaba a
    // repintar toda la pantalla en cada fotograma.
    const STOPS = [
        { depth: 0 },   // 0 · Entrada (Home)
        { depth: 12 },  // 1 · Raíces (About)
        { depth: 22 },  // 2 · El sendero (Experience)
        { depth: 32 },  // 3 · El claro (Contact)
    ];
    // Capas de árboles del fondo (distancia z en metros) y semilla de cada una
    const LAYERS = [
        { z: 10, seed: 11 }, { z: 18, seed: 37 }, { z: 30, seed: 41 }, { z: 42, seed: 89 }, { z: 56, seed: 97 },
    ];
    const HERO_Z = 3.8;          // el roble de la portada está a ~3,8 m
    const GRASS_Z = 4.2;         // franja de pasto en primer plano
    const VISIBLE_DEPTH = 2;     // capas de árboles visibles hacia atrás
    const FOREST_VIS = 0.4;      // cuánto se ven los árboles del fondo (0-1); solo el roble es nítido
    const DURATION = 1600;       // ms por tramo entre paradas

    const scene = document.getElementById("scene");
    const clearingLight = document.getElementById("clearing-light");
    const panels = Array.from(document.querySelectorAll("[data-stop-panel]"));
    const navItems = Array.from(document.querySelectorAll("[data-goto]"));
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Punto de fuga (centro del sendero). La escena mide 1600×900 y se recorta desde la
    // izquierda para llenar la pantalla; en pantallas estrechas (móvil en vertical) solo
    // se ve su parte izquierda, así que el sendero se acerca al roble para quedar dentro.
    function vanishingX(w, h) {
        const visibleW = w / Math.max(w / Forest.W, h / Forest.H);
        return visibleW < 1200 ? Math.round(visibleW * 0.62) : 980;
    }
    Forest.VP.x = vanishingX(window.innerWidth, window.innerHeight);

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
        const build = () => Forest.buildLayer(z, seed);
        div.appendChild(build());
        scene.insertBefore(div, hero);
        const veil = document.createElement("div");
        veil.className = "veil";
        scene.insertBefore(veil, hero);
        const layer = { el: div, z, veil, forest: true, build };
        layers.push(layer);
        forest.unshift(layer); // forest queda ordenado de cerca a lejos
    });
    // Pasto en primer plano, justo detrás del roble (el tronco queda delante)
    const grass = document.createElement("div");
    grass.className = "layer";
    const buildGrass = () => Forest.buildGrassLayer(GRASS_Z, 7);
    grass.appendChild(buildGrass());
    scene.insertBefore(grass, hero);
    layers.push({ el: grass, z: GRASS_Z, alpha: 0.9, build: buildGrass });

    // Encuadre del roble: en escritorio su parte izquierda (ramitas finas) queda bajo el
    // menú lateral borroso; en móvil el menú va arriba, así que se desplaza el roble a la
    // izquierda para lograr el mismo encuadre (tronco pegado al borde).
    const heroSvg = hero.querySelector("svg");
    function frameHero() {
        const shift = window.innerWidth <= 760 ? 110 : 0; // unidades del dibujo (1600×900)
        heroSvg.setAttribute("viewBox", `${shift} 0 ${Forest.W} ${Forest.H}`);
    }
    frameHero();

    // Regenera el bosque y la hierba alrededor del punto de fuga actual (el roble es fijo).
    // Se usa al cambiar mucho el tamaño de la ventana, p. ej. al girar el móvil.
    function rebuildForest() {
        for (const l of layers) {
            if (!l.build) continue;
            l.el.replaceChild(l.build(), l.el.querySelector("svg"));
        }
    }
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
        // Solo se ven las VISIBLE_DEPTH capas más cercanas que aún no se han pasado.
        // "ahead" cuenta cuántas capas hay delante (las que se están pasando cuentan
        // parcialmente), así la siguiente aparece suavemente mientras otra se va.
        let through = 1, ahead = 0;
        for (const l of forest) {
            const show = clamp(VISIBLE_DEPTH - ahead, 0, 1);
            ahead += l.pass;
            l.el.style.opacity = (l.pass * show).toFixed(3);
            const target = FOREST_VIS * vis(l.r);
            const alpha = clamp(1 - target / through, 0, 1) * l.pass * show;
            l.veil.style.opacity = alpha.toFixed(3);
            through *= 1 - alpha;
        }

        // Luz cálida del claro: solo al acercarse a la última parada
        clearingLight.style.opacity = clamp(p - (STOPS.length - 2), 0, 1).toFixed(3);

        // Paneles de contenido
        panels.forEach((panel, k) => {
            const o = clamp(1 - Math.abs(p - k) * 2.5, 0, 1);
            panel.style.opacity = o.toFixed(3);
            panel.style.transform = `translateY(${((k - p) * 40).toFixed(1)}px)`;
            panel.style.visibility = o > 0 ? "visible" : "hidden";
            panel.toggleAttribute("inert", o < 0.5);
        });
    }

    // --- Modo imagen (Firefox) ---
    // Firefox vuelve a dibujar los SVG en cada fotograma cuando cambia su escala, y con
    // tanto detalle la transición se atasca. Por eso, en Firefox, cada capa se convierte
    // una vez en un <canvas> (una imagen) del tamaño de la pantalla. Durante la transición
    // se muestra el canvas (escalar una imagen es barato); al llegar se vuelve al SVG,
    // que se ve nítido a cualquier escala. Chrome no lo necesita.
    // (?raster en la URL lo fuerza en cualquier navegador, para probarlo.)
    const useRaster = /firefox/i.test(navigator.userAgent) || /[?&]raster\b/.test(location.search) ||
        window.matchMedia("(pointer: coarse)").matches; // móviles: escalar SVG también es caro
    const STYLE_PROPS = ["fill", "fill-opacity", "stroke", "stroke-width", "stroke-opacity",
        "stroke-linecap", "stroke-linejoin", "opacity"];

    // Copia al clon los estilos que vienen del CSS (en una imagen SVG no se aplica styles.css)
    function inlineStyles(src, dst) {
        const a = src.querySelectorAll("[class]"), b = dst.querySelectorAll("[class]");
        a.forEach((el, i) => {
            const cs = getComputedStyle(el);
            for (const prop of STYLE_PROPS) b[i].setAttribute(prop, cs.getPropertyValue(prop));
        });
    }

    async function rasterize(layer) {
        const svg = layer.el.querySelector("svg");
        const dpr = window.devicePixelRatio || 1;
        const w = Math.round(window.innerWidth * dpr), h = Math.round(window.innerHeight * dpr);
        const clone = svg.cloneNode(true);
        inlineStyles(svg, clone);
        clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
        clone.setAttribute("width", w);
        clone.setAttribute("height", h);
        // Al dibujarse en un canvas no se respeta "xMinYMin slice", así que se recorta a
        // mano: el viewBox pasa a ser exactamente la zona visible en pantalla.
        const s = Math.max(window.innerWidth / Forest.W, window.innerHeight / Forest.H);
        const x0 = svg.viewBox.baseVal ? svg.viewBox.baseVal.x : 0; // p. ej. el roble desplazado en móvil
        clone.setAttribute("viewBox", `${x0} 0 ${(window.innerWidth / s).toFixed(2)} ${(window.innerHeight / s).toFixed(2)}`);
        clone.setAttribute("preserveAspectRatio", "none");
        const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml" }));
        try {
            const img = new Image();
            img.src = url;
            await img.decode();
            const canvas = layer.canvas || document.createElement("canvas");
            canvas.className = "layer__raster";
            canvas.width = w;
            canvas.height = h;
            canvas.getContext("2d").drawImage(img, 0, 0, w, h);
            if (!layer.canvas) { layer.canvas = canvas; layer.el.appendChild(canvas); }
        } finally {
            URL.revokeObjectURL(url);
        }
    }

    let rasterReady = false;
    async function rasterizeAll() {
        rasterReady = false;
        for (const l of layers) {
            // una capa cada vez, dejando respirar al navegador entre medias
            await new Promise(r => setTimeout(r, 30));
            await rasterize(l);
        }
        rasterReady = true;
    }

    function showRaster(on) {
        if (!useRaster || !rasterReady) return;
        scene.classList.toggle("is-moving", on);
    }

    function goTo(target) {
        target = clamp(target, 0, STOPS.length - 1);
        if (animating || target === current) return;
        current = target;
        navItems.forEach(n => n.classList.toggle("is-active", Number(n.dataset.goto) === current));

        if (reduceMotion) { p = target; render(); return; }

        animating = true;
        showRaster(true);
        const from = p, start = performance.now();
        const duration = DURATION * Math.abs(target - from);
        (function step(now) {
            const t = clamp((now - start) / duration, 0, 1);
            p = lerp(from, target, ease(t));
            render();
            if (t < 1) requestAnimationFrame(step);
            else { animating = false; showRaster(false); }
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
    // Panel con scroll propio bajo el puntero (o null)
    const scrollBoxOf = target => (target instanceof Element && target.closest(".stop-panel__scroll")) || null;
    // ¿Ese panel aún puede desplazarse en esa dirección?
    const canScroll = (box, dy) => dy > 0 ? box.scrollTop + box.clientHeight < box.scrollHeight - 1 : box.scrollTop > 0;

    // Confirmación en el borde: al llegar al principio/final de una lista con scroll, el
    // primer gesto que intenta salir solo "arma" la salida y muestra un aviso; hace falta
    // otro gesto en la misma dirección (en EDGE_WINDOW ms) para cambiar de parada.
    // Así un scroll de más dentro de la lista no te saca de la parada por accidente.
    const EDGE_WINDOW = 2500;
    let edgeArmed = null; // { sign, until }
    function edgeHint(box, sign) {
        const panel = box.closest(".stop-panel");
        let hint = panel.querySelector(".edge-hint");
        if (!hint) {
            hint = document.createElement("p");
            hint.className = "edge-hint";
            hint.setAttribute("aria-live", "polite");
            panel.appendChild(hint);
        }
        hint.textContent = sign < 0 ? "↑ Scroll again to go back" : "↓ Scroll again to continue";
        hint.classList.toggle("edge-hint--top", sign < 0);
        hint.classList.add("is-visible");
        clearTimeout(hint._t);
        hint._t = setTimeout(() => hint.classList.remove("is-visible"), EDGE_WINDOW);
    }
    // ¿Se puede salir de la parada? Sobre una lista ya en su borde, el primer gesto solo
    // arma la salida (y avisa); el segundo, en la misma dirección y a tiempo, la permite.
    function passEdge(box, sign, now) {
        if (!box) return true;
        if (edgeArmed && edgeArmed.sign === sign && now < edgeArmed.until) return true;
        edgeArmed = { sign, until: now + EDGE_WINDOW };
        edgeHint(box, sign);
        return false;
    }
    function clearEdge() {
        edgeArmed = null;
        document.querySelectorAll(".edge-hint.is-visible").forEach(h => h.classList.remove("is-visible"));
    }

    window.addEventListener("wheel", e => {
        const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY; // deltaMode 1 = líneas
        const box = scrollBoxOf(e.target);
        if (box && canScroll(box, d)) {
            // scroll nativo dentro del panel; el resto de este gesto (y su inercia) no cambia de parada
            lastWheel = performance.now(); gestureUsed = true; gestureSign = Math.sign(d) || gestureSign;
            if (edgeArmed && Math.sign(d) !== edgeArmed.sign) clearEdge();
            return;
        }
        e.preventDefault();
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
            if (!passEdge(box, sign, now)) return;
            clearEdge();
            goTo(current + sign);
        }
    }, { passive: false });

    // Swipe en móvil
    // Dentro de una lista con scroll, deslizar la desplaza; si la lista no se movió (ya
    // estaba en su borde), cuenta como intento de salir y pasa por la confirmación.
    let touchY = null, touchBox = null, touchScroll = 0;
    window.addEventListener("touchstart", e => {
        touchY = e.touches[0].clientY;
        touchBox = scrollBoxOf(e.target);
        touchScroll = touchBox ? touchBox.scrollTop : 0;
    }, { passive: true });
    window.addEventListener("touchmove", e => { if (!touchBox) e.preventDefault(); }, { passive: false });
    window.addEventListener("touchend", e => {
        if (touchY === null) return;
        const dy = touchY - e.changedTouches[0].clientY;
        touchY = null;
        if (Math.abs(dy) <= 50 || animating) return;
        const sign = Math.sign(dy);
        if (touchBox) {
            if (Math.abs(touchBox.scrollTop - touchScroll) > 2) return; // se desplazó la lista
            if (!passEdge(touchBox, sign, performance.now())) return;
        }
        clearEdge();
        goTo(current + sign);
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

    let resizeTimer;
    // Al cambiar el tamaño: se reajusta al momento, y cuando deja de cambiar (400 ms) se
    // regenera el bosque solo si el punto de fuga se movió mucho (p. ej. al girar el
    // móvil). Nunca se recarga la página: la barra de direcciones del móvil o las
    // herramientas de desarrollo cambian el tamaño a menudo y provocaban recargas.
    window.addEventListener("resize", () => {
        frameHero(); setOrigin(); render();
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            const vx = vanishingX(window.innerWidth, window.innerHeight);
            if (Math.abs(vx - Forest.VP.x) > 120) {
                Forest.VP.x = vx;
                rebuildForest();
                setOrigin(); render();
            }
            if (useRaster) rasterizeAll().catch(() => { rasterReady = false; });
        }, 400);
    });
    if (useRaster) window.addEventListener("load", () => rasterizeAll().catch(() => { rasterReady = false; }));
    setOrigin();
    render();
    navItems.forEach(n => n.classList.toggle("is-active", Number(n.dataset.goto) === current));

    // --- Pantalla de carga ---
    // Se retira cuando ya está todo: el bosque (generado arriba, de forma síncrona), la
    // página cargada (iconos y estilos) y la tipografía; como mucho a los 6 s. En cargas
    // rápidas nunca llegó a verse (el CSS la muestra solo pasados 400 ms).
    const loader = document.getElementById("loader");
    if (loader) {
        const pageLoaded = new Promise(r => document.readyState === "complete" ? r() : window.addEventListener("load", r, { once: true }));
        const fontsReady = document.fonts
            ? Promise.all([document.fonts.load('400 16px "Source Code Pro"'), document.fonts.ready]).catch(() => {})
            : Promise.resolve();
        const maxTime = new Promise(r => setTimeout(r, 6000));
        Promise.race([Promise.all([pageLoaded, fontsReady]), maxTime]).then(() => {
            // Se congela en la opacidad que tenga (0 si nunca apareció) y se desvanece
            const shown = parseFloat(getComputedStyle(loader).opacity) || 0;
            loader.style.animation = "none";
            loader.style.opacity = shown;
            if (shown === 0) { loader.remove(); return; }
            void loader.offsetWidth; // aplica la opacidad actual antes de la transición
            loader.style.transition = "opacity .45s ease";
            loader.style.opacity = "0";
            setTimeout(() => loader.remove(), 500);
        });
    }

    // Para pruebas: Journey.jump(0.5) coloca la cámara en un punto concreto sin animar
    window.Journey = { goTo, jump(x) { p = x; render(); }, rasterize: () => rasterizeAll() };
})();
