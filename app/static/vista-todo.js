'use strict';
/* LifeBot — Pestaña ☰ To Do: filtro rápido + tablero tipo Notion
   (Atrasadas · Hoy · Mañana · Esta semana · Más adelante · Cuando pueda).
   U y personal van MEZCLADAS en las mismas columnas (cada tarjeta dice de qué área es).
   Las hechas se van del tablero y se ven en "✅ Completadas". */

const FILTROS = [['ambas', 'Ambas'], ['universidad', '🎓 Universidad'], ['personal', '🏠 Personal'], ['hechas', '✅ Completadas']];
const TODAS_LAS_AREAS = ['universidad', 'personal'];

function pintarTodo(main) {
  let filtro = localStorage.getItem('lifebot.filtro') || 'ambas';
  if (!FILTROS.some(f => f[0] === filtro)) filtro = 'ambas';
  const areas = filtro === 'ambas' || filtro === 'hechas' ? TODAS_LAS_AREAS : [filtro];

  const seg = el('div', { class: 'n-seg', role: 'radiogroup', 'aria-label': 'Qué ver' }, FILTROS.map(([k, t]) =>
    el('button', {
      type: 'button', role: 'radio', 'aria-checked': String(k === filtro), class: k === filtro ? 'on' : '',
      onclick: () => { localStorage.setItem('lifebot.filtro', k); pintarTodo(main); },
    }, t)));

  main.replaceChildren(el('section', { class: 'v-todo' },
    el('div', { class: 'v-cab' }, el('h1', {}, 'To Do'),
      el('button', { type: 'button', class: 'btn-dificil', title: 'Deja hoy solo lo que se entrega hoy; lo demás pasa a mañana', onclick: () => diaDificil() }, '🫶 Día difícil'),
      seg),
    bannerDificil(),
    filtro === 'hechas'
      ? listaCompletadas(areas, { conArea: true })
      : [barraNueva(areas), tablero(areas)]));
}

const areaNueva = () => localStorage.getItem('lifebot.nueva.area') || 'personal';

// Barra para escribir rápido (lo que antes ibas a WhatsApp). Por defecto: ☀️ Mañana.
// `extra` = lo que va a la derecha de "Agregar" (en Uni: Pendientes / Completadas).
function barraNueva(areas, extra = null) {
  const input = el('input', { class: 'n-input', placeholder: '✍️ Nueva tarea… (Enter)', maxlength: '500', 'aria-label': 'Nueva tarea' });
  let col = localStorage.getItem('lifebot.nueva.cuando') || 'manana';
  const cuandoSel = el('select', { class: 'n-select', 'aria-label': 'Cuándo' },
    COLUMNAS.filter(c => c.fecha).map(c => { const o = el('option', { value: c.k }, `${c.ico} ${c.t}`); if (c.k === col) o.selected = true; return o; }));
  cuandoSel.addEventListener('change', () => { col = cuandoSel.value; localStorage.setItem('lifebot.nueva.cuando', col); });
  const areaSel = el('select', { class: 'n-select', 'aria-label': 'Área' },
    areas.map(a => { const o = el('option', { value: a }, AREAS[a]); if (a === areaNueva()) o.selected = true; return o; }));
  areaSel.addEventListener('change', () => localStorage.setItem('lifebot.nueva.area', areaSel.value));
  const crear = async () => {
    const texto = input.value.trim();
    if (!texto) return;
    input.value = '';
    await crearTarea({ texto, fecha: COLUMNAS.find(c => c.k === col).fecha(), area: areaSel.value });
    $('.v-todo .n-input, .v-uni .v-nueva .n-input')?.focus();
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) crear(); });
  return el('div', { class: 'v-nueva' }, input, cuandoSel, areas.length > 1 ? areaSel : null,
    el('button', { type: 'button', class: 'n-btn-pri', onclick: crear }, 'Agregar'), extra);
}

