/* Bliblioteca — app del lector (vanilla JS + epub.js) */
"use strict";

const API = "https://libros-api.169.58.88.103.nip.io";
const $ = (id) => document.getElementById(id);

const estado = {
  book: null, rendition: null, libroId: null, ubicacion: null,
  tema: localStorage.getItem("blib.tema") || "noche",
  brillo: Number(localStorage.getItem("blib.brillo") || 100),
  fuente: Number(localStorage.getItem("blib.fuente") || 100),
  linea: Number(localStorage.getItem("blib.linea") || 165),
  anim: localStorage.getItem("blib.anim") || "deslizamiento",
  familia: localStorage.getItem("blib.familia") || "serif",
  formato: localStorage.getItem("blib.formato") || "vertical",
};

const FUENTES = {
  serif: "Georgia, 'Times New Roman', serif",
  inter: "'Inter', -apple-system, 'Segoe UI', sans-serif",
  sans: "-apple-system, 'Segoe UI', Roboto, sans-serif",
  georgia: "Georgia, serif",
  mono: "'Courier New', monospace",
};

/* ---------------- utilidades ---------------- */
const VERSION_APP = "v4.3";
function ver(nombre) {
  for (const v of ["login", "biblioteca", "lector"]) {
    $("vista-" + v).classList.toggle("oculto", v !== nombre);
  }
  $("barra-superior").classList.toggle("oculto", nombre === "login");
  $("btn-volver").style.display = nombre === "lector" ? "" : "none";
  if (nombre !== "lector") $("titulo-libro").textContent = "📚 Bliblioteca " + VERSION_APP;
}

let avisoTimer = null;
function aviso(texto) {
  const el = $("aviso");
  el.textContent = texto;
  el.classList.remove("oculto");
  clearTimeout(avisoTimer);
  avisoTimer = setTimeout(() => el.classList.add("oculto"), 2200);
}

async function api(ruta, opciones = {}) {
  const headers = { "Content-Type": "application/json" };
  const token = localStorage.getItem("blib.token");
  if (token) headers["Authorization"] = "Bearer " + token;
  const resp = await fetch(API + ruta, {
    credentials: "include",
    headers,
    ...opciones,
  });
  if (!resp.ok) {
    const err = new Error("HTTP " + resp.status);
    err.status = resp.status;
    throw err;
  }
  return resp.json();
}

/* ---------------- login ---------------- */
$("form-login").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("error-login").textContent = "";
  try {
    const datos = await api("/api/login", {
      method: "POST",
      body: JSON.stringify({
        usuario: $("inp-usuario").value.trim(),
        clave: $("inp-clave").value,
      }),
    });
    if (datos.token) localStorage.setItem("blib.token", datos.token);
    if (datos.usuario) localStorage.setItem("blib.usuario", datos.usuario);
    $("inp-clave").value = "";
    const ok = await cargarBiblioteca();
    if (ok) ver("biblioteca");
  } catch (err) {
    $("error-login").textContent =
      err.status === 429 ? "Demasiados intentos. Espera unos minutos." :
      err.status === 401 ? "Usuario o contraseña incorrectos." :
      "No se pudo conectar con el servidor.";
  }
});

$("btn-salir").addEventListener("click", async () => {
  try { await api("/api/logout", { method: "POST" }); } catch (e) {}
  localStorage.removeItem("blib.token");
  location.reload();
});

/* ---------------- biblioteca ---------------- */
async function portadaDe(libro) {
  /* Las <img> no envían headers: la portada se trae con token y se sirve como blob */
  try {
    const token = localStorage.getItem("blib.token");
    const r = await fetch(API + libro.portada, {
      credentials: "include",
      headers: token ? { Authorization: "Bearer " + token } : {},
    });
    if (!r.ok) return "icono.svg";
    return URL.createObjectURL(await r.blob());
  } catch (e) {
    return "icono.svg";
  }
}

