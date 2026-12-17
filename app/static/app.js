'use strict';
/* LifeBot — formulario diario. Se guarda solo con cada toque. */

const $ = (s, raiz = document) => raiz.querySelector(s);
const z = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
const hoy = () => iso(new Date());
const mover = (f, n) => { const d = new Date(f + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
const diasEntre = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
const aMin = h => { if (!h) return null; const [H, M] = h.split(':').map(Number); return H * 60 + M; };

let SECCIONES = [], METAS = [], AJUSTES = {}, datos = {}, fecha = hoy();
let timer = null, pendiente = null;

/* ---------- conexión con el servidor ---------- */
async function api(ruta, opciones = {}, intentos = 3) {
  let r;
  try { r = await fetch(ruta, { headers: { 'Content-Type': 'application/json' }, ...opciones }); }
  catch (e) { // sin conexión (p. ej. el servidor se está reiniciando): reintenta solo antes de avisar
    if (intentos <= 1) throw e;
    await new Promise(ok => setTimeout(ok, 1200));
    return api(ruta, opciones, intentos - 1);
  }
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}
const estado = t => { const n = $('#n-estado'); if (n) n.textContent = t; }; // la barra de arriba es una sola para todo

async function guardarAjuste(obj) {
  AJUSTES = await api('/api/ajustes', { method: 'PUT', body: JSON.stringify(obj) });
}

/* ---------- crear elementos ---------- */
function el(tag, attrs = {}, ...hijos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  for (const h of hijos.flat()) if (h != null) e.append(h);
  return e;
}

/* ---------- datos del día ---------- */
const leer = (s, c) => (datos[s] || {})[c];

function escribir(s, c, v) {
  const vacio = v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
  if (vacio) {
    if (datos[s]) { delete datos[s][c]; if (!Object.keys(datos[s]).length) delete datos[s]; }
  } else {
    (datos[s] ||= {})[c] = v;
  }
  guardar();
}

function guardar() {
  document.querySelectorAll('#form .card').forEach(c => c.classList.toggle('con-datos', !!datos[c.dataset.sec]));
  pintarMarcador();
  pintarAvisos();
  estado('Guardando…');
  const f = fecha, cuerpo = JSON.stringify(datos);
  pendiente = async () => {
    pendiente = null;
    try { await api(`/api/dia/${f}`, { method: 'PUT', body: cuerpo }); estado('Guardado ✓'); }
    catch { estado('⚠️ No se guardó'); }
  };
  clearTimeout(timer);
  timer = setTimeout(() => pendiente && pendiente(), 350);
}

/* ---------- tipos de campo ---------- */
function campoOpciones(s, c, multi) {
  const wrap = el('div', { class: 'opciones' });
  const pintar = () => {
    const v = leer(s.id, c.id);
    [...wrap.children].forEach((b, i) => {
      const ov = c.opciones[i].v;
      b.classList.toggle('on', multi ? (v || []).includes(ov) : v === ov);
    });
  };
  for (const o of c.opciones) {
    wrap.append(el('button', {
      class: 'op', type: 'button',
      onclick: () => {
        const v = leer(s.id, c.id);
        if (multi) {
          const set = new Set(v || []);
          set.has(o.v) ? set.delete(o.v) : set.add(o.v);
          escribir(s.id, c.id, [...set]);
        } else {
          escribir(s.id, c.id, v === o.v ? null : o.v);
        }
        pintar();
      },
    }, el('span', { class: 'c' }, o.i), el('small', {}, o.t)));
  }
  pintar();
  return wrap;
}

// Slider de números enteros: cada número es un emoji (se toca o se arrastra).
function campoSlider(s, c) {
  const n = c.opciones.length;
  const pos = i => `${(i / (n - 1)) * 100}%`;
  const txt = el('span', { class: 'pill-txt' });
  const borrar = el('button', { type: 'button', class: 'pill-x', 'aria-label': 'Borrar' }, '×');
  const pill = el('div', { class: 'pill' }, txt, borrar);
  const relleno = el('div', { class: 'relleno' });
  const puntos = c.opciones.map((_, i) => el('span', { class: 'punto', style: `left:${pos(i)}` }));
  const pulgar = el('div', { class: 'pulgar' });
  const pista = el('div', {
    class: 'pista', role: 'slider', tabindex: '0', 'aria-label': s.titulo,
    'aria-valuemin': String(c.opciones[0].v), 'aria-valuemax': String(c.opciones[n - 1].v),
  }, el('div', { class: 'linea' }), relleno, puntos, pulgar);

  const actual = () => c.opciones.findIndex(o => o.v === leer(s.id, c.id));
  const pintar = (i = actual()) => {
    const o = c.opciones[i];
    pill.classList.toggle('vacio', !o);
    txt.textContent = o ? `${o.i}  ${o.v} · ${o.t}` : 'Desliza 👉';
    borrar.hidden = !o;
    pulgar.hidden = !o;
    relleno.style.width = o ? pos(i) : '0';
    puntos.forEach((p, k) => p.classList.toggle('on', !!o && k <= i));
    if (o) { pulgar.style.left = pos(i); pulgar.textContent = o.i; }
    pista.setAttribute('aria-valuenow', o ? String(o.v) : '');
    pista.setAttribute('aria-valuetext', o ? o.t : 'Sin elegir');
  };
  const elegir = i => {
    if (c.opciones[i].v !== leer(s.id, c.id)) escribir(s.id, c.id, c.opciones[i].v);
    pintar();
  };
  const indiceEn = e => {
    const r = pista.getBoundingClientRect();
    return Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (n - 1));
  };

  let temp = null; // número mientras se arrastra (se guarda al soltar)
  pista.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    temp = indiceEn(e);
    try { pista.setPointerCapture(e.pointerId); } catch { /* sin captura, igual funciona */ }
    pintar(temp);
  });
  pista.addEventListener('pointermove', e => {
    if (temp === null) return;
    const i = indiceEn(e);
    if (i !== temp) { temp = i; pintar(i); }
  });
  pista.addEventListener('pointerup', () => {
    if (temp === null) return;
    const i = temp;
    temp = null;
    elegir(i);
  });
  // Si en realidad era un scroll de la página, no se cambia nada.
  pista.addEventListener('pointercancel', () => { temp = null; pintar(); });
  pista.addEventListener('keydown', e => {
    const i = actual();
    const mapa = { ArrowRight: i + 1, ArrowUp: i + 1, ArrowLeft: i - 1, ArrowDown: i - 1, Home: 0, End: n - 1 };
    if (!(e.key in mapa)) return;
    e.preventDefault();
    let j = mapa[e.key];
    if (i < 0 && e.key.startsWith('Arrow')) j = 0;
    elegir(Math.min(n - 1, Math.max(0, j)));
  });
  borrar.addEventListener('click', () => { escribir(s.id, c.id, null); pintar(); });
  pintar();
  return el('div', { class: 'slider' }, pill, pista);
}

