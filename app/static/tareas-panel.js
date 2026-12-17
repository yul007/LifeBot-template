'use strict';
/* LifeBot — Panel lateral (como el "peek" de Notion) para ver y editar:
   una tarea (con sus subtareas), una clase (horario + notas del profe) o un evento. */

let panelActual = null; // { tipo: 'tarea' | 'clase' | 'evento', id }

function cerrarPanel() {
  panelActual = null;
  const p = $('#panel');
  if (p) { p.hidden = true; p.replaceChildren(); }
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && panelActual && !$('#modal').open && !e.target.matches('input, textarea, select')) cerrarPanel();
});

function refrescarPanel() {
  if (!panelActual) return;
  const { tipo, id } = panelActual;
  if (tipo === 'tarea') abrirPanelTarea(id, true);
  if (tipo === 'clase') abrirPanelClase(id, true);
  if (tipo === 'evento') abrirPanelEvento(id, true);
}

function marcoPanel(titulo, acciones, ...cuerpo) {
  const p = $('#panel');
  p.replaceChildren(
    el('div', { class: 'p-cab' },
      el('button', { type: 'button', class: 'p-x', 'aria-label': 'Cerrar', title: 'Cerrar (Esc)', onclick: cerrarPanel }, '»'),
      el('span', { class: 'p-ruta' }, titulo), acciones),
    el('div', { class: 'p-cuerpo' }, cuerpo));
  p.hidden = false;
}

// Fila de propiedad tipo Notion: ícono + nombre a la izquierda, valor a la derecha.
const prop = (ico, nombre, ...valor) =>
  el('div', { class: 'p-prop' }, el('div', { class: 'p-nom' }, el('span', {}, ico), nombre), el('div', { class: 'p-val' }, valor));

function selectDe(opciones, valor, alCambiar) {
  const s = el('select', { class: 'p-input' }, opciones.map(([v, t]) => {
    const o = el('option', { value: v }, t);
    if (String(v) === String(valor ?? '')) o.selected = true;
    return o;
  }));
  s.addEventListener('change', () => alCambiar(s.value));
  return s;
}
function inputDe(tipo, valor, alCambiar, attrs = {}) {
  const i = el('input', { type: tipo, class: 'p-input', ...attrs });
  i.value = valor ?? '';
  i.addEventListener('change', () => alCambiar(i.value));
  return i;
}
// Título grande editable (se guarda al salir o con Enter).
function tituloEditable(valor, alGuardar, clase = '') {
  const t = el('div', { class: `p-titulo ${clase}`, contenteditable: 'true', spellcheck: 'false', role: 'textbox' }, valor);
  t.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); t.blur(); } });
  t.addEventListener('blur', () => { const v = t.textContent.trim(); if (v && v !== valor) alGuardar(v); else t.textContent = valor; });
  return t;
}

