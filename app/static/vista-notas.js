'use strict';
/* LifeBot — Pestaña 📚 Notas: base de conocimiento tipo Notion.
   Izquierda: 🔬 Passion Projects · 🪚 Bootcamps & Learning · 📄 Páginas (con subpáginas) + buscador.
   Derecha: la página abierta (editor de bloques de notas-editor.js). La página de un proyecto
   además muestra sus datos (estado, meta, fechas…) y sus tareas, que son las mismas del To Do.
   Rutas: #tareas/notas (inicio con la tabla de proyectos) · #tareas/notas/<id de página>. */

const NT = {
  paginas: [], abierta: null, editor: null, timer: null, sucio: false, busca: '', recien: null,
  abiertas: new Set(JSON.parse(localStorage.getItem('lifebot.nt.abiertas') || '[]')),
};
const NT_TIPOS = { proyecto: '🔬 Passion project', aprendizaje: '🪚 Bootcamp / learning' };
const NT_ESTADOS = { en_curso: '🚧 En curso', idea: '💡 Idea', pausado: '⏸️ Pausado', terminado: '✅ Terminado' };
const NT_EMOJIS = ['📄', '📝', '📚', '🧠', '🤖', '💻', '🗡️', '🎨', '📉', '💰', '🧪', '🔬', '🪚', '🚀', '🎯', '💡', '📌', '🗂️', '🌎', '✈️',
  '🏥', '💜', '🌱', '🔥', '⭐', '🎓', '🛠️', '📈', '🧾', '🎬', '📷', '🎧', '🧩', '🔒', '⚙️', '🗣️', '📖', '✒️', '🏠', '🧘'];

const ntProyecto = p => (p && p.proyecto_id ? T.proyectos.find(x => x.id === p.proyecto_id) : null);
const ntPagina = id => NT.paginas.find(p => p.id === id);
const ntHijas = id => NT.paginas.filter(p => p.padre_id === id).sort((a, b) => a.orden - b.orden || a.id - b.id);
const ntIcono = p => p.emoji || (p.proyecto_id ? (ntProyecto(p)?.tipo === 'aprendizaje' ? '🪚' : '🔬') : '📄');
const ntIr = id => { location.hash = id ? `tareas/notas/${id}` : 'tareas/notas'; };

/* ---------- guardar (solo el contenido; el título y los datos se guardan al cambiarlos) ---------- */
function ntProgramar() {
  NT.sucio = true;
  estado('Guardando…');
  clearTimeout(NT.timer);
  NT.timer = setTimeout(ntGuardarYa, 700);
}
async function ntGuardarYa() {
  clearTimeout(NT.timer);
  if (!NT.sucio || !NT.abierta) return;
  NT.sucio = false;
  const p = NT.abierta;
  try {
    const r = await api(`/api/paginas/${p.id}`, { method: 'PATCH', body: JSON.stringify({ bloques: p.bloques }) });
    p.actualizada = r.actualizada;
    estado('Guardado ✓');
  } catch (e) { NT.sucio = true; estado('⚠️ No se guardó'); console.warn(e); }
}
window.addEventListener('hashchange', ntGuardarYa);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') ntGuardarYa(); });
window.addEventListener('pagehide', () => { // al cerrar la pestaña: último intento
  if (!NT.sucio || !NT.abierta) return;
  fetch(`/api/paginas/${NT.abierta.id}`, { method: 'PATCH', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bloques: NT.abierta.bloques }) });
});

async function ntCargar() {
  try { NT.paginas = await api('/api/paginas'); } catch { estado('⚠️ No encuentro el servidor'); }
}