function campoHora(s, c, alCambiar) {
  const i = el('input', { type: 'time' });
  i.value = leer(s.id, c.id) || '';
  i.addEventListener('change', () => { escribir(s.id, c.id, i.value); alCambiar && alCambiar(); });
  return el('div', { class: 'campo' }, el('div', { class: 'etq' }, c.etiqueta), i);
}

function campoNumero(s, c) {
  const i = el('input', { type: 'number', inputmode: 'numeric', min: '0', step: String(c.paso || 1), placeholder: '0' });
  i.value = leer(s.id, c.id) ?? '';
  i.addEventListener('input', () => escribir(s.id, c.id, i.value === '' ? null : Math.max(0, Number(i.value))));
  return el('div', { class: 'campo' },
    el('div', { class: 'etq' }, c.etiqueta),
    el('div', { class: 'num' }, i, el('span', {}, c.unidad || '')));
}

function campoContador(s, c) {
  const wrap = el('div', { class: 'contador' });
  const info = el('div', { class: 'dato' });
  const pintar = () => {
    const v = leer(s.id, c.id) || 0;
    [...wrap.children].forEach((b, i) => b.classList.toggle('on', i < v));
    info.textContent = `${v}/${c.max} · ${+(v * 0.25).toFixed(2)} L`;
  };
  for (let i = 0; i < c.max; i++) {
    wrap.append(el('button', {
      type: 'button', 'aria-label': `${i + 1} vasos`,
      onclick: () => { const v = leer(s.id, c.id) || 0; escribir(s.id, c.id, v === i + 1 ? i : i + 1); pintar(); },
    }, c.icono));
  }
  pintar();
  return el('div', {}, el('div', { class: 'etq' }, c.etiqueta), wrap, info);
}

