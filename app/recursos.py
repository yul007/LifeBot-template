"""LifeBot · recursos de la API (tareas, clases, notas de clase, eventos) + calendario.

Cada recurso se DECLARA una vez en RECURSOS (sus campos y reglas). De ahí salen solos:
  · la validación de lo que llega,
  · el CRUD genérico  (/api/<recurso>  y  /api/<recurso>/<id>),
  · la documentación para el cerebro IA  (/api/ayuda).
Para agregar un campo nuevo: migración en db.py + una línea aquí. Nada más.
"""
import json
import re
from datetime import date, datetime, timedelta

import notas_md

FECHA = re.compile(r"^\d{4}-\d{2}-\d{2}$")
HORA = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
DIAS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]


class Invalido(ValueError):
    pass


def ahora():
    return datetime.now().isoformat(timespec="seconds")


# ---------- tipos de campo ----------
class Campo:
    def __init__(self, tipo, doc, *, requerido=False, opciones=None, defecto=None, max_len=500,
                 minimo=None, maximo=None, ref=None, nulo=True):
        self.tipo, self.doc, self.requerido = tipo, doc, requerido
        self.opciones, self.defecto, self.max_len = opciones, defecto, max_len
        self.minimo, self.maximo, self.ref, self.nulo = minimo, maximo, ref, nulo

    def limpiar(self, nombre, v):
        if v is None or v == "":
            if self.requerido or not self.nulo:
                if self.defecto is not None:
                    return self.defecto
                raise Invalido(f"{nombre}: es obligatorio")
            return None
        t = self.tipo
        if t == "texto":
            v = str(v).strip()
            if not v and self.requerido:
                raise Invalido(f"{nombre}: es obligatorio")
            return v[: self.max_len]
        if t == "fecha":
            if not (isinstance(v, str) and FECHA.match(v)):
                raise Invalido(f"{nombre}: usa YYYY-MM-DD")
            return v
        if t == "hora":
            if not (isinstance(v, str) and HORA.match(v)):
                raise Invalido(f"{nombre}: usa HH:MM (24 h)")
            return v
        if t == "entero":
            if isinstance(v, bool) or not isinstance(v, (int, float)) or int(v) != v:
                raise Invalido(f"{nombre}: debe ser un número entero")
            v = int(v)
            if (self.minimo is not None and v < self.minimo) or (self.maximo is not None and v > self.maximo):
                raise Invalido(f"{nombre}: entre {self.minimo} y {self.maximo}")
            return v
        if t == "numero":
            if isinstance(v, bool) or not isinstance(v, (int, float)):
                raise Invalido(f"{nombre}: debe ser un número")
            return float(v)
        if t == "bool":
            return 1 if v else 0
        if t == "opcion":
            if v not in self.opciones:
                raise Invalido(f"{nombre}: una de {self.opciones}")
            return v
        if t == "ref":
            if isinstance(v, bool) or not isinstance(v, int):
                raise Invalido(f"{nombre}: id numérico de {self.ref}")
            return v
        if t == "json":
            return json.dumps(v, ensure_ascii=False)
        raise Invalido(f"{nombre}: tipo desconocido")

    def describir(self):
        d = {"tipo": self.tipo, "doc": self.doc}
        if self.requerido:
            d["requerido"] = True
        if self.opciones:
            d["opciones"] = self.opciones
        if self.ref:
            d["ref"] = self.ref
        if self.minimo is not None:
            d["min"], d["max"] = self.minimo, self.maximo
        return d