/* ---------- pestaña ---------- */
async function pintarNotas(main) {
  const id = Number(location.hash.split('/')[2]) || null;
  const wrap = main.querySelector(':scope > .nt-wrap');
  // Misma página ya abierta (p. ej. marcaste una tarea): se actualiza lo de alrededor sin tocar lo que escribes.
  if (wrap && wrap.dataset.pag === String(id || '')) {
    ntPintarLado();
    if (!id) return ntPintarInicio();
    ntPintarProyecto();
    if (!NT.sucio && !$('.nt-hoja').contains(document.activeElement)) { // ¿la cambiaste en otro aparato?
      try { const p = await api(`/api/paginas/${id}`); if (p.actualizada !== NT.abierta?.actualizada) ntAbrir(id); } catch { /* sin red */ }
    }
    return;
  }
  await ntGuardarYa();
  NT.editor?.destruir(); NT.editor = null; NT.abierta = null;
  main.replaceChildren(el('div', { class: `nt-wrap ${id ? 'con-hoja' : ''}`, 'data-pag': String(id || '') },
    el('aside', { class: 'nt-lado' }), el('section', { class: 'nt-hoja' })));
  await ntCargar();
  if (main.querySelector(':scope > .nt-wrap')?.dataset.pag !== String(id || '')) return; // ya te fuiste a otra
  ntPintarLado();
  if (id) await ntAbrir(id); else ntPintarInicio();
}

/* ---------- barra lateral ---------- */
function ntPintarLado() {
  const lado = $('.nt-lado');
  if (!lado) return;
  const busca = el('input', { class: 'nt-busca', type: 'search', placeholder: '🔍 Buscar en tus notas', 'aria-label': 'Buscar' });
  busca.value = NT.busca;
  let t = null;
  busca.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { NT.busca = busca.value.trim(); ntPintarResultados(lista); }, 250); });
  busca.addEventListener('keydown', e => { if (e.key === 'Escape') { busca.value = ''; NT.busca = ''; ntPintarResultados(lista); } });
  const lista = el('div', { class: 'nt-arbol' });
  lado.replaceChildren(
    el('a', { class: `nt-inicio ${location.hash.split('/')[2] ? '' : 'on'}`, href: '#tareas/notas' }, '📚 Notas'),
    busca, lista);
  ntPintarResultados(lista);
}

async function ntPintarResultados(lista) {
  if (NT.busca) {
    let r = [];
    try { r = await api(`/api/paginas?q=${encodeURIComponent(NT.busca)}`); } catch { /* sin red */ }
    lista.replaceChildren(el('div', { class: 'nt-sec-tit' }, `Resultados (${r.length})`),
      ...r.flatMap(p => ntItem(p, 0, true)), r.length ? '' : el('p', { class: 'n-gris nt-nada' }, 'Nada con eso.'));
    return;
  }
  const actual = Number(location.hash.split('/')[2]) || null;
  for (let p = ntPagina(actual); p && p.padre_id; p = ntPagina(p.padre_id)) NT.abiertas.add(p.padre_id); // abre el camino hasta la actual
  const proyectosDe = tipo => T.proyectos.filter(pr => pr.tipo === tipo && pr.pagina_id).map(pr => ntPagina(pr.pagina_id)).filter(Boolean);
  const sueltas = NT.paginas.filter(p => !p.padre_id && !p.proyecto_id).sort((a, b) => a.orden - b.orden || a.id - b.id);
  lista.replaceChildren(
    ntSeccion('🔬 Passion Projects', 'Nuevo proyecto', () => ntNuevoProyecto('proyecto'), proyectosDe('proyecto')),
    ntSeccion('🪚 Bootcamps & Learning', 'Nuevo bootcamp o curso', () => ntNuevoProyecto('aprendizaje'), proyectosDe('aprendizaje')),
    ntSeccion('📄 Páginas', 'Nueva página', () => ntNuevaPagina(null), sueltas));
}

function ntSeccion(titulo, ayuda, alAgregar, paginas) {
  return el('div', { class: 'nt-sec' },
    el('div', { class: 'nt-sec-tit' }, titulo,
      el('button', { type: 'button', class: 'nt-mas', title: ayuda, 'aria-label': ayuda, onclick: alAgregar }, '+')),
    paginas.flatMap(p => ntItem(p, 0)));
}