function campoTexto(s, c) {
  const i = el('input', { type: 'text', maxlength: String(c.max || 200), placeholder: c.placeholder || '' });
  i.value = leer(s.id, c.id) || '';
  i.addEventListener('input', () => escribir(s.id, c.id, i.value.trim() ? i.value : null));
  return el('div', { style: 'margin-top:8px' }, i);
}

/* ---------- dibujar el formulario ---------- */
function horasSueno() {
  const a = aMin(leer('sueno', 'dormir')), b = aMin(leer('sueno', 'despertar'));
  return a == null || b == null ? '' : `≈ ${+(((b - a + 1440) % 1440) / 60).toFixed(1)} h de sueño`;
}

function render() {
  const form = $('#form');
  form.replaceChildren();
  for (const s of SECCIONES) {
    const color = (AJUSTES.colores || {})[s.id] || s.color;
    const card = el('section', { class: 'card', style: `--c:${color}`, 'data-sec': s.id });
    const picker = el('input', { type: 'color', value: color, 'aria-label': `Color de ${s.titulo}` });
    picker.addEventListener('input', () => card.style.setProperty('--c', picker.value));
    picker.addEventListener('change', () => guardarAjuste({ colores: { ...(AJUSTES.colores || {}), [s.id]: picker.value } }));
    const plegar = el('button', {
      type: 'button', class: 'plegar', 'aria-label': `Contraer ${s.titulo}`,
      onclick: () => alternarTarjeta(s.id, card, plegar),
    }, el('span', { class: 'chev' }, '›'));
    card.append(el('header', {},
      el('span', { class: 'sec-ico' }, s.icono),
      el('h2', { onclick: () => alternarTarjeta(s.id, card, plegar) }, s.titulo,
        el('span', { class: 'listo', title: 'Ya tiene datos' }, ' ✓')),
      el('label', { class: 'pintar', title: 'Cambiar color' }, '🎨', picker),
      plegar));
    pintarPlegado(card, plegar, contraidas().includes(s.id));
    card.classList.toggle('con-datos', !!datos[s.id]);

    const dato = s.id === 'sueno' ? el('div', { class: 'dato' }, horasSueno()) : null;
    let fila = null; // agrupa campos chiquitos (hora y número) en una misma fila
    for (const c of s.campos) {
      const chico = c.tipo === 'hora' || c.tipo === 'numero';
      if (!chico) fila = null;
      let nodo;
      if (c.tipo === 'escala') nodo = campoOpciones(s, c, false);
      else if (c.tipo === 'multi') nodo = campoOpciones(s, c, true);
      else if (c.tipo === 'slider') nodo = campoSlider(s, c);
      else if (c.tipo === 'hora') nodo = campoHora(s, c, () => dato && (dato.textContent = horasSueno()));
      else if (c.tipo === 'numero') nodo = campoNumero(s, c);
      else if (c.tipo === 'contador') nodo = campoContador(s, c);
      else if (c.tipo === 'texto') nodo = campoTexto(s, c);
      else nodo = el('div', { class: 'dato' }, `⚠️ Tipo desconocido: "${c.tipo}"`);
      if (chico) {
        if (!fila) { fila = el('div', { class: 'fila-campos' }); card.append(fila); }
        fila.append(nodo);
      } else {
        if (c.etiqueta && c.tipo !== 'contador') card.append(el('div', { class: 'etq' }, c.etiqueta));
        card.append(nodo);
      }
    }
    if (dato) card.append(dato);
    form.append(card);
  }
}

