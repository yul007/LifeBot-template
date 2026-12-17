'use strict';
/* LifeBot — ventana "Progreso": todas las metas juntas o una sola, con 2 gráficos.
   Usa las utilidades de app.js ($, el, api, hoy, mover, diasEntre, evaluar, valorMeta…). */

let HISTORIAL = null; // todos los días guardados, se pide una vez cada vez que abres la ventana

const ICONO_PTS = p => p === 1 ? '✅' : p > 0 ? '🌗' : '⬜';
const TXT_PTS = p => p === 1 ? 'Cumplido' : p > 0 ? 'A medias' : 'No';
const fechaCorta = f => new Date(f + 'T12:00:00').toLocaleDateString('es', { day: 'numeric', month: 'short' });
const fechaLarga = f => new Date(f + 'T12:00:00').toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' });
const colorMeta = m => {
  const s = SECCIONES.find(x => x.id === m.sec) || {};
  return (AJUSTES.colores || {})[m.sec] || s.color || '#C9A7FF';
};

function valorTexto(m, d) {
  const v = valorMeta(m, d);
  if (m.tipo === 'incluye') return (v || []).includes(m.valor) ? 'Sí' : 'No';
  if (v == null || v === '') return 'sin dato';
  return `${v}${m.unidad ? ' ' + m.unidad : ''}`;
}

/* ---------- ventana "Progreso": todas las metas juntas, o una sola ---------- */
let PG_TURNO = 0; // si tocas rápido otra meta, solo se pinta la última

function cerrarModal() { $('#modal').close(); }

// Tocar fuera de la ventana la cierra.
document.addEventListener('click', e => { if (e.target === $('#modal')) cerrarModal(); });

// Recorre los días del rango. calc(datosDelDía) → 0..1. peso = cuántos puntos vale un día perfecto.
function diasRango(rango, calc, peso = 1) {
  const porFecha = Object.fromEntries(HISTORIAL.map(d => [d.fecha, d.datos]));
  porFecha[fecha] = datos; // el día abierto puede tener cambios que aún no llegan al servidor
  const primero = HISTORIAL.length ? HISTORIAL[0].fecha : hoy();
  let desde = rango ? mover(hoy(), -(rango - 1)) : primero;
  if (desde > hoy()) desde = hoy();
  const dias = [];
  let total = 0;
  for (let f = desde; f <= hoy(); f = mover(f, 1)) {
    const d = porFecha[f];
    const registrado = !!d && Object.keys(d).length > 0;
    const pts = registrado ? calc(d) : 0;
    total += pts * peso;
    dias.push({ f, d, registrado, pts, total });
  }
  return dias;
}

async function abrirProgreso(sel = null, rango = Number(localStorage.getItem('lifebot.rango')) || 30) {
  const modal = $('#modal');
  if (!modal.open) { HISTORIAL = null; modal.showModal(); }
  const yo = ++PG_TURNO;
  const scroll = modal.querySelector('.pg-chips')?.scrollLeft || 0;
  modal.style.setProperty('--c', sel ? colorMeta(sel) : '#C9A7FF');
  const cuerpo = el('div', { class: 'm-stats' }, el('div', { class: 'm-txt' }, 'Cargando… ⏳'));
  const chips = el('div', { class: 'pg-chips', role: 'tablist', 'aria-label': 'Elegir meta' },
    el('button', {
      type: 'button', role: 'tab', 'aria-selected': String(!sel), class: `pg-chip pg-todas ${sel ? '' : 'on'}`,
      onclick: () => abrirProgreso(null, rango),
    }, '🌈 Todas'),
    METAS.map(m => el('button', {
      type: 'button', role: 'tab', 'aria-selected': String(sel === m), class: `pg-chip ${sel === m ? 'on' : ''}`,
      title: m.t, 'aria-label': m.t, onclick: () => abrirProgreso(m, rango),
    }, m.i)));
  const botones = [7, 30, 0].map(n => el('button', {
    type: 'button', class: `seg ${n === rango ? 'on' : ''}`,
    onclick: () => { localStorage.setItem('lifebot.rango', n); abrirProgreso(sel, n); },
  }, n ? `${n} días` : 'Todo'));
  modal.replaceChildren(...[
    el('div', { class: 'm-cab' }, el('span'),
      el('div', { class: 'm-ico' }, sel ? sel.i : '📊'),
      el('button', { type: 'button', class: 'm-btn', 'aria-label': 'Cerrar', onclick: cerrarModal }, '×')),
    el('h3', { class: 'm-tit' }, sel ? sel.t : 'Progreso'),
    sel && sel.cuenta ? el('p', { class: 'm-txt pg-cuenta' }, sel.cuenta) : null,
    chips,
    el('div', { class: 'segmentos' }, botones),
    cuerpo,
  ].filter(x => x != null));
  chips.scrollLeft = scroll;

  try {
    if (!HISTORIAL) HISTORIAL = await api('/api/dias');
  } catch {
    cuerpo.replaceChildren(el('div', { class: 'm-txt' }, '⚠️ No pude leer tu historial.'));
    return;
  }
  if (yo !== PG_TURNO) return;
  cuerpo.replaceChildren(...(sel ? statsMeta(sel, rango) : statsTodas(rango)));
}

