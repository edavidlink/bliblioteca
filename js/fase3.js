/* Bliblioteca — Fase 3: offline con descargas, ficha, búsqueda, notas y estadísticas.
   Depende de app.js (usa $, api, estado, ver, abrirLibro). */
(function () {
  /* ---------------- Service Worker ---------------- */
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => null);
  }

  /* ---------------- modal ---------------- */
  function modal(titulo, html) {
    $("modal-titulo").textContent = titulo;
    $("modal-cuerpo").innerHTML = html;
    $("modal").classList.remove("oculto");
  }
  $("modal-cerrar").addEventListener("click", () => $("modal").classList.add("oculto"));
  $("modal").addEventListener("click", (e) => {
    if (e.target.id === "modal") $("modal").classList.add("oculto");
  });

  /* ---------------- ficha de metadatos ---------------- */
  async function ficha(id) {
    const l = await api(`/api/libros/${id}`);
    modal("📋 " + l.titulo, `
      <div class="ficha">
        <img src="" alt="" id="ficha-portada">
        <div>
          <p><b>Autor:</b> ${l.autor || "—"}</p>
          <p><b>Año:</b> ${l.anio || "—"}</p>
          <p><b>Género:</b> ${l.genero || "—"}</p>
          <p><b>Páginas (PDF):</b> ${l.paginas_pdf || "—"}</p>
          <p><b>Palabras:</b> ${l.palabras ? l.palabras.toLocaleString() : "—"}</p>
          <p><b>Secciones:</b> ${l.secciones || "—"}</p>
          ${l.descripcion ? `<p class="sinopsis">${l.descripcion}</p>` : ""}
        </div>
      </div>`);
    const img = $("ficha-portada");
    if (img) img.src = await portadaBlob(id);
  }

  async function portadaBlob(id) {
    const token = localStorage.getItem("blib.token");
    const r = await fetch(API + `/api/libros/${id}/portada`, {
      credentials: "include",
      headers: token ? { Authorization: "Bearer " + token } : {},
    });
    return r.ok ? URL.createObjectURL(await r.blob()) : "icono.svg";
  }

  /* ---------------- descargas temporales (offline) ---------------- */
  async function descargado(id) {
    const c = await caches.open("bliblioteca-v3");
    return !!(await c.match(`${API}/api/libros/${id}/epub`));
  }

  async function pintarDescarga() {
    for (const btn of document.querySelectorAll("[data-act='descarga']")) {
      const ok = await descargado(btn.dataset.id);
      btn.textContent = ok ? "✅" : "⬇️";
      btn.title = ok ? "Descargado (offline) — toca para quitar" : "Descargar para leer sin conexión";
    }
  }

  async function alternarDescarga(id) {
    const c = await caches.open("bliblioteca-v3");
    const urlEpub = `${API}/api/libros/${id}/epub`;
    const token = localStorage.getItem("blib.token");
    const h = token ? { Authorization: "Bearer " + token } : {};
    if (await descargado(id)) {
      for (const key of [urlEpub, `${API}/api/libros/${id}/portada`]) {
        const hit = await c.match(key);
        if (hit) await c.delete(hit);
      }
      aviso("🗑️ Descarga eliminada");
    } else {
      aviso("⬇️ Descargando…");
      const r = await fetch(urlEpub, { credentials: "include", headers: h });
      if (!r.ok) return aviso("❌ No se pudo descargar");
      await c.put(urlEpub, r.clone());
      await fetch(`${API}/api/libros/${id}/portada`, { credentials: "include", headers: h })
        .then((x) => (x.ok ? c.put(`${API}/api/libros/${id}/portada`, x.clone()) : null))
        .catch(() => null);
      aviso("✅ Disponible sin conexión");
    }
    pintarDescarga();
  }

  /* ---------------- búsqueda dentro del libro ---------------- */
  async function buscar() {
    const q = prompt("🔍 Buscar en el libro:");
    if (!q) return;
    const b = estado.book;
    if (!b) return aviso("Abre un libro primero");
    aviso("Buscando…");
    const resultados = [];
    for (const item of b.spine.spineItems) {
      await item.load(b.load.bind(b));
      for (const m of item.find(q)) {
        resultados.push(m);
        if (resultados.length >= 40) break;
      }
      item.unload();
      if (resultados.length >= 40) break;
    }
    if (!resultados.length) return aviso("Sin resultados");
    modal(`🔍 "${q}" — ${resultados.length} resultado(s)`, resultados.map((m, i) => `
      <button class="fila-resultado" data-cfi="${m.cfi}">
        <b>${i + 1}.</b> …${m.excerpt.replace(new RegExp("(" + q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "ig"), "<mark>$1</mark>")}…
      </button>`).join(""));
    document.querySelectorAll(".fila-resultado").forEach((f) =>
      f.addEventListener("click", () => {
        estado.rendition.display(f.dataset.cfi);
        $("modal").classList.add("oculto");
      }));
  }

  /* ---------------- notas y resaltador de colores ---------------- */
  const COLORES = {
    amarillo: "#ffe066", verde: "#a8e6a1", azul: "#a1c9ff",
    rosa: "#ffb3c8", naranja: "#ffcc80",
  };
  let selActual = null;

  function pintarResaltados() {
    const r = estado.rendition;
    if (!r) return;
    api(`/api/libros/${estado.libroId}/notas`).then((d) => {
      estado.notasLibro = d.notas || [];
      estado.notasLibro.forEach((n) => {
        try {
          r.annotations.add("highlight", n.cfi, {}, null, "blib-hl",
            { fill: COLORES[n.color] || COLORES.amarillo, "fill-opacity": "0.45" });
        } catch (e) {}
      });
      if (typeof pintarBadgePagina === "function") pintarBadgePagina(estado.paginaActual || 1);
    }).catch(() => null);
  }

  async function guardarSeleccion(tipo, color) {
    if (!selActual) return;
    await api(`/api/libros/${estado.libroId}/notas`, {
      method: "POST",
      body: JSON.stringify({ cfi: selActual.cfi, texto: selActual.texto, tipo, color: color || "amarillo" }),
    });
    try {
      estado.rendition.annotations.add("highlight", selActual.cfi, {}, null, "blib-hl",
        { fill: COLORES[color] || COLORES.amarillo, "fill-opacity": "0.45" });
    } catch (e) {}
    aviso(tipo === "nota" ? "📝 Nota guardada" : "🖍️ Resaltado guardado");
    selActual = null;
    $("paleta").classList.add("oculto");
    pintarResaltados();
  }

  function conectarNotas() {
    const r = estado.rendition;
    if (!r || r.__notasConectadas) return;
    r.__notasConectadas = true;

    r.on("selected", (cfiRange, contents) => {
      const texto = contents.window.getSelection().toString().trim();
      if (!texto) return;
      selActual = { cfi: cfiRange, texto };
      $("paleta").classList.remove("oculto");
    });

    pintarResaltados();
  }

  /* paleta de resaltado */
  document.querySelectorAll("#paleta .color-btn").forEach((b) =>
    b.addEventListener("click", () => guardarSeleccion("resaltado", b.dataset.color)));
  $("paleta-nota").addEventListener("click", () => {
    if (!selActual) return;
    const t = prompt("📝 Nota para esta cita:", selActual.texto.slice(0, 120));
    if (t === null) return;
    selActual.texto = t;
    guardarSeleccion("nota", "amarillo");
  });
  $("paleta-cerrar").addEventListener("click", () => {
    selActual = null;
    $("paleta").classList.add("oculto");
  });

  async function verNotas() {
    const d = await api(`/api/libros/${estado.libroId}/notas`);
    const notas = d.notas || [];
    if (!notas.length) return aviso("Sin notas aún — selecciona texto para crear una");
    modal(`📝 Mis notas (${notas.length})`, notas.map((n) => `
      <div class="fila-resultado nota">
        <span class="chip-color" style="background:${COLORES[n.color] || COLORES.amarillo}"></span>
        <div class="nota-texto" data-cfi="${n.cfi}">"${(n.texto || "").slice(0, 180)}"</div>
        <button class="btn-mini" data-borrar-nota="${n.id}">🗑️</button>
      </div>`).join(""));
    document.querySelectorAll(".nota-texto").forEach((el) =>
      el.addEventListener("click", () => {
        estado.rendition.display(el.dataset.cfi);
        $("modal").classList.add("oculto");
      }));
    document.querySelectorAll("[data-borrar-nota]").forEach((b) =>
      b.addEventListener("click", async () => {
        await api(`/api/notas/${b.dataset.borrarNota}`, { method: "DELETE" });
        b.closest(".nota").remove();
      }));
  }

  /* ---------------- estadísticas de lectura ---------------- */
  let t0 = null, acumulado = 0;
  function encenderReloj() {
    if (t0 === null) t0 = Date.now();
  }
  function apagarReloj() {
    if (t0 !== null) acumulado += Math.round((Date.now() - t0) / 1000);
    t0 = null;
    if (acumulado >= 5 && estado.libroId) {
      api(`/api/libros/${estado.libroId}/lectura`, {
        method: "POST", body: JSON.stringify({ segundos: acumulado }),
      }).catch(() => null);
      acumulado = 0;
    }
  }

  async function verEstadisticas() {
    const d = await api("/api/estadisticas");
    const filas = (d.libros || []).map((l) => `
      <div class="fila-resultado">
        <b>${l.titulo}</b><br>
        ${Math.round(l.porcentaje || 0)}% leído · ${Math.round((l.tiempo_seg || 0) / 60)} min${l.actualizado ? " · " + new Date(l.actualizado).toLocaleDateString() : ""}
      </div>`).join("");
    modal("📊 Estadísticas de lectura", `
      <p><b>Total leído:</b> ${Math.round((d.totales.tiempo_seg || 0) / 60)} minutos en ${d.libros.length} libro(s)</p>
      ${filas || "<p>Aún sin lecturas registradas.</p>"}`);
  }

  /* ---------------- conectar botones ---------------- */
  $("btn-buscar").addEventListener("click", buscar);
  $("btn-notas").addEventListener("click", verNotas);
  $("btn-stats").addEventListener("click", verEstadisticas);

  /* envoltorios sobre app.js: reloj de lectura + conectores */
  const _abrir = abrirLibro;
  abrirLibro = async function (id) {
    await _abrir(id);
    conectarNotas();
    encenderReloj();
    pintarDescarga();
  };
  const _ver = ver;
  window.ver = ver = function (v) {
    if (v !== "lector") apagarReloj();
    _ver(v);
  };

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) apagarReloj();
    else if (!document.hidden && !$("vista-lector").classList.contains("oculto")) encenderReloj();
  });

  /* exposición para los botones de las fichas del catálogo */
  window.Fase3 = { ficha, alternarDescarga, pintarDescarga };

  pintarDescarga();
})();