/* ---------- tarjetas contraídas (se guardan por día y se sincronizan entre equipos) ---------- */
const contraidas = () => ((AJUSTES.contraidas || {})[fecha]) || [];

function pintarPlegado(card, boton, cerrada) {
  card.classList.toggle('cerrada', cerrada);
  boton.setAttribute('aria-expanded', String(!cerrada));
  boton.setAttribute('aria-label', `${cerrada ? 'Abrir' : 'Contraer'} ${card.querySelector('h2').firstChild.textContent}`);
}

function alternarTarjeta(id, card, boton) {
  const lista = new Set(contraidas());
  lista.has(id) ? lista.delete(id) : lista.add(id);
  // Las contraídas bajan al final (CSS: order) y arriba quedan las pendientes. Se deslizan a su nuevo lugar.
  const cards = [...document.querySelectorAll('#form .card')];
  const antes = new Map(cards.map(c => [c, c.getBoundingClientRect().top]));
  pintarPlegado(card, boton, lista.has(id));
  for (const c of cards) {
    const dy = antes.get(c) - c.getBoundingClientRect().top;
    if (dy) c.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.3, .7, .3, 1)' });
  }
  // Solo se guardan los últimos 7 días: mañana todas vuelven a estar abiertas.
  const todas = { ...(AJUSTES.contraidas || {}), [fecha]: [...lista] };
  for (const f of Object.keys(todas)) if (diasEntre(f, hoy()) > 7 || !todas[f].length) delete todas[f];
  AJUSTES.contraidas = todas;
  guardarAjuste({ contraidas: todas }).catch(() => estado('⚠️ No se guardó'));
}

/* ---------- marcador del día (medidas de predicción, 4DX) ---------- */
// d = datos de un día (por defecto, el que está abierto). Devuelve 1, 0.5 o 0.
function valorMeta(m, d = datos) { return ((d || {})[m.sec] || {})[m.campo]; }

function evaluar(m, d = datos) {
  const v = valorMeta(m, d);
  switch (m.tipo) {
    case 'hora_max': { let x = aMin(v); if (x == null) return 0; if (x < 720) x += 1440; return x <= aMin(m.valor) ? 1 : 0; }
    case 'hora_rango': { const x = aMin(v); return x != null && x >= aMin(m.desde) && x <= aMin(m.hasta) ? 1 : 0; }
    case 'min_parcial': return v >= m.meta ? 1 : v >= m.parcial ? 0.5 : 0;
    case 'max': return v != null && v <= m.valor ? 1 : 0;
    case 'incluye': return (v || []).includes(m.valor) ? 1 : 0;
    default: return 0;
  }
}

function pintarMarcador() {
  const pts = METAS.map(m => evaluar(m)); // ojo: map(evaluar) le pasaría el índice como "d"
  const pct = Math.round(pts.reduce((a, b) => a + b, 0) / METAS.length * 100);
  $('#marcador').replaceChildren(
    // el mismo anillo verde de todo LifeBot (tareas y clases): sube poquito a poco al cumplir una meta
    el('button', { type: 'button', class: 'marcador-anillo', title: 'Ver mi progreso', onclick: () => abrirProgreso() }, anillo(pct, 46, 'marcador', true)),
    el('div', { class: 'metas' }, METAS.map((m, i) =>
      el('button', {
        type: 'button', class: `meta ${pts[i] === 1 ? 'ok' : pts[i] > 0 ? 'medio' : ''}`,
        title: m.t, 'aria-label': `${m.t}: ver progreso`, onclick: () => abrirProgreso(m),
      }, m.i)),
      // un solo lugar para todas las estadísticas: primero todas las metas juntas, luego eliges una
      el('button', { type: 'button', class: 'pg-btn', title: 'Progreso', 'aria-label': 'Progreso', onclick: () => abrirProgreso() }, '📊', el('span', { class: 'pg-btn-txt' }, ' Progreso'))));
}