TAREAS = {
    "texto": Campo("texto", "Título de la tarea", requerido=True),
    "fecha": Campo("fecha", "Día en que toca / fecha de entrega. null = 🌙 Cuando pueda"),
    "hora": Campo("hora", "Hora de inicio HH:MM. Con hora sale en la cuadrícula del calendario; sin hora, arriba en 'Todo el día'"),
    "duracion": Campo("entero", "Minutos que dura en el calendario (por defecto 60)", minimo=5, maximo=1440),
    "area": Campo("opcion", "Área", opciones=["personal", "universidad"], defecto="personal", nulo=False),
    "tipo": Campo("opcion", "Qué es (sirve para el color y para 'Próximas evaluaciones')",
                  opciones=["tarea", "prueba", "deber", "proyecto"], defecto="tarea", nulo=False),
    "peso": Campo("bool", "1 = de gran peso en la nota (prueba/proyecto rojo, deber oliva)", defecto=0, nulo=False),
    "clase_id": Campo("ref", "Clase a la que pertenece", ref="clases"),
    "proyecto_id": Campo("ref", "Proyecto o bootcamp al que pertenece (📚 Notas)", ref="proyectos"),
    "prioridad": Campo("opcion", "alta (cuadrito rojo) · media (naranja) · baja o null (gris). Prueba y proyecto se ponen solas en alta",
                       opciones=["alta", "media", "baja"]),
    "padre_id": Campo("ref", "Si es subtarea: id de la tarea principal", ref="tareas"),
    "energia": Campo("entero", "Energía que pide: 1 ⚡ · 2 ⚡⚡ · 3 ⚡⚡⚡", minimo=1, maximo=3),
    "notas": Campo("texto", "Notas libres", max_len=5000),
    "orden": Campo("numero", "Orden dentro de su grupo (menor = arriba)"),
    "lista": Campo("texto", "Lista (reservado para el futuro)", max_len=40, defecto="recordatorios", nulo=False),
    "origen": Campo("texto", "Quién la creó: app, telegram, notion, cerebro…", max_len=40, defecto="app", nulo=False),
    "extra": Campo("json", "JSON libre para lo que venga después"),
    "hecha": Campo("bool", "true = lista (el servidor guarda la fecha y hora). En una tarea con subtareas, marca/desmarca todas"),
}
CLASES = {
    "nombre": Campo("texto", "Nombre de la clase", requerido=True, max_len=80),
    "profe": Campo("texto", "Profe", max_len=80),
    "aula": Campo("texto", "Aula / lugar", max_len=80),
    "horario": Campo("json", 'Lista de bloques: [{"dia": 0-6 (0 = lunes), "inicio": "HH:MM", "fin": "HH:MM"}]. Sale amarillo en el calendario cada semana'),
    "semestre": Campo("entero", "Semestre de la carrera (1, 2, 3…). Ella está en el 6to desde 2026-12", minimo=1, maximo=20),
    "activa": Campo("bool", "1 = sale en el calendario (sus clases de ahora); 0 = ya no", defecto=1, nulo=False),
    "orden": Campo("numero", "Orden de las tarjetas"),
    "extra": Campo("json", "JSON libre"),
}
NOTAS_CLASE = {
    "clase_id": Campo("ref", "Clase", requerido=True, ref="clases"),
    "texto": Campo("texto", "Lo que dijo el profe", requerido=True, max_len=2000),
    "fecha": Campo("fecha", "Día de la clase (por defecto hoy)"),
}
EVENTOS = {
    "titulo": Campo("texto", "Título", requerido=True, max_len=200),
    "fecha": Campo("fecha", "Día (null si se repite)"),
    "inicio": Campo("hora", "HH:MM. Sin inicio = todo el día"),
    "fin": Campo("hora", "HH:MM (por defecto inicio + 1 h)"),
    "categoria": Campo("opcion", "evento = morado · rutina = gris", opciones=["evento", "rutina"], defecto="evento", nulo=False),
    "repetir": Campo("json", 'Para rutina: {"dias": [0..6]} (0 = lunes). null = no se repite'),
    "notas": Campo("texto", "Notas", max_len=2000),
    "extra": Campo("json", "JSON libre"),
}

PROYECTOS = {
    "nombre": Campo("texto", "Nombre del proyecto o bootcamp", requerido=True, max_len=120),
    "emoji": Campo("texto", "Ícono (un emoji)", max_len=16),
    "tipo": Campo("opcion", "proyecto = 🔬 Passion project · aprendizaje = 🪚 Bootcamp / curso / learning",
                  opciones=["proyecto", "aprendizaje"], defecto="proyecto", nulo=False),
    "estado": Campo("opcion", "idea 💡 · en_curso 🚧 · pausado ⏸️ · terminado ✅",
                    opciones=["idea", "en_curso", "pausado", "terminado"], defecto="idea", nulo=False),
    "meta": Campo("texto", "Qué quiere lograr con esto (una frase)", max_len=500),
    "link": Campo("texto", "Link principal (repo, curso…)", max_len=500),
    "inicio": Campo("fecha", "Cuándo empezó"),
    "fin": Campo("fecha", "Fecha meta (o cuándo terminó)"),
    "orden": Campo("numero", "Orden en la lista"),
    "extra": Campo("json", "JSON libre"),
}
PAGINAS = {
    "titulo": Campo("texto", "Título. La página de un proyecto usa el nombre del proyecto", max_len=200, defecto="", nulo=False),
    "emoji": Campo("texto", "Ícono (un emoji)", max_len=16),
    "padre_id": Campo("ref", "Página madre (subpágina). null = suelta en 📄 Páginas (o la página de un proyecto)", ref="paginas"),
    "bloques": Campo("json", "Contenido: lista de bloques (ver 'bloques' en /api/ayuda)"),
    "orden": Campo("numero", "Orden entre sus hermanas"),
}

