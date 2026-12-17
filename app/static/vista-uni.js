'use strict';
/* LifeBot — Pestaña 🎓 Uni:
   1) Evaluaciones (lo principal: cuántos días te quedan para estudiar) · filtro Faltan / Completas / Ambas
   2) Clases por semestre (tarjetas simples → notas de lo que dice el profe + horario)
   3) Tareas de la U (el mismo tablero de To Do, solo universidad) · Pendientes / Completadas
   4) 🎤 Charlas: botón arriba a la derecha → ventana para registrar las charlas de cada semestre */

// Pruebas y proyectos siempre; deberes solo si tienen gran peso (los livianos viven en el tablero).
const ES_EVALUACION = t => t.area === 'universidad' && t.fecha && (t.tipo === 'prueba' || t.tipo === 'proyecto' || (t.tipo === 'deber' && t.peso));
const ORDINAL = { 1: '1ro', 2: '2do', 3: '3ro', 4: '4to', 5: '5to', 6: '6to', 7: '7mo', 8: '8vo', 9: '9no', 10: '10mo' };
const SEMESTRE_INICIAL = 6; // donde empezó LifeBot (diciembre 2026)
const semestreDe = c => c.semestre ?? SEMESTRE_INICIAL;

// Mismos cortes y colores que tu fórmula de Notion (Exams → "form").
function etiquetaDias(t) {
  if (t.hecha) return ['gris', '✅ Completada'];
  const d = diasEntre(hoy(), t.fecha);
  const dd = n => `${n} ${n === 1 ? 'día' : 'días'}`;
  const para = t.tipo === 'prueba' ? 'la prueba' : 'la entrega';
  if (d === 0) return ['rojo codigo', '⏰ ¡Es HOY!'];
  if (d < 0) return ['azul', `⏰ Venció hace ${dd(-d)}.`];
  if (d <= 5) return ['rojo codigo', `🚨 URGENTE: ¡solo ${d === 1 ? 'queda' : 'quedan'} ${dd(d)}!`];
  if (d <= 10) return ['naranja', `⚠️ Ojo: quedan ${dd(d)}`];
  if (d <= 15) return ['amarillo', `📌 Recuerda: faltan ${dd(d)}`];
  if (d <= 20) return ['verde', `📅 Se viene: faltan ${dd(d)}`];
  return ['verde', `🌸 Faltan ${dd(d)} para ${para}`];
}

// Botones tipo Notion (segmentados) que recuerdan su elección.
function segmento(clave, opciones, porDefecto, alCambiar, aria) {
  let actual = localStorage.getItem(clave);
  if (!opciones.some(o => String(o[0]) === actual)) actual = String(porDefecto);
  const seg = el('div', { class: 'n-seg', role: 'radiogroup', 'aria-label': aria }, opciones.map(([k, t]) =>
    el('button', {
      type: 'button', role: 'radio', 'aria-checked': String(String(k) === actual), class: String(k) === actual ? 'on' : '',
      onclick: () => { localStorage.setItem(clave, String(k)); alCambiar(); },
    }, t)));
  return [seg, actual];
}

function pintarUni(main) {
  const repintar = () => pestana === 'uni' && pintarUni(main);
  const [segVista, vista] = segmento('lifebot.uni.tareas', [['pendientes', '📋 Pendientes'], ['hechas', '✅ Completadas']], 'pendientes', repintar, 'Tareas de la U');
  main.replaceChildren(el('section', { class: 'v-uni' },
    el('div', { class: 'v-cab' }, el('h1', {}, 'Universidad'), botonCharlas()),
    evaluaciones(repintar),
    clases(repintar),
    barraNueva(['universidad'], segVista),
    vista === 'hechas' ? listaCompletadas(['universidad']) : tablero(['universidad'])));
}

