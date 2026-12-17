'use strict';
/* LifeBot — Tareas: datos compartidos y piezas comunes de las 3 pestañas.
   ├─ tareas.js           ← este archivo: datos (T), reglas, rueda de progreso, tarjeta, avisos
   ├─ tareas-panel.js     ← panel lateral para editar (tarea, clase, evento)
   ├─ vista-todo.js       ← pestaña ☰ To Do (tablero)
   ├─ vista-calendario.js ← pestaña 📅 Calendario
   ├─ vista-uni.js        ← pestaña 🎓 Uni
   └─ vista-notas.js      ← pestaña 📚 Notas (proyectos + páginas; el editor está en notas-editor.js)
   Usa las utilidades de app.js ($, el, api, hoy, mover, diasEntre, estado). */

const T = { tareas: [], clases: [], proyectos: [], hechas: null }; // lo que viene del servidor (hechas = historial, se pide solo si se mira)
const PESTANAS = { calendario: () => pintarCalendario, todo: () => pintarTodo, uni: () => pintarUni, notas: () => pintarNotas };
let pestana = null;

const pestanaGuardada = () => (PESTANAS[localStorage.getItem('lifebot.pestana')] ? localStorage.getItem('lifebot.pestana') : 'todo');

/* ---------- reglas (las mismas que en recursos.py) ---------- */
// Columna del tablero según la fecha. "Cuándo" nunca se guarda: siempre sale de aquí.
const COLUMNAS = [
  { k: 'atrasada', t: 'Atrasadas', ico: '⏰', fondo: 'rojo' },
  { k: 'hoy', t: 'Hoy', ico: '🔥', fondo: 'rosa', fecha: () => hoy() },
  { k: 'manana', t: 'Mañana', ico: '☀️', fondo: 'morado', fecha: () => mover(hoy(), 1) },
  { k: 'semana', t: 'Esta semana', ico: '📅', fondo: 'azul', fecha: () => mover(hoy(), 6) },
  { k: 'despues', t: 'Más adelante', ico: '🗓️', fondo: 'verde', fecha: () => mover(hoy(), 14) },
  { k: 'luego', t: 'Cuando pueda', ico: '🌙', fondo: 'cafe', fecha: () => null },
];
function cuando(f) {
  if (!f) return 'luego';
  const d = diasEntre(hoy(), f);
  return d < 0 ? 'atrasada' : d === 0 ? 'hoy' : d === 1 ? 'manana' : d <= 7 ? 'semana' : 'despues';
}
// Las hechas no van al tablero: se tachan, se desvanecen y pasan a "✅ Completadas".
const columnaDe = t => cuando(t.fecha);

const COLOR_INFO = {
  rojo: 'Pruebas y proyectos de gran peso', oliva: 'Deberes de gran peso', amarillo: 'Clases', verde: 'Deberes de la U',
  morado: 'Eventos y lo personal', gris: 'Rutina',
};
function colorTarea(t) {
  if (t.tipo === 'prueba' || (t.tipo === 'proyecto' && t.peso)) return 'rojo';
  if (t.tipo === 'deber' && t.peso) return 'oliva'; // los deberes pesan menos que una prueba: no van en rojo
  return t.area === 'universidad' ? 'verde' : 'morado';
}
const TIPOS = { tarea: '✅ Tarea', prueba: '📝 Prueba', deber: '✒️ Deber', proyecto: '🧱 Proyecto' };
const PRIORIDADES = { alta: '🔴 Alta', media: '🟠 Media', baja: '⚪ Baja' };
const AREAS = { universidad: '🎓 Universidad', personal: '🏠 Personal' };
const RAYOS = { 1: '⚡', 2: '⚡⚡', 3: '⚡⚡⚡' };