RECURSOS = {
    "tareas": {"tabla": "tareas", "campos": TAREAS, "orden": "fecha IS NULL, fecha, hora IS NULL, hora, orden, id"},
    "clases": {"tabla": "clases", "campos": CLASES, "orden": "orden, id"},
    "notas_clase": {"tabla": "notas_clase", "campos": NOTAS_CLASE, "orden": "fecha DESC, id DESC"},
    "eventos": {"tabla": "eventos", "campos": EVENTOS, "orden": "fecha, inicio, id"},
    "proyectos": {"tabla": "proyectos", "campos": PROYECTOS,
                  "orden": "CASE estado WHEN 'en_curso' THEN 0 WHEN 'idea' THEN 1 WHEN 'pausado' THEN 2 ELSE 3 END, orden, id"},
    "paginas": {"tabla": "paginas", "campos": PAGINAS, "orden": "orden, id"},
}
JSON_COLS = {"extra", "horario", "repetir", "bloques"}


def fila_dict(fila):
    d = dict(fila)
    for k in JSON_COLS & d.keys():
        d[k] = json.loads(d[k]) if d[k] else None
    for k in ("peso", "activa"):
        if k in d:
            d[k] = bool(d[k])
    return d


def limpiar(recurso, body, nuevo):
    campos = RECURSOS[recurso]["campos"]
    desconocidos = set(body) - set(campos)
    if desconocidos:
        raise Invalido(f"campos desconocidos: {sorted(desconocidos)}")
    datos = {}
    for nombre, campo in campos.items():
        if nombre in body:
            datos[nombre] = campo.limpiar(nombre, body[nombre])
        elif nuevo and campo.requerido:
            raise Invalido(f"{nombre}: es obligatorio")
    if recurso == "clases" and "horario" in body and body["horario"] is not None:
        _validar_bloques(body["horario"])
    if recurso == "eventos" and "repetir" in body and body["repetir"] is not None:
        r = body["repetir"]
        if not (isinstance(r, dict) and isinstance(r.get("dias"), list) and all(d in range(7) for d in r["dias"])):
            raise Invalido('repetir: {"dias": [0..6]}')
    if recurso == "paginas" and "bloques" in body and not isinstance(body["bloques"], list):
        raise Invalido("bloques: debe ser una lista")
    return datos


def _validar_bloques(h):
    if not isinstance(h, list):
        raise Invalido("horario: debe ser una lista")
    for b in h:
        if not (isinstance(b, dict) and b.get("dia") in range(7)
                and HORA.match(str(b.get("inicio", ""))) and HORA.match(str(b.get("fin", "")))
                and b["inicio"] < b["fin"]):
            raise Invalido('horario: cada bloque {"dia": 0-6, "inicio": "HH:MM", "fin": "HH:MM"} con inicio < fin')