async function cargarBiblioteca() {
  const cont = $("estanteria");
  cont.innerHTML = "";
  $("cargando").classList.remove("oculto");
  try {
    const datos = await api("/api/libros");
    $("cargando").classList.add("oculto");
    for (const libro of datos.libros) {
      const ficha = document.createElement("div");
      ficha.className = "ficha";
      const pct = await api(`/api/libros/${libro.id}/progreso`).then(p => p.porcentaje || 0).catch(() => 0);
      ficha.innerHTML = `
        <img src="${await portadaDe(libro)}" alt="Portada" loading="lazy">
        <div class="datos">
          <div class="titulo">${libro.titulo}</div>
          <div class="autor">${libro.autor || ""}</div>
          <div class="barra-mini"><div style="width:${Math.min(100, pct)}%"></div></div>
          <div class="acciones-ficha">
            <button class="btn-mini" onclick="event.stopPropagation(); Fase3.ficha('${libro.id}')" title="Ficha">📋</button>
            <button class="btn-mini" data-id="${libro.id}" data-act="descarga" onclick="event.stopPropagation(); Fase3.alternarDescarga('${libro.id}')" title="Descarga offline">⬇️</button>
          </div>
        </div>`;
      ficha.addEventListener("click", () => abrirLibro(libro.id, libro.titulo));
      cont.appendChild(ficha);
    }
    if (!datos.libros.length) cont.innerHTML = "<p>Aún no hay libros.</p>";
    return true;
  } catch (err) {
    $("cargando").textContent = "No se pudo cargar la biblioteca.";
    if (err.status === 401) {
      localStorage.removeItem("blib.token");
      ver("login");
    }
    return false;
  }
}

/* ---------------- lector ---------------- */
async function abrirLibro(id, titulo) {
  ver("lector");
  $("titulo-libro").textContent = titulo || id;
  $("zona-lector").innerHTML = "";
  try {
    const token = localStorage.getItem("blib.token");
    const resp = await fetch(`${API}/api/libros/${id}/epub`, {
      credentials: "include",
      headers: token ? { Authorization: "Bearer " + token } : {},
    });
    if (!resp.ok) throw new Error("HTTP " + resp.status);
    const buf = await resp.arrayBuffer();

    estado.libroId = id;
    const det = await api(`/api/libros/${id}`).catch(() => ({}));
    estado.paginasPdf = det.paginas_pdf || 0;
    estado.paginasSec = det.paginas_secciones || [];
    // páginas navegables: todas menos portadillas/editoriales (la numeración
    // SIEMPRE es la del libro original)
    const _salt = new Set(det.paginas_saltables || []);
    const _total = estado.paginasPdf || estado.book.spine.spineItems.length || 1;
    estado.paginasNav = [];
    for (let i = 1; i <= _total; i++) {
      if (i === 1 || !_salt.has(i)) estado.paginasNav.push(i);
    }
    estado.book = ePub(buf);
    // IMPORTANTE: el contenedor debe tener tamaño ANTES de crear el lector,
    // si no epub.js lo construye con altura ~0 y nada se ve (bug de la tarjeta vacía)
    aplicarFormato();
    const zr = $("zona-lector").getBoundingClientRect();
    estado.rendition = estado.book.renderTo("zona-lector", {
      width: Math.round(zr.width) || 360,
      height: Math.round(zr.height) || 640,
      flow: "scrolled-doc",
      spread: "none",
    });

    aplicarTema();
    aplicarTipografia();

    const progreso = await api(`/api/libros/${id}/progreso`).catch(() => ({}));
    const totalPag = estado.paginasPdf || estado.book.spine.spineItems.length || 1;
    const ubi = String(progreso.ubicacion || "");
    let destino;
    if (/^p\d{4}\.xhtml$/.test(ubi) || /\[p\d{4}\]/.test(ubi)) {
      destino = ubi;
    } else {
      // progreso antiguo (CFI de otra estructura): abrir por porcentaje
      const p = Math.min(totalPag, Math.max(1, Math.round(((progreso.porcentaje || 0) / 100) * totalPag) || 1));
      destino = "p" + String(p).padStart(4, "0") + ".xhtml";
    }
    await estado.rendition.display(destino).catch(() => estado.rendition.display());

    let guardado = null;
    estado.rendition.on("relocated", (loc) => {
      estado.ubicacion = loc.start.cfi;
      // 1 archivo del EPUB = 1 página del PDF: cortes idénticos al libro fuente
      const m = /p(\d{4})/.exec(loc.start.href || loc.start.cfi || "");
      const pagina = m ? Number(m[1]) : 1;
      const total = estado.paginasPdf || estado.book.spine.spineItems.length || 1;
      estado.paginaActual = pagina;
      const pct = Math.round((pagina / total) * 1000) / 10;
      $("relleno-progreso").style.width = pct + "%";
      $("paginacion").textContent =
        "pag. " + pagina + " de " + total + " - " + pct.toFixed(1) + "%";
      if (typeof pintarBadgePagina === "function") pintarBadgePagina(pagina);
      clearTimeout(guardado);
      guardado = setTimeout(() => {
        api(`/api/libros/${id}/progreso`, {
          method: "POST",
          body: JSON.stringify({
            ubicacion: "p" + String(pagina).padStart(4, "0") + ".xhtml",
            porcentaje: pct,
          }),
        }).catch(() => {});
      }, 2500);
    });

    estado.book.loaded.navigation.then((nav) => {
      const ul = $("lista-indice");
      ul.innerHTML = "";
      const pinta = (items, nivel) => {
        for (const item of items) {
          const li = document.createElement("li");
          li.textContent = (nivel ? "· ".repeat(nivel) : "") + item.label.trim();
          li.addEventListener("click", () => {
            estado.rendition.display(item.href);
            cerrarPaneles();
          });
          ul.appendChild(li);
          if (item.subitems && item.subitems.length) pinta(item.subitems, nivel + 1);
        }
      };
      pinta(nav.toc, 0);
    });

    cargarMarcadores();
    aviso("📖 " + (titulo || id));
  } catch (err) {
    aviso("No se pudo abrir el libro");
    ver("biblioteca");
  }
}