/* ---------- consultas ---------- */
function todasLasTareas() { // las de siempre + el historial de hechas si ya se cargó
  if (!T.hechas) return T.tareas;
  const ids = new Set(T.tareas.map(t => t.id));
  return T.tareas.concat(T.hechas.filter(t => !ids.has(t.id)));
}
const principales = () => T.tareas.filter(t => !t.padre_id);
const subtareasDe = id => todasLasTareas().filter(t => t.padre_id === id).sort((a, b) => a.orden - b.orden || a.id - b.id);
const tareaPorId = id => todasLasTareas().find(t => t.id === id);
const clasePorId = id => T.clases.find(c => c.id === id);
const pendientesHoy = () => principales().filter(t => !t.hecha && t.fecha && t.fecha <= hoy());
function progreso(t) {
  const subs = subtareasDe(t.id);
  const hechas = subs.filter(s => s.hecha).length;
  return { total: subs.length, hechas, pct: subs.length ? Math.round(hechas / subs.length * 100) : (t.hecha ? 100 : 0) };
}

const fechaLargaES = f => new Date(f + 'T12:00:00').toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
const fechaCortaES = f => new Date(f + 'T12:00:00').toLocaleDateString('es', { day: 'numeric', month: 'short' }).replace('.', '');
function horaBonita(h) { // "13:05" → "1:05 PM" (como Notion Calendar)
  if (!h) return '';
  let [H, M] = h.split(':').map(Number);
  const pm = H >= 12; H = H % 12 || 12;
  return `${H}${M ? ':' + z(M) : ''} ${pm ? 'PM' : 'AM'}`;
}

/* ---------- servidor ---------- */
async function cargarTareas() {
  try {
    const [t, c, p] = await Promise.all([api('/api/tareas?dias_hechas=14'), api('/api/clases'), api('/api/proyectos')]);
    T.tareas = t; T.clases = c; T.proyectos = p; T.hechas = null;
  } catch { estado('⚠️ No encuentro el servidor'); return; }
  pintarNumero();
}

// Historial completo de hechas (para "✅ Completadas"). Se pide la primera vez que se mira.
async function cargarHechas() {
  if (T.hechas) return T.hechas;
  try { T.hechas = await api('/api/tareas?estado=hechas'); } catch { T.hechas = []; }
  return T.hechas;
}
const hechasPrincipales = () => (T.hechas || []).filter(t => !t.padre_id).sort((a, b) => b.hecha.localeCompare(a.hecha));

// Recarga y vuelve a dibujar lo que esté en pantalla.
async function refrescarTareas() {
  const conHistorial = T.hechas !== null;
  await cargarTareas();
  if (conHistorial) await cargarHechas(); // si estabas mirando las completadas, se mantienen al día
  if (!$('#app-tareas').hidden) { pintarPestana(); refrescarPanel(); }
  else if (typeof SECCIONES !== 'undefined' && SECCIONES.length) pintarAvisos();
}

async function guardarTarea(id, cambios) {
  const t = tareaPorId(id);
  if (t) { Object.assign(t, cambios); if ('hecha' in cambios) t.hecha = cambios.hecha ? 'ya' : null; }
  try { await api(`/api/tareas/${id}`, { method: 'PATCH', body: JSON.stringify(cambios) }); estado('Guardado ✓'); }
  catch (e) { estado('⚠️ No se guardó'); console.warn(e); }
  await refrescarTareas();
}

async function crearTarea(body) {
  try {
    const t = await api('/api/tareas', { method: 'POST', body: JSON.stringify(body) });
    estado('Guardado ✓');
    await refrescarTareas();
    return t;
  } catch (e) { estado('⚠️ No se guardó'); console.warn(e); return null; }
}

async function borrarTarea(t) {
  const subs = subtareasDe(t.id);
  try { await api(`/api/tareas/${t.id}`, { method: 'DELETE' }); } catch { estado('⚠️ No se borró'); return; }
  if (panelActual && panelActual.tipo === 'tarea' && panelActual.id === t.id) cerrarPanel();
  await refrescarTareas();
  aviso(`🗑️ "${t.texto.slice(0, 40)}" borrada`, 'Deshacer', async () => {
    const copia = ({ id, creada, hecha, padre_id, ...resto }) => resto;
    const nueva = await api('/api/tareas', { method: 'POST', body: JSON.stringify({ ...copia(t), padre_id: t.padre_id || null, hecha: !!t.hecha }) });
    for (const s of subs) {
      await api('/api/tareas', { method: 'POST', body: JSON.stringify({ ...copia(s), padre_id: nueva.id, hecha: !!s.hecha }) });
    }
    await refrescarTareas();
  });
}