# ---------- CRUD genérico ----------
def listar(con, recurso, q):
    r = RECURSOS[recurso]
    sql, args = f"SELECT * FROM {r['tabla']} WHERE 1=1", []
    if recurso == "paginas":  # la lista no trae el contenido (pesa): se pide con GET /api/paginas/<id>
        if not q.get("con_bloques"):
            sql = f"SELECT {PAGINA_LIGERA} FROM paginas WHERE 1=1"
        if q.get("q"):
            sql += " AND (titulo LIKE ? OR bloques LIKE ?)"; args += [f"%{q['q']}%"] * 2
        if q.get("proyecto_id"):
            sql += " AND proyecto_id = ?"; args.append(int(q["proyecto_id"]))
    if recurso == "tareas":
        if q.get("area"):
            sql += " AND area = ?"; args.append(q["area"])
        if q.get("estado") == "pendientes":
            sql += " AND hecha IS NULL"
        elif q.get("estado") == "hechas":  # todo el historial de completadas
            sql += " AND hecha IS NOT NULL"
        elif q.get("estado") != "todas":  # por defecto: pendientes + hechas de los últimos N días
            sql += " AND (hecha IS NULL OR hecha >= date('now', 'localtime', ?))"
            args.append(f"-{int(q.get('dias_hechas', 7))} days")
        if q.get("proyecto_id"):
            sql += " AND proyecto_id = ?"; args.append(int(q["proyecto_id"]))
        if q.get("desde"):
            sql += " AND fecha >= ?"; args.append(q["desde"])
        if q.get("hasta"):
            sql += " AND fecha <= ?"; args.append(q["hasta"])
    if recurso == "notas_clase" and q.get("clase_id"):
        sql += " AND clase_id = ?"; args.append(int(q["clase_id"]))
    if recurso == "clases" and q.get("activa") is not None:
        sql += " AND activa = ?"; args.append(1 if q["activa"] in ("1", "true") else 0)
    sql += f" ORDER BY {r['orden']}"
    filas = [fila_dict(f) for f in con.execute(sql, args)]
    if recurso == "clases":  # progreso de cada clase: sus tareas principales hechas / todas (para el anillo verde)
        for c in filas:
            total, hechas = con.execute(
                "SELECT count(*), count(hecha) FROM tareas WHERE clase_id = ? AND padre_id IS NULL", (c["id"],)).fetchone()
            c["progreso"] = {"total": total, "hechas": hechas}
    if recurso == "proyectos":
        _enriquecer_proyectos(con, filas)
    return filas


PAGINA_LIGERA = "id, titulo, emoji, padre_id, proyecto_id, orden, creada, actualizada"


def _enriquecer_proyectos(con, filas):
    """Progreso (tareas principales hechas / todas), su página y la siguiente tarea pendiente."""
    for p in filas:
        total, hechas = con.execute(
            "SELECT count(*), count(hecha) FROM tareas WHERE proyecto_id = ? AND padre_id IS NULL", (p["id"],)).fetchone()
        p["progreso"] = {"total": total, "hechas": hechas}
        f = con.execute("SELECT id FROM paginas WHERE proyecto_id = ?", (p["id"],)).fetchone()
        p["pagina_id"] = f[0] if f else None
        s = con.execute("SELECT id, texto, fecha FROM tareas WHERE proyecto_id = ? AND padre_id IS NULL AND hecha IS NULL"
                        " ORDER BY fecha IS NULL, fecha, orden, id LIMIT 1", (p["id"],)).fetchone()
        p["siguiente"] = dict(s) if s else None


def obtener(con, recurso, rid):
    f = con.execute(f"SELECT * FROM {RECURSOS[recurso]['tabla']} WHERE id = ?", (rid,)).fetchone()
    if not f:
        return None
    d = fila_dict(f)
    if recurso == "proyectos":
        _enriquecer_proyectos(con, [d])
    return d


def crear(con, recurso, body):
    datos = limpiar(recurso, body, nuevo=True)
    marcar = datos.pop("hecha", None) if recurso == "tareas" else None
    for nombre, campo in RECURSOS[recurso]["campos"].items():
        if nombre not in datos and campo.defecto is not None and not campo.nulo:
            datos[nombre] = campo.defecto
    if recurso == "tareas":
        _revisar_padre(con, datos.get("padre_id"))
        if datos.get("tipo") in ("prueba", "proyecto") and "prioridad" not in datos:
            datos["prioridad"] = "alta"  # una prueba o un proyecto siempre empieza en la prioridad más alta
        datos.setdefault("orden", datetime.now().timestamp())
        if datos.get("padre_id"):  # la subtarea hereda área y clase de su tarea principal
            p = obtener(con, "tareas", datos["padre_id"])
            datos.setdefault("area", p["area"]); datos["area"] = p["area"]
            datos.setdefault("clase_id", p["clase_id"])
            datos.setdefault("proyecto_id", p["proyecto_id"])
    if recurso == "notas_clase":
        datos["fecha"] = datos.get("fecha") or date.today().isoformat()
    if recurso == "paginas":
        _revisar_pagina_padre(con, datos.get("padre_id"))
        datos["actualizada"] = ahora()
    if recurso in ("tareas", "clases", "proyectos", "paginas"):
        datos.setdefault("orden", datetime.now().timestamp())
    datos["creada"] = ahora()
    cur = con.execute(f"INSERT INTO {RECURSOS[recurso]['tabla']} ({', '.join(datos)}) VALUES ({', '.join('?' * len(datos))})",
                      list(datos.values()))
    rid = cur.lastrowid
    if recurso == "tareas":
        if marcar:
            con.execute("UPDATE tareas SET hecha = ? WHERE id = ?", (ahora(), rid))
        _recalcular_padre(con, datos.get("padre_id"))
    if recurso == "proyectos":  # cada proyecto nace con su página (ahí van sus notas)
        cur = con.execute("INSERT INTO paginas (titulo, emoji, proyecto_id, orden, creada, actualizada) VALUES (?, ?, ?, ?, ?, ?)",
                          (datos["nombre"], datos.get("emoji"), rid, datos["orden"], datos["creada"], datos["creada"]))
        notas_md.exportar(con, cur.lastrowid)
    if recurso == "paginas":
        notas_md.exportar(con, rid)
    return obtener(con, recurso, rid)