/* ---------- recordatorios de metas: lo que aún puedes lograr HOY, según la hora (sin notificaciones) ---------- */
const minutosAhora = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const quedan = n => n >= 60 ? `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ''}` : `${n} min`;

// Devuelve [{ id, i, txt, limite }] de las metas que todavía se pueden cumplir hoy. limite = minuto del día en que ya no se puede.
function recordatoriosMetas(ahora = minutosAhora()) {
  const meta = id => METAS.find(m => m.id === id);
  const lista = [];
  const poner = (id, txt, limite) => { const m = meta(id); if (m && ahora < limite) lista.push({ id, sec: m.sec, i: m.i, txt, limite }); };
  const hecha = id => { const m = meta(id); return !m || evaluar(m) === 1; };
  const num = id => Number(valorMeta(meta(id) || {})) || 0;

  if (!hecha('vestir') && ahora >= 300) poner('vestir', 'Vístete bien hoy', 720);
  if (!hecha('positivo')) poner('positivo', 'Piensa algo positivo', 1440);
  if (meta('agua') && num('agua') < meta('agua').meta && ahora >= 480)
    poner('agua', `Llevas ${num('agua')} de ${meta('agua').meta} vasos de agua`, 1320);
  if (meta('estudio') && num('estudio') < meta('estudio').meta && ahora >= 480)
    poner('estudio', num('estudio') ? `Te faltan ${meta('estudio').meta - num('estudio')} min de estudio` : 'Estudia 1 h hoy', 1320);
  const cena = meta('cena');
  if (cena && valorMeta(cena) == null && ahora >= aMin(cena.desde) - 60)
    poner('cena', ahora < aMin(cena.desde) ? `Cena entre ${cena.desde} y ${cena.hasta}` : `Hora de cenar, hasta las ${cena.hasta}`, aMin(cena.hasta));
  const dormir = meta('dormir');
  if (dormir && ahora >= aMin(dormir.valor) - 120) poner('dormir', `A dormir antes de las ${dormir.valor}`, aMin(dormir.valor));
  const redes = meta('redes');
  if (redes && num('redes') <= redes.valor)
    poner('redes', num('redes') ? `Llevas ${num('redes')} min de redes, máx ${redes.valor}` : `Suelta el cel: máx ${redes.valor} min de redes`, 1440);
  if (!hecha('meta') && ahora >= 540) poner('meta', 'Un pasito a tu meta soñada', 1440);
  return lista.sort((a, b) => a.limite - b.limite);
}

