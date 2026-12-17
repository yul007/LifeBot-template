"""LifeBot · recordatorios en el iPhone (notificaciones "Web Push").

Cómo funciona:
  1. El celular, al tocar 🔔, le pide permiso a iOS y nos manda su "dirección" (suscripción) → tabla push_subs.
  2. Un vigilante revisa cada minuto qué toca avisar (ver `que_avisar`) y lo manda cifrado a esa dirección.
     Apple lo entrega aunque LifeBot esté cerrado. Cada aviso se anota en push_enviados para no repetirlo.
  3. Las llaves VAPID (identifican a este servidor ante Apple) se crean solas en data/vapid.json.

Usa la librería `cryptography` (viene instalada en Linux Mint). Si no está, LifeBot funciona igual, sin avisos.
"""
import base64
import json
import os
import threading
import time
import urllib.error
import urllib.request
from contextlib import closing
from datetime import date, datetime, timedelta
from urllib.parse import urlparse

import recursos as R
from db import DB_PATH, conectar

try:
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF
    DISPONIBLE = True
except ImportError:
    DISPONIBLE = False

LLAVES = DB_PATH.parent / "vapid.json"
VENTANA = timedelta(minutes=15)  # si el servidor estuvo apagado, avisa hasta 15 min tarde; más tarde ya no
ENTREGAS = ("prueba", "deber", "proyecto")


# ---------- utilidades ----------
def b64(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def de_b64(s):
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def _hkdf(salt, ikm, info, n):
    return HKDF(algorithm=hashes.SHA256(), length=n, salt=salt, info=info).derive(ikm)


def _punto(llave_publica):
    return llave_publica.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


_cache = None
def llaves():
    """(llave privada, llave pública en base64url). Se crean la primera vez."""
    global _cache
    if _cache:
        return _cache
    if LLAVES.exists():
        d = json.loads(LLAVES.read_text())
        privada = ec.derive_private_key(int.from_bytes(de_b64(d["privada"]), "big"), ec.SECP256R1())
    else:
        privada = ec.generate_private_key(ec.SECP256R1())
        LLAVES.write_text(json.dumps({"privada": b64(privada.private_numbers().private_value.to_bytes(32, "big"))}))
        os.chmod(LLAVES, 0o600)
    _cache = (privada, b64(_punto(privada.public_key())))
    return _cache


# ---------- cifrar y mandar (RFC 8291 + RFC 8292) ----------
def _cifrar(texto, p256dh, auth):
    ua_publica = de_b64(p256dh)
    efimera = ec.generate_private_key(ec.SECP256R1())
    as_publica = _punto(efimera.public_key())
    secreto = efimera.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_publica))
    ikm = _hkdf(de_b64(auth), secreto, b"WebPush: info\x00" + ua_publica + as_publica, 32)
    sal = os.urandom(16)
    cek = _hkdf(sal, ikm, b"Content-Encoding: aes128gcm\x00", 16)
    nonce = _hkdf(sal, ikm, b"Content-Encoding: nonce\x00", 12)
    cifrado = AESGCM(cek).encrypt(nonce, texto + b"\x02", None)
    return sal + (4096).to_bytes(4, "big") + bytes([len(as_publica)]) + as_publica + cifrado


def _jwt(endpoint):
    privada, publica = llaves()
    u = urlparse(endpoint)
    cab = b64(json.dumps({"typ": "JWT", "alg": "ES256"}).encode())
    datos = b64(json.dumps({"aud": f"{u.scheme}://{u.netloc}", "exp": int(time.time()) + 12 * 3600,
                            "sub": "mailto:lifebot@example.com"}).encode())
    firma_der = privada.sign(f"{cab}.{datos}".encode(), ec.ECDSA(hashes.SHA256()))
    r, s = decode_dss_signature(firma_der)
    return f"{cab}.{datos}.{b64(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}", publica


def enviar(sub, titulo, cuerpo="", url="/", etiqueta=None):
    """Manda un aviso a un dispositivo. Devuelve el código HTTP (201 = entregado al servicio de Apple)."""
    carga = json.dumps({"title": titulo, "body": cuerpo, "url": url, "tag": etiqueta}, ensure_ascii=False).encode()
    jwt, publica = _jwt(sub["endpoint"])
    req = urllib.request.Request(sub["endpoint"], data=_cifrar(carga, sub["p256dh"], sub["auth"]), method="POST", headers={
        "Authorization": f"vapid t={jwt}, k={publica}", "TTL": "86400", "Urgency": "high",
        "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
    })
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status
    except urllib.error.HTTPError as e:
        print(f"⚠️ push {e.code}: {e.read()[:200]!r}", flush=True)
        return e.code
    except OSError as e:
        print(f"⚠️ push sin conexión: {e}", flush=True)
        return 0