/* ---------- 1) Evaluaciones ---------- */
function evaluaciones(repintar) {
  const [seg, filtro] = segmento('lifebot.uni.ev', [['faltan', '📝 Faltan'], ['completas', '✅ Completas'], ['ambas', 'Ambas']], 'faltan', repintar, 'Qué evaluaciones ver');
  const necesitaHistorial = filtro !== 'faltan' && !T.hechas;
  if (necesitaHistorial) cargarHechas().then(repintar);

  const pendientes = filtro === 'completas' ? [] : principales().filter(t => ES_EVALUACION(t) && !t.hecha);
  const completas = filtro === 'faltan' ? [] : hechasPrincipales().filter(ES_EVALUACION);
  const lista = pendientes.concat(completas)
    .sort((a, b) => (filtro === 'completas' ? -1 : 1) * (a.fecha.localeCompare(b.fecha) || (a.hora || '').localeCompare(b.hora || '')));

  const filas = lista.map(t => {
    const [color, texto] = etiquetaDias(t);
    const clase = clasePorId(t.clase_id);
    return el('div', {
      class: `ev-fila ${t.hecha ? 'hecha' : ''}`, 'data-tarea': t.id, tabindex: '0', onclick: () => abrirPanelTarea(t.id),
      onkeydown: e => { if (e.key === 'Enter') abrirPanelTarea(t.id); },
    },
    t.hecha ? casilla(t) : marcador(t, 18),
    el('span', { class: `ev-dias ${color}` }, texto),
    el('span', { class: 'ev-tit' }, el('span', { class: 'ev-ico' }, '📄'), el('span', { class: 'txt' }, t.texto),
      t.peso && t.tipo !== 'prueba' ? el('span', { class: 'n-gris', title: 'Gran peso' }, ' ⚖️') : null),
    el('span', { class: 'ev-clase' }, clase ? el('button', {
      type: 'button', class: 'ev-clase-btn', onclick: e => { e.stopPropagation(); abrirPanelClase(clase.id); },
    }, '🏛️ ', clase.nombre) : null),
    el('span', { class: 'ev-fecha' }, fechaCortaES(t.fecha)));
  });
  const vacio = necesitaHistorial ? 'Cargando…'
    : filtro === 'completas' ? 'Todavía no hay evaluaciones completadas.' : '🎉 No tienes evaluaciones pendientes.';
  return el('div', { class: 'ev-bloque' }, el('div', { class: 'v-filtro' }, seg),
    el('div', { class: 'ev-lista' }, filas.length ? filas : el('div', { class: 'ev-vacio' }, vacio), filaNuevaEvaluacion()));
}

function filaNuevaEvaluacion() {
  const fila = el('button', { type: 'button', class: 'ev-nueva' }, '+ Nueva evaluación');
  fila.addEventListener('click', () => {
    const texto = el('input', { class: 'n-input', placeholder: 'Nombre (ej. Parcial 2)', maxlength: '300' });
    const tipo = el('select', { class: 'n-select' }, [['prueba', '📝 Prueba'], ['deber', '✒️ Deber'], ['proyecto', '🧱 Proyecto']].map(([v, t]) => el('option', { value: v }, t)));
    const clase = el('select', { class: 'n-select' }, el('option', { value: '' }, 'Clase…'),
      T.clases.filter(c => semestreDe(c) === semestreElegido()).map(c => el('option', { value: c.id }, c.nombre)));
    const fecha = el('input', { type: 'date', class: 'n-select', value: mover(hoy(), 7) });
    const peso = el('input', { type: 'checkbox', checked: '' });
    const crear = async () => {
      if (!texto.value.trim() || !fecha.value) { texto.focus(); return; }
      await crearTarea({
        texto: texto.value.trim(), tipo: tipo.value, area: 'universidad', fecha: fecha.value,
        clase_id: clase.value ? Number(clase.value) : null, peso: tipo.value === 'prueba' || peso.checked,
      });
    };
    const form = el('div', { class: 'ev-form' }, texto, tipo, clase, fecha,
      el('label', { class: 'p-check', title: 'Vale mucho en la nota' }, peso, ' ⚖️ Gran peso'),
      el('button', { type: 'button', class: 'n-btn-pri', onclick: crear }, 'Agregar'),
      el('button', { type: 'button', class: 'n-btn', onclick: () => form.replaceWith(fila) }, 'Cancelar'));
    form.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) crear(); if (e.key === 'Escape') form.replaceWith(fila); });
    fila.replaceWith(form);
    texto.focus();
  });
  return fila;
}

/* ---------- 2) Clases por semestre ---------- */
function semestres() {
  const extra = JSON.parse(localStorage.getItem('lifebot.semestres') || '[]');
  return [...new Set([SEMESTRE_INICIAL, ...extra, ...T.clases.map(semestreDe)])].sort((a, b) => a - b);
}
function semestreElegido() {
  const lista = semestres();
  const s = Number(localStorage.getItem('lifebot.semestre'));
  return lista.includes(s) ? s : lista[lista.length - 1]; // por defecto, el más reciente
}
const nombreSemestre = n => `${ORDINAL[n] || n + '.º'} semestre`;

function resumenHorario(c) {
  const h = c.horario || [];
  if (!h.length) return 'Sin horario · toca para agregarlo';
  const dias = [...new Set([...h].sort((a, b) => a.dia - b.dia).map(b => DIAS_CORTOS[b.dia]))].join(' · ');
  return `${dias} · ${horaBonita(h[0].inicio)}`;
}

