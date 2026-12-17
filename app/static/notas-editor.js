'use strict';
/* LifeBot — Editor de bloques tipo Notion (hecho a mano, sin librerías).
   Cada bloque es un objeto { id, t, x, ... } (ver "bloques" en /api/ayuda):
     p · h1 · h2 · h3 · ul · ol · todo · toggle · quote · callout · code · hr · img · table
   x = texto con HTML simple (b, i, u, s, code, mark, a, br). Se limpia SIEMPRE al leer y al pintar.
   Atajos: "/" abre el menú · "# " "## " "- " "1. " "[] " "> " (desplegable) "```" "---" · ⌘B ⌘I ⌘U ⌘E ⌘K · ⌘Z / ⇧⌘Z.
   Uso: const ed = bkEditor(contenedor, bloques, alCambiar); ed.enfocar(); */

const BK_TIPOS = [
  { t: 'p', ico: 'Aa', nom: 'Texto', claves: 'texto parrafo normal' },
  { t: 'h1', ico: 'H1', nom: 'Título 1', claves: 'titulo encabezado h1 heading' },
  { t: 'h2', ico: 'H2', nom: 'Título 2', claves: 'titulo subtitulo h2 heading' },
  { t: 'h3', ico: 'H3', nom: 'Título 3', claves: 'titulo h3 heading' },
  { t: 'ul', ico: '•', nom: 'Lista con viñetas', claves: 'lista viñetas bullet puntos' },
  { t: 'ol', ico: '1.', nom: 'Lista numerada', claves: 'lista numerada numeros' },
  { t: 'todo', ico: '☑', nom: 'Lista de tareas', claves: 'casilla check tarea todo checklist' },
  { t: 'toggle', ico: '▸', nom: 'Desplegable', claves: 'toggle desplegable plegable acordeon' },
  { t: 'callout', ico: '💡', nom: 'Destacado', claves: 'callout destacado nota aviso' },
  { t: 'quote', ico: '❝', nom: 'Cita', claves: 'cita quote' },
  { t: 'code', ico: '</>', nom: 'Código', claves: 'codigo code terminal comando' },
  { t: 'table', ico: '▦', nom: 'Tabla', claves: 'tabla table' },
  { t: 'img', ico: '🖼️', nom: 'Imagen', claves: 'imagen foto image' },
  { t: 'hr', ico: '—', nom: 'Divisor', claves: 'divisor linea separador hr' },
];
const BK_CON_TEXTO = new Set(['p', 'h1', 'h2', 'h3', 'ul', 'ol', 'todo', 'toggle', 'quote', 'callout', 'code']);
const BK_LISTA = new Set(['ul', 'ol', 'todo']);
const BK_PISTA = { p: "Escribe '/' para ver los bloques", h1: 'Título 1', h2: 'Título 2', h3: 'Título 3', ul: 'Lista', ol: 'Lista', todo: 'Por hacer', toggle: 'Desplegable', quote: 'Cita', callout: 'Escribe algo…', code: 'Código' };
const BK_EMOJIS_CALLOUT = ['💡', '⚠️', '📌', '✅', '❗', '🔥', 'ℹ️', '💜'];
const BK_ATAJOS = [ // lo que se escribe al inicio de un párrafo + espacio
  [/^#$/, 'h1'], [/^##$/, 'h2'], [/^###$/, 'h3'], [/^[-*]$/, 'ul'], [/^1[.)]$/, 'ol'],
  [/^\[ ?\]$/, 'todo'], [/^>$/, 'toggle'], [/^"$/, 'quote'],
];

const bkId = () => Math.random().toString(36).slice(2, 10);
const bkSinTildes = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const bkEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// HTML pegado o escrito → solo las etiquetas permitidas (nada de scripts, estilos ni links raros).
const BK_ETIQUETAS = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u', S: 's', STRIKE: 's', DEL: 's', CODE: 'code', MARK: 'mark', A: 'a', BR: 'br' };
function bkLimpiar(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html || '';
  const salida = document.createElement('div');
  const copiar = (origen, destino) => {
    for (const n of origen.childNodes) {
      if (n.nodeType === Node.TEXT_NODE) { destino.append(n.textContent); continue; }
      if (n.nodeType !== Node.ELEMENT_NODE) continue;
      const tag = BK_ETIQUETAS[n.tagName];
      const href = n.tagName === 'A' ? (n.getAttribute('href') || '') : '';
      if (!tag || (tag === 'a' && !/^(https?:|mailto:|#)/i.test(href))) { copiar(n, destino); continue; }
      const e = document.createElement(tag);
      if (tag === 'a') e.setAttribute('href', href);
      if (tag !== 'br') copiar(n, e);
      destino.append(e);
    }
  };
  copiar(tpl.content, salida);
  return salida.innerHTML.replace(/<br>$/, '');
}

/* ---------- cursor ---------- */
function bkCaret(elem) { // posición del cursor (en letras) dentro de elem; null si no está ahí
  const sel = getSelection();
  if (!sel.rangeCount || !elem.contains(sel.anchorNode)) return null;
  const r = sel.getRangeAt(0).cloneRange();
  r.selectNodeContents(elem);
  r.setEnd(sel.anchorNode, sel.anchorOffset);
  return r.toString().length;
}
function bkPonerCaret(elem, pos) { // pos: número de letras, o 'fin'
  elem.focus();
  const sel = getSelection();
  const r = document.createRange();
  if (pos === 'fin' || pos == null) { r.selectNodeContents(elem); r.collapse(false); }
  else {
    let falta = pos, nodo = null;
    const w = document.createTreeWalker(elem, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      if (falta <= w.currentNode.length) { nodo = w.currentNode; break; }
      falta -= w.currentNode.length;
    }
    if (nodo) r.setStart(nodo, falta); else { r.selectNodeContents(elem); r.collapse(false); }
    r.collapse(true);
  }
  sel.removeAllRanges(); sel.addRange(r);
}
function bkLineaDelCaret(elem, cual) { // ¿el cursor está en la primera / última línea del bloque?
  const sel = getSelection();
  if (!sel.rangeCount) return true;
  const rects = sel.getRangeAt(0).getClientRects();
  if (!rects.length) return true;
  const caja = elem.getBoundingClientRect(), r = rects[0];
  const alto = parseFloat(getComputedStyle(elem).lineHeight) || 22;
  return cual === 'primera' ? r.top - caja.top < alto * 0.8 : caja.bottom - r.bottom < alto * 0.8;
}

/* ---------- archivo de imagen → se achica (máx 1600 px) y se sube ---------- */
async function bkSubirImagen(file) {
  let blob = file;
  if (file.type !== 'image/gif') {
    try {
      const bmp = await createImageBitmap(file);
      const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      if (k < 1 || file.size > 1_500_000) {
        const c = document.createElement('canvas');
        c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.86));
      }
    } catch { /* si no se puede achicar, se sube como está */ }
  }
  const r = await fetch('/api/imagenes', { method: 'POST', headers: { 'Content-Type': blob.type || 'image/jpeg' }, body: blob });
  if (!r.ok) throw new Error(await r.text());
  return (await r.json()).id;
}

/* ====================================================================== */
function bkEditor(cont, bloques, alCambiar) {
  const raiz = bloques; // se modifica en su lugar: quien guarda siempre lee este mismo arreglo
  if (!raiz.length) raiz.push({ id: bkId(), t: 'p', x: '' });
  const asegurarIds = lista => lista.forEach(b => { b.id ||= bkId(); if (b.hijos) asegurarIds(b.hijos); });
  asegurarIds(raiz);

  let menu = null;          // menú abierto (/ o ⋮⋮)
  let arrastrado = null;    // id del bloque que se arrastra
  const deshacer = [], rehacer = [];
  let ultimoTexto = { id: null, t: 0 };

  cont.classList.add('bk-editor');
  const cambio = () => alCambiar();
  const fin = new AbortController(); // al cerrar la página se quitan los oídos que este editor puso en document
  document.execCommand('styleWithCSS', false, false); // ⌘B = <b>, no <span style=…>

  /* ---------- buscar bloques en el árbol ---------- */
  function buscar(id, lista = raiz, padre = null) {
    for (let i = 0; i < lista.length; i++) {
      if (lista[i].id === id) return { b: lista[i], lista, i, padre };
      if (lista[i].hijos) { const r = buscar(id, lista[i].hijos, lista[i]); if (r) return r; }
    }
    return null;
  }
  const nodoDe = id => cont.querySelector(`.bk[data-id="${id}"]`);
  const txtDe = id => nodoDe(id)?.querySelector(':scope > .bk-fila .bk-txt');
  const editables = () => [...cont.querySelectorAll('.bk-txt')];
  const idDe = n => n.closest('.bk')?.dataset.id;

  /* ---------- historial (⌘Z) ---------- */
  function foto() {
    const a = document.activeElement;
    const id = a && cont.contains(a) ? idDe(a) : null;
    return { json: JSON.stringify(raiz), id, pos: id && a.classList.contains('bk-txt') ? bkCaret(a) : null };
  }
  function guardarFoto() { deshacer.push(foto()); if (deshacer.length > 100) deshacer.shift(); rehacer.length = 0; }
  function volver(desde, hacia) {
    if (!desde.length) return;
    hacia.push(foto());
    const f = desde.pop();
    raiz.splice(0, raiz.length, ...JSON.parse(f.json));
    pintar(); cambio();
    if (f.id && txtDe(f.id)) bkPonerCaret(txtDe(f.id), f.pos ?? 'fin');
  }

  /* ---------- pintar ---------- */
  function pintar() {
    cerrarMenu();
    cont.replaceChildren(...raiz.map(nodo), el('div', { class: 'bk-final', onclick: alFinal }));
  }
  function repintar(id, pos) { pintar(); if (id) enfocar(id, pos); }
  function enfocar(id, pos = 'fin') {
    const t = txtDe(id);
    if (t) bkPonerCaret(t, pos);
    else nodoDe(id)?.querySelector('.bk-celda')?.focus();
  }

  function nodo(b) {
    const caja = el('div', { class: `bk bk-${b.t}`, 'data-id': b.id });
    if (b.i) caja.style.marginLeft = `${b.i * 26}px`;
    const mango = el('button', { type: 'button', class: 'bk-mango', draggable: 'true', title: 'Arrastra para mover · clic para opciones', tabindex: '-1' }, '⋮⋮');
    mango.addEventListener('click', e => menuBloque(b, e.currentTarget));
    mango.addEventListener('dragstart', e => { arrastrado = b.id; e.dataTransfer.setData('text/plain', ''); e.dataTransfer.effectAllowed = 'move'; caja.classList.add('bk-moviendo'); });
    mango.addEventListener('dragend', () => { arrastrado = null; caja.classList.remove('bk-moviendo'); limpiarMarcas(); });
    const fila = el('div', { class: 'bk-fila' }, mango);

    if (b.t === 'ul') fila.append(el('span', { class: 'bk-pre' }, ['•', '◦', '▪'][(b.i || 0) % 3]));
    if (b.t === 'ol') fila.append(el('span', { class: 'bk-pre bk-num' }));
    if (b.t === 'todo') {
      fila.append(el('button', {
        type: 'button', class: `bk-check ${b.c ? 'on' : ''}`, role: 'checkbox', 'aria-checked': String(!!b.c), tabindex: '-1',
        onclick: e => { guardarFoto(); b.c = !b.c; caja.classList.toggle('bk-hecho', b.c); e.currentTarget.classList.toggle('on', b.c); cambio(); },
      }, '✓'));
      if (b.c) caja.classList.add('bk-hecho');
    }
    if (b.t === 'toggle') {
      fila.append(el('button', {
        type: 'button', class: `bk-flecha ${b.o ? 'abierto' : ''}`, tabindex: '-1', 'aria-label': b.o ? 'Cerrar' : 'Abrir',
        onclick: () => { b.o = !b.o; repintar(b.id); cambio(); },
      }, '▶'));
    }
    if (b.t === 'callout') {
      fila.append(el('button', {
        type: 'button', class: 'bk-emoji', tabindex: '-1', title: 'Cambiar ícono',
        onclick: () => { const i = BK_EMOJIS_CALLOUT.indexOf(b.e); b.e = BK_EMOJIS_CALLOUT[(i + 1) % BK_EMOJIS_CALLOUT.length]; repintar(b.id); cambio(); },
      }, b.e || '💡'));
    }

    if (BK_CON_TEXTO.has(b.t)) fila.append(campoTexto(b));
    else if (b.t === 'hr') fila.append(el('hr', { class: 'bk-linea' }));
    else if (b.t === 'img') fila.append(b.src ? el('img', { class: 'bk-imagen', src: `/api/imagenes/${b.src}`, alt: '', loading: 'lazy' }) : el('div', { class: 'bk-subiendo' }, '⏳ Subiendo imagen…'));
    else if (b.t === 'table') fila.append(tabla(b));
    caja.append(fila);

    if (b.t === 'toggle' && b.o) {
      const hijos = el('div', { class: 'bk-hijos' }, (b.hijos ||= []).map(nodo));
      if (!b.hijos.length) {
        hijos.append(el('button', {
          type: 'button', class: 'bk-vacio', onclick: () => { guardarFoto(); const n = { id: bkId(), t: 'p', x: '' }; b.hijos.push(n); repintar(n.id); cambio(); },
        }, 'Vacío. Haz clic para escribir dentro.'));
      }
      caja.append(hijos);
    }
    // soltar al arrastrar
    caja.addEventListener('dragover', e => {
      if (!arrastrado || e.target.closest('.bk') !== caja) return;
      e.preventDefault(); e.stopPropagation();
      limpiarMarcas();
      const r = caja.querySelector(':scope > .bk-fila').getBoundingClientRect();
      caja.classList.add(e.clientY < r.top + r.height / 2 ? 'bk-antes' : 'bk-despues');
    });
    caja.addEventListener('drop', e => {
      if (!arrastrado || e.target.closest('.bk') !== caja) return;
      e.preventDefault(); e.stopPropagation();
      mover(arrastrado, b.id, caja.classList.contains('bk-antes') ? 0 : 1);
    });
    return caja;
  }

  function campoTexto(b) {
    const t = el('div', { class: 'bk-txt', contenteditable: 'true', spellcheck: 'true', 'data-ph': BK_PISTA[b.t] || '' });
    if (b.t === 'code') { t.textContent = b.x || ''; t.spellcheck = false; }
    else t.innerHTML = bkLimpiar(b.x);
    t.addEventListener('beforeinput', () => { // agrupa lo que escribes en pasos para ⌘Z
      const ahora = Date.now();
      if (ultimoTexto.id !== b.id || ahora - ultimoTexto.t > 1200) guardarFoto();
      ultimoTexto = { id: b.id, t: ahora };
    });
    t.addEventListener('input', () => alEscribir(b, t));
    t.addEventListener('keydown', e => teclas(e, b, t));
    t.addEventListener('paste', e => pegar(e, b, t));
    t.addEventListener('mousedown', e => { // un link se abre al tocarlo si no estás escribiendo en ese bloque (o con ⌘ + clic)
      const a = e.target.closest('a');
      if (a && (document.activeElement !== t || e.metaKey || e.ctrlKey)) { e.preventDefault(); window.open(a.href, '_blank', 'noopener'); }
    });
    return t;
  }

  /* ---------- tabla ---------- */
  function tabla(b) {
    b.filas ||= [['', ''], ['', '']];
    if (b.cab === undefined) b.cab = true;
    const tbl = el('table', { class: `bk-tabla ${b.cab ? 'con-cab' : ''}` });
    b.filas.forEach((f, r) => tbl.append(el('tr', {}, f.map((celda, c) => {
      const td = el('td', { class: 'bk-celda', contenteditable: 'true' });
      td.innerHTML = bkLimpiar(celda);
      td.addEventListener('beforeinput', () => { // cada celda es su propio paso de ⌘Z
        const ahora = Date.now(), clave = `${b.id}:${r}:${c}`;
        if (ultimoTexto.id !== clave || ahora - ultimoTexto.t > 1200) guardarFoto();
        ultimoTexto = { id: clave, t: ahora };
      });
      td.addEventListener('input', () => { b.filas[r][c] = bkLimpiar(td.innerHTML); cambio(); });
      td.addEventListener('paste', e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); });
      td.addEventListener('keydown', e => {
        const celdas = [...tbl.querySelectorAll('.bk-celda')], k = celdas.indexOf(td);
        if (e.key === 'Tab') {
          e.preventDefault();
          const sig = celdas[k + (e.shiftKey ? -1 : 1)];
          if (sig) bkPonerCaret(sig, 'fin');
          else if (!e.shiftKey) { guardarFoto(); b.filas.push(b.filas[0].map(() => '')); repintar(); celdaDe(b, b.filas.length - 1, 0); cambio(); }
        } else if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          if (r + 1 < b.filas.length) bkPonerCaret(celdas[k + b.filas[0].length], 'fin');
          else { guardarFoto(); b.filas.push(b.filas[0].map(() => '')); repintar(); celdaDe(b, r + 1, c); cambio(); }
        } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault(); e.shiftKey ? volver(rehacer, deshacer) : volver(deshacer, rehacer);
        } else atajosFormato(e);
      });
      return td;
    }))));
    const accion = (txt, titulo, fn) => el('button', { type: 'button', class: 'bk-tabla-btn', title: titulo, tabindex: '-1', onclick: () => { guardarFoto(); fn(); repintar(); cambio(); } }, txt);
    return el('div', { class: 'bk-tabla-caja' }, el('div', { class: 'bk-tabla-scroll' }, tbl), el('div', { class: 'bk-tabla-acc' },
      accion('+ Fila', 'Agregar fila', () => b.filas.push(b.filas[0].map(() => ''))),
      accion('+ Columna', 'Agregar columna', () => b.filas.forEach(f => f.push(''))),
      b.filas.length > 1 ? accion('− Fila', 'Quitar la última fila', () => b.filas.pop()) : null,
      b.filas[0].length > 1 ? accion('− Columna', 'Quitar la última columna', () => b.filas.forEach(f => f.pop())) : null,
      accion(b.cab ? 'Sin encabezado' : 'Con encabezado', 'La primera fila en negrita', () => { b.cab = !b.cab; })));
  }
  function celdaDe(b, r, c) {
    const td = nodoDe(b.id)?.querySelectorAll('tr')[r]?.querySelectorAll('.bk-celda')[c];
    if (td) bkPonerCaret(td, 'fin');
  }

  /* ---------- escribir ---------- */
  function alEscribir(b, t) {
    if (t.innerHTML === '<br>') t.innerHTML = '';
    b.x = b.t === 'code' ? t.textContent : bkLimpiar(t.innerHTML);
    // atajos de Markdown al inicio de un párrafo: "# " → Título 1, "- " → viñeta, etc.
    if (b.t === 'p') {
      const plano = t.textContent.replace(/ /g, ' ');
      const m = plano.match(/^(\S{1,3}) /);
      const pos = bkCaret(t);
      if (m && pos === m[0].length) {
        const atajo = BK_ATAJOS.find(([re]) => re.test(m[1]));
        if (atajo) { quitarInicio(t, m[0].length); b.x = bkLimpiar(t.innerHTML); convertir(b, atajo[1]); return repintar(b.id, 0), cambio(); }
      }
      if (plano === '```') { b.x = ''; convertir(b, 'code'); return repintar(b.id, 0), cambio(); }
      if (plano === '---') { b.x = ''; b.t = 'hr'; return agregarDespues(b, { t: 'p', x: '' }); }
    }
    revisarBarra(b, t);
    cambio();
  }
  function quitarInicio(t, n) { // borra las primeras n letras (el "# " del atajo)
    const w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT);
    while (n > 0 && w.nextNode()) {
      const nodoTxt = w.currentNode, k = Math.min(n, nodoTxt.length);
      nodoTxt.textContent = nodoTxt.textContent.slice(k); n -= k;
    }
  }

  function teclas(e, b, t) {
    if (menu && menu.teclas(e)) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); return e.shiftKey ? volver(rehacer, deshacer) : volver(deshacer, rehacer); }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); return volver(rehacer, deshacer); }
    if (b.t !== 'code' && atajosFormato(e)) return;
    const pos = bkCaret(t), largo = t.textContent.length;
    const sel = getSelection(), vacio = !t.textContent && !t.querySelector('br');

    if (e.key === 'Enter' && !e.isComposing) {
      if (b.t === 'code') {
        if (mod) { e.preventDefault(); return agregarDespues(b, { t: 'p', x: '' }); }
        e.preventDefault(); document.execCommand('insertText', false, '\n'); return;
      }
      if (e.shiftKey) { e.preventDefault(); document.execCommand('insertLineBreak'); return; }
      e.preventDefault();
      guardarFoto();
      if (vacio && (BK_LISTA.has(b.t) || ['quote', 'callout', 'toggle'].includes(b.t))) { // Enter en un ítem vacío = salir de la lista
        if (b.i) b.i--; else convertir(b, 'p');
        return repintar(b.id, 0), cambio();
      }
      if (b.t === 'toggle' && b.o && pos === largo) { // dentro del desplegable
        const n = { id: bkId(), t: 'p', x: '' };
        (b.hijos ||= []).unshift(n);
        return repintar(n.id, 0), cambio();
      }
      const igual = BK_LISTA.has(b.t) ? { t: b.t, i: b.i || 0, ...(b.t === 'todo' ? { c: false } : {}) } : { t: 'p' };
      if (pos === 0 && largo) { // Enter al inicio: bloque vacío arriba, sigues en el mismo
        const { lista, i } = buscar(b.id);
        lista.splice(i, 0, { id: bkId(), ...igual, x: '' });
        return repintar(b.id, 0), cambio();
      }
      const r = sel.getRangeAt(0);
      r.deleteContents();
      const resto = r.cloneRange();
      resto.selectNodeContents(t); resto.setStart(r.endContainer, r.endOffset);
      const tmp = document.createElement('div'); tmp.append(resto.extractContents());
      b.x = bkLimpiar(t.innerHTML);
      return agregarDespues(b, { ...igual, x: bkLimpiar(tmp.innerHTML) }, 0);
    }

    if (e.key === 'Backspace' && pos === 0 && sel.isCollapsed) {
      if (b.t !== 'p') { // primero se vuelve texto normal (como en Notion)
        e.preventDefault(); guardarFoto();
        if (b.i) b.i--; else convertir(b, 'p');
        return repintar(b.id, 0), cambio();
      }
      const { lista, i, padre } = buscar(b.id);
      const todos = editables(), k = todos.indexOf(t);
      if (i === 0 && padre) { // primer bloque dentro de un desplegable
        e.preventDefault(); guardarFoto();
        lista.splice(i, 1);
        if (b.x) { const p = buscar(padre.id); p.lista.splice(p.i + 1, 0, b); return repintar(b.id, 0), cambio(); }
        return repintar(padre.id), cambio();
      }
      const ant = lista[i - 1];
      if (ant && !BK_CON_TEXTO.has(ant.t)) { // arriba hay imagen, tabla o línea: si este está vacío, se va
        e.preventDefault();
        if (!b.x) { guardarFoto(); lista.splice(i, 1); repintar(); const p = todos[k - 1]; if (p) enfocar(idDe(p)); cambio(); }
        return;
      }
      const prevTxt = todos[k - 1];
      if (!prevTxt) return;
      e.preventDefault(); guardarFoto();
      const prev = buscar(idDe(prevTxt)).b;
      const largoAntes = prevTxt.textContent.length;
      if (prev.t === 'code') prev.x = (prev.x || '') + (document.createRange().createContextualFragment(b.x || '').textContent);
      else prev.x = bkLimpiar((prev.x || '') + (b.x || ''));
      lista.splice(i, 1);
      if (b.hijos?.length) lista.splice(i, 0, ...b.hijos);
      return repintar(prev.id, largoAntes), cambio();
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      if (b.t === 'code') { document.execCommand('insertText', false, '  '); return; }
      if (!BK_LISTA.has(b.t)) return;
      const { lista, i } = buscar(b.id);
      const tope = i > 0 && BK_LISTA.has(lista[i - 1].t) ? (lista[i - 1].i || 0) + 1 : 0;
      const nuevo = e.shiftKey ? Math.max(0, (b.i || 0) - 1) : Math.min(4, tope, (b.i || 0) + 1);
      if (nuevo !== (b.i || 0)) { guardarFoto(); b.i = nuevo; repintar(b.id, pos); cambio(); }
      return;
    }

    // flechas: pasar al bloque de arriba / abajo
    const todos = editables(), k = todos.indexOf(t);
    const ir = (d, donde) => { const s = todos[k + d]; if (s) { e.preventDefault(); bkPonerCaret(s, donde); } };
    if (e.key === 'ArrowUp' && !e.shiftKey && bkLineaDelCaret(t, 'primera')) ir(-1, 'fin');
    else if (e.key === 'ArrowDown' && !e.shiftKey && bkLineaDelCaret(t, 'ultima')) ir(1, 0);
    else if (e.key === 'ArrowLeft' && pos === 0 && sel.isCollapsed) ir(-1, 'fin');
    else if (e.key === 'ArrowRight' && pos === largo && sel.isCollapsed) ir(1, 0);
  }

  // ⌘B negrita · ⌘I cursiva · ⌘U subrayado · ⇧⌘S tachado · ⌘E código · ⌘K link
  function atajosFormato(e) {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return false;
    const k = e.key.toLowerCase();
    if (k === 'b' || k === 'i' || k === 'u') { e.preventDefault(); document.execCommand({ b: 'bold', i: 'italic', u: 'underline' }[k]); return true; }
    if (k === 's' && e.shiftKey) { e.preventDefault(); document.execCommand('strikeThrough'); return true; }
    if (k === 'e') { e.preventDefault(); envolverCodigo(); return true; }
    if (k === 'k') { e.preventDefault(); ponerLink(); return true; }
    return false;
  }
  function envolverCodigo() {
    const sel = getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return;
    document.execCommand('insertHTML', false, `<code>${bkEsc(sel.toString())}</code>`);
  }
  function ponerLink() {
    const sel = getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return;
    const r = sel.getRangeAt(0).cloneRange();
    const url = prompt('Link:', 'https://');
    if (!url || url === 'https://') return;
    r.startContainer.parentElement?.closest('[contenteditable]')?.focus();
    sel.removeAllRanges(); sel.addRange(r);
    document.execCommand('createLink', false, /^(https?:|mailto:)/i.test(url) ? url : `https://${url}`);
  }

  /* ---------- pegar ---------- */
  async function pegar(e, b, t) {
    const archivo = [...(e.clipboardData.files || [])].find(f => f.type.startsWith('image/'));
    if (archivo) { e.preventDefault(); return insertarImagen(b, archivo); }
    e.preventDefault();
    const texto = e.clipboardData.getData('text/plain').replace(/\r/g, '');
    if (!texto) return;
    const sel = getSelection();
    const esUrl = /^https?:\/\/\S+$/.test(texto.trim());
    if (b.t === 'code') { document.execCommand('insertText', false, texto); return; }
    if (esUrl) {
      if (!sel.isCollapsed) document.execCommand('createLink', false, texto.trim());
      else document.execCommand('insertHTML', false, `<a href="${bkEsc(texto.trim())}">${bkEsc(texto.trim())}</a>&nbsp;`);
      return;
    }
    const lineas = texto.split('\n');
    document.execCommand('insertText', false, lineas.shift());
    if (!lineas.length) return;
    // varias líneas → un bloque por línea (respeta "- ", "1. ", "# ", "[ ] ")
    guardarFoto();
    b.x = bkLimpiar(t.innerHTML);
    const { lista, i } = buscar(b.id);
    const nuevos = lineas.filter((l, k) => l.trim() || k < lineas.length - 1).map(l => {
      const m = l.match(/^(\s*)(#{1,3}|[-*]|\d+[.)]|- \[[ x]\]|\[[ x]?\])\s+(.*)$/);
      if (!m) return { id: bkId(), t: 'p', x: bkEsc(l) };
      const [, esp, marca, resto] = m, i2 = Math.min(4, Math.floor(esp.length / 2));
      if (marca.startsWith('#')) return { id: bkId(), t: `h${marca.length}`, x: bkEsc(resto) };
      if (marca.includes('[')) return { id: bkId(), t: 'todo', c: /x/.test(marca), i: i2, x: bkEsc(resto) };
      return { id: bkId(), t: /\d/.test(marca) ? 'ol' : 'ul', i: i2, x: bkEsc(resto) };
    });
    lista.splice(i + 1, 0, ...nuevos);
    repintar(nuevos.length ? nuevos[nuevos.length - 1].id : b.id);
    cambio();
  }

  /* ---------- imágenes ---------- */
  function elegirImagen(b) {
    const inp = el('input', { type: 'file', accept: 'image/*' });
    inp.addEventListener('change', () => inp.files[0] && insertarImagen(b, inp.files[0], true));
    inp.click();
  }
  async function insertarImagen(b, archivo, reemplazar = false) {
    guardarFoto();
    const img = { id: bkId(), t: 'img', src: null };
    const { lista, i } = buscar(b.id);
    if (reemplazar || (b.t === 'p' && !b.x)) lista.splice(i, 1, img); else lista.splice(i + 1, 0, img);
    const sig = buscar(img.id);
    if (!sig.lista[sig.i + 1]) sig.lista.push({ id: bkId(), t: 'p', x: '' });
    repintar();
    try {
      img.src = await bkSubirImagen(archivo);
      estado('Imagen subida ✓');
    } catch (err) {
      console.warn(err);
      const r = buscar(img.id); if (r) r.lista.splice(r.i, 1);
      estado('⚠️ No se subió la imagen');
    }
    pintar(); cambio();
  }
  // arrastrar una foto desde el Finder al editor
  cont.addEventListener('dragover', e => { if (!arrastrado && [...e.dataTransfer.items].some(i => i.kind === 'file')) e.preventDefault(); });
  cont.addEventListener('drop', e => {
    const f = [...(e.dataTransfer?.files || [])].find(x => x.type.startsWith('image/'));
    if (!f || arrastrado) return;
    e.preventDefault();
    const id = idDe(e.target) || raiz[raiz.length - 1].id;
    insertarImagen(buscar(id).b, f);
  });

  /* ---------- operaciones ---------- */
  function convertir(b, t) {
    const antes = b.t;
    if (antes === t) return;
    if (antes === 'code' && t !== 'code') b.x = bkEsc(b.x || '').replace(/\n/g, '<br>');
    if (t === 'code' && antes !== 'code') b.x = document.createRange().createContextualFragment((b.x || '').replace(/<br>/g, '\n')).textContent;
    if (antes === 'toggle' && t !== 'toggle' && b.hijos?.length) { // sus bloques salen y quedan debajo
      const { lista, i } = buscar(b.id);
      lista.splice(i + 1, 0, ...b.hijos);
    }
    b.t = t;
    if (!BK_LISTA.has(t)) delete b.i;
    if (t !== 'todo') delete b.c;
    if (t !== 'toggle') { delete b.hijos; delete b.o; } else { b.hijos ||= []; b.o = true; }
    if (t === 'callout') b.e ||= '💡'; else delete b.e;
  }
  function agregarDespues(b, nuevo, pos = 'fin') {
    nuevo.id ||= bkId();
    const { lista, i } = buscar(b.id);
    lista.splice(i + 1, 0, nuevo);
    repintar(nuevo.id, pos);
    cambio();
    return nuevo;
  }
  function mover(id, destinoId, despues) {
    if (id === destinoId) return;
    const origen = buscar(id);
    if (!origen || buscar(destinoId, [origen.b])) return; // no se mete dentro de sí mismo
    guardarFoto();
    origen.lista.splice(origen.i, 1);
    const d = buscar(destinoId);
    d.lista.splice(d.i + despues, 0, origen.b);
    repintar(id); cambio();
  }
  function limpiarMarcas() { cont.querySelectorAll('.bk-antes, .bk-despues').forEach(n => n.classList.remove('bk-antes', 'bk-despues')); }
  function alFinal() { // clic debajo del último bloque: escribir ahí
    const ult = raiz[raiz.length - 1];
    if (ult && ult.t === 'p' && !ult.x) return enfocar(ult.id);
    guardarFoto();
    const n = { id: bkId(), t: 'p', x: '' };
    raiz.push(n); repintar(n.id); cambio();
  }

  /* ---------- menús ---------- */
  function cerrarMenu() { if (menu) { menu.nodo.remove(); menu = null; } }
  document.addEventListener('mousedown', e => { if (menu && !menu.nodo.contains(e.target)) cerrarMenu(); }, { signal: fin.signal });

  // Menú flotante con lista navegable por teclado. items: [{ ico, nom, accion }]
  function abrirMenu(items, ancla, { titulo = null, alTeclear = null } = {}) {
    cerrarMenu();
    let sel = 0;
    const nodoMenu = el('div', { class: 'bk-menu', role: 'listbox' });
    const pintarItems = lista => {
      sel = Math.min(sel, Math.max(0, lista.length - 1));
      nodoMenu.replaceChildren(titulo ? el('div', { class: 'bk-menu-tit' }, titulo) : '',
        ...(lista.length ? lista.map((it, k) => el('button', {
          type: 'button', class: `bk-menu-it ${k === sel ? 'on' : ''}`, role: 'option',
          onmousedown: e => e.preventDefault(), onclick: () => { cerrarMenu(); it.accion(); },
          onmouseenter: () => { sel = k; nodoMenu.querySelectorAll('.bk-menu-it').forEach((n, j) => n.classList.toggle('on', j === k)); },
        }, el('span', { class: 'bk-menu-ico' }, it.ico), it.nom)) : [el('div', { class: 'bk-menu-nada' }, 'Nada con ese nombre')]));
      nodoMenu.querySelector('.bk-menu-it.on')?.scrollIntoView({ block: 'nearest' });
    };
    let actuales = items;
    pintarItems(actuales);
    document.body.append(nodoMenu);
    const r = ancla.getBoundingClientRect();
    const alto = Math.min(340, nodoMenu.offsetHeight);
    nodoMenu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 270))}px`;
    nodoMenu.style.top = `${r.bottom + 6 + alto > innerHeight ? Math.max(8, r.top - alto - 6) : r.bottom + 6}px`;
    menu = {
      nodo: nodoMenu,
      filtrar(lista) { actuales = lista; pintarItems(lista); },
      teclas(e) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = actuales.length; if (n) { sel = (sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; pintarItems(actuales); } return true; }
        if (e.key === 'Enter' || (e.key === 'Tab' && actuales.length)) { e.preventDefault(); const it = actuales[sel]; cerrarMenu(); if (it) it.accion(); return true; }
        if (e.key === 'Escape') { e.preventDefault(); cerrarMenu(); return true; }
        return alTeclear ? alTeclear(e) : false;
      },
    };
  }

  // "/" → menú de bloques. Lo que escribes después del "/" filtra la lista.
  function revisarBarra(b, t) {
    if (b.t === 'code') return;
    const sel = getSelection();
    if (!sel.rangeCount || !sel.isCollapsed) return cerrarMenu();
    const nodoTxt = sel.anchorNode, off = sel.anchorOffset;
    const antes = nodoTxt.nodeType === Node.TEXT_NODE ? nodoTxt.textContent.slice(0, off) : '';
    const m = antes.match(/(?:^|\s)\/([\p{L}\d ]{0,20})$/u);
    if (!m || m[1].endsWith('  ')) { if (menu?.barra) cerrarMenu(); return; }
    const q = bkSinTildes(m[1].trim());
    const lista = BK_TIPOS.filter(x => !q || bkSinTildes(`${x.nom} ${x.claves}`).includes(q)).map(x => ({
      ico: x.ico, nom: x.nom,
      accion: () => {
        // borra "/loque escribiste" y aplica el bloque
        const r = document.createRange();
        r.setStart(nodoTxt, off - m[1].length - 1); r.setEnd(nodoTxt, off);
        r.deleteContents();
        aplicarTipo(b, t, x.t);
      },
    }));
    if (menu?.barra) return menu.filtrar(lista);
    const sel0 = sel.getRangeAt(0).getBoundingClientRect();
    const ancla = sel0.width || sel0.height ? { getBoundingClientRect: () => sel0 } : t;
    abrirMenu(lista, ancla, { titulo: 'Bloques' });
    menu.barra = true;
  }
  function aplicarTipo(b, t, tipo) {
    guardarFoto();
    b.x = b.t === 'code' ? t.textContent : bkLimpiar(t.innerHTML);
    const vacio = !t.textContent.trim();
    if (tipo === 'img') return elegirImagen(vacio ? b : agregarDespues(b, { t: 'p', x: '' }));
    if (tipo === 'hr' || tipo === 'table') {
      const nuevo = { id: bkId(), t: tipo, ...(tipo === 'table' ? { filas: [['', ''], ['', '']], cab: true } : {}) };
      const { lista, i } = buscar(b.id);
      if (vacio) lista.splice(i, 1, nuevo); else lista.splice(i + 1, 0, nuevo);
      const d = buscar(nuevo.id);
      const sig = { id: bkId(), t: 'p', x: '' };
      if (!d.lista[d.i + 1] || tipo === 'hr') d.lista.splice(d.i + 1, 0, sig);
      repintar();
      if (tipo === 'table') celdaDe(nuevo, 0, 0); else enfocar(sig.id, 0);
      return cambio();
    }
    if (vacio || b.t === 'p') { convertir(b, tipo); repintar(b.id); }
    else agregarDespues(b, { t: tipo, x: '', ...(tipo === 'toggle' ? { hijos: [], o: true } : {}), ...(tipo === 'callout' ? { e: '💡' } : {}) });
    cambio();
  }

  // ⋮⋮ → opciones del bloque
  function menuBloque(b, ancla) {
    const { lista, i } = buscar(b.id);
    const items = [
      { ico: '🗑️', nom: 'Borrar', accion: () => { guardarFoto(); lista.splice(i, 1); if (!raiz.length) raiz.push({ id: bkId(), t: 'p', x: '' }); pintar(); cambio(); aviso('🗑️ Bloque borrado', 'Deshacer', () => volver(deshacer, rehacer)); } },
      { ico: '⧉', nom: 'Duplicar', accion: () => { guardarFoto(); const copia = JSON.parse(JSON.stringify(b)); const nuevosIds = x => { x.id = bkId(); (x.hijos || []).forEach(nuevosIds); }; nuevosIds(copia); lista.splice(i + 1, 0, copia); repintar(copia.id); cambio(); } },
      i > 0 ? { ico: '↑', nom: 'Subir', accion: () => { guardarFoto(); lista.splice(i - 1, 0, lista.splice(i, 1)[0]); repintar(b.id); cambio(); } } : null,
      i < lista.length - 1 ? { ico: '↓', nom: 'Bajar', accion: () => { guardarFoto(); lista.splice(i + 1, 0, lista.splice(i, 1)[0]); repintar(b.id); cambio(); } } : null,
    ].filter(Boolean);
    if (BK_CON_TEXTO.has(b.t)) {
      items.push(...BK_TIPOS.filter(x => BK_CON_TEXTO.has(x.t) && x.t !== b.t).map(x => ({
        ico: x.ico, nom: `Convertir en ${x.nom.toLowerCase()}`,
        accion: () => { guardarFoto(); convertir(b, x.t); repintar(b.id); cambio(); },
      })));
    }
    abrirMenu(items, ancla);
  }

  pintar();
  return {
    bloques: raiz,
    enfocar: (pos = 0) => { const t = editables()[0]; if (t) bkPonerCaret(t, pos); },
    cerrarMenu,
    destruir: () => { cerrarMenu(); fin.abort(); },
  };
}