def cambiar(con, recurso, rid, body):
    actual = obtener(con, recurso, rid)
    if not actual:
        return None
    datos = limpiar(recurso, body, nuevo=False)
    if recurso == "tareas":
        if "padre_id" in datos:
            _revisar_padre(con, datos["padre_id"], rid)
        if datos.get("tipo") in ("prueba", "proyecto") and datos["tipo"] != actual["tipo"] and "prioridad" not in datos:
            datos["prioridad"] = "alta"  # al volverse prueba o proyecto sube sola a alta
        if "hecha" in datos:
            marcar = datos.pop("hecha")
            _marcar(con, rid, bool(marcar))
        if "area" in datos or "clase_id" in datos or "proyecto_id" in datos:  # las subtareas siguen a su tarea principal
            sub = {k: datos[k] for k in ("area", "clase_id", "proyecto_id") if k in datos}
            con.execute(f"UPDATE tareas SET {', '.join(k + ' = ?' for k in sub)} WHERE padre_id = ?", [*sub.values(), rid])
    if recurso == "paginas":
        if "padre_id" in datos:
            _revisar_pagina_padre(con, datos["padre_id"], rid)
        datos["actualizada"] = ahora()
    if datos:
        con.execute(f"UPDATE {RECURSOS[recurso]['tabla']} SET {', '.join(k + ' = ?' for k in datos)} WHERE id = ?",
                    [*datos.values(), rid])
    # El nombre y el ícono de un proyecto son el título y el ícono de su página (y al revés)
    if recurso == "proyectos" and ({"nombre", "emoji"} & datos.keys()):
        sub = {"titulo" if k == "nombre" else k: datos[k] for k in ("nombre", "emoji") if k in datos}
        con.execute(f"UPDATE paginas SET {', '.join(k + ' = ?' for k in sub)} WHERE proyecto_id = ?", [*sub.values(), rid])
    if recurso == "paginas" and actual["proyecto_id"] and ({"titulo", "emoji"} & datos.keys()):
        sub = {"nombre" if k == "titulo" else k: datos[k] for k in ("titulo", "emoji") if k in datos}
        if sub.get("nombre") == "":
            sub.pop("nombre")  # un proyecto siempre tiene nombre
        if sub:
            con.execute(f"UPDATE proyectos SET {', '.join(k + ' = ?' for k in sub)} WHERE id = ?", [*sub.values(), actual["proyecto_id"]])
    if recurso == "paginas":
        notas_md.exportar(con, rid)
    if recurso == "proyectos":
        f = con.execute("SELECT id FROM paginas WHERE proyecto_id = ?", (rid,)).fetchone()
        if f:
            notas_md.exportar(con, f[0])
    if recurso == "tareas" and "padre_id" in datos:
        _recalcular_padre(con, actual["padre_id"])
        _recalcular_padre(con, datos["padre_id"])
    return obtener(con, recurso, rid)