function moverPagina(delta) {
  animarPagina(delta > 0 ? "next" : "prev");
  const r = estado.rendition;
  if (!r || !estado.book) return;
  const actual = estado.paginaActual || 1;
  const nav = (estado.paginasNav && estado.paginasNav.length) ? estado.paginasNav : null;
  let nuevo;
  if (nav) {
    let pos = nav.indexOf(actual);
    if (pos < 0) pos = Math.max(0, nav.filter((p) => p <= actual).length - 1);
    nuevo = nav[Math.max(0, Math.min(nav.length - 1, pos + delta))];
  } else {
    const total = estado.paginasPdf || estado.book.spine.spineItems.length || 1;
    nuevo = Math.max(1, Math.min(total, actual + delta));
  }
  if (nuevo !== actual) {
    const href = "p" + String(nuevo).padStart(4, "0") + ".xhtml";
    r.display(href).catch(() => {
      const sec = estado.book.spine.get(href);
      if (sec) r.display(sec.cfiFromElement(sec.document ? sec.document.body : sec.documentElement));
    });
  }
}
function siguiente() { moverPagina(+1); }
function anterior() { moverPagina(-1); }

function animarPagina(dir) {
  const el = $("zona-lector");
  el.classList.remove("anim-next", "anim-prev", "anim-fade");
  if (estado.anim === "ninguno") return;
  void el.offsetWidth; // reflow para reiniciar la animación
  el.classList.add(
    estado.anim === "fundido" ? "anim-fade" :
    dir === "next" ? "anim-next" : "anim-prev"
  );
}

let _resizeT = null;
window.addEventListener("resize", () => {
  clearTimeout(_resizeT);
  _resizeT = setTimeout(() => {
    if (!estado.rendition) return;
    const zr = $("zona-lector").getBoundingClientRect();
    try { estado.rendition.resize(Math.round(zr.width), Math.round(zr.height)); } catch (e) {}
  }, 350);
});

$("btn-sig").addEventListener("click", siguiente);
$("btn-ant").addEventListener("click", anterior);
$("btn-sig-nav").addEventListener("click", siguiente);
$("btn-ant-nav").addEventListener("click", anterior);
document.addEventListener("keydown", (e) => {
  if ($("vista-lector").classList.contains("oculto")) return;
  if (e.key === "ArrowRight" || e.key === "PageDown") siguiente();
  if (e.key === "ArrowLeft" || e.key === "PageUp") anterior();
});

// gesto swipe
let toqueX = null;
$("zona-lector").addEventListener("touchstart", (e) => { toqueX = e.touches[0].clientX; }, { passive: true });
$("zona-lector").addEventListener("touchend", (e) => {
  if (toqueX === null) return;
  const dx = e.changedTouches[0].clientX - toqueX;
  if (Math.abs(dx) > 55) (dx < 0 ? siguiente : anterior)();
  toqueX = null;
}, { passive: true });