/* ---------- tarea ---------- */
function abrirPanelTarea(id, refrescando = false) {
  const t = tareaPorId(id);
  if (!t) { cerrarPanel(); return; }
  if (t.padre_id) return abrirPanelTarea(t.padre_id, refrescando); // una subtarea se ve dentro de su tarea
  panelActual = { tipo: 'tarea', id };
  const enfocado = refrescando && document.activeElement?.closest('#panel') ? document.activeElement.className : null;
  const g = cambios => guardarTarea(t.id, cambios);
  const uni = t.area === 'universidad';
  const { total, hechas, pct } = progreso(t);

  const duraciones = [[15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '1 h'], [90, '1 h 30'], [120, '2 h'], [180, '3 h'], [240, '4 h']];
  const props = [
    prop('📅', 'Fecha', inputDe('date', t.fecha, v => g({ fecha: v || null })),
      t.fecha ? null : el('span', { class: 'p-pista' }, '🌙 Cuando pueda')),
    prop('🕒', 'Hora', inputDe('time', t.hora, v => g({ hora: v || null })),
      t.hora ? selectDe(duraciones, t.duracion || 60, v => g({ duracion: Number(v) })) : el('span', { class: 'p-pista' }, 'sin hora = "Todo el día"')),
    prop('🏷️', 'Área', selectDe(Object.entries(AREAS), t.area, v => g({ area: v }))),
    prop('🚩', 'Prioridad', selectDe(Object.entries(PRIORIDADES), t.prioridad || 'baja', v => g({ prioridad: v }))),
  ];
  if (T.proyectos.length || t.proyecto_id) { // a qué proyecto o bootcamp de 📚 Notas pertenece
    props.push(prop('🚀', 'Proyecto', selectDe([['', '—'], ...T.proyectos.map(p => [p.id, `${p.emoji || (p.tipo === 'aprendizaje' ? '🪚' : '🔬')} ${p.nombre}`])],
      t.proyecto_id, v => g({ proyecto_id: v ? Number(v) : null }))));
  }
  if (uni) {
    props.push(prop('📚', 'Tipo', selectDe(Object.entries(TIPOS), t.tipo, v => g({ tipo: v }))));
    props.push(prop('🏛️', 'Clase', selectDe([['', '—'], ...T.clases.map(c => [c.id, c.nombre])], t.clase_id,
      v => g({ clase_id: v ? Number(v) : null }))));
    if (t.tipo === 'deber' || t.tipo === 'proyecto') {
      const chk = el('input', { type: 'checkbox' }); chk.checked = !!t.peso;
      chk.addEventListener('change', () => g({ peso: chk.checked }));
      props.push(prop('⚖️', 'Gran peso', el('label', { class: 'p-check' }, chk, ' Vale mucho en la nota')));
    }
  }
  props.push(prop('⚡', 'Energía', selectDe([['', '—'], [1, '⚡ poca'], [2, '⚡⚡ media'], [3, '⚡⚡⚡ mucha']], t.energia,
    v => g({ energia: v ? Number(v) : null }))));
  props.push(prop('🎨', 'Color', el('span', { class: `n-chip ${colorTarea(t)}` }, COLOR_INFO[colorTarea(t)])));

  const notas = el('textarea', { class: 'p-notas', placeholder: 'Notas…', rows: '4' });
  notas.value = t.notas || '';
  notas.addEventListener('change', () => g({ notas: notas.value.trim() || null }));

  marcoPanel(uni ? '🎓 Universidad' : '🏠 Personal',
    el('button', { type: 'button', class: 'p-borrar', title: 'Borrar tarea', onclick: () => borrarTarea(t) }, '🗑️'),
    el('div', { class: `p-encabezado ${t.hecha ? 'hecha' : ''}` }, marcador(t, 28), tituloEditable(t.texto, v => g({ texto: v }))),
    el('div', { class: 'p-props' }, props),
    el('div', { class: 'p-seccion' },
      el('div', { class: 'p-sec-tit' }, 'Subtareas',
        total ? el('span', { class: 'p-pct' }, `${hechas}/${total} · ${pct}%`) : null),
      total ? el('div', { class: 'p-barra' }, el('span', { style: `width:${pct}%` })) : null,
      listaSubtareasPanel(t)),
    el('div', { class: 'p-seccion' }, el('div', { class: 'p-sec-tit' }, 'Notas'), notas));
  if (enfocado && enfocado.includes('sub-input')) $('#panel .sub-input')?.focus();
}

// En el panel las subtareas se pueden renombrar y borrar.
function listaSubtareasPanel(t) {
  const ul = el('ul', { class: 'subtareas grande' });
  for (const s of subtareasDe(t.id)) {
    ul.append(el('li', { class: s.hecha ? 'hecha' : '' },
      casilla(s),
      tituloEditable(s.texto, v => guardarTarea(s.id, { texto: v }), 'sub-txt'),
      el('button', { type: 'button', class: 'p-mini-x', title: 'Borrar subtarea', onclick: () => borrarTarea(s) }, '×')));
  }
  const input = el('input', { class: 'sub-input', placeholder: '+ Agregar subtarea (Enter)', maxlength: '500' });
  input.addEventListener('keydown', async e => {
    if (e.key !== 'Enter' || e.isComposing || !input.value.trim()) return;
    const texto = input.value.trim(); input.value = '';
    await crearTarea({ texto, padre_id: t.id });
    $('#panel .sub-input')?.focus();
  });
  ul.append(el('li', { class: 'sub-nueva' }, input));
  return ul;
}

/* ---------- clase ---------- */
const DIAS_CORTOS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

async function guardarClase(id, cambios, quieto = false) {
  try { await api(`/api/clases/${id}`, { method: 'PATCH', body: JSON.stringify(cambios) }); estado('Guardado ✓'); }
  catch (e) { estado('⚠️ ' + (String(e.message).includes('horario') ? 'Revisa el horario' : 'No se guardó')); quieto = false; }
  if (!quieto) return refrescarTareas();
  // quieto: actualiza tarjetas y calendario sin redibujar el panel (así no te saca del campo que estás editando)
  await cargarTareas();
  if (!$('#app-tareas').hidden) pintarPestana();
}