function ntItem(p, nivel, plano = false) {
  const hijas = plano ? [] : ntHijas(p.id);
  const abierta = NT.abiertas.has(p.id);
  const actual = String(p.id) === location.hash.split('/')[2];
  const pr = ntProyecto(p);
  const fila = el('div', { class: `nt-item ${actual ? 'on' : ''} ${pr?.estado === 'terminado' ? 'apagado' : ''}`, style: `padding-left:${6 + nivel * 14}px` },
    el('button', {
      type: 'button', class: `nt-tri ${hijas.length ? '' : 'invisible'}`, tabindex: hijas.length ? '0' : '-1', 'aria-label': abierta ? 'Cerrar' : 'Abrir',
      onclick: () => { abierta ? NT.abiertas.delete(p.id) : NT.abiertas.add(p.id); localStorage.setItem('lifebot.nt.abiertas', JSON.stringify([...NT.abiertas])); ntPintarLado(); },
    }, el('span', { class: `tri ${abierta ? 'abierto' : ''}` }, '▶')),
    el('a', { class: 'nt-item-txt', href: `#tareas/notas/${p.id}` }, el('span', { class: 'nt-item-ico' }, ntIcono(p)), el('span', {}, p.titulo || 'Sin título')),
    pr && pr.estado === 'en_curso' ? el('span', { class: 'nt-punto', title: 'En curso' }) : null,
    plano ? null : el('button', { type: 'button', class: 'nt-mas', title: 'Subpágina', 'aria-label': 'Nueva subpágina', onclick: () => ntNuevaPagina(p.id) }, '+'));
  return [fila, ...(abierta ? hijas.flatMap(h => ntItem(h, nivel + 1)) : [])]; // lista plana: la fila y debajo sus subpáginas
}

async function ntNuevoProyecto(tipo) {
  try {
    const pr = await api('/api/proyectos', { method: 'POST', body: JSON.stringify({ nombre: tipo === 'proyecto' ? 'Nuevo proyecto' : 'Nuevo bootcamp', tipo }) });
    await cargarTareas();
    NT.recien = pr.pagina_id;
    ntIr(pr.pagina_id);
  } catch (e) { estado('⚠️ No se creó'); console.warn(e); }
}
async function ntNuevaPagina(padre) {
  try {
    const p = await api('/api/paginas', { method: 'POST', body: JSON.stringify({ titulo: '', padre_id: padre }) });
    if (padre) { NT.abiertas.add(padre); localStorage.setItem('lifebot.nt.abiertas', JSON.stringify([...NT.abiertas])); }
    NT.recien = p.id;
    ntIr(p.id);
  } catch (e) { estado('⚠️ No se creó'); console.warn(e); }
}

/* ---------- inicio: la tabla de proyectos ---------- */
function ntPintarInicio() {
  const hoja = $('.nt-hoja');
  if (!hoja) return;
  let filtro = localStorage.getItem('lifebot.nt.filtro') || 'todos';
  const filtros = [['todos', 'Todos'], ['proyecto', '🔬 Proyectos'], ['aprendizaje', '🪚 Bootcamps']];
  const seg = el('div', { class: 'n-seg chico' }, filtros.map(([k, t]) => el('button', {
    type: 'button', class: k === filtro ? 'on' : '', onclick: () => { localStorage.setItem('lifebot.nt.filtro', k); ntPintarInicio(); },
  }, t)));
  const lista = T.proyectos.filter(pr => filtro === 'todos' || pr.tipo === filtro);
  const filas = lista.map(pr => {
    const { total, hechas } = pr.progreso;
    return el('tr', { class: pr.estado === 'terminado' ? 'apagado' : '', onclick: () => ntIr(pr.pagina_id) },
      el('td', { class: 'nt-col-nom' }, el('span', { class: 'nt-item-ico' }, pr.emoji || (pr.tipo === 'aprendizaje' ? '🪚' : '🔬')), pr.nombre),
      el('td', {}, el('span', { class: `n-chip nt-est-${pr.estado}` }, NT_ESTADOS[pr.estado])),
      el('td', { class: 'nt-col-prog' }, total ? [anillo(Math.round(hechas / total * 100), 18, `pr${pr.id}`), el('span', { class: 'n-gris' }, `${hechas}/${total}`)] : el('span', { class: 'n-gris' }, '—')),
      el('td', { class: 'nt-col-sig' }, pr.siguiente ? pr.siguiente.texto : el('span', { class: 'n-gris' }, '—')),
      el('td', { class: 'n-gris' }, pr.fin ? fechaCortaES(pr.fin) : ''));
  });
  const recientes = [...NT.paginas].sort((a, b) => b.actualizada.localeCompare(a.actualizada)).slice(0, 6);
  hoja.replaceChildren(el('div', { class: 'nt-inicio-caja' },
    el('div', { class: 'v-cab' }, el('h1', {}, '📚 Notas'), seg),
    el('div', { class: 'nt-tabla-scroll' }, el('table', { class: 'nt-tabla' },
      el('thead', {}, el('tr', {}, ['Nombre', 'Estado', 'Progreso', 'Siguiente paso', 'Fecha meta'].map(h => el('th', {}, h)))),
      el('tbody', {}, filas.length ? filas : el('tr', { class: 'nt-vacia' }, el('td', { colspan: '5' }, 'Todavía no hay nada aquí.'))))),
    el('div', { class: 'nt-botones' },
      el('button', { type: 'button', class: 'n-btn', onclick: () => ntNuevoProyecto('proyecto') }, '+ Proyecto'),
      el('button', { type: 'button', class: 'n-btn', onclick: () => ntNuevoProyecto('aprendizaje') }, '+ Bootcamp'),
      el('button', { type: 'button', class: 'n-btn', onclick: () => ntNuevaPagina(null) }, '+ Página')),
    recientes.length ? el('div', { class: 'nt-recientes' }, el('h3', { class: 'nt-sec-tit' }, '🕒 Recientes'),
      recientes.map(p => el('a', { class: 'nt-reciente', href: `#tareas/notas/${p.id}` }, el('span', { class: 'nt-item-ico' }, ntIcono(p)), p.titulo || 'Sin título'))) : null));
}