/* ---------------- temas y tipografía ---------------- */
function aplicarTema() {
  document.body.className = "tema-" + estado.tema;
  localStorage.setItem("blib.tema", estado.tema);
  const paleta = {
    claro: { fondo: "#fafafa", texto: "#1b1b1f" },
    sepia: { fondo: "#f4ecd8", texto: "#5b4636" },
    noche: { fondo: "#141417", texto: "#d4d4d8" },
  }[estado.tema];
  if (estado.rendition) {
    estado.rendition.themes.default({
      body: { color: paleta.texto, background: paleta.fondo },
      a: { color: paleta.texto },
      p: { "text-align": "justify", "line-height": String(estado.linea / 100) },
    });
    estado.rendition.themes.override("color", paleta.texto);
    estado.rendition.themes.override("background", paleta.fondo);
    estado.rendition.themes.fontSize(estado.fuente + "%");
  }
  aplicarBrillo();
  document.querySelectorAll(".btn-tema").forEach((b) =>
    b.classList.toggle("activa", b.dataset.tema === estado.tema));
}

function aplicarBrillo() {
  localStorage.setItem("blib.brillo", String(estado.brillo));
  $("zona-lector").style.filter = `brightness(${estado.brillo / 100})`;
  $("valor-brillo").textContent = estado.brillo + "%";
}

function aplicarTipografia() {
  localStorage.setItem("blib.fuente", String(estado.fuente));
  localStorage.setItem("blib.linea", String(estado.linea));
  $("valor-fuente").textContent = estado.fuente + "%";
  if (estado.rendition) {
    estado.rendition.themes.fontSize(estado.fuente + "%");
    estado.rendition.themes.override("line-height", String(estado.linea / 100));
    estado.rendition.themes.override("font-family", FUENTES[estado.familia] || FUENTES.serif);
  }
}

function aplicarFormato() {
  const z = $("zona-lector");
  z.className = "formato-" + estado.formato;
  localStorage.setItem("blib.formato", estado.formato);
}

document.querySelectorAll(".btn-tema").forEach((b) =>
  b.addEventListener("click", () => { estado.tema = b.dataset.tema; aplicarTema(); }));
$("inp-brillo").addEventListener("input", (e) => { estado.brillo = Number(e.target.value); aplicarBrillo(); });
$("inp-fuente").addEventListener("input", (e) => { estado.fuente = Number(e.target.value); aplicarTipografia(); });
$("inp-linea").addEventListener("input", (e) => { estado.linea = Number(e.target.value); aplicarTipografia(); });
$("sel-animacion").addEventListener("change", (e) => {
  estado.anim = e.target.value;
  localStorage.setItem("blib.anim", estado.anim);
});

/* ---------------- badges de página (🔖 marcador / 📝 nota) ---------------- */
function paginaDeCfi(cfi) {
  const m = /\[p(\d{4})\]/.exec(cfi || "");
  if (m) return Number(m[1]);
  // respaldo: el paso del lomo en el CFI (/6/2N → página N)
  const s = /\/6\/(\d+)/.exec(cfi || "");
  return s ? Math.round(Number(s[1]) / 2) : null;
}

function pintarBadgePagina(pagina) {
  const el = $("badge-pagina");
  if (!el) return;
  const hayMarca = (estado.marcadoresLibro || []).some((m) => paginaDeCfi(m.ubicacion) === pagina);
  const hayNota = (estado.notasLibro || []).some((n) => paginaDeCfi(n.cfi) === pagina);
  if (!hayMarca && !hayNota) {
    el.classList.add("oculto");
    return;
  }
  el.textContent = (hayMarca ? "🔖" : "") + (hayNota ? "📝" : "");
  el.classList.remove("oculto");
}

/* ---------------- marcadores ---------------- */
async function cargarMarcadores() {
  const ul = $("lista-marcadores");
  ul.innerHTML = "";
  try {
    const datos = await api(`/api/libros/${estado.libroId}/marcadores`);
    estado.marcadoresLibro = datos.marcadores;
    if (typeof pintarBadgePagina === "function") pintarBadgePagina(estado.paginaActual || 1);
    for (const m of datos.marcadores) {
      const li = document.createElement("li");
      const nom = document.createElement("span");
      nom.textContent = m.nombre;
      nom.addEventListener("click", () => {
        estado.rendition.display(m.ubicacion);
        cerrarPaneles();
      });
      const borrar = document.createElement("button");
      borrar.className = "borrar";
      borrar.textContent = "✕";
      borrar.addEventListener("click", async (e) => {
        e.stopPropagation();
        await api(`/api/libros/${estado.libroId}/marcadores/${m.id}`, { method: "DELETE" }).catch(() => {});
        cargarMarcadores();
      });
      li.append(nom, borrar);
      ul.appendChild(li);
    }
    if (!datos.marcadores.length) ul.innerHTML = "<li style='opacity:.5'>Sin marcadores</li>";
  } catch (e) {}
}

