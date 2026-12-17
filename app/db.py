"""LifeBot · base de datos (SQLite, solo librería estándar).

Las migraciones van numeradas: la base guarda en `PRAGMA user_version` hasta cuál ya corrió.
Para cambiar la estructura en el futuro: agregar una función a MIGRACIONES (nunca editar una vieja).
"""
import os
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("LIFEBOT_DB", ROOT.parent / "data" / "lifebot.db"))


def _v1(con):
    """Lo que ya existía: días del formulario, ajustes y tareas simples."""
    con.execute("CREATE TABLE IF NOT EXISTS dias (fecha TEXT PRIMARY KEY, datos TEXT NOT NULL, actualizado TEXT NOT NULL)")
    con.execute("CREATE TABLE IF NOT EXISTS ajustes (clave TEXT PRIMARY KEY, valor TEXT NOT NULL)")
    con.execute(
        "CREATE TABLE IF NOT EXISTS tareas ("
        " id INTEGER PRIMARY KEY AUTOINCREMENT, texto TEXT NOT NULL, fecha TEXT, energia INTEGER,"
        " lista TEXT NOT NULL DEFAULT 'recordatorios', notas TEXT, orden REAL NOT NULL DEFAULT 0,"
        " origen TEXT NOT NULL DEFAULT 'app', extra TEXT, creada TEXT NOT NULL, hecha TEXT)"
    )


def _v2(con):
    """Rediseño 2026-12: subtareas, horas (calendario), universidad, clases, notas y eventos."""
    existentes = {fila[1] for fila in con.execute("PRAGMA table_info(tareas)")}
    for col, tipo in (
        ("padre_id", "INTEGER"),          # subtarea de otra tarea
        ("hora", "TEXT"),                 # 'HH:MM' → aparece en la cuadrícula del calendario
        ("duracion", "INTEGER"),          # minutos (si no hay, 60)
        ("area", "TEXT NOT NULL DEFAULT 'personal'"),   # personal | universidad
        ("tipo", "TEXT NOT NULL DEFAULT 'tarea'"),      # tarea | prueba | deber | proyecto
        ("peso", "INTEGER NOT NULL DEFAULT 0"),         # 1 = de gran peso (rojo)
        ("clase_id", "INTEGER"),
    ):
        if col not in existentes:
            con.execute(f"ALTER TABLE tareas ADD COLUMN {col} {tipo}")
    con.execute("CREATE INDEX IF NOT EXISTS tareas_padre ON tareas (padre_id)")
    con.execute("CREATE INDEX IF NOT EXISTS tareas_fecha ON tareas (fecha)")

    con.execute(
        "CREATE TABLE IF NOT EXISTS clases ("
        " id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT NOT NULL, profe TEXT, aula TEXT,"
        " horario TEXT,"                  # JSON: [{"dia": 0-6 (0 = lunes), "inicio": "08:30", "fin": "09:50"}]
        " activa INTEGER NOT NULL DEFAULT 1, orden REAL NOT NULL DEFAULT 0, extra TEXT, creada TEXT NOT NULL)"
    )
    con.execute(
        "CREATE TABLE IF NOT EXISTS notas_clase ("
        " id INTEGER PRIMARY KEY AUTOINCREMENT, clase_id INTEGER NOT NULL, texto TEXT NOT NULL,"
        " fecha TEXT NOT NULL, creada TEXT NOT NULL)"
    )
    con.execute("CREATE INDEX IF NOT EXISTS notas_por_clase ON notas_clase (clase_id, fecha)")
    con.execute(
        "CREATE TABLE IF NOT EXISTS eventos ("
        " id INTEGER PRIMARY KEY AUTOINCREMENT, titulo TEXT NOT NULL,"
        " fecha TEXT,"                    # NULL si se repite
        " inicio TEXT, fin TEXT,"         # 'HH:MM'; sin inicio = todo el día
        " categoria TEXT NOT NULL DEFAULT 'evento',"   # evento (morado) | rutina (gris)
        " repetir TEXT,"                  # JSON: {"dias": [0..6]} (0 = lunes)
        " notas TEXT, extra TEXT, creada TEXT NOT NULL)"
    )
    con.execute("CREATE INDEX IF NOT EXISTS eventos_fecha ON eventos (fecha)")