def borrar(con, recurso, rid):
    actual = obtener(con, recurso, rid)
    if not actual:
        return False
    if recurso == "tareas":
        con.execute("DELETE FROM tareas WHERE padre_id = ?", (rid,))
    if recurso == "clases":  # sus notas se van; las tareas se quedan sin clase
        con.execute("DELETE FROM notas_clase WHERE clase_id = ?", (rid,))
        con.execute("UPDATE tareas SET clase_id = NULL WHERE clase_id = ?", (rid,))
    if recurso == "paginas" and actual["proyecto_id"]:
        raise Invalido("esta es la página de un proyecto: borra el proyecto")
    if recurso == "proyectos":  # se va su página; sus tareas y subpáginas se quedan
        con.execute("UPDATE tareas SET proyecto_id = NULL WHERE proyecto_id = ?", (rid,))
        for (pid,) in con.execute("SELECT id FROM paginas WHERE proyecto_id = ?", (rid,)).fetchall():
            _borrar_pagina(con, pid, None)
    if recurso == "paginas":
        _borrar_pagina(con, rid, actual["padre_id"])
        return True
    con.execute(f"DELETE FROM {RECURSOS[recurso]['tabla']} WHERE id = ?", (rid,))
    if recurso == "tareas":
        _recalcular_padre(con, actual["padre_id"])
    return True


# ---------- páginas (📚 Notas) ----------
def _borrar_pagina(con, pid, nuevo_padre):
    """Borra una página. Sus subpáginas NO se borran: suben a la página de arriba."""
    hijas = [f[0] for f in con.execute("SELECT id FROM paginas WHERE padre_id = ?", (pid,))]
    con.execute("UPDATE paginas SET padre_id = ? WHERE padre_id = ?", (nuevo_padre, pid))
    con.execute("DELETE FROM paginas WHERE id = ?", (pid,))
    notas_md.exportar(con, pid)  # quita su archivo .md
    for h in hijas:
        notas_md.exportar(con, h)


def _revisar_pagina_padre(con, padre_id, hijo_id=None):
    """La madre tiene que existir y no puede ser la misma página ni una de sus subpáginas (no hay ciclos)."""
    p = padre_id
    while p is not None:
        if p == hijo_id:
            raise Invalido("padre_id: una página no puede ir dentro de sí misma")
        f = con.execute("SELECT padre_id FROM paginas WHERE id = ?", (p,)).fetchone()
        if not f:
            raise Invalido("padre_id: esa página no existe")
        p = f[0]


# ---------- reglas de subtareas ----------
# La tarea principal está "hecha" ⇔ todas sus subtareas lo están. Cada subtarea vale 1/n del progreso.
def _revisar_padre(con, padre_id, hijo_id=None):
    if padre_id is None:
        return
    p = obtener(con, "tareas", padre_id)
    if not p:
        raise Invalido("padre_id: esa tarea no existe")
    if p["padre_id"] is not None:
        raise Invalido("padre_id: solo hay un nivel de subtareas")
    if hijo_id is not None and (padre_id == hijo_id or con.execute(
            "SELECT 1 FROM tareas WHERE padre_id = ?", (hijo_id,)).fetchone()):
        raise Invalido("padre_id: una tarea con subtareas no puede ser subtarea")


def _marcar(con, rid, hecha):
    valor = ahora() if hecha else None
    con.execute("UPDATE tareas SET hecha = ? WHERE id = ?", (valor, rid))
    hijos = con.execute("SELECT COUNT(*) FROM tareas WHERE padre_id = ?", (rid,)).fetchone()[0]
    if hijos:  # marcar la principal = marcar todas sus subtareas
        if hecha:
            con.execute("UPDATE tareas SET hecha = ? WHERE padre_id = ? AND hecha IS NULL", (valor, rid))
        else:
            con.execute("UPDATE tareas SET hecha = NULL WHERE padre_id = ?", (rid,))
    padre = con.execute("SELECT padre_id FROM tareas WHERE id = ?", (rid,)).fetchone()[0]
    _recalcular_padre(con, padre)


def _recalcular_padre(con, padre_id):
    if padre_id is None:
        return
    total, hechas = con.execute(
        "SELECT COUNT(*), COUNT(hecha) FROM tareas WHERE padre_id = ?", (padre_id,)).fetchone()
    if not total:
        return
    if hechas == total:
        con.execute("UPDATE tareas SET hecha = COALESCE(hecha, ?) WHERE id = ?", (ahora(), padre_id))
    else:
        con.execute("UPDATE tareas SET hecha = NULL WHERE id = ?", (padre_id,))


