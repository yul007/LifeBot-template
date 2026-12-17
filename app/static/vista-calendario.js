'use strict';
/* LifeBot — Pestaña 📅 Calendario (estilo Notion Calendar).
   Datos: GET /api/calendario (el servidor ya junta tareas, clases y eventos, con su color).
   · Arrastrar un bloque = cambiar día/hora · arrastrar su borde de abajo = cambiar duración
   · Arrastrar de "Todo el día" a la cuadrícula = ponerle hora (y al revés, quitársela)
   · Clic en un hueco = crear evento o tarea · clic en un bloque = abrir su panel
   · Arrastrar un hueco a los lados (o 2 dedos en el trackpad) = moverse de día en día
   Las clases y rutinas que se repiten no se arrastran: se editan en su panel (cambia toda la serie). */

const HORA_PX = 54, PASO = 15, MIN_ALTO = 18;
let calDesde = null, calScroll = null, relojCal = null;

const minDe = h => { const [H, M] = h.split(':').map(Number); return H * 60 + M; };
const hDe = m => `${z(Math.floor(m / 60))}:${z(m % 60)}`;
const snap = m => Math.round(m / PASO) * PASO;
function rango(i, f) { // "7–7:45 AM" · "11:30 AM–12:50 PM" (como Notion Calendar)
  if (!f) return horaBonita(i);
  const a = horaBonita(i), b = horaBonita(f);
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)}–${b}` : `${a}–${b}`;
}
const cuantosDias = () => (window.innerWidth < 760 ? 3 : 7);

async function pintarCalendario(main) {
  if (!calDesde) calDesde = mover(hoy(), -1); // como en tu Notion Calendar: ayer + 6 días
  const n = cuantosDias();
  // Se dibujan 3 tandas: la de antes (escondida) · la que ves · la de después (escondida).
  // Así, al arrastrar a los lados, los días que entran ya están ahí.
  const dias = Array.from({ length: 3 * n }, (_, i) => mover(calDesde, i - n));
  let items = [], salud = {};
  try {
    const [cal, regs] = await Promise.all([
      api(`/api/calendario?desde=${dias[0]}&hasta=${dias[dias.length - 1]}`),
      api(`/api/dias?desde=${dias[0]}&hasta=${dias[dias.length - 1]}`).catch(() => []), // si falla, el calendario igual sale
    ]);
    items = cal;
    regs.forEach(r => { salud[r.fecha] = r.datos; });
  }
  catch { main.replaceChildren(el('p', { class: 'n-gris' }, '⚠️ No pude leer el calendario.')); return; }
  if (pestana !== 'calendario') return; // cambió de pestaña mientras cargaba
  const viejo = $('.cal-scroll', main);
  if (viejo) calScroll = viejo.scrollTop;

  const mes = new Date(calDesde + 'T12:00:00').toLocaleDateString('es', { month: 'long', year: 'numeric' });
  const nav = el('div', { class: 'cal-nav' },
    leyenda(),
    el('button', { type: 'button', class: 'n-btn', onclick: () => { calDesde = mover(calDesde, -n); pintarCalendario(main); }, 'aria-label': 'Semana anterior' }, '‹'),
    el('button', { type: 'button', class: 'n-btn', onclick: () => { calDesde = mover(hoy(), -1); pintarCalendario(main); } }, 'Hoy'),
    el('button', { type: 'button', class: 'n-btn', onclick: () => { calDesde = mover(calDesde, n); pintarCalendario(main); }, 'aria-label': 'Semana siguiente' }, '›'));

  const tren = (hijos, clase = '') => el('div', { class: 'cal-pista' }, el('div', { class: `cal-tren ${clase}`, style: `--total:${3 * n}` }, hijos));

  const cabDias = el('div', { class: 'cal-dias' }, el('div', { class: 'cal-gmt' }), tren(dias.map(f => {
    const d = new Date(f + 'T12:00:00');
    const nom = d.toLocaleDateString('es', { weekday: 'short' }).replace('.', '');
    const esHoy = f === hoy();
    return el('div', { class: `cal-dia-tit ${esHoy ? 'hoy' : ''} ${f < hoy() ? 'pasado' : ''}` },
      el('div', {}, nom.charAt(0).toUpperCase() + nom.slice(1), ' ', esHoy ? el('span', { class: 'cal-hoy-num' }, String(d.getDate())) : String(d.getDate())),
      chipsSalud(f, salud[f]));
  })));

  const todoDia = el('div', { class: 'cal-todo' }, el('div', { class: 'cal-gmt' }, 'Todo el día'),
    tren(dias.map(f => {
      const celda = el('div', { class: 'cal-todo-celda', 'data-fecha': f },
        items.filter(i => i.fecha === f && !i.inicio).map(i => chipTodoDia(i)));
      celda.addEventListener('click', e => { if (e.target === celda && !calDeslizo) popoverCrear(e, f, null); });
      return celda;
    })));

  const horas = el('div', { class: 'cal-horas' }, Array.from({ length: 24 }, (_, h) =>
    el('div', { class: 'cal-hora' }, h ? horaBonita(hDe(h * 60)).replace(':00', '') : '')));
  const cols = dias.map(f => {
    const dolor = salud[f]?.dolor?.nivel || 0;
    const col = el('div', { class: `cal-col ${f === hoy() ? 'hoy' : ''} ${dolor >= 4 ? 'con-dolor' : ''}`, 'data-fecha': f });
    col.addEventListener('click', e => {
      if (e.target !== col || calDeslizo) return;
      const m = Math.floor((e.clientY - col.getBoundingClientRect().top) / HORA_PX * 2) * 30;
      popoverCrear(e, f, hDe(Math.max(0, Math.min(23 * 60, m))));
    });
    acomodar(items.filter(i => i.fecha === f && i.inicio)).forEach(({ item, colI, colN }) => col.append(bloque(item, colI, colN)));
    return col;
  });
  const grid = el('div', { class: 'cal-grid' }, horas, tren(cols, 'cal-tren-grid'));
  const scroll = el('div', { class: 'cal-scroll' }, grid);
  const marco = el('div', { class: 'cal-marco' }, cabDias, todoDia, scroll);

  main.replaceChildren(el('section', { class: 'v-cal' },
    el('div', { class: 'cal-cab' }, el('h1', {}, mes.charAt(0).toUpperCase() + mes.slice(1)), nav),
    marco));

  scroll.scrollTop = calScroll ?? 7 * HORA_PX - 10;
  scroll.addEventListener('scroll', () => { calScroll = scroll.scrollTop; });
  deslizarDias(marco, n, main);
  const visibles = dias.slice(n, 2 * n);
  pintarAhora(grid, dias, visibles);
  clearInterval(relojCal);
  relojCal = setInterval(() => { if (pestana === 'calendario' && document.contains(grid)) pintarAhora(grid, dias, visibles); else clearInterval(relojCal); }, 60000);
}

/* Arrastrar a los lados (mouse, dedo o 2 dedos en el trackpad) mueve el primer día, de día en día.
   Mientras arrastras, los días se deslizan; al soltar, se acomoda al día más cercano. */
let calDeslizo = false; // evita que soltar el arrastre cuente como clic en un hueco
function deslizarDias(marco, n, main) {
  const trenes = [...marco.querySelectorAll('.cal-tren')];
  const pista = marco.querySelector('.cal-pista');
  const anchoDia = () => pista.clientWidth / n;
  const limitar = px => Math.max(-n * anchoDia(), Math.min(n * anchoDia(), px));
  const correr = (px, animado = false) => trenes.forEach(t => {
    t.style.transition = animado ? 'transform .2s ease' : 'none';
    t.style.transform = `translateX(calc(-100% / 3 + ${px}px))`;
  });
  const soltar = px => {
    marco.classList.remove('deslizando');
    const pasos = Math.round(-limitar(px) / anchoDia());
    calDeslizo = true; setTimeout(() => { calDeslizo = false; }, 60);
    correr(-pasos * anchoDia(), true);
    if (!pasos) return;
    calDesde = mover(calDesde, pasos);
    setTimeout(() => pintarCalendario(main), 200); // ya se ve en su lugar; esto solo trae los días nuevos
  };

  let x0 = null, y0 = 0, dx = 0, horizontal = false, puntero = null;
  marco.addEventListener('pointerdown', e => {
    if (e.button > 0 || !e.target.closest('.cal-pista') || e.target.closest('.cal-b, .cal-chip')) return;
    x0 = e.clientX; y0 = e.clientY; dx = 0; horizontal = false; puntero = e.pointerId;
  });
  marco.addEventListener('pointermove', e => {
    if (x0 === null || e.pointerId !== puntero) return;
    const ddx = e.clientX - x0, ddy = e.clientY - y0;
    if (!horizontal) {
      if (Math.abs(ddy) > 8 && Math.abs(ddy) > Math.abs(ddx)) { x0 = null; return; } // era para bajar/subir
      if (Math.abs(ddx) < 8) return;
      horizontal = true; marco.classList.add('deslizando');
      try { marco.setPointerCapture(puntero); } catch { /* ya se soltó */ }
    }
    dx = limitar(ddx); correr(dx);
  });
  const fin = () => { if (x0 === null) return; x0 = null; if (horizontal) soltar(dx); };
  marco.addEventListener('pointerup', fin);
  marco.addEventListener('pointercancel', fin);

  // Trackpad: deslizar con 2 dedos a los lados.
  let acum = 0, espera = null;
  marco.addEventListener('wheel', e => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault();
    acum = limitar(acum - e.deltaX); correr(acum);
    clearTimeout(espera);
    espera = setTimeout(() => { soltar(acum); acum = 0; }, 160);
  }, { passive: false });
}

function leyenda() {
  return el('div', { class: 'cal-leyenda' }, Object.entries(COLOR_INFO).map(([c, t]) =>
    el('span', { class: 'cal-ley', title: t }, el('i', { class: `cal-punto ${c}` }), t)),
    el('span', { class: 'cal-ley', title: 'Lo que registras en Mi día' }, '🩷 dolor'));
}

/* ---------- salud debajo de cada día (sale de Mi día) ----------
   🩷 n = dolor que registraste (0-10); con 4 o más, la columna del día se tiñe de rosa */
function chipsSalud(f, d) {
  const chips = [];
  const dolor = d?.dolor?.nivel || 0;
  if (dolor > 0) {
    const fuerza = dolor >= 7 ? 'fuerte' : dolor >= 4 ? 'medio' : 'suave';
    chips.push(el('span', { class: `cal-salud cs-dolor cs-${fuerza}`, title: `Dolor ${dolor}/10${d.dolor.donde?.length ? ' · ' + d.dolor.donde.join(', ') : ''}` }, `🩷 ${dolor}`));
  }
  return chips.length ? el('div', { class: 'cal-salud-fila' }, chips) : null;
}

// Línea roja de "ahora" (con la hora en una pastilla a la izquierda, si hoy está a la vista).
function pintarAhora(grid, dias, visibles) {
  grid.querySelectorAll('.cal-ahora, .cal-ahora-hora').forEach(x => x.remove());
  const i = dias.indexOf(hoy());
  if (i < 0) return;
  const d = new Date(), m = d.getHours() * 60 + d.getMinutes();
  const top = m / 60 * HORA_PX;
  if (visibles.includes(hoy())) grid.append(el('div', { class: 'cal-ahora-hora', style: `top:${top}px` }, horaBonita(hDe(m))));
  grid.querySelectorAll('.cal-col')[i].append(el('div', { class: 'cal-ahora', style: `top:${top}px` }));
}

// Bloques que se cruzan se reparten el ancho (columnas).
function acomodar(lista) {
  const orden = lista.map(item => ({ item, a: minDe(item.inicio), b: Math.max(minDe(item.fin || item.inicio) , minDe(item.inicio) + 15) }))
    .sort((x, y) => x.a - y.a || y.b - x.b);
  const salida = [];
  let grupo = [], finGrupo = -1;
  const cerrar = () => {
    const finCol = [];
    for (const g of grupo) {
      let c = finCol.findIndex(f => f <= g.a);
      if (c < 0) { c = finCol.length; finCol.push(0); }
      finCol[c] = g.b; g.colI = c;
    }
    grupo.forEach(g => salida.push({ item: g.item, colI: g.colI, colN: finCol.length }));
    grupo = [];
  };
  for (const o of orden) {
    if (o.a >= finGrupo && grupo.length) cerrar();
    grupo.push(o); finGrupo = Math.max(finGrupo, o.b);
  }
  if (grupo.length) cerrar();
  return salida;
}

function contenidoBloque(item, corto) {
  const check = item.fuente === 'tarea' ? el('span', {
    class: `cal-check ${item.hecha ? 'on' : ''}`, title: item.hecha ? 'Reabrir' : 'Marcar hecha',
    onpointerdown: e => e.stopPropagation(),
    onclick: e => { e.stopPropagation(); const t = tareaPorId(item.ref_id); if (t) alternarHecha(t).then(() => pestana === 'calendario' && pintarPestana()); },
  }, item.hecha ? '✓' : '') : null;
  const sub = item.subtareas ? ` · ${item.subtareas.hechas}/${item.subtareas.total}` : '';
  if (corto) return [el('div', { class: 'cal-b-tit' }, check, el('span', {}, item.titulo), el('span', { class: 'cal-b-hora' }, ` ${horaBonita(item.inicio)}`))];
  return [el('div', { class: 'cal-b-tit' }, check, el('span', {}, item.titulo)),
    el('div', { class: 'cal-b-hora' }, rango(item.inicio, item.fin) + sub + (item.sub ? ` · ${item.sub}` : ''))];
}

function bloque(item, colI, colN) {
  const a = minDe(item.inicio), b = Math.max(minDe(item.fin || item.inicio), a + 15);
  const alto = Math.max(MIN_ALTO, (b - a) / 60 * HORA_PX - 2);
  const corto = b - a <= 35;
  const div = el('div', {
    class: `cal-b ${item.color} ${item.hecha ? 'hecha' : ''} ${item.movible ? 'movible' : ''} ${corto ? 'corto' : ''}`,
    style: `top:${a / 60 * HORA_PX}px;height:${alto}px;left:calc(${colI} / ${colN} * 100% + 2px);width:calc(100% / ${colN} - 4px)`,
    title: `${item.titulo} · ${rango(item.inicio, item.fin)}`, 'data-id': item.id, tabindex: '0',
  }, contenidoBloque(item, corto), item.movible ? el('div', { class: 'cal-estirar', title: 'Arrastra para cambiar la duración' }) : null);
  div.addEventListener('keydown', e => { if (e.key === 'Enter') abrirItem(item); });
  div.addEventListener('pointerdown', e => iniciarArrastre(e, item, div));
  return div;
}

function chipTodoDia(item) {
  const chip = el('div', {
    class: `cal-chip ${item.color} ${item.hecha ? 'hecha' : ''} ${item.movible ? 'movible' : ''}`, 'data-id': item.id, tabindex: '0',
    title: item.titulo,
  }, contenidoBloque(item, false)[0]);
  chip.addEventListener('keydown', e => { if (e.key === 'Enter') abrirItem(item); });
  chip.addEventListener('pointerdown', e => iniciarArrastreChip(e, item, chip));
  return chip;
}

function abrirItem(item) {
  if (item.fuente === 'tarea') abrirPanelTarea(item.ref_id);
  else if (item.fuente === 'clase') abrirPanelClase(item.ref_id);
  else abrirPanelEvento(item.ref_id);
}

/* ---------- guardar un movimiento ---------- */
async function moverItem(item, fecha, inicio, durMin) {
  const ruta = item.fuente === 'tarea' ? `/api/tareas/${item.ref_id}` : `/api/eventos/${item.ref_id}`;
  const cambios = item.fuente === 'tarea'
    ? { fecha, hora: inicio, ...(inicio ? { duracion: durMin } : {}) }
    : { fecha, inicio, fin: inicio ? hDe(Math.min(minDe(inicio) + durMin, 24 * 60 - 1)) : null };
  try { await api(ruta, { method: 'PATCH', body: JSON.stringify(cambios) }); estado('Guardado ✓'); }
  catch { estado('⚠️ No se guardó'); }
  await refrescarTareas(); // vuelve a pintar el calendario
}

// Arrastrar un bloque de la cuadrícula (mover o estirar).
function iniciarArrastre(e, item, div) {
  if (e.button > 0) return;
  e.stopPropagation();
  const estirar = e.target.classList.contains('cal-estirar');
  const col = div.parentElement, grid = col.parentElement;
  const cols = [...grid.querySelectorAll('.cal-col')];
  const ancho = col.getBoundingClientRect().width;
  const a0 = minDe(item.inicio), dur0 = Math.max(minDe(item.fin || item.inicio) - a0, 15);
  const x0 = e.clientX, y0 = e.clientY, iCol = cols.indexOf(col);
  let movido = false, nuevoA = a0, nuevaDur = dur0, nuevoCol = iCol, alTodoDia = null;
  if (item.movible) div.setPointerCapture(e.pointerId);

  const mov = ev => {
    if (!item.movible) return;
    const dx = ev.clientX - x0, dy = ev.clientY - y0;
    if (!movido && Math.hypot(dx, dy) < 4) return;
    movido = true; div.classList.add('arrastrando');
    const dMin = snap(dy / HORA_PX * 60);
    if (estirar) {
      nuevaDur = Math.max(PASO, Math.min(dur0 + dMin, 24 * 60 - a0));
      div.style.height = `${Math.max(MIN_ALTO, nuevaDur / 60 * HORA_PX - 2)}px`;
      div.querySelector('.cal-b-hora') && (div.querySelector('.cal-b-hora').textContent = rango(hDe(a0), hDe(a0 + nuevaDur)));
    } else {
      nuevoA = Math.max(0, Math.min(a0 + dMin, 24 * 60 - dur0));
      nuevoCol = Math.max(0, Math.min(cols.length - 1, iCol + Math.round(dx / ancho)));
      div.style.top = `${nuevoA / 60 * HORA_PX}px`;
      div.style.transform = `translateX(${(nuevoCol - iCol) * ancho}px)`;
      div.style.left = '2px'; div.style.width = 'calc(100% - 4px)';
      const h = div.querySelector('.cal-b-hora'); if (h && !div.classList.contains('corto')) h.textContent = rango(hDe(nuevoA), hDe(nuevoA + dur0));
      // ¿lo está subiendo a "Todo el día"?
      const sobre = document.elementsFromPoint(ev.clientX, ev.clientY).find(x => x.classList?.contains('cal-todo-celda'));
      alTodoDia = sobre ? sobre.dataset.fecha : null;
      document.querySelectorAll('.cal-todo-celda').forEach(c => c.classList.toggle('soltar', c === sobre));
    }
  };
  const fin = () => {
    div.removeEventListener('pointermove', mov);
    div.removeEventListener('pointerup', fin);
    div.removeEventListener('pointercancel', fin);
    document.querySelectorAll('.cal-todo-celda.soltar').forEach(c => c.classList.remove('soltar'));
    if (!movido) return abrirItem(item);
    if (alTodoDia) return moverItem(item, alTodoDia, null, dur0);
    if (estirar) return moverItem(item, item.fecha, item.inicio, nuevaDur);
    if (nuevoA === a0 && nuevoCol === iCol) return pintarPestana();
    moverItem(item, cols[nuevoCol].dataset.fecha, hDe(nuevoA), dur0);
  };
  div.addEventListener('pointermove', mov);
  div.addEventListener('pointerup', fin);
  div.addEventListener('pointercancel', fin);
}

// Arrastrar desde "Todo el día": a otra celda (cambia el día) o a la cuadrícula (le pone hora).
function iniciarArrastreChip(e, item, chip) {
  if (e.button > 0) return;
  const x0 = e.clientX, y0 = e.clientY;
  let fantasma = null, destino = null;
  const mov = ev => {
    if (!item.movible) return;
    if (!fantasma && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
    if (!fantasma) {
      fantasma = chip.cloneNode(true);
      fantasma.classList.add('cal-fantasma');
      fantasma.style.width = `${chip.offsetWidth}px`;
      document.body.append(fantasma);
      chip.classList.add('arrastrando');
    }
    fantasma.style.left = `${ev.clientX - 20}px`; fantasma.style.top = `${ev.clientY - 12}px`;
    const bajo = document.elementsFromPoint(ev.clientX, ev.clientY);
    const celda = bajo.find(x => x.classList?.contains('cal-todo-celda'));
    const col = bajo.find(x => x.classList?.contains('cal-col'));
    document.querySelectorAll('.soltar').forEach(c => c.classList.remove('soltar'));
    if (celda) { destino = { fecha: celda.dataset.fecha, inicio: null }; celda.classList.add('soltar'); }
    else if (col) {
      const m = snap((ev.clientY - col.getBoundingClientRect().top) / HORA_PX * 60 - 15);
      destino = { fecha: col.dataset.fecha, inicio: hDe(Math.max(0, Math.min(23 * 60, m))) };
      col.classList.add('soltar');
      fantasma.textContent = `${item.titulo} · ${horaBonita(destino.inicio)}`;
    } else destino = null;
  };
  const fin = () => {
    document.removeEventListener('pointermove', mov);
    document.removeEventListener('pointerup', fin);
    document.querySelectorAll('.soltar').forEach(c => c.classList.remove('soltar'));
    if (!fantasma) return abrirItem(item);
    fantasma.remove(); chip.classList.remove('arrastrando');
    if (!destino || (destino.fecha === item.fecha && !destino.inicio)) return;
    moverItem(item, destino.fecha, destino.inicio, 60);
  };
  document.addEventListener('pointermove', mov);
  document.addEventListener('pointerup', fin);
}

/* ---------- crear desde el calendario ---------- */
function popoverCrear(e, fecha, inicio) {
  document.querySelector('.cal-pop')?.remove();
  const input = el('input', { class: 'n-input', placeholder: inicio ? `Nuevo · ${horaBonita(inicio)}` : 'Nuevo · todo el día', maxlength: '200' });
  let tipo = localStorage.getItem('lifebot.cal.tipo') || 'evento';
  const opciones = [['evento', '📌 Evento'], ['tarea', '✅ Tarea'], ['uni', '🎓 Tarea U']];
  const botones = opciones.map(([k, t]) => el('button', {
    type: 'button', class: k === tipo ? 'on' : '',
    onclick: () => { tipo = k; localStorage.setItem('lifebot.cal.tipo', k); botones.forEach((b, i) => b.classList.toggle('on', opciones[i][0] === k)); input.focus(); },
  }, t));
  const pop = el('div', { class: 'cal-pop', role: 'dialog' },
    el('div', { class: 'cal-pop-fecha' }, `${new Date(fecha + 'T12:00:00').toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'short' })}${inicio ? ' · ' + rango(inicio, hDe(minDe(inicio) + 60)) : ''}`),
    input, el('div', { class: 'n-seg chico' }, botones));
  const crear = async () => {
    const titulo = input.value.trim();
    if (!titulo) return;
    pop.remove();
    try {
      if (tipo === 'evento') {
        await api('/api/eventos', { method: 'POST', body: JSON.stringify({ titulo, fecha, inicio, fin: inicio ? hDe(Math.min(minDe(inicio) + 60, 1439)) : null }) });
      } else {
        await api('/api/tareas', { method: 'POST', body: JSON.stringify({ texto: titulo, fecha, hora: inicio, duracion: inicio ? 60 : null, area: tipo === 'uni' ? 'universidad' : 'personal' }) });
      }
      estado('Guardado ✓');
    } catch { estado('⚠️ No se guardó'); }
    refrescarTareas();
  };
  input.addEventListener('keydown', ev => { if (ev.key === 'Enter' && !ev.isComposing) crear(); if (ev.key === 'Escape') pop.remove(); });
  document.body.append(pop);
  const w = 300, h = pop.offsetHeight;
  pop.style.left = `${Math.min(window.innerWidth - w - 12, Math.max(12, e.clientX - w / 2))}px`;
  pop.style.top = `${Math.min(window.innerHeight - h - 12, e.clientY + 8)}px`;
  input.focus();
  setTimeout(() => document.addEventListener('pointerdown', function fuera(ev) {
    if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener('pointerdown', fuera); }
  }), 0);
}