// Marcar / desmarcar. Al marcar una tarea: se tacha, se desvanece y pasa a "✅ Completadas".
// Si tiene subtareas, las marca todas. Siempre con "Deshacer", por si fue sin querer.
async function alternarHecha(t) {
  const marcando = !t.hecha;
  const subs = subtareasDe(t.id);
  const antes = subs.map(s => ({ id: s.id, hecha: !!s.hecha }));
  if (marcando && !t.padre_id && pestana !== 'calendario') {
    document.querySelectorAll(`[data-tarea="${t.id}"]`).forEach(n => {
      n.classList.add('hecha', 'saliendo');
      const c = n.querySelector('.casilla'); if (c) { c.classList.add('on'); c.textContent = '✓'; }
    });
    await new Promise(r => setTimeout(r, 700)); // que alcance a verse tachada
  }
  await guardarTarea(t.id, { hecha: marcando });
  if (t.padre_id) return; // las subtareas se quedan tachadas dentro de su tarjeta
  aviso(marcando ? `✅ "${t.texto.slice(0, 40)}" completada` : '↩️ Tarea reabierta', 'Deshacer', async () => {
    await api(`/api/tareas/${t.id}`, { method: 'PATCH', body: JSON.stringify({ hecha: !marcando }) });
    for (const s of antes) await api(`/api/tareas/${s.id}`, { method: 'PATCH', body: JSON.stringify({ hecha: s.hecha }) });
    await refrescarTareas();
  });
}

/* ---------- avisito de abajo con "Deshacer" ---------- */
let timerToast = null;
function aviso(texto, accion, alTocar) {
  const t = $('#toast');
  t.replaceChildren(texto, accion ? el('button', { type: 'button', onclick: () => { t.hidden = true; alTocar(); } }, accion) : '');
  t.hidden = false;
  clearTimeout(timerToast);
  timerToast = setTimeout(() => { t.hidden = true; }, 6000);
}

/* ---------- pestañas ---------- */
function abrirTareas(tab) {
  const nueva = PESTANAS[tab] ? tab : pestanaGuardada();
  if (pestana && pestana !== nueva) cerrarPanel(); // el panel es de la pestaña anterior
  pestana = nueva;
  localStorage.setItem('lifebot.pestana', pestana);
  document.querySelectorAll('.n-tabs a').forEach(a => a.setAttribute('aria-selected', String(a.dataset.tab === pestana)));
  pintarPestana();
}
function pintarPestana() {
  if (!pestana) return;
  PESTANAS[pestana]()($('#tareas-main'));
}

/* ---------- Mi día: número en el botón 📝 y aviso con lo de hoy ---------- */
function pintarNumero() {
  const n = pendientesHoy().length;
  $('#rec-num').textContent = n ? String(n) : '';
}
function bannerRecordatorios() {
  const lista = pendientesHoy();
  if (!lista.length) return null;
  return el('button', { type: 'button', class: 'banner rec', onclick: () => { location.hash = 'tareas/todo'; } },
    el('div', { class: 'rec-tit' }, `📝 ${lista.length === 1 ? 'Tienes 1 tarea' : `Tienes ${lista.length} tareas`} para hoy`),
    el('ul', {}, lista.slice(0, 3).map(t => el('li', {}, t.texto))),
    lista.length > 3 ? el('div', { class: 'rec-mas' }, `y ${lista.length - 3} más →`) : null);
}

/* ---------- piezas visuales ---------- */
const SVGNS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs = {}, ...hijos) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const h of hijos.flat(Infinity)) if (h != null) e.append(h);
  return e;
}