# ---------- colores (una sola regla para la app y para el cerebro) ----------
COLORES = {
    "rojo": "Pruebas y proyectos de gran peso (tipo prueba, o proyecto con peso = 1)",
    "oliva": "Deberes de gran peso (deber con peso = 1): naranja verdoso, menos fuerte que el rojo",
    "amarillo": "Horario de clases de la universidad",
    "verde": "Tareas y deberes de la universidad de poco peso",
    "morado": "Todo lo demás: eventos y tareas personales",
    "gris": "Rutina que se repite (levantarse, almuerzo, dormir…)",
}


def color_tarea(t):
    if t["tipo"] == "prueba" or (t["tipo"] == "proyecto" and t["peso"]):
        return "rojo"
    if t["tipo"] == "deber" and t["peso"]:
        return "oliva"
    return "verde" if t["area"] == "universidad" else "morado"


def _mas(h, minutos):
    hh, mm = map(int, h.split(":"))
    total = min(hh * 60 + mm + minutos, 24 * 60 - 1)
    return f"{total // 60:02d}:{total % 60:02d}"


def calendario(con, desde, hasta):
    """Todo lo que cae entre dos fechas, ya expandido (clases y rutinas que se repiten) y con su color."""
    if not (FECHA.match(desde) and FECHA.match(hasta)):
        raise Invalido("desde/hasta: YYYY-MM-DD")
    d0, d1 = date.fromisoformat(desde), date.fromisoformat(hasta)
    if (d1 - d0).days > 62:
        raise Invalido("máximo 62 días por consulta")
    items = []
    clases = {c["id"]: c for c in listar(con, "clases", {})}

    hijos = {}
    for f in con.execute("SELECT padre_id, COUNT(*), COUNT(hecha) FROM tareas WHERE padre_id IS NOT NULL GROUP BY padre_id"):
        hijos[f[0]] = {"total": f[1], "hechas": f[2]}
    for t in listar(con, "tareas", {"estado": "todas", "desde": desde, "hasta": hasta}):
        if t["padre_id"]:
            continue
        fin = _mas(t["hora"], t["duracion"] or 60) if t["hora"] else None
        items.append({
            "id": f"tarea:{t['id']}", "fuente": "tarea", "ref_id": t["id"], "titulo": t["texto"],
            "fecha": t["fecha"], "inicio": t["hora"], "fin": fin, "color": color_tarea(t),
            "movible": True, "hecha": bool(t["hecha"]), "tipo": t["tipo"], "area": t["area"],
            "clase": clases.get(t["clase_id"], {}).get("nombre"), "subtareas": hijos.get(t["id"]),
        })

    eventos = listar(con, "eventos", {})
    # Fechas de cada semestre (ajuste "semestres": {"6": {"inicio": "2027-01-11", "fin": "2027-05-16"}}):
    # las clases solo salen en el calendario entre esas fechas. Sin fechas, salen siempre.
    fila = con.execute("SELECT valor FROM ajustes WHERE clave = 'semestres'").fetchone()
    rangos = json.loads(fila[0]) if fila else {}

    def en_semestre(c, f):
        r = rangos.get(str(c.get("semestre"))) or {}
        return (not r.get("inicio") or f >= r["inicio"]) and (not r.get("fin") or f <= r["fin"])

    dia = d0
    while dia <= d1:
        f, wd = dia.isoformat(), dia.weekday()
        for c in clases.values():
            if not c["activa"] or not en_semestre(c, f):
                continue
            for i, b in enumerate(c["horario"] or []):
                if b["dia"] == wd:
                    items.append({
                        "id": f"clase:{c['id']}:{i}@{f}", "fuente": "clase", "ref_id": c["id"], "titulo": c["nombre"],
                        "sub": c.get("profe"), "fecha": f, "inicio": b["inicio"], "fin": b["fin"], "color": "amarillo",
                        "movible": False,
                    })
        for e in eventos:
            rep = (e["repetir"] or {}).get("dias")
            if (rep and wd in rep) or (not rep and e["fecha"] == f):
                items.append({
                    "id": f"evento:{e['id']}" + (f"@{f}" if rep else ""), "fuente": "evento", "ref_id": e["id"],
                    "titulo": e["titulo"], "fecha": f, "inicio": e["inicio"],
                    "fin": e["fin"] or (_mas(e["inicio"], 60) if e["inicio"] else None),
                    "color": "gris" if e["categoria"] == "rutina" else "morado",
                    "movible": not rep, "repite": bool(rep),
                })
        dia += timedelta(days=1)
    items.sort(key=lambda x: (x["fecha"] or "", x["inicio"] or "", x["titulo"]))
    return items