// Fechas del semestre: sus clases solo salen en el calendario entre inicio y fin (se guardan en ajustes.semestres).
const fechaCortaSem = f => new Date(f + 'T12:00').toLocaleDateString('es', { day: 'numeric', month: 'short' }).replace('.', '');
function fechasSemestre(n, repintar) {
  const r = (AJUSTES.semestres || {})[n] || {};
  const chip = el('button', { type: 'button', class: 'n-btn cl-fechas', title: 'Las clases de este semestre salen en el calendario solo entre estas fechas' },
    r.inicio || r.fin ? `📅 ${r.inicio ? fechaCortaSem(r.inicio) : '…'} → ${r.fin ? fechaCortaSem(r.fin) : '…'}` : '📅 Fechas');
  chip.addEventListener('click', () => {
    const ini = el('input', { type: 'date', class: 'n-input', value: r.inicio || '', 'aria-label': 'Empieza' });
    const fin = el('input', { type: 'date', class: 'n-input', value: r.fin || '', 'aria-label': 'Termina' });
    const listo = el('button', { type: 'button', class: 'n-btn' }, 'Listo');
    listo.addEventListener('click', async () => {
      if (ini.value && fin.value && fin.value < ini.value) { estado('⚠️ El semestre tiene que terminar después de empezar'); return; }
      const todas = { ...(AJUSTES.semestres || {}) };
      if (ini.value || fin.value) todas[n] = { inicio: ini.value || null, fin: fin.value || null }; else delete todas[n];
      await guardarAjuste({ semestres: todas });
      repintar();
    });
    chip.replaceWith(el('span', { class: 'cl-fechas-edit' }, ini, '→', fin, listo));
    ini.focus();
  });
  return chip;
}

function clases(repintar) {
  const elegido = semestreElegido();
  const filtro = el('div', { class: 'n-seg', role: 'radiogroup', 'aria-label': 'Semestre' },
    semestres().map(n => el('button', {
      type: 'button', role: 'radio', 'aria-checked': String(n === elegido), class: n === elegido ? 'on' : '',
      onclick: () => { localStorage.setItem('lifebot.semestre', String(n)); repintar(); },
    }, nombreSemestre(n))),
    el('button', {
      type: 'button', title: 'Empezar un semestre nuevo', 'aria-label': 'Agregar semestre',
      onclick: () => {
        const nuevo = Math.max(...semestres()) + 1;
        const extra = JSON.parse(localStorage.getItem('lifebot.semestres') || '[]');
        localStorage.setItem('lifebot.semestres', JSON.stringify([...extra, nuevo]));
        localStorage.setItem('lifebot.semestre', String(nuevo));
        repintar();
      },
    }, '+'));

  // "+ Nueva clase" vive en la fila de los semestres (no como tarjeta): al tocarlo se vuelve un campo de texto.
  const nueva = el('button', { type: 'button', class: 'n-btn cl-btn-nueva' }, '+ Nueva clase');
  nueva.addEventListener('click', () => {
    const input = el('input', { class: 'n-input cl-input-nueva', placeholder: 'Nombre de la clase (Enter)', maxlength: '80' });
    input.addEventListener('blur', () => { if (!input.value.trim()) input.replaceWith(nueva); });
    input.addEventListener('keydown', async e => {
      if (e.key === 'Escape') input.replaceWith(nueva);
      if (e.key !== 'Enter' || e.isComposing || !input.value.trim()) return;
      const c = await api('/api/clases', { method: 'POST', body: JSON.stringify({ nombre: input.value.trim(), semestre: elegido }) });
      await refrescarTareas();
      abrirPanelClase(c.id);
    });
    nueva.replaceWith(input);
    input.focus();
  });

  const delSemestre = T.clases.filter(c => semestreDe(c) === elegido);
  return el('div', { class: 'cl-bloque' }, el('div', { class: 'v-filtro cl-fila' }, filtro, fechasSemestre(elegido, repintar), nueva),
    el('div', { class: 'cl-grid' },
      delSemestre.map(c => {
        const pend = principales().filter(t => t.clase_id === c.id && !t.hecha).length;
        const { total = 0, hechas = 0 } = c.progreso || {};
        const pct = total ? Math.round(hechas / total * 100) : 0;
        return el('button', { type: 'button', class: 'cl-card', onclick: () => abrirPanelClase(c.id) },
          el('div', { class: 'cl-cab' },
            el('div', {}, el('div', { class: 'cl-nombre' }, c.nombre), c.profe ? el('div', { class: 'cl-profe' }, c.profe) : null),
            el('div', { class: 'cl-anillo', title: `${hechas} de ${total} tareas, pruebas y entregas hechas` }, anillo(pct, 46, `c${c.id}`, true))),
          el('div', { class: 'cl-pie' }, el('span', {}, resumenHorario(c)), pend ? el('span', { class: 'n-chip verde' }, `${pend} pendiente${pend > 1 ? 's' : ''}`) : null));
      })));
}

