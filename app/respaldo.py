#!/usr/bin/env python3
"""Respaldo diario de la base de datos de LifeBot (solo librería estándar).

Guarda una copia por día en data/respaldos/ y borra las de más de 30 días.
Se puede correr a mano:  python3 app/respaldo.py
"""
import os
import sqlite3
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB = Path(os.environ.get("LIFEBOT_DB", ROOT / "data" / "lifebot.db"))
CARPETA = DB.parent / "respaldos"
DIAS = int(os.environ.get("LIFEBOT_RESPALDO_DIAS", "30"))


def main():
    if not DB.exists():
        print("Todavía no hay base de datos: nada que respaldar.")
        return
    CARPETA.mkdir(parents=True, exist_ok=True)
    destino = CARPETA / f"lifebot-{date.today().isoformat()}.db"
    # backup() copia la base de forma segura aunque el servidor esté escribiendo.
    with closing(sqlite3.connect(DB)) as origen, closing(sqlite3.connect(destino)) as copia:
        origen.backup(copia)

    limite = date.today() - timedelta(days=DIAS)
    for f in CARPETA.glob("lifebot-*.db"):
        try:
            if date.fromisoformat(f.stem.removeprefix("lifebot-")) < limite:
                f.unlink()
        except ValueError:
            pass  # archivo con otro nombre: no se toca
    print(f"✅ Respaldo listo: {destino}")


if __name__ == "__main__":
    main()