function bannerMetas(ahora = minutosAhora()) {
  const lista = recordatoriosMetas(ahora);
  if (!lista.length) return null;
  const ir = sec => { // toca un recordatorio → te lleva a su tarjeta (y la abre si estaba contraída)
    const card = document.querySelector(`#form .card[data-sec="${sec}"]`);
    if (!card) return;
    if (card.classList.contains('cerrada')) alternarTarjeta(sec, card, card.querySelector('.plegar'));
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const max = 4;
  return el('div', { class: 'banner mr' },
    el('div', { class: 'mr-tit' }, '🎯 Aún puedes lograr hoy'),
    el('div', { class: 'mr-lista' }, lista.slice(0, max).map(r => {
      const falta = r.limite < 1440 ? r.limite - ahora : Infinity; // las de "todo el día" no llevan reloj
      return el('button', { type: 'button', class: `mr-item ${falta <= 60 ? 'mr-ya' : ''}`, onclick: () => ir(r.sec) },
        el('span', { class: 'mr-ico' }, r.i), el('span', { class: 'mr-txt' }, r.txt),
        falta <= 180 ? el('span', { class: 'mr-hora' }, `⏰ ${quedan(falta)}`) : null);
    })),
    lista.length > max ? el('div', { class: 'mr-mas' }, `y ${lista.length - max} más`) : null);
}

// Cada minuto se actualiza (cambian las horas que quedan), solo si estás viendo Mi día de hoy.
setInterval(() => { if (fecha === hoy() && !$('#app-dia').hidden) pintarAvisos(); }, 60000);

function pintarAvisos() {
  const avisos = [];
  const dolor = leer('dolor', 'nivel'), energia = leer('energia', 'nivel');
  if (dolor >= 6 || energia === 1) {
    avisos.push(el('div', { class: 'banner suave' }, '🫶 Día suave. Solo lo que se entrega HOY. Calientito y sin ruido.',
      fecha === hoy() ? el('button', { type: 'button', class: 'banner-btn', onclick: () => { location.hash = 'tareas/todo'; setTimeout(diaDificil, 300); } }, 'Activar día difícil') : null));
  }
  if (fecha === hoy()) { const g = bannerMetas(); if (g) avisos.push(g); const r = bannerRecordatorios(); if (r) avisos.push(r); }
  $('#aviso').replaceChildren(...avisos);
}

/* ---------- navegación ---------- */
function etiquetaFecha(f) {
  const txt = new Date(f + 'T12:00:00').toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'short' });
  const dif = diasEntre(hoy(), f);
  return dif === 0 ? `Hoy · ${txt}` : dif === -1 ? `Ayer · ${txt}` : txt;
}

async function cargar() {
  const r = await api(`/api/dia/${fecha}`);
  datos = r.datos || {};
  $('#fecha').textContent = etiquetaFecha(fecha);
  $('#despues').disabled = fecha >= hoy();
  render();
  pintarMarcador();
  pintarAvisos();
  estado(r.actualizado ? 'Guardado ✓' : '');
}

async function cambiarDia(n) {
  clearTimeout(timer);
  if (pendiente) await pendiente();
  fecha = n === 0 ? hoy() : mover(fecha, n);
  if (fecha > hoy()) fecha = hoy();
  await cargar();
}

// #tareas/calendario · #tareas/todo · #tareas/uni  →  área de tareas (compu). Lo demás → Mi día.
function vista() {
  const h = location.hash;
  const enTareas = h.startsWith('#tareas') || h === '#recordatorios';
  $('#app-dia').hidden = enTareas;
  $('#app-tareas').hidden = !enTareas;
  document.body.classList.toggle('modo-tareas', enTareas);
  if (enTareas) abrirTareas(h === '#recordatorios' ? 'todo' : h.split('/')[1]);
  else { cerrarPanel(); pintarAvisos(); document.querySelectorAll('.n-tabs a').forEach(a => a.setAttribute('aria-selected', String(a.dataset.tab === 'dia'))); }
  window.scrollTo(0, 0);
}

async function init() {
  try {
    const [s, a] = await Promise.all([api('secciones.json'), api('/api/ajustes')]);
    SECCIONES = s.secciones; METAS = s.metas; AJUSTES = a;
  } catch (e) {
    estado(e instanceof SyntaxError ? '⚠️ Error en secciones.json' : '⚠️ No encuentro el servidor de LifeBot');
    return;
  }
  $('#antes').onclick = () => cambiarDia(-1);
  $('#despues').onclick = () => cambiarDia(1);
  $('#fecha').onclick = () => cambiarDia(0);
  window.addEventListener('hashchange', vista);
  // Al volver a la app (p. ej. llenaste algo en el celular), recarga para ver lo último.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (!pendiente) cargar();
    refrescarTareas();
  });
  await cargar();
  await cargarTareas();
  vista();
}

init();