def _v3(con):
    """2026-12-13: cada clase sabe de qué semestre es. Las que ya existían son del 6to (el semestre actual)."""
    con.execute("ALTER TABLE clases ADD COLUMN semestre INTEGER")
    con.execute("UPDATE clases SET semestre = 6")


def _v4(con):
    """2026-12-13: recordatorios en el iPhone. push_subs = dispositivos que dieron permiso; push_enviados = avisos ya mandados."""
    con.execute("CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL,"
                " creada TEXT NOT NULL)")
    con.execute("CREATE TABLE IF NOT EXISTS push_enviados (clave TEXT PRIMARY KEY, enviada TEXT NOT NULL)")


def _v5(con):
    """2026-12-15: prioridad de cada tarea (alta = rojo, media = naranja, baja/null = gris). Pruebas y proyectos van en alta."""
    con.execute("ALTER TABLE tareas ADD COLUMN prioridad TEXT")
    con.execute("UPDATE tareas SET prioridad = 'alta' WHERE tipo IN ('prueba', 'proyecto')")


def _v6(con):
    """2026-12-15: base de conocimiento (📚 Notas).
    proyectos = Passion projects y Bootcamps & Learning (tabla con estado, meta, fechas).
    paginas   = notas con bloques tipo Notion (JSON). Cada proyecto tiene su página (paginas.proyecto_id).
    imagenes  = fotos de las notas, dentro de la base (así entran en los respaldos diarios).
    Cada tarea puede ser de un proyecto (tareas.proyecto_id)."""
    con.execute(
        "CREATE TABLE IF NOT EXISTS proyectos ("
        " id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT NOT NULL, emoji TEXT,"
        " tipo TEXT NOT NULL DEFAULT 'proyecto',"     # proyecto | aprendizaje
        " estado TEXT NOT NULL DEFAULT 'idea',"       # idea | en_curso | pausado | terminado
        " meta TEXT, link TEXT, inicio TEXT, fin TEXT, orden REAL NOT NULL DEFAULT 0, extra TEXT, creada TEXT NOT NULL)"
    )
    con.execute(
        "CREATE TABLE IF NOT EXISTS paginas ("
        " id INTEGER PRIMARY KEY AUTOINCREMENT, titulo TEXT NOT NULL DEFAULT '', emoji TEXT,"
        " padre_id INTEGER, proyecto_id INTEGER, bloques TEXT NOT NULL DEFAULT '[]',"
        " orden REAL NOT NULL DEFAULT 0, creada TEXT NOT NULL, actualizada TEXT NOT NULL)"
    )
    con.execute("CREATE INDEX IF NOT EXISTS paginas_padre ON paginas (padre_id)")
    con.execute("CREATE UNIQUE INDEX IF NOT EXISTS paginas_proyecto ON paginas (proyecto_id) WHERE proyecto_id IS NOT NULL")
    con.execute("CREATE TABLE IF NOT EXISTS imagenes (id INTEGER PRIMARY KEY AUTOINCREMENT, tipo TEXT NOT NULL,"
                " datos BLOB NOT NULL, creada TEXT NOT NULL)")
    con.execute("ALTER TABLE tareas ADD COLUMN proyecto_id INTEGER")
    con.execute("CREATE INDEX IF NOT EXISTS tareas_proyecto ON tareas (proyecto_id)")


MIGRACIONES = [_v1, _v2, _v3, _v4, _v5, _v6]


def migrar():
    """Se corre una vez al prender el servidor. Es seguro correrlo muchas veces."""
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(DB_PATH)
    try:
        version = con.execute("PRAGMA user_version").fetchone()[0]
        for n, paso in enumerate(MIGRACIONES, start=1):
            if n > version:
                with con:
                    paso(con)
                    con.execute(f"PRAGMA user_version = {n}")
    finally:
        con.close()


def conectar():
    con = sqlite3.connect(DB_PATH, timeout=10)
    con.row_factory = sqlite3.Row
    return con
