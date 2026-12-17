# LifeBot (plantilla)

App web personal para registrar el día, tareas, calendario, clases y notas.
Python con la librería estándar + SQLite. Sin dependencias.

## Correr
```bash
python3 app/server.py
```
Abre http://localhost:8000. La base de datos se crea vacía en `data/` (no se sube a git).

## Dónde está cada cosa
- Tarjetas, íconos y metas: `app/static/secciones.json`
- Backend: `app/server.py`, `app/recursos.py`, `app/db.py`
- Más detalles: `CLAUDE.md`

`deploy.sh --solo-revisar` revisa todo sin subir nada. La parte de subir al servidor apunta al servidor original: cámbiala por el tuyo.
