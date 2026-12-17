"""LifeBot · copia de cada página de 📚 Notas como archivo Markdown (data/notas/<id>-<titulo>.md).

Va en un solo sentido: lo oficial es la base de datos. Los .md existen para que Claude (o grep, u Obsidian)
pueda leer tus notas como texto normal, sin pedirle nada a la API.
Si algo falla aquí, solo se avisa en la consola: guardar la nota nunca falla por culpa de la copia.
"""
import json
import re
import sqlite3
import unicodedata
from contextlib import closing
from html.parser import HTMLParser

from db import DB_PATH

CARPETA = DB_PATH.parent / "notas"
LISTAS = {"ul", "ol", "todo"}
TIPO = {"proyecto": "🔬 Passion project", "aprendizaje": "🪚 Bootcamp / learning"}
ESTADO = {"idea": "💡 Idea", "en_curso": "🚧 En curso", "pausado": "⏸️ Pausado", "terminado": "✅ Terminado"}


class _Inline(HTMLParser):
    """HTML simple de un bloque (b, i, s, code, mark, a, br) → Markdown."""
    MARCAS = {"b": "**", "strong": "**", "i": "*", "em": "*", "s": "~~", "code": "`", "mark": "=="}

    def __init__(self):
        super().__init__()
        self.salida, self.links = [], []

    def handle_starttag(self, tag, attrs):
        if tag in self.MARCAS:
            self.salida.append(self.MARCAS[tag])
        elif tag == "a":
            self.links.append(dict(attrs).get("href") or "")
            self.salida.append("[")
        elif tag == "br":
            self.salida.append("\n")

    def handle_endtag(self, tag):
        if tag in self.MARCAS:
            self.salida.append(self.MARCAS[tag])
        elif tag == "a":
            self.salida.append(f"]({self.links.pop() if self.links else ''})")

    def handle_data(self, data):
        self.salida.append(data)


def inline(html):
    p = _Inline()
    p.feed(html or "")
    p.close()
    return "".join(p.salida).replace("\xa0", " ").strip()


def _celda(html):
    return inline(html).replace("|", "\\|").replace("\n", "<br>")


def bloques_md(bloques):
    lineas, n_ol = [], 0
    for b in bloques or []:
        t = b.get("t", "p")
        x = b.get("x", "") if t == "code" else inline(b.get("x", ""))
        sangria = "  " * int(b.get("i") or 0)
        n_ol = n_ol + 1 if t == "ol" else 0
        if t not in LISTAS and lineas and lineas[-1] != "":
            lineas.append("")  # línea en blanco antes de todo lo que no es lista
        if t in ("h1", "h2", "h3"):
            lineas += ["#" * int(t[1]) + " " + x, ""]
        elif t == "ul":
            lineas.append(f"{sangria}- {x}")
        elif t == "ol":
            lineas.append(f"{sangria}{n_ol}. {x}")
        elif t == "todo":
            lineas.append(f"{sangria}- [{'x' if b.get('c') else ' '}] {x}")
        elif t == "quote":
            lineas += ["> " + linea for linea in x.split("\n")] + [""]
        elif t == "callout":
            lineas += [f"> [!note] {b.get('e') or '💡'}"] + ["> " + linea for linea in x.split("\n")] + [""]
        elif t == "toggle":  # desplegable de Obsidian: > [!toggle]- título
            hijos = bloques_md(b.get("hijos"))
            lineas += [f"> [!toggle]- {x}"] + [("> " + linea).rstrip() for linea in hijos] + [""]
        elif t == "code":
            lineas += ["```" + (b.get("lang") or ""), x, "```", ""]
        elif t == "hr":
            lineas += ["---", ""]
        elif t == "img":
            lineas += [f"![imagen](/api/imagenes/{b.get('src')})", ""]
        elif t == "table":
            filas = b.get("filas") or []
            if filas:
                ancho = max(len(f) for f in filas)
                filas = [f + [""] * (ancho - len(f)) for f in filas]
                cab = filas[0] if b.get("cab", True) else [""] * ancho
                cuerpo = filas[1:] if b.get("cab", True) else filas
                lineas.append("| " + " | ".join(_celda(c) for c in cab) + " |")
                lineas.append("|" + " --- |" * ancho)
                lineas += ["| " + " | ".join(_celda(c) for c in f) + " |" for f in cuerpo]
                lineas.append("")
        else:  # párrafo
            lineas += [x, ""]
    while lineas and lineas[-1] == "":
        lineas.pop()
    return lineas


def _slug(texto):
    t = unicodedata.normalize("NFKD", texto or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")[:60] or "sin-titulo"


def exportar(con, pid):
    """Escribe (o borra, si la página ya no existe) el .md de una página."""
    try:
        CARPETA.mkdir(parents=True, exist_ok=True)
        for viejo in CARPETA.glob(f"{pid}-*.md"):
            viejo.unlink()
        f = con.execute("SELECT * FROM paginas WHERE id = ?", (pid,)).fetchone()
        if not f:
            return
        p = dict(zip([c[0] for c in con.execute("SELECT * FROM paginas LIMIT 0").description], f))
        meta = {"id": p["id"], "titulo": p["titulo"] or "Sin título"}
        if p["padre_id"]:
            madre = con.execute("SELECT titulo FROM paginas WHERE id = ?", (p["padre_id"],)).fetchone()
            meta["dentro_de"] = madre[0] if madre else None
        if p["proyecto_id"]:
            pr = con.execute("SELECT tipo, estado, meta, link, inicio, fin FROM proyectos WHERE id = ?", (p["proyecto_id"],)).fetchone()
            if pr:
                meta["proyecto_id"] = p["proyecto_id"]
                meta["tipo"], meta["estado"] = TIPO.get(pr[0], pr[0]), ESTADO.get(pr[1], pr[1])
                for k, v in zip(("meta", "link", "inicio", "fin"), pr[2:]):
                    if v:
                        meta[k] = v
        meta["actualizada"] = p["actualizada"]
        cab = ["---"] + [f"{k}: {json.dumps(v, ensure_ascii=False)}" for k, v in meta.items()] + ["---", ""]
        titulo = f"# {(p['emoji'] + ' ') if p['emoji'] else ''}{meta['titulo']}"
        cuerpo = bloques_md(json.loads(p["bloques"] or "[]"))
        texto = re.sub(r"\n{3,}", "\n\n", "\n".join(cab + [titulo, ""] + cuerpo))  # sin montones de líneas vacías
        (CARPETA / f"{pid}-{_slug(p['titulo'])}.md").write_text(texto + "\n", encoding="utf-8")
    except Exception as e:  # la copia nunca debe romper el guardado
        print(f"⚠️ notas_md: no pude escribir la página {pid}: {e}", flush=True)


def exportar_todas():
    """Al prender el servidor: vuelve a escribir todas (por si se borró la carpeta o cambió el formato)."""
    with closing(sqlite3.connect(DB_PATH)) as con:
        for (pid,) in con.execute("SELECT id FROM paginas").fetchall():
            exportar(con, pid)