// Horas en minutos y de vuelta ("08:30" <-> 510)
const minPanel = h => { const [a, b] = h.split(':').map(Number); return a * 60 + b; };
const horaPanel = m => { m = Math.max(0, Math.min(23 * 60 + 59, m)); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

// Campo de hora del horario: se guarda al salir del campo (no a media escritura)
function horaDe(valor, alGuardar) {
  const i = el('input', { type: 'time', class: 'p-input' });
  i.value = valor ?? '';
  const listo = () => { if (i.value && i.value !== valor) { valor = i.value; alGuardar(i.value); } };
  i.addEventListener('blur', listo);
  i.addEventListener('keydown', e => { if (e.key === 'Enter') i.blur(); });
  return i;
}

async function abrirPanelClase(id, refrescando = false) {
  const c = clasePorId(id);
  if (!c) { cerrarPanel(); return; }
  panelActual = { tipo: 'clase', id };
  let notas = [];
  try { notas = await api(`/api/notas_clase?clase_id=${id}`); } catch { /* sin notas */ }
  if (!panelActual || panelActual.id !== id || panelActual.tipo !== 'clase') return;
  const g = (cambios, quieto) => guardarClase(c.id, cambios, quieto);
  const horario = c.horario || [];

  // Al mover el inicio, el fin se mueve con él (la clase dura lo mismo). Si el fin queda antes del inicio, el inicio retrocede.
  const filas = horario.map((b, i) => {
    let ini, fin;
    const dura = () => Math.max(10, minPanel(horario[i].fin) - minPanel(horario[i].inicio)) || 80;
    const poner = nuevo => {
      if (minPanel(nuevo.inicio) >= minPanel(nuevo.fin)) { // imposible (p. ej. termina a las 12 AM): vuelve a lo que estaba
        ini.value = horario[i].inicio; fin.value = horario[i].fin; estado('⚠️ La clase tiene que terminar después de empezar'); return;
      }
      horario[i] = nuevo; ini.value = nuevo.inicio; fin.value = nuevo.fin; g({ horario }, true);
    };
    ini = horaDe(b.inicio, v => poner({ ...horario[i], inicio: v, fin: horaPanel(minPanel(v) + dura()) }));
    fin = horaDe(b.fin, v => poner(minPanel(v) > minPanel(horario[i].inicio)
      ? { ...horario[i], fin: v }
      : { ...horario[i], inicio: horaPanel(minPanel(v) - dura()), fin: v }));
    return el('div', { class: 'p-bloque' },
    selectDe(DIAS_CORTOS.map((d, k) => [k, d]), b.dia, v => { horario[i] = { ...horario[i], dia: Number(v) }; g({ horario }, true); }),
    ini,
    el('span', { class: 'p-pista' }, '→'),
    fin,
    el('button', { type: 'button', class: 'p-mini-x', title: 'Quitar', onclick: () => { horario.splice(i, 1); g({ horario }); } }, '×'));
  });
  const agregarBloque = el('button', {
    type: 'button', class: 'p-link', onclick: () => {
      const ultimo = horario[horario.length - 1];
      horario.push(ultimo ? { ...ultimo, dia: (ultimo.dia + 2) % 5 } : { dia: 0, inicio: '08:30', fin: '09:50' });
      g({ horario });
    },
  }, '+ Agregar día y hora');

  const nueva = el('input', { class: 'p-input p-nota-input', placeholder: '📌 ¿Qué dijo el profe? (Enter)', maxlength: '2000' });
  nueva.addEventListener('keydown', async e => {
    if (e.key !== 'Enter' || e.isComposing || !nueva.value.trim()) return;
    const texto = nueva.value.trim(); nueva.value = '';
    await api('/api/notas_clase', { method: 'POST', body: JSON.stringify({ clase_id: c.id, texto }) });
    await abrirPanelClase(c.id, true);
    $('#panel .p-nota-input')?.focus();
  });
  const listaNotas = el('ul', { class: 'p-notas-lista' }, notas.map(n => el('li', {},
    el('span', { class: 'p-nota-fecha' }, fechaCortaES(n.fecha)),
    el('span', { class: 'p-nota-txt' }, n.texto),
    el('button', {
      type: 'button', class: 'p-mini-x', title: 'Borrar nota',
      onclick: async () => { await api(`/api/notas_clase/${n.id}`, { method: 'DELETE' }); abrirPanelClase(c.id, true); },
    }, '×'))));

  const activa = el('input', { type: 'checkbox' }); activa.checked = c.activa;
  activa.addEventListener('change', () => g({ activa: activa.checked }));

  marcoPanel('🏛️ Clase',
    el('button', {
      type: 'button', class: 'p-borrar', title: 'Borrar clase', onclick: async () => {
        if (!confirm(`¿Borrar la clase "${c.nombre}" y sus notas? Sus tareas se quedan, sin clase.`)) return;
        await api(`/api/clases/${c.id}`, { method: 'DELETE' }); cerrarPanel(); refrescarTareas();
      },
    }, '🗑️'),
    el('div', { class: 'p-encabezado' }, el('span', { class: 'p-clase-ico' }, '🏛️'), tituloEditable(c.nombre, v => g({ nombre: v }))),
    el('div', { class: 'p-props' },
      prop('👩‍🏫', 'Profe', inputDe('text', c.profe, v => g({ profe: v.trim() || null }), { placeholder: 'Nombre' })),
      prop('📍', 'Aula', inputDe('text', c.aula, v => g({ aula: v.trim() || null }), { placeholder: 'Dónde' })),
      prop('🎓', 'Semestre', selectDe(Array.from({ length: 12 }, (_, i) => [i + 1, nombreSemestre(i + 1)]), semestreDe(c), v => g({ semestre: Number(v) }))),
      prop('📅', 'Calendario', el('label', { class: 'p-check' }, activa, ' Sale en el calendario'))),
    el('div', { class: 'p-seccion' },
      el('div', { class: 'p-sec-tit' }, '🟨 Horario', el('span', { class: 'p-pct' }, 'sale amarillo en el calendario')),
      filas, agregarBloque),
    el('div', { class: 'p-seccion' }, el('div', { class: 'p-sec-tit' }, '📌 Notas de clase'), nueva, listaNotas));
  if (!refrescando) $('#panel .p-nota-input')?.focus();
}

/* ---------- evento ---------- */
async function abrirPanelEvento(id, refrescando = false) {
  let e;
  try { e = await api(`/api/eventos/${id}`); } catch { cerrarPanel(); return; }
  panelActual = { tipo: 'evento', id };
  const g = async cambios => {
    try { await api(`/api/eventos/${id}`, { method: 'PATCH', body: JSON.stringify(cambios) }); estado('Guardado ✓'); }
    catch { estado('⚠️ No se guardó'); }
    if (pestana === 'calendario') pintarPestana();
    abrirPanelEvento(id, true);
  };
  const rep = (e.repetir || {}).dias || [];
  const dias = DIAS_CORTOS.map((d, k) => {
    const b = el('button', {
      type: 'button', class: `p-dia ${rep.includes(k) ? 'on' : ''}`,
      onclick: () => {
        const s = new Set(rep); s.has(k) ? s.delete(k) : s.add(k);
        const lista = [...s].sort();
        g(lista.length ? { repetir: { dias: lista }, fecha: null } : { repetir: null, fecha: e.fecha || hoy() });
      },
    }, d);
    return b;
  });
  marcoPanel(e.categoria === 'rutina' ? '🔁 Rutina' : '📌 Evento',
    el('button', {
      type: 'button', class: 'p-borrar', title: 'Borrar', onclick: async () => {
        await api(`/api/eventos/${id}`, { method: 'DELETE' }); cerrarPanel(); if (pestana === 'calendario') pintarPestana();
        aviso('🗑️ Evento borrado', 'Deshacer', async () => {
          const { id: _, creada, ...resto } = e;
          await api('/api/eventos', { method: 'POST', body: JSON.stringify(resto) }); if (pestana === 'calendario') pintarPestana();
        });
      },
    }, '🗑️'),
    el('div', { class: 'p-encabezado' }, el('span', { class: `p-punto ${e.categoria === 'rutina' ? 'gris' : 'morado'}` }),
      tituloEditable(e.titulo, v => g({ titulo: v }))),
    el('div', { class: 'p-props' },
      rep.length ? null : prop('📅', 'Fecha', inputDe('date', e.fecha, v => v && g({ fecha: v }))),
      prop('🕒', 'Inicio', inputDe('time', e.inicio, v => g({ inicio: v || null }))),
      prop('🏁', 'Fin', inputDe('time', e.fin, v => g({ fin: v || null }))),
      prop('🔁', 'Se repite', el('div', { class: 'p-dias' }, dias)),
      prop('🎨', 'Color', selectDe([['evento', '🟪 Evento (morado)'], ['rutina', '⬜ Rutina (gris)']], e.categoria,
        v => g({ categoria: v })))),
    el('div', { class: 'p-seccion' }, el('div', { class: 'p-sec-tit' }, 'Notas'),
      (() => {
        const n = el('textarea', { class: 'p-notas', rows: '3', placeholder: 'Notas…' }); n.value = e.notas || '';
        n.addEventListener('change', () => g({ notas: n.value.trim() || null })); return n;
      })()));
}