# ---------- documentación viva para el cerebro IA ----------
def ayuda():
    return {
        "que_es": "API de LifeBot. Todo en JSON. Fechas YYYY-MM-DD, horas HH:MM (24 h, hora local de Ecuador).",
        "recursos": {
            nombre: {
                "rutas": [f"GET /api/{nombre}", f"POST /api/{nombre}", f"GET /api/{nombre}/<id>",
                          f"PATCH /api/{nombre}/<id>", f"DELETE /api/{nombre}/<id>"],
                "campos": {k: c.describir() for k, c in r["campos"].items()},
            } for nombre, r in RECURSOS.items()
        },
        "filtros": {
            "tareas": "?area=personal|universidad · ?estado=pendientes|hechas|todas (por defecto pendientes + hechas de 7 días) · ?desde= · ?hasta=",
            "notas_clase": "?clase_id=",
            "clases": "?activa=1",
            "proyectos": "devuelve además progreso {total, hechas}, pagina_id y siguiente (la próxima tarea pendiente)",
            "paginas": "?q=texto (busca en título y contenido) · ?proyecto_id= · ?con_bloques=1 (la lista normal NO trae el contenido)",
        },
        "notas": {
            "que_es": "📚 Notas = base de conocimiento: proyectos (passion projects y bootcamps) + páginas tipo Notion.",
            "leer_como_texto": "Cada página se copia sola como Markdown en data/notas/<id>-<titulo>.md (solo lectura: lo oficial es la base)",
            "imagenes": "POST /api/imagenes con la imagen tal cual (Content-Type image/jpeg|png|webp|gif, máx. 6 MB) → {id, url}. GET /api/imagenes/<id>",
            "bloques": {
                "forma": "Lista de {id, t, x, ...}. x = texto con HTML simple (b, i, u, s, code, mark, a href, br)",
                "tipos": {
                    "p": "párrafo", "h1": "título 1", "h2": "título 2", "h3": "título 3",
                    "ul": "viñeta (i = sangría 0-4)", "ol": "lista numerada (i = sangría)", "todo": "casilla (c = true si está marcada)",
                    "toggle": "desplegable: x = título, hijos = lista de bloques, o = abierto", "quote": "cita",
                    "callout": "destacado (e = emoji)", "code": "código (x = texto plano, sin HTML)", "hr": "línea divisoria",
                    "img": "imagen (src = id de /api/imagenes)", "table": "tabla (filas = [[html, …], …], cab = la 1.a fila es encabezado)",
                },
            },
            "para_decidir_que_hacer": "Proyectos en_curso (GET /api/proyectos) + sus tareas (GET /api/tareas?proyecto_id=) + su página (GET /api/paginas/<pagina_id>)",
        },
        "calendario": {
            "ruta": "GET /api/calendario?desde=YYYY-MM-DD&hasta=YYYY-MM-DD (máx. 62 días)",
            "devuelve": "Lista de items con id, fuente (tarea|clase|evento), ref_id, titulo, fecha, inicio, fin (null = todo el día), color, movible",
            "colores": COLORES,
            "como_mover": {
                "tarea": "PATCH /api/tareas/<ref_id> con {fecha, hora, duracion}. hora null = pasa a 'Todo el día'",
                "evento": "PATCH /api/eventos/<ref_id> con {fecha, inicio, fin}",
                "clase": "No se mueve: cambia su horario con PATCH /api/clases/<ref_id> {horario: [...]}",
                "rutina": "Eventos con repetir: cambia inicio/fin y se aplica a todos los días",
            },
        },
        "reglas": [
            "Una subtarea es una tarea con padre_id. Solo hay un nivel. Cada subtarea vale 1/n del progreso.",
            "La tarea principal queda hecha cuando todas sus subtareas lo están; marcarla hecha marca todas.",
            "Cuándo (🔥 Hoy, ☀️ Mañana, 📅 Esta semana, 🌙 Cuando pueda) NO se guarda: sale de la fecha.",
            "Nunca usar la palabra 'prioridad' ni P0/P1/P2 con ella: usar fecha y energía (⚡).",
            "Antes de borrar algo, preguntarle.",
        ],
        "dias_de_semana": {i: d for i, d in enumerate(DIAS)},
    }