// Todas las metas: el marcador de cada día + cuánto cumpliste cada meta (toca una para verla sola).
function statsTodas(rango) {
  const dias = diasRango(rango, d => METAS.reduce((a, m) => a + evaluar(m, d), 0) / METAS.length, METAS.length);
  const reg = dias.filter(x => x.registrado);
  const prom = reg.length ? Math.round(reg.reduce((a, x) => a + x.pts, 0) / reg.length * 100) : 0;
  const mejor = reg.length ? Math.round(Math.max(...reg.map(x => x.pts)) * 100) : 0;
  return [
    el('div', { class: 'tiles' },
      tile(`${+dias[dias.length - 1].total.toFixed(1)}`, '⭐ puntos'),
      tile(`${prom}%`, '📈 promedio'),
      tile(`${mejor}%`, '🏆 mejor día')),
    el('div', { class: 'g-tit' }, 'Tus metas'),
    el('div', { class: 'pg-grid' }, METAS.map(m => {
      const pct = reg.length ? Math.round(reg.reduce((a, x) => a + evaluar(m, x.d), 0) / reg.length * 100) : 0;
      return el('button', { type: 'button', class: 'pg-meta', title: m.t, onclick: () => abrirProgreso(m, rango) },
        anillo(pct, 44, `pg-${m.id}`, true), el('span', { class: 'pg-nom' }, `${m.i} ${m.t}`));
    })),
    el('div', { class: 'g-tit' }, 'Por día'),
    graficoPorDia(dias, 'Todas las metas', ['100%', '50%', '0%'],
      d => `${Math.round(d.pts * 100)}% · ${METAS.filter(m => evaluar(m, d.d) === 1).length} de ${METAS.length} metas`),
    el('div', { class: 'g-tit' }, 'Compuesto 🌱'),
    graficoCompuesto(dias),
  ];
}

function statsMeta(m, rango) {
  const dias = diasRango(rango, d => evaluar(m, d));
  return [
    el('div', { class: 'tiles' },
      tile(`${+dias[dias.length - 1].total.toFixed(1)}`, '⭐ puntos'),
      tile(String(dias.filter(x => x.pts === 1).length), '✅ días cumplidos'),
      tile(String(dias.filter(x => x.pts > 0 && x.pts < 1).length), '🌗 a medias')),
    el('div', { class: 'g-tit' }, 'Por día'),
    graficoPorDia(dias, m.t, ['Sí', '½', 'No'], d => `${ICONO_PTS(d.pts)} ${TXT_PTS(d.pts)} · ${valorTexto(m, d.d)}`),
    el('div', { class: 'g-tit' }, 'Compuesto 🌱'),
    graficoCompuesto(dias),
    el('p', { class: 'm-nota' }, m.info || ''),
  ];
}

function tile(num, etq) {
  return el('div', { class: 'tile' }, el('b', {}, num), el('small', {}, etq));
}

/* ---------- SVG a mano (sin librerías: todo local y gratis) ---------- */
const NS = 'http://www.w3.org/2000/svg';
function sv(tag, attrs = {}, ...hijos) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const h of hijos.flat(Infinity)) if (h != null) e.append(h);
  return e;
}
const ANCHO = () => Math.max(260, Math.min(520, $('#modal').clientWidth - 40));
const ALTO = 150, IZQ = 34, DER = 10, ARR = 12, ABA = 22;