// Tablero reutilizable (también lo usa la pestaña Uni). Solo pendientes.
function tablero(areas) {
  const conArea = areas.length > 1;
  const visibles = principales().filter(t => areas.includes(t.area) && !t.hecha);
  const usadas = new Set(visibles.map(columnaDe));
  const cols = COLUMNAS.filter(c => ['hoy', 'manana', 'semana', 'luego'].includes(c.k) || usadas.has(c.k));

  const cabeza = el('div', { class: 'n-board-cab', style: `--cols:${cols.length}` }, cols.map(c =>
    el('div', { class: 'n-col-tit' }, el('span', {}, `${c.ico} ${c.t}`),
      el('span', { class: 'n-cnt' }, String(visibles.filter(t => columnaDe(t) === c.k).length)))));
  return el('div', { class: 'n-board-wrap' }, cabeza,
    el('div', { class: 'n-board', style: `--cols:${cols.length}` }, cols.map(c => columna(c, areas, visibles, conArea))));
}

function columna(c, areas, tareas, conArea) {
  const lista = tareas.filter(t => columnaDe(t) === c.k)
    .sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '') || (a.hora || '99').localeCompare(b.hora || '99') || a.orden - b.orden);
  const cuerpo = el('div', { class: `n-col fondo-${c.fondo}`, 'data-col': c.k },
    lista.map(t => tarjetaTarea(t, { conArea })), c.fecha ? botonNueva(c, areas) : null);
  if (c.fecha) { // se puede soltar aquí (en "Atrasadas" no)
    cuerpo.addEventListener('dragover', e => {
      if (!e.dataTransfer.types.includes('text/lifebot-tarea')) return;
      e.preventDefault(); cuerpo.classList.add('soltar');
    });
    cuerpo.addEventListener('dragleave', e => { if (!cuerpo.contains(e.relatedTarget)) cuerpo.classList.remove('soltar'); });
    cuerpo.addEventListener('drop', e => {
      e.preventDefault(); cuerpo.classList.remove('soltar');
      const t = tareaPorId(Number(e.dataTransfer.getData('text/lifebot-tarea')));
      if (t && columnaDe(t) !== c.k) guardarTarea(t.id, { fecha: c.fecha() });
    });
  }
  return cuerpo;
}

// "+ Nueva tarea" dentro de una columna. Con las dos áreas mezcladas usa la última que elegiste arriba.
function botonNueva(c, areas) {
  const boton = el('button', { type: 'button', class: 'n-nueva' }, '+ Nueva tarea');
  boton.addEventListener('click', () => {
    const area = areas.length === 1 ? areas[0] : areaNueva();
    const input = el('input', { class: 'n-nueva-input', placeholder: `Escribe y Enter · ${AREAS[area]}`, maxlength: '500' });
    let listo = false;
    input.addEventListener('keydown', async e => {
      if (e.key === 'Escape') { listo = true; input.replaceWith(boton); }
      if (e.key !== 'Enter' || e.isComposing || !input.value.trim()) return;
      listo = true;
      const t = await crearTarea({ texto: input.value.trim(), fecha: c.fecha(), area });
      // se vuelve a abrir para escribir otra en la misma columna
      if (t) document.querySelector(`#tareas-main .n-board [data-col="${c.k}"] .n-nueva`)?.click();
    });
    input.addEventListener('blur', () => { if (!listo && !input.value.trim()) input.replaceWith(boton); });
    boton.replaceWith(input);
    input.focus();
  });
  return boton;
}

/* ---------- 🫶 Día difícil ----------
   Hoy queda solo lo de la U que se entrega HOY (pruebas, deberes, proyectos).
   Todo lo demás de Hoy y Atrasadas pasa a mañana. Muestra qué cambió y se puede deshacer. */
const CLAVE_DIFICIL = 'lifebot.dificil';
const seEntregaHoy = t => t.fecha === hoy() && t.area === 'universidad' && ['prueba', 'deber', 'proyecto'].includes(t.tipo);
function registroDificil() {
  try { const r = JSON.parse(localStorage.getItem(CLAVE_DIFICIL)); return r && r.fecha === hoy() ? r : null; } catch { return null; }
}