// Anillo de progreso verde: una línea continua que va subiendo con lo que completas (sin pedazos).
// Recuerda el valor anterior de cada uno (por `clave`) para que suba poquito a poco al cambiar.
const ANILLO_ANTES = new Map();
function anillo(pct, tam, clave, conTexto = false) {
  const antes = ANILLO_ANTES.get(clave) ?? pct;
  ANILLO_ANTES.set(clave, pct);
  const grosor = tam >= 36 ? 3.2 : 3.6;
  const r = 12 - grosor / 2 - 0.6;
  const barra = svgEl('circle', {
    cx: 12, cy: 12, r, class: 'a-barra', fill: 'none', 'stroke-width': grosor, pathLength: 100,
    'stroke-dasharray': 100, 'stroke-dashoffset': 100 - antes, 'stroke-linecap': pct > 0 && pct < 100 ? 'round' : 'butt',
  });
  if (antes !== pct) requestAnimationFrame(() => requestAnimationFrame(() => barra.setAttribute('stroke-dashoffset', 100 - pct)));
  if (pct >= 100) setTimeout(() => barra.setAttribute('stroke-dasharray', 'none'), antes !== pct ? 650 : 0); // círculo completo sin costura
  return svgEl('svg', { viewBox: '0 0 24 24', width: tam, height: tam, class: `n-anillo ${pct >= 100 ? 'lleno' : ''}`, 'aria-hidden': 'true' },
    svgEl('circle', { cx: 12, cy: 12, r, class: 'a-fondo', fill: 'none', 'stroke-width': grosor }),
    pct > 0 ? barra : null,
    conTexto ? svgEl('text', { x: 12, y: 12.4, class: 'a-texto', 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, `${pct}%`) : null);
}

// Tarea con subtareas: el anillo crece según cuántas están hechas (1 de 3 = 33%). Tocarlo completa la tarea.
function rueda(t, tam = 22) {
  const { total, hechas, pct } = progreso(t);
  return el('button', {
    type: 'button', class: `rueda ${t.hecha ? 'completa' : ''}`, title: `${hechas}/${total} subtareas · ${pct}%`,
    'aria-label': `Progreso ${pct}%. ${t.hecha ? 'Reabrir' : 'Completar'} la tarea`,
    onclick: e => { e.stopPropagation(); alternarHecha(t); },
  }, anillo(pct, tam, `t${t.id}`));
}

function casilla(t) {
  return el('button', {
    type: 'button', class: `casilla prio-${t.prioridad || 'baja'} ${t.hecha ? 'on' : ''}`, role: 'checkbox', 'aria-checked': String(!!t.hecha),
    'aria-label': t.hecha ? 'Marcar como pendiente' : 'Marcar como hecha',
    onclick: e => { e.stopPropagation(); alternarHecha(t); },
  }, t.hecha ? '✓' : '');
}
// Tarea con subtareas → rueda; sin subtareas → casilla.
const marcador = (t, tam) => (subtareasDe(t.id).length ? rueda(t, tam) : casilla(t));

function chipsTarea(t, { sinFecha = false, conArea = false } = {}) {
  const chips = [];
  if (conArea) chips.push(el('span', { class: `n-chip area-${t.area}` }, t.area === 'universidad' ? '🎓 U' : '🏠 Personal'));
  if (t.area === 'universidad' && t.tipo !== 'tarea') {
    chips.push(el('span', { class: `n-chip ${colorTarea(t)}` }, TIPOS[t.tipo] + (t.peso && t.tipo !== 'prueba' ? ' ⚖️' : '')));
  }
  if (t.hora) chips.push(el('span', { class: 'n-chip' }, `🕒 ${horaBonita(t.hora)}`));
  if (t.energia) chips.push(el('span', { class: 'n-chip' }, RAYOS[t.energia]));
  if (!sinFecha && t.fecha) chips.push(el('span', { class: 'n-chip' }, fechaCortaES(t.fecha)));
  return chips.length ? el('div', { class: 'n-chips' }, chips) : null;
}

// Lista de subtareas con su casilla a la izquierda y tachado al terminar. + agregar en línea.
function listaSubtareas(t, { agregar = true } = {}) {
  const subs = subtareasDe(t.id);
  const ul = el('ul', { class: 'subtareas' }, subs.map(s => el('li', { class: s.hecha ? 'hecha' : '' },
    casilla(s),
    el('span', { class: 'sub-txt', onclick: e => { e.stopPropagation(); abrirPanelTarea(t.id); } }, s.texto))));
  if (agregar) {
    const input = el('input', { class: 'sub-input', placeholder: '+ Subtarea', 'aria-label': 'Nueva subtarea', maxlength: '500' });
    input.addEventListener('click', e => e.stopPropagation());
    input.addEventListener('keydown', async e => {
      if (e.key !== 'Enter' || e.isComposing || !input.value.trim()) return;
      const texto = input.value.trim(); input.value = '';
      await crearTarea({ texto, padre_id: t.id });
      document.querySelector(`[data-tarea="${t.id}"] .sub-input`)?.focus();
    });
    ul.append(el('li', { class: 'sub-nueva' }, input));
  }
  return ul;
}

// Tarjeta tipo Notion (tablero de To Do y de Uni).
function tarjetaTarea(t, { conArea = false } = {}) {
  const subs = subtareasDe(t.id);
  const card = el('article', {
    class: `n-card ${t.hecha ? 'hecha' : ''}`, draggable: 'true', 'data-tarea': t.id, tabindex: '0',
    onclick: () => abrirPanelTarea(t.id),
    onkeydown: e => { if (e.key === 'Enter' && e.target === card) abrirPanelTarea(t.id); },
  },
  el('div', { class: 'n-card-tit' }, marcador(t, 20), el('span', { class: 'txt' }, t.texto)),
  // La fecha no se repite aquí: la columna ya dice cuándo. En "Ambas" sale de qué sección es, al centro.
  conArea ? el('div', { class: `n-card-area ${t.area}` }, t.area === 'universidad' ? '🎓 Universidad' : '🏠 Personal') : null,
  chipsTarea(t, { sinFecha: true }),
  subs.length ? listaSubtareas(t, { agregar: !t.hecha }) : null,
  subs.length ? el('div', { class: 'n-card-pie' }, `↳ ${subs.filter(s => s.hecha).length}/${subs.length}`) : null);
  card.addEventListener('dragstart', e => {
    e.dataTransfer.setData('text/lifebot-tarea', String(t.id));
    e.dataTransfer.effectAllowed = 'move';
    card.classList.add('arrastrando');
  });
  card.addEventListener('dragend', () => card.classList.remove('arrastrando'));
  return card;
}

/* ---------- ✅ Completadas (To Do y Uni) ---------- */
// Lista agrupada por cuándo se terminó. Tocar la casilla la reabre (vuelve al tablero).
function listaCompletadas(areas, { conArea = false } = {}) {
  const caja = el('div', { class: 'n-completadas' });
  const pintar = () => {
    const lista = hechasPrincipales().filter(t => areas.includes(t.area));
    if (!lista.length) { caja.replaceChildren(el('p', { class: 'n-gris' }, 'Todavía no hay tareas completadas aquí.')); return; }
    const grupo = t => {
      const d = diasEntre(t.hecha.slice(0, 10), hoy());
      return d <= 0 ? 'Hoy' : d === 1 ? 'Ayer' : d <= 7 ? 'Esta semana' : d <= 31 ? 'Este mes' : 'Antes';
    };
    const grupos = {};
    lista.forEach(t => (grupos[grupo(t)] ||= []).push(t));
    caja.replaceChildren(...Object.entries(grupos).map(([g, ts]) => el('section', { class: 'n-comp-grupo' },
      el('h3', {}, g, el('span', { class: 'n-cnt' }, String(ts.length))),
      el('ul', { class: 'n-lista-hechas' }, ts.map(t => el('li', { 'data-tarea': t.id, onclick: () => abrirPanelTarea(t.id) },
        casilla(t), el('span', { class: 'txt' }, t.texto), chipsTarea(t, { sinFecha: true, conArea }),
        el('span', { class: 'n-gris n-comp-fecha' }, fechaCortaES(t.hecha.slice(0, 10)))))))));
  };
  if (T.hechas) pintar();
  else { caja.append(el('p', { class: 'n-gris' }, 'Cargando…')); cargarHechas().then(pintar); }
  return caja;
}