/* ---------- una página ---------- */
async function ntAbrir(id) {
  const hoja = $('.nt-hoja');
  let p;
  try { p = await api(`/api/paginas/${id}`); } catch {
    hoja.replaceChildren(el('p', { class: 'n-gris nt-nada' }, 'Esta página ya no existe. ', el('a', { href: '#tareas/notas' }, 'Volver a Notas')));
    return;
  }
  if (String(id) !== location.hash.split('/')[2]) return;
  NT.editor?.destruir();
  NT.abierta = p; NT.sucio = false;
  const pr = ntProyecto(p);

  // migas: dónde está esta página
  const camino = [];
  for (let m = ntPagina(p.padre_id); m; m = ntPagina(m.padre_id)) camino.unshift(m);
  const raizPr = ntProyecto(camino[0] || p);
  const migas = el('div', { class: 'nt-migas' },
    el('a', { class: 'nt-volver', href: '#tareas/notas' }, '‹'),
    el('span', {}, raizPr ? (raizPr.tipo === 'aprendizaje' ? '🪚 Bootcamps & Learning' : '🔬 Passion Projects') : '📄 Páginas'),
    camino.flatMap(m => [el('span', { class: 'n-gris' }, ' / '), el('a', { href: `#tareas/notas/${m.id}` }, `${ntIcono(m)} ${m.titulo || 'Sin título'}`)]));

  // título e ícono
  const guardarDatos = async cambios => {
    try {
      if (pr) await api(`/api/proyectos/${pr.id}`, { method: 'PATCH', body: JSON.stringify({ ...('titulo' in cambios ? { nombre: cambios.titulo || pr.nombre } : {}), ...('emoji' in cambios ? { emoji: cambios.emoji } : {}) }) });
      else await api(`/api/paginas/${p.id}`, { method: 'PATCH', body: JSON.stringify(cambios) });
      Object.assign(p, cambios);
      const enLista = ntPagina(p.id); if (enLista) Object.assign(enLista, cambios);
      if (pr) await cargarTareas();
      ntPintarLado();
      estado('Guardado ✓');
    } catch (e) { estado('⚠️ No se guardó'); console.warn(e); }
  };
  const titulo = el('div', { class: 'nt-titulo', contenteditable: 'true', spellcheck: 'true', 'data-ph': 'Sin título', role: 'textbox' });
  titulo.textContent = p.titulo;
  let tTit = null;
  titulo.addEventListener('input', () => { clearTimeout(tTit); tTit = setTimeout(() => guardarDatos({ titulo: titulo.textContent.trim() }), 600); });
  titulo.addEventListener('keydown', e => {
    if (e.key === 'Enter' || (e.key === 'ArrowDown' && !e.shiftKey)) { e.preventDefault(); NT.editor?.enfocar(0); }
  });
  titulo.addEventListener('paste', e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s+/g, ' ')); });
  const icono = el('button', { type: 'button', class: `nt-icono ${p.emoji ? '' : 'sin'}`, title: 'Cambiar ícono', onclick: () => ntElegirEmoji(icono, e => guardarDatos({ emoji: e }).then(() => { icono.textContent = e || ntIcono(p); icono.classList.toggle('sin', !e); })) }, ntIcono(p));

  // acciones: mover y borrar
  const acciones = el('div', { class: 'nt-acciones' });
  if (!pr) {
    const prohibidas = new Set([p.id]);
    let crecio = true;
    while (crecio) { crecio = false; for (const x of NT.paginas) if (x.padre_id && prohibidas.has(x.padre_id) && !prohibidas.has(x.id)) { prohibidas.add(x.id); crecio = true; } }
    const mover = el('select', { class: 'nt-mover', title: 'Mover a…', 'aria-label': 'Mover a' },
      el('option', { value: '' }, '📁 Mover a…'),
      el('option', { value: 'raiz' }, '📄 Páginas (suelta)'),
      NT.paginas.filter(x => !prohibidas.has(x.id) && x.id !== p.padre_id).map(x => el('option', { value: x.id }, `${ntIcono(x)} ${x.titulo || 'Sin título'}`)));
    mover.addEventListener('change', async () => {
      if (!mover.value) return;
      try {
        await api(`/api/paginas/${p.id}`, { method: 'PATCH', body: JSON.stringify({ padre_id: mover.value === 'raiz' ? null : Number(mover.value) }) });
        await ntCargar(); ntPintarLado(); ntAbrir(p.id); estado('Movida ✓');
      } catch (e) { estado('⚠️ No se movió'); console.warn(e); }
    });
    acciones.append(mover);
  }
  acciones.append(el('button', { type: 'button', class: 'p-borrar', title: pr ? 'Borrar proyecto' : 'Borrar página', onclick: () => ntBorrar(p, pr) }, '🗑️'));

  const hijas = ntHijas(p.id);
  const cajaEditor = el('div', { class: 'nt-editor' });
  hoja.replaceChildren(el('article', { class: 'nt-pagina' },
    el('div', { class: 'nt-arriba' }, migas, acciones),
    icono, titulo,
    pr ? el('div', { class: 'nt-proyecto' }) : null,
    hijas.length ? el('div', { class: 'nt-subpags' }, hijas.map(h => el('a', { class: 'nt-subpag', href: `#tareas/notas/${h.id}` }, `${ntIcono(h)} ${h.titulo || 'Sin título'}`))) : null,
    cajaEditor));
  ntPintarProyecto();
  NT.editor = bkEditor(cajaEditor, p.bloques || (p.bloques = []), ntProgramar);
  hoja.scrollTop = 0;
  if (NT.recien === p.id) { // recién creada: a escribir el nombre
    NT.recien = null;
    titulo.focus();
    if (titulo.textContent) document.execCommand('selectAll');
  }
}