// Barra con las esquinas de arriba redondeadas y la base plana (pegada al eje).
function barra(x, y, w, h, r) {
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function ejeX(dias, W) {
  const n = dias.length, paso = (W - IZQ - DER) / n;
  const marcas = n <= 7 ? dias.map((_, i) => i) : [0, Math.floor((n - 1) / 2), n - 1];
  return marcas.map(i => sv('text', {
    x: IZQ + paso * (i + 0.5), y: ALTO - 6, 'text-anchor': n <= 7 ? 'middle' : i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle',
    class: 'g-eje',
  }, n <= 7 ? new Date(dias[i].f + 'T12:00:00').toLocaleDateString('es', { weekday: 'narrow' }) : fechaCorta(dias[i].f)));
}

// Capa táctil: un rectángulo invisible por día (más grande que la barra) + globito.
function conTooltip(svg, dias, W, texto, alMarcar) {
  const caja = el('div', { class: 'grafico' }, svg);
  const globo = el('div', { class: 'globo', hidden: '' });
  caja.append(globo);
  const paso = (W - IZQ - DER) / dias.length;
  const marcar = i => {
    if (i == null) { globo.hidden = true; alMarcar(null); return; }
    globo.hidden = false;
    globo.replaceChildren(...texto(dias[i]));
    const x = (IZQ + paso * (i + 0.5)) / W * 100;
    globo.style.left = `${Math.min(80, Math.max(20, x))}%`;
    alMarcar(i);
  };
  const indice = e => {
    const r = svg.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width * W;
    return Math.min(dias.length - 1, Math.max(0, Math.floor((x - IZQ) / paso)));
  };
  svg.addEventListener('pointermove', e => marcar(indice(e)));
  svg.addEventListener('pointerdown', e => marcar(indice(e)));
  svg.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') marcar(null); });
  return caja;
}

function graficoPorDia(dias, nombre, etiquetas, textoDia) {
  const W = ANCHO(), n = dias.length;
  const paso = (W - IZQ - DER) / n;
  const gap = paso > 6 ? 2 : paso > 3 ? 1 : 0;
  const alto = ALTO - ARR - ABA;
  const y = v => ARR + alto * (1 - v);

  const grid = [[1, etiquetas[0]], [0.5, etiquetas[1]], [0, etiquetas[2]]].map(([v, t]) => [
    sv('line', { x1: IZQ, x2: W - DER, y1: y(v), y2: y(v), class: v ? 'g-grid' : 'g-base' }),
    sv('text', { x: IZQ - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'g-eje' }, t),
  ]);
  const barras = dias.map((d, i) => {
    const x = IZQ + paso * i + gap / 2, w = Math.max(1, paso - gap);
    if (!d.registrado) return sv('g');
    // "No" = un piquito gris, para distinguirlo de un día sin registro (nada).
    if (d.pts === 0) return sv('rect', { x, y: y(0) - 3, width: w, height: 3, rx: 1, class: 'g-no' });
    return sv('path', { d: barra(x, y(d.pts), w, alto * d.pts, 4), class: 'g-barra' });
  });
  const svg = sv('svg', { viewBox: `0 0 ${W} ${ALTO}`, width: '100%', role: 'img', 'aria-label': `Por día: ${nombre}` },
    grid, barras, ejeX(dias, W));
  return conTooltip(svg, dias, W,
    d => [el('b', {}, fechaLarga(d.f)), el('br'),
      d.registrado ? textoDia(d) : 'Sin registro'],
    i => barras.forEach((b, k) => b.classList.toggle('apagada', i != null && k !== i)));
}

function graficoCompuesto(dias) {
  const W = ANCHO(), n = dias.length;
  const paso = (W - IZQ - DER) / n;
  const alto = ALTO - ARR - ABA;
  const max = Math.max(1, Math.ceil(dias[n - 1].total));
  const x = i => IZQ + paso * (i + 0.5);
  const y = v => ARR + alto * (1 - v / max);

  const niveles = [...new Set([0, Math.round(max / 2), max])];
  const grid = niveles.map(v => [
    sv('line', { x1: IZQ, x2: W - DER, y1: y(v), y2: y(v), class: v ? 'g-grid' : 'g-base' }),
    sv('text', { x: IZQ - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'g-eje' }, String(v)),
  ]);
  const puntos = dias.map((d, i) => `${x(i)},${y(d.total)}`);
  const area = sv('path', { d: `M${x(0)},${y(0)}L${puntos.join('L')}L${x(n - 1)},${y(0)}Z`, class: 'g-area' });
  const linea = sv('polyline', { points: puntos.join(' '), class: 'g-linea' });
  const ultimo = dias[n - 1];
  const fin = sv('circle', { cx: x(n - 1), cy: y(ultimo.total), r: 4, class: 'g-punto' });
  const cruz = sv('line', { x1: 0, x2: 0, y1: ARR, y2: ARR + alto, class: 'g-cruz', visibility: 'hidden' });
  const marca = sv('circle', { r: 4, class: 'g-punto', visibility: 'hidden' });

  const svg = sv('svg', { viewBox: `0 0 ${W} ${ALTO}`, width: '100%', role: 'img', 'aria-label': `Compuesto: ${+ultimo.total.toFixed(1)} puntos` },
    grid, area, linea, cruz, fin, marca, ejeX(dias, W));
  return conTooltip(svg, dias, W,
    d => [el('b', {}, fechaLarga(d.f)), el('br'),
      `⭐ ${+d.total.toFixed(1)} en total${d.pts ? `  (+${d.pts === 1 ? 1 : '½'})` : ''}`],
    i => {
      const vis = i == null ? 'hidden' : 'visible';
      cruz.setAttribute('visibility', vis); marca.setAttribute('visibility', vis);
      if (i == null) return;
      cruz.setAttribute('x1', x(i)); cruz.setAttribute('x2', x(i));
      marca.setAttribute('cx', x(i)); marca.setAttribute('cy', y(dias[i].total));
    });
}