def enviar_a_todos(con, titulo, cuerpo="", url="/", etiqueta=None, solo=None):
    """A todos los dispositivos suscritos (o solo a `solo` = endpoint). Borra los que ya no existen."""
    subs = con.execute("SELECT endpoint, p256dh, auth FROM push_subs" + (" WHERE endpoint = ?" if solo else ""),
                       (solo,) if solo else ()).fetchall()
    ok = 0
    for s in subs:
        codigo = enviar(dict(s), titulo, cuerpo, url, etiqueta)
        if codigo in (404, 410):  # el permiso se quitó o la app se borró
            con.execute("DELETE FROM push_subs WHERE endpoint = ?", (s["endpoint"],))
        ok += 200 <= codigo < 300
    return ok


# ---------- qué avisar ----------
def _hora_bonita(h):
    hh, mm = map(int, h.split(":"))
    return f"{(hh % 12) or 12}{':%02d' % mm if mm else ''} {'AM' if hh < 12 else 'PM'}"


def que_avisar(con, ahora):
    """Lista de (clave única, cuándo, título, cuerpo). Las reglas:
    - Pruebas / deberes / proyectos de la U: la víspera a las 8 PM y el mismo día
      (1 hora antes si tienen hora; si no, a las 7:30 AM).
    - Otras tareas con hora y eventos (no la rutina gris): 15 min antes."""
    hoy = ahora.date()
    items = R.calendario(con, hoy.isoformat(), (hoy + timedelta(days=1)).isoformat())
    avisos = []
    en = lambda f, h: datetime.combine(date.fromisoformat(f), datetime.strptime(h, "%H:%M").time())
    for i in items:
        if i.get("hecha") or i["fuente"] == "clase" or i.get("color") == "gris":
            continue
        cuando_h = f" · {_hora_bonita(i['inicio'])}" if i.get("inicio") else ""
        de_clase = i.get("clase") or ""
        if i["fuente"] == "tarea" and i.get("area") == "universidad" and i.get("tipo") in ENTREGAS:
            vispera = en(i["fecha"], "20:00") - timedelta(days=1)
            avisos.append((f"vispera:{i['id']}:{i['fecha']}", vispera, f"📝 Mañana: {i['titulo']}", f"{de_clase}{cuando_h}".strip(" ·")))
            if i.get("inicio"):
                avisos.append((f"dia:{i['id']}:{i['fecha']}:{i['inicio']}", en(i["fecha"], i["inicio"]) - timedelta(hours=1),
                               f"⏰ En 1 hora: {i['titulo']}", de_clase))
            else:
                avisos.append((f"dia:{i['id']}:{i['fecha']}", en(i["fecha"], "07:30"), f"🔥 Hoy se entrega: {i['titulo']}", de_clase))
        elif i.get("inicio"):
            avisos.append((f"pronto:{i['id']}:{i['fecha']}:{i['inicio']}", en(i["fecha"], i["inicio"]) - timedelta(minutes=15),
                           f"⏰ En 15 min: {i['titulo']}", _hora_bonita(i["inicio"])))
    return avisos


def revisar(ahora=None):
    """Manda lo que toca ahora y no se ha mandado. Lo corre el vigilante cada minuto."""
    ahora = ahora or datetime.now()
    with closing(conectar()) as con, con:
        if not con.execute("SELECT 1 FROM push_subs LIMIT 1").fetchone():
            return 0
        mandados = 0
        for clave, cuando, titulo, cuerpo in que_avisar(con, ahora):
            if not (cuando <= ahora < cuando + VENTANA):
                continue
            if con.execute("SELECT 1 FROM push_enviados WHERE clave = ?", (clave,)).fetchone():
                continue
            con.execute("INSERT INTO push_enviados (clave, enviada) VALUES (?, ?)", (clave, ahora.isoformat(timespec="seconds")))
            mandados += enviar_a_todos(con, titulo, cuerpo, "/#tareas/todo", clave)
        con.execute("DELETE FROM push_enviados WHERE enviada < ?", ((ahora - timedelta(days=30)).isoformat(),))
        return mandados


def iniciar_vigilante():
    if not DISPONIBLE:
        print("ℹ️ Sin la librería cryptography: los recordatorios del iPhone están apagados.", flush=True)
        return
    llaves()

    def bucle():
        while True:
            try:
                revisar()
            except Exception as e:  # un error no debe apagar los avisos para siempre
                print(f"⚠️ recordatorios: {e!r}", flush=True)
            time.sleep(60 - datetime.now().second + 1)  # al inicio de cada minuto

    threading.Thread(target=bucle, name="recordatorios", daemon=True).start()