function ntElegirEmoji(ancla, alElegir) {
  document.querySelector('.nt-emojis')?.remove();
  const caja = el('div', { class: 'nt-emojis' },
    NT_EMOJIS.map(e => el('button', { type: 'button', onclick: () => { caja.remove(); alElegir(e); } }, e)),
    el('button', { type: 'button', class: 'nt-quitar', onclick: () => { caja.remove(); alElegir(null); } }, 'Quitar'));
  document.body.append(caja);
  const r = ancla.getBoundingClientRect();
  caja.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 300))}px`;
  caja.style.top = `${r.bottom + 6}px`;
  setTimeout(() => document.addEventListener('mousedown', function fuera(e) {
    if (!caja.contains(e.target)) { caja.remove(); document.removeEventListener('mousedown', fuera); }
  }), 0);
}

async function ntBorrar(p, pr) {
  const msg = pr ? `¿Borrar el proyecto "${pr.nombre}" y su página? Sus tareas se quedan (sin proyecto) y sus subpáginas pasan a 📄 Páginas.`
    : `¿Borrar "${p.titulo || 'Sin título'}"? Sus subpáginas suben un nivel.`;
  if (!confirm(msg)) return;
  NT.sucio = false;
  try {
    await api(pr ? `/api/proyectos/${pr.id}` : `/api/paginas/${p.id}`, { method: 'DELETE' });
    if (pr) await cargarTareas();
    ntIr(p.padre_id);
    estado('Borrada');
  } catch (e) { estado('⚠️ No se borró'); console.warn(e); }
}

/* ---------- datos y tareas del proyecto (arriba de sus notas) ---------- */
function ntPintarProyecto() {
  const caja = $('.nt-proyecto');
  const p = NT.abierta;
  const pr = ntProyecto(p);
  if (!caja || !pr) return;
  const enfocado = caja.contains(document.activeElement) ? document.activeElement.className : null;
  const g = async cambios => {
    try { await api(`/api/proyectos/${pr.id}`, { method: 'PATCH', body: JSON.stringify(cambios) }); estado('Guardado ✓'); }
    catch (e) { estado('⚠️ No se guardó'); console.warn(e); }
    await cargarTareas(); ntPintarLado(); ntPintarProyecto();
  };
  const link = inputDe('url', pr.link, v => g({ link: v.trim() || null }), { placeholder: 'https://…' });
  const props = el('div', { class: 'p-props' },
    prop('🏷️', 'Tipo', selectDe(Object.entries(NT_TIPOS), pr.tipo, v => g({ tipo: v }))),
    prop('🚦', 'Estado', selectDe(Object.entries(NT_ESTADOS), pr.estado, v => g({ estado: v }))),
    prop('🎯', 'Meta', inputDe('text', pr.meta, v => g({ meta: v.trim() || null }), { placeholder: '¿Qué quieres lograr?', class: 'p-input nt-meta' })),
    prop('🔗', 'Link', link, pr.link ? el('a', { class: 'nt-abrir', href: pr.link, target: '_blank', rel: 'noopener', title: 'Abrir' }, '↗') : null),
    prop('📅', 'Inicio', inputDe('date', pr.inicio, v => g({ inicio: v || null }))),
    prop('🏁', 'Fecha meta', inputDe('date', pr.fin, v => g({ fin: v || null }))));

  // tareas: pendientes arriba (por fecha), las hechas abajo tachadas
  const suyas = todasLasTareas().filter(t => t.proyecto_id === pr.id && !t.padre_id);
  const pend = suyas.filter(t => !t.hecha).sort((a, b) => (a.fecha || '9999').localeCompare(b.fecha || '9999') || a.orden - b.orden);
  const hechas = suyas.filter(t => t.hecha);
  const { total, hechas: nh } = pr.progreso;
  const fila = t => el('div', { class: `nt-tarea ${t.hecha ? 'hecha' : ''}`, 'data-tarea': t.id },
    marcador(t, 18),
    el('span', { class: 'nt-tarea-txt', onclick: () => abrirPanelTarea(t.id) }, t.texto),
    t.fecha && !t.hecha ? el('span', { class: 'n-chip' }, `${COLUMNAS.find(c => c.k === cuando(t.fecha)).ico} ${fechaCortaES(t.fecha)}`) : null,
    t.energia && !t.hecha ? el('span', { class: 'n-chip' }, RAYOS[t.energia]) : null);
  const nueva = el('input', { class: 'sub-input nt-tarea-nueva', placeholder: '+ Nueva tarea (Enter)', maxlength: '500' });
  nueva.addEventListener('keydown', async e => {
    if (e.key !== 'Enter' || e.isComposing || !nueva.value.trim()) return;
    const texto = nueva.value.trim(); nueva.value = '';
    await crearTarea({ texto, proyecto_id: pr.id, area: 'personal' });
    $('.nt-tarea-nueva')?.focus();
  });
  caja.replaceChildren(props, el('div', { class: 'nt-tareas' },
    el('div', { class: 'nt-tareas-tit' }, '✅ Tareas',
      total ? el('span', { class: 'nt-tareas-prog' }, anillo(Math.round(nh / total * 100), 18, `prp${pr.id}`), `${nh}/${total}`) : null),
    pend.map(fila), nueva, hechas.map(fila)));
  if (enfocado?.includes('nt-tarea-nueva')) $('.nt-tarea-nueva')?.focus();
}