$("btn-marcador").addEventListener("click", async () => {
  if (!estado.ubicacion) return aviso("Primero abre el libro");
  const nombre = prompt("Nombre del marcador:", "Marcador " + new Date().toLocaleDateString("es-CO"));
  if (nombre === null) return;
  await api(`/api/libros/${estado.libroId}/marcadores`, {
    method: "POST",
    body: JSON.stringify({ nombre: nombre || "Marcador", ubicacion: estado.ubicacion }),
  }).catch(() => {});
  cargarMarcadores();
  aviso("⭐ Marcador guardado");
});

/* ---------------- paneles ---------------- */
function cerrarPaneles() {
  $("panel-lateral").classList.add("oculto");
  $("panel-ajustes").classList.add("oculto");
  $("velo").classList.add("oculto");
}
function abrirPanel(cual) {
  cerrarPaneles();
  $(cual).classList.remove("oculto");
  $("velo").classList.remove("oculto");
}
$("btn-indice").addEventListener("click", () => abrirPanel("panel-lateral"));
$("btn-ajustes").addEventListener("click", () => abrirPanel("panel-ajustes"));
$("btn-cerrar-panel").addEventListener("click", cerrarPaneles);
$("btn-cerrar-ajustes").addEventListener("click", cerrarPaneles);
$("velo").addEventListener("click", cerrarPaneles);
$("btn-volver").addEventListener("click", async () => {
  cerrarPaneles();
  if (estado.rendition) { estado.rendition.destroy(); estado.rendition = null; estado.book = null; }
  await cargarBiblioteca();
  ver("biblioteca");
});
$("pest-indice").addEventListener("click", () => {
  $("lista-indice").classList.remove("oculto");
  $("lista-marcadores").classList.add("oculto");
  $("pest-indice").classList.add("activa");
  $("pest-marcadores").classList.remove("activa");
});
$("pest-marcadores").addEventListener("click", () => {
  $("lista-marcadores").classList.remove("oculto");
  $("lista-indice").classList.add("oculto");
  $("pest-marcadores").classList.add("activa");
  $("pest-indice").classList.remove("activa");
});

$("sel-fuente").addEventListener("change", (e) => {
  estado.familia = e.target.value;
  localStorage.setItem("blib.familia", estado.familia);
  aplicarTipografia();
});
$("sel-formato").addEventListener("change", (e) => {
  estado.formato = e.target.value;
  aplicarFormato();
  if (estado.rendition) estado.rendition.display(estado.ubicacion || undefined);
});

/* ---------------- perfil (usuario y contraseña) ---------------- */
$("btn-cambiar-usuario").addEventListener("click", async () => {
  const nuevo = $("inp-nuevo-usuario").value.trim();
  if (!nuevo) return aviso("Escribe el nuevo usuario");
  const clave = prompt("Confirma tu contraseña actual para cambiar el usuario:");
  if (clave === null) return;
  try {
    const r = await api("/api/cambiar-usuario", {
      method: "POST",
      body: JSON.stringify({ clave_actual: clave, usuario: nuevo }),
    });
    localStorage.setItem("blib.usuario", r.usuario);
    aviso("✅ Usuario actualizado: " + r.usuario);
  } catch (e) {
    aviso("❌ No se pudo cambiar el usuario");
  }
});

$("btn-cambiar-clave").addEventListener("click", async () => {
  try {
    await api("/api/cambiar-clave", {
      method: "POST",
      body: JSON.stringify({
        actual: $("inp-clave-actual").value,
        nueva: $("inp-clave-nueva").value,
      }),
    });
    $("inp-clave-actual").value = "";
    $("inp-clave-nueva").value = "";
    aviso("✅ Contraseña cambiada");
  } catch (e) {
    aviso("❌ No se pudo cambiar la contraseña");
  }
});

/* ---------------- arranque ---------------- */
(async function iniciar() {
  $("inp-brillo").value = estado.brillo;
  $("inp-nuevo-usuario").value = localStorage.getItem("blib.usuario") || "";
  $("sel-fuente").value = estado.familia;
  $("sel-formato").value = estado.formato;
  $("inp-fuente").value = estado.fuente;
  $("inp-linea").value = estado.linea;
  $("sel-animacion").value = estado.anim;
  aplicarBrillo();
  const ok = await cargarBiblioteca();
  ver(ok ? "biblioteca" : "login");
})();
