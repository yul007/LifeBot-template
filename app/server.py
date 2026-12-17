#!/usr/bin/env python3
"""LifeBot: servidor (formulario diario + tareas, calendario y universidad).

Solo usa la librería estándar de Python (nada que instalar).
  db.py        → base de datos y migraciones
  recursos.py  → tareas, clases, notas, eventos, calendario y /api/ayuda
  server.py    → este archivo: recibe las peticiones HTTP y las reparte
"""
import json
import os
import socket
import sqlite3
from contextlib import closing
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import notas_md
import push
import recursos as R
from db import conectar, migrar

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "static"
PORT = int(os.environ.get("LIFEBOT_PORT", "8000"))
# En el servidor se usa 127.0.0.1: así solo se entra por Tailscale (privado), no por el Wi-Fi de la casa.
HOST = os.environ.get("LIFEBOT_HOST", "0.0.0.0")
MAX_BODY = 1_000_000          # una página larga de notas cabe de sobra
MAX_IMG = 6_000_000           # fotos de las notas (el navegador ya las achica antes de subirlas)
TIPOS_IMG = {"image/jpeg", "image/png", "image/webp", "image/gif"}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(STATIC), **kwargs)

    def log_message(self, *args):
        pass  # consola limpia: lo normal no se anota

    def log_request(self, code="-", size="-"):
        # Solo se anotan los errores (sale en: journalctl --user -u lifebot)
        if str(code).isdigit() and int(code) >= 400:
            print(f"⚠️ {code} {self.command} {self.path}", flush=True)

    def end_headers(self):
        # Las imágenes de las notas nunca cambian (cada una tiene su id): esas sí se guardan en el navegador.
        self.send_header("Cache-Control", getattr(self, "_cache", None) or "no-cache")
        self._cache = None
        super().end_headers()

    # ---------- utilidades ----------
    def _json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _leer_body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > MAX_BODY:
            raise ValueError("cuerpo demasiado grande")
        data = json.loads(self.rfile.read(n) or b"{}")
        if not isinstance(data, dict):
            raise ValueError("se esperaba un objeto JSON")
        return data

    # ---------- rutas ----------
    def do_GET(self):
        url = urlparse(self.path)
        if url.path.startswith("/api/"):
            return self._api("GET", url)
        return super().do_GET()

    def do_PUT(self):
        self._solo_api("PUT")

    def do_POST(self):
        self._solo_api("POST")

    def do_PATCH(self):
        self._solo_api("PATCH")

    def do_DELETE(self):
        self._solo_api("DELETE")

    def _solo_api(self, metodo):
        url = urlparse(self.path)
        if url.path.startswith("/api/"):
            return self._api(metodo, url)
        self.send_error(405)

    def _api(self, metodo, url):
        partes = url.path.strip("/").split("/")[1:]  # sin "api"
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        try:
            with closing(conectar()) as con, con:
                # /api/dia/2026-12-04  (formulario diario)
                if len(partes) == 2 and partes[0] == "dia" and R.FECHA.match(partes[1]):
                    return self._dia(con, metodo, partes[1])

                # /api/dias?desde=2026-12-01&hasta=2026-12-31
                if partes == ["dias"] and metodo == "GET":
                    filas = con.execute(
                        "SELECT fecha, datos FROM dias WHERE fecha BETWEEN ? AND ? ORDER BY fecha",
                        (q.get("desde", "0000-00-00"), q.get("hasta", "9999-99-99"))).fetchall()
                    return self._json([{"fecha": f, "datos": json.loads(d)} for f, d in filas])

                # /api/ajustes
                if partes == ["ajustes"]:
                    if metodo == "PUT":
                        for clave, valor in self._leer_body().items():
                            con.execute(
                                "INSERT INTO ajustes (clave, valor) VALUES (?, ?) "
                                "ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor",
                                (clave, json.dumps(valor, ensure_ascii=False)))
                    filas = con.execute("SELECT clave, valor FROM ajustes").fetchall()
                    return self._json({c: json.loads(v) for c, v in filas})

                # /api/calendario?desde=&hasta=   ·   /api/ayuda (para el cerebro IA)
                if partes == ["calendario"] and metodo == "GET":
                    return self._json(R.calendario(con, q.get("desde", ""), q.get("hasta", "")))
                if partes == ["ayuda"] and metodo == "GET":
                    return self._json(R.ayuda())

                # /api/imagenes  ·  /api/imagenes/<id>  (fotos de 📚 Notas)
                if partes and partes[0] == "imagenes":
                    return self._imagen(con, metodo, partes[1:])

                # /api/push/...  (recordatorios en el iPhone)
                if partes and partes[0] == "push":
                    return self._push(con, metodo, partes[1:])

                # /api/<recurso>  ·  /api/<recurso>/<id>
                if partes and partes[0] in R.RECURSOS:
                    return self._recurso(con, metodo, partes[0], partes[1:], q)

            return self._json({"error": "ruta no encontrada"}, 404)
        except (ValueError, json.JSONDecodeError) as e:  # R.Invalido también es ValueError
            return self._json({"error": str(e)}, 400)

    def _imagen(self, con, metodo, resto):
        if not resto and metodo == "POST":
            tipo = (self.headers.get("Content-Type") or "").split(";")[0].strip()
            if tipo not in TIPOS_IMG:
                raise ValueError("imagen: solo jpg, png, webp o gif")
            n = int(self.headers.get("Content-Length") or 0)
            if not 0 < n <= MAX_IMG:
                raise ValueError("imagen: máximo 6 MB")
            cur = con.execute("INSERT INTO imagenes (tipo, datos, creada) VALUES (?, ?, ?)",
                              (tipo, sqlite3.Binary(self.rfile.read(n)), R.ahora()))
            return self._json({"id": cur.lastrowid, "url": f"/api/imagenes/{cur.lastrowid}"}, 201)
        if len(resto) == 1 and resto[0].isdigit() and metodo == "GET":
            f = con.execute("SELECT tipo, datos FROM imagenes WHERE id = ?", (int(resto[0]),)).fetchone()
            if not f:
                return self._json({"error": "no existe"}, 404)
            self.send_response(200)
            self.send_header("Content-Type", f[0])
            self.send_header("Content-Length", str(len(f[1])))
            self._cache = "private, max-age=31536000, immutable"
            self.end_headers()
            self.wfile.write(f[1])
            return None
        return self._json({"error": "ruta no encontrada"}, 404)

    def _push(self, con, metodo, resto):
        if resto == ["clave"] and metodo == "GET":
            return self._json({"disponible": push.DISPONIBLE, "clave": push.llaves()[1] if push.DISPONIBLE else None})
        if not push.DISPONIBLE:
            return self._json({"error": "los recordatorios no están disponibles en este servidor"}, 503)
        body = self._leer_body()
        endpoint = str(body.get("endpoint", ""))
        if not endpoint.startswith("https://"):
            raise ValueError("endpoint: falta la dirección del dispositivo")
        if resto == ["suscribir"] and metodo == "POST":
            llaves_ = body.get("keys") or {}
            if not (llaves_.get("p256dh") and llaves_.get("auth")):
                raise ValueError("keys: faltan p256dh y auth")
            con.execute("INSERT INTO push_subs (endpoint, p256dh, auth, creada) VALUES (?, ?, ?, ?) "
                        "ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth",
                        (endpoint, llaves_["p256dh"], llaves_["auth"], R.ahora()))
            return self._json({"ok": True})
        if resto == ["quitar"] and metodo == "POST":
            con.execute("DELETE FROM push_subs WHERE endpoint = ?", (endpoint,))
            return self._json({"ok": True})
        if resto == ["estado"] and metodo == "POST":
            return self._json({"activo": bool(con.execute("SELECT 1 FROM push_subs WHERE endpoint = ?", (endpoint,)).fetchone())})
        if resto == ["probar"] and metodo == "POST":
            n = push.enviar_a_todos(con, "🔔 ¡Listo! Así te avisaré", "Pruebas, entregas y eventos 💜", "/", "prueba", solo=endpoint)
            return self._json({"enviados": n})
        return self._json({"error": "ruta no encontrada"}, 404)

    def _dia(self, con, metodo, fecha):
        if metodo == "GET":
            fila = con.execute("SELECT datos, actualizado FROM dias WHERE fecha = ?", (fecha,)).fetchone()
            return self._json({"fecha": fecha, "datos": json.loads(fila[0]) if fila else {},
                               "actualizado": fila[1] if fila else None})
        datos = self._leer_body()
        if not datos:
            con.execute("DELETE FROM dias WHERE fecha = ?", (fecha,))
        else:
            con.execute(
                "INSERT INTO dias (fecha, datos, actualizado) VALUES (?, ?, ?) "
                "ON CONFLICT(fecha) DO UPDATE SET datos = excluded.datos, actualizado = excluded.actualizado",
                (fecha, json.dumps(datos, ensure_ascii=False), datetime.now().isoformat(timespec="seconds")))
        return self._json({"ok": True})

    def _recurso(self, con, metodo, nombre, resto, q):
        if not resto:
            if metodo == "GET":
                return self._json(R.listar(con, nombre, q))
            if metodo == "POST":
                return self._json(R.crear(con, nombre, self._leer_body()), 201)
        elif len(resto) == 1 and resto[0].isdigit():
            rid = int(resto[0])
            if metodo == "GET":
                obj = R.obtener(con, nombre, rid)
            elif metodo == "PATCH":
                obj = R.cambiar(con, nombre, rid, self._leer_body())
            elif metodo == "DELETE":
                return self._json({"ok": True}) if R.borrar(con, nombre, rid) else self._json({"error": "no existe"}, 404)
            else:
                return self._json({"error": "método no permitido"}, 405)
            return self._json(obj) if obj else self._json({"error": "no existe"}, 404)
        return self._json({"error": "ruta no encontrada"}, 404)


def ip_local():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))  # no envía nada; solo elige la interfaz
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


if __name__ == "__main__":
    migrar()
    notas_md.exportar_todas()
    push.iniciar_vigilante()
    servidor = ThreadingHTTPServer((HOST, PORT), Handler)
    print("💜 LifeBot listo")
    print(f"   En esta compu:            http://localhost:{PORT}")
    if HOST == "0.0.0.0":
        print(f"   En tu celular (mismo Wi-Fi): http://{ip_local()}:{PORT}")
    else:
        print("   Desde otros equipos: solo por Tailscale")
    print("   Para apagarlo: Ctrl + C")
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        print("\n👋 LifeBot apagado")