/* ---------- 4) Charlas (coloquios): necesitas 40 para graduarte ----------
   Se guardan en ajustes.charlas = { "5": { previas: 17, lista: [{ n: 'nombre', f: '2026-12-14' }] } }.
   "previas" son las que ya tenías contadas en Notion (sin nombre). */
const CHARLAS_META = 40;
const charlasDe = s => (AJUSTES.charlas || {})[s] || { previas: 0, lista: [] };
const cuentaCharlas = s => { const c = charlasDe(s); return (c.previas || 0) + (c.lista || []).length; };
const totalCharlas = () => Object.keys(AJUSTES.charlas || {}).reduce((a, s) => a + cuentaCharlas(s), 0);

// El semestre de hoy sale de las fechas de semestre (📅); si aún no empieza ninguno, es el anterior.
function semestreHoy() {
  const r = AJUSTES.semestres || {};
  const empezados = Object.keys(r).map(Number).filter(n => r[n].inicio && r[n].inicio <= hoy());
  if (empezados.length) return Math.max(...empezados);
  const futuros = Object.keys(r).map(Number).filter(n => r[n].inicio);
  return futuros.length ? Math.min(...futuros) - 1 : semestreElegido();
}

function botonCharlas() {
  return el('button', { type: 'button', class: 'n-btn ch-btn', title: 'Charlas a las que fuiste', onclick: () => abrirCharlas() },
    '🎤 ', el('span', {}, `${totalCharlas()}/${CHARLAS_META}`));
}

function abrirCharlas(sem = semestreHoy()) {
  const modal = $('#modal');
  if (!modal.open) modal.showModal();
  modal.style.setProperty('--c', '#C9A7FF');
  const total = totalCharlas();
  const pct = Math.min(100, Math.round(total / CHARLAS_META * 100));
  const ultimo = Math.max(semestreHoy(), ...Object.keys(AJUSTES.charlas || {}).map(Number));
  const sems = Array.from({ length: ultimo }, (_, i) => i + 1);
  const guardar = async c => {
    await guardarAjuste({ charlas: { ...(AJUSTES.charlas || {}), [sem]: c } });
    abrirCharlas(sem);
    if (pestana === 'uni') pintarPestana();
  };
  const c = charlasDe(sem);

  const nombre = el('input', { class: 'ch-input', placeholder: '¿De qué fue?', maxlength: '120' });
  const registrar = () => guardar({ ...c, lista: [...(c.lista || []), { n: nombre.value.trim(), f: hoy() }] });
  nombre.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) registrar(); });

  const filas = (c.lista || []).map((x, i) => el('div', { class: 'ch-fila' },
    el('span', { class: 'ch-nom' }, x.n || 'Charla'),
    el('span', { class: 'ch-fecha' }, x.f ? fechaCortaSem(x.f) : ''),
    el('button', {
      type: 'button', class: 'ch-x', 'aria-label': 'Borrar esta charla',
      onclick: () => { if (confirm(`¿Borrar "${x.n || 'Charla'}"?`)) guardar({ ...c, lista: c.lista.filter((_, j) => j !== i) }); },
    }, '×')));
  if (c.previas) filas.unshift(el('div', { class: 'ch-fila ch-previas' }, el('span', { class: 'ch-nom' }, `📒 ${c.previas} de Notion`)));

  modal.replaceChildren(
    el('div', { class: 'm-cab' }, el('span'), el('div', { class: 'm-ico' }, '🎤'),
      el('button', { type: 'button', class: 'm-btn', 'aria-label': 'Cerrar', onclick: cerrarModal }, '×')),
    el('h3', { class: 'm-tit' }, 'Charlas'),
    el('div', { class: 'ch-total' }, anillo(pct, 84, 'charlas', true),
      el('div', {}, el('b', {}, `${total} de ${CHARLAS_META}`),
        el('small', {}, total >= CHARLAS_META ? '🎉 ¡Completas!' : `Te faltan ${CHARLAS_META - total}`))),
    el('div', { class: 'pg-chips ch-sems', role: 'tablist', 'aria-label': 'Semestre' }, sems.map(n => el('button', {
      type: 'button', role: 'tab', 'aria-selected': String(n === sem), class: `pg-chip ch-sem ${n === sem ? 'on' : ''}`,
      title: nombreSemestre(n), onclick: () => abrirCharlas(n),
    }, el('b', {}, `${n}`), el('small', {}, `${cuentaCharlas(n)}`)))),
    el('div', { class: 'g-tit' }, `${nombreSemestre(sem)} · ${cuentaCharlas(sem)}`),
    el('div', { class: 'ch-lista' }, filas.length ? filas : el('div', { class: 'ch-vacio' }, 'Aún no hay charlas aquí.')),
    el('div', { class: 'ch-nueva' }, nombre, el('button', { type: 'button', class: 'ch-reg', onclick: registrar }, '+ Registrar')));
}