async function diaDificil() {
  const previo = registroDificil();
  const deHoy = principales().filter(t => !t.hecha && ['hoy', 'atrasada'].includes(columnaDe(t)));
  const quedan = deHoy.filter(seEntregaHoy);
  const mover_ = deHoy.filter(t => !seEntregaHoy(t));
  const manana = mover(hoy(), 1);
  const movidas = mover_.map(t => ({ id: t.id, texto: t.texto, antes: t.fecha }));
  try {
    await Promise.all(movidas.map(m => api(`/api/tareas/${m.id}`, { method: 'PATCH', body: JSON.stringify({ fecha: manana }) })));
    estado('Guardado ✓');
  } catch (e) { estado('⚠️ No se guardó'); console.warn(e); }
  const registro = { fecha: hoy(), movidas: (previo?.movidas || []).concat(movidas), quedan: quedan.map(t => t.texto) };
  localStorage.setItem(CLAVE_DIFICIL, JSON.stringify(registro));
  await refrescarTareas();
  dialogoDificil(registro, movidas.length);
}

function dialogoDificil(r, nuevas = r.movidas.length) {
  const modal = $('#modal');
  modal.style.setProperty('--c', '#ff8fb1');
  const lista = items => el('ul', { class: 'dif-lista' }, items.map(x => el('li', {}, x)));
  modal.replaceChildren(...[ // (los null se saltan)
    el('div', { class: 'm-cab' }, el('span'), el('div', { class: 'm-ico' }, '🫶'),
      el('button', { type: 'button', class: 'm-btn', 'aria-label': 'Cerrar', onclick: cerrarModal }, '×')),
    el('h3', { class: 'm-tit' }, 'Día difícil activado'),
    el('p', { class: 'm-txt' }, 'Hoy solo lo que se entrega hoy. Calientito, agua y sin ruido 💜'),
    el('div', { class: 'm-caja' },
      el('div', { class: 'm-etq' }, `🔥 Se queda hoy (${r.quedan.length})`),
      r.quedan.length ? lista(r.quedan) : el('div', {}, 'Nada se entrega hoy. Descansa ✨')),
    el('div', { class: 'm-caja' },
      el('div', { class: 'm-etq' }, `☀️ Pasó a mañana (${r.movidas.length})`),
      r.movidas.length ? lista(r.movidas.map(m => m.texto)) : el('div', {}, 'No había nada más para hoy.'),
      nuevas < r.movidas.length ? el('div', { class: 'm-nota' }, `${nuevas} ahora, ${r.movidas.length - nuevas} de antes`) : null),
    el('button', { type: 'button', class: 'm-grande', onclick: cerrarModal }, 'Entendido 💜'),
    r.movidas.length ? el('button', { type: 'button', class: 'm-link', onclick: () => { cerrarModal(); deshacerDificil(); } }, '↩️ Deshacer (todo vuelve a hoy)') : null].filter(x => x != null));
  if (!modal.open) modal.showModal();
}

async function deshacerDificil() {
  const r = registroDificil();
  if (!r) return;
  try {
    await Promise.all(r.movidas.map(m => api(`/api/tareas/${m.id}`, { method: 'PATCH', body: JSON.stringify({ fecha: m.antes }) })));
    estado('Guardado ✓');
  } catch (e) { estado('⚠️ No se guardó'); console.warn(e); }
  localStorage.removeItem(CLAVE_DIFICIL);
  await refrescarTareas();
  aviso('↩️ Día difícil desactivado: todo volvió a su lugar');
}

function bannerDificil() {
  const r = registroDificil();
  if (!r) return null;
  return el('div', { class: 'dif-banner' },
    el('span', {}, `🫶 Día difícil · ${r.movidas.length} pasaron a mañana`),
    el('button', { type: 'button', onclick: () => dialogoDificil(r) }, 'Ver cambios'),
    el('button', { type: 'button', onclick: deshacerDificil }, 'Deshacer'));
}
