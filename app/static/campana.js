'use strict';
/* LifeBot · 🔔 recordatorios en el iPhone (y en la compu, si el navegador puede).
   El botón 🔔/🔕 está arriba en Mi día y en Tareas. Al activarlo:
   iOS pide permiso → el celular nos da su "dirección" → se guarda en el servidor (push.py),
   que desde ahí manda los avisos aunque LifeBot esté cerrado.
   En iPhone solo funciona abriendo LifeBot desde su ícono en la pantalla de inicio. */

const PUEDE_AVISAR = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const ES_IPHONE = /iPhone|iPad|iPod/.test(navigator.userAgent);
const EN_PANTALLA_INICIO = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(e => console.warn('sw', e));

async function suscripcionActual() {
  if (!PUEDE_AVISAR || Notification.permission !== 'granted') return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

async function pintarCampanas() {
  let activa = false;
  try {
    const sub = await suscripcionActual();
    if (sub) activa = (await api('/api/push/estado', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) })).activo;
  } catch { /* sin servidor: queda en 🔕 */ }
  document.querySelectorAll('.cmp-btn').forEach(b => {
    b.textContent = activa ? '🔔' : '🔕';
    b.title = activa ? 'Recordatorios activados' : 'Activar recordatorios';
    b.classList.toggle('cmp-on', activa);
  });
  return activa;
}

const REGLAS = [
  '📝 Pruebas, deberes y proyectos: la noche antes (8 PM) y el mismo día (1 h antes, o 7:30 AM si no tienen hora)',
  '⏰ Tareas con hora y eventos: 15 min antes',
];

function ventanaCampana(titulo, texto, botones = [], conReglas = true) {
  const modal = $('#modal');
  modal.style.setProperty('--c', '#C9A7FF');
  modal.replaceChildren(...[ // (los null se saltan)
    el('div', { class: 'm-cab' }, el('span'), el('div', { class: 'm-ico' }, '🔔'),
      el('button', { type: 'button', class: 'm-btn', 'aria-label': 'Cerrar', onclick: cerrarModal }, '×')),
    el('h3', { class: 'm-tit' }, titulo),
    texto ? el('p', { class: 'm-txt' }, texto) : null,
    conReglas ? el('div', { class: 'm-caja' }, el('div', { class: 'm-etq' }, 'Te aviso de'),
      el('ul', { class: 'dif-lista' }, REGLAS.map(r => el('li', {}, r)))) : null,
    ...botones].filter(x => x != null));
  if (!modal.open) modal.showModal();
}

async function abrirCampana() {
  if (!PUEDE_AVISAR) {
    return ventanaCampana('Ábrela desde tu pantalla de inicio',
      ES_IPHONE && !EN_PANTALLA_INICIO
        ? 'En el iPhone los avisos solo funcionan si abres LifeBot desde su ícono en la pantalla de inicio (no desde Safari). Ábrela ahí y toca 🔕.'
        : 'Este navegador no puede recibir avisos. Usa LifeBot desde el ícono de tu iPhone.', [], false);
  }
  if (Notification.permission === 'denied') {
    return ventanaCampana('Los avisos están bloqueados',
      ES_IPHONE ? 'Ve a Ajustes → Notificaciones → LifeBot y activa "Permitir notificaciones". Luego vuelve y toca 🔕.'
        : 'Permite las notificaciones de este sitio en los ajustes del navegador y vuelve a tocar 🔕.', [], false);
  }
  const activa = await pintarCampanas();
  if (activa) {
    return ventanaCampana('Recordatorios activados', 'En este dispositivo ✨', [
      el('button', { type: 'button', class: 'm-grande', onclick: probarAviso }, '📨 Mandarme uno de prueba'),
      el('button', { type: 'button', class: 'm-link', onclick: desactivarAvisos }, 'Desactivar en este dispositivo'),
    ]);
  }
  ventanaCampana('¿Activo tus recordatorios?', 'Te llegan al celular aunque LifeBot esté cerrado.', [
    el('button', { type: 'button', class: 'm-grande', onclick: activarAvisos }, '🔔 Sí, activar'),
  ]);
}

async function activarAvisos() {
  // iOS exige pedir el permiso justo al tocar el botón (antes de cualquier espera).
  const permiso = await Notification.requestPermission();
  if (permiso !== 'granted') return abrirCampana();
  try {
    const { clave, disponible } = await api('/api/push/clave');
    if (!disponible) throw new Error('el servidor no tiene recordatorios');
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription())
      || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: deB64(clave) });
    await api('/api/push/suscribir', { method: 'POST', body: JSON.stringify(sub.toJSON()) });
    await pintarCampanas();
    await probarAviso();
  } catch (e) {
    console.warn(e);
    ventanaCampana('No se pudo activar', `⚠️ ${e.message || e}`, [], false);
  }
}

async function probarAviso() {
  const sub = await suscripcionActual();
  if (!sub) return abrirCampana();
  const { enviados } = await api('/api/push/probar', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) });
  ventanaCampana(enviados ? '¡Listo! Te mandé uno de prueba' : 'No llegó la prueba',
    enviados ? 'Debería aparecerte en unos segundos 💜' : 'El servidor no pudo entregarlo. Vuelve a intentarlo en un rato.');
}

async function desactivarAvisos() {
  const sub = await suscripcionActual();
  if (sub) {
    await api('/api/push/quitar', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
    await sub.unsubscribe();
  }
  cerrarModal();
  pintarCampanas();
  aviso('🔕 Recordatorios desactivados en este dispositivo');
}

function deB64(s) {
  const b = atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(b, c => c.charCodeAt(0));
}

document.querySelectorAll('.cmp-btn').forEach(b => b.addEventListener('click', abrirCampana));
pintarCampanas();
