#!/usr/bin/env bash
# Revisa LifeBot y, si TODO está bien, lo sube al servidor y lo reinicia.
#   ./deploy.sh "qué cambié"   → revisa + guarda en git + sube (GitHub y servidor)
#   ./deploy.sh                → igual, con un mensaje automático con la fecha
#   ./deploy.sh --solo-revisar → solo revisa (no sube nada)
#
# Camino del código:  💻 Mac --git push--> ☁️ GitHub (yul007/LifeBot) --git pull--> 🐧 servidor
# La carpeta data/ (tu base y llaves) NUNCA va a GitHub: está en .gitignore.
#
# Qué revisa (si algo falla, NO se sube nada):
#   1. Que cada archivo .js, .py y .json no tenga errores de escritura.
#   2. Que ningún nombre se repita entre los .js (eso fue lo que rompió el calendario).
#   3. Arranca una copia de prueba (con una base vacía) y abre cada pestaña en un
#      Chrome invisible: si alguna tira un error, avisa cuál.
set -uo pipefail

AQUI="$(cd "$(dirname "$0")" && pwd)"
APP="$AQUI/app"
SERVIDOR="yulks@100.104.114.18"
LLAVE="$HOME/.ssh/lifebot"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
PUERTO=8799
TMP="$(mktemp -d)"
FALLAS=0

ok()    { printf '  ✅ %s\n' "$1"; }
falla() { printf '  ❌ %s\n' "$1"; FALLAS=$((FALLAS + 1)); }
limpiar() { [ -n "${PID:-}" ] && { kill "$PID"; wait "$PID"; } 2>/dev/null; rm -rf "$TMP"; }
trap limpiar EXIT

echo "1) Errores de escritura"
for f in "$APP"/static/*.js; do
  node --check "$f" 2>"$TMP/err" && ok "$(basename "$f")" || { falla "$(basename "$f")"; cat "$TMP/err"; }
done
for f in "$APP"/*.py; do
  python3 -m py_compile "$f" 2>"$TMP/err" && ok "$(basename "$f")" || { falla "$(basename "$f")"; cat "$TMP/err"; }
done
for f in "$APP"/static/*.json; do
  python3 -c "import json,sys; json.load(open(sys.argv[1]))" "$f" 2>"$TMP/err" && ok "$(basename "$f")" || { falla "$(basename "$f")"; cat "$TMP/err"; }
done

echo "2) Nombres repetidos entre los .js"
python3 - "$APP/static" <<'EOF' || FALLAS=$((FALLAS + 1))
import re, sys, collections, pathlib
static = pathlib.Path(sys.argv[1])
orden = re.findall(r'src="([^"]+\.js)"', (static / "index.html").read_text())
vistos = collections.defaultdict(list)
for f in orden:
    for n, linea in enumerate((static / f).read_text().splitlines(), 1):
        m = re.match(r'(?:const|let|var|class|function|async function)\s+([A-Za-z_$][\w$]*)', linea)
        if m: vistos[m.group(1)].append(f"{f}:{n}")
rep = {k: v for k, v in vistos.items() if len(v) > 1}
for k, v in rep.items(): print(f"  ❌ '{k}' está en: {', '.join(v)}")
if rep: sys.exit(1)
print("  ✅ ninguno repetido")
EOF

echo "2b) Clases de estilo repetidas entre style.css (Mi día) y tareas.css / notas.css"
python3 - "$APP/static" <<'EOF2' || FALLAS=$((FALLAS + 1))
import re, sys, pathlib
static = pathlib.Path(sys.argv[1])
def clases(f):
    s = re.sub(r'/\*.*?\*/', '', (static / f).read_text(), flags=re.S)
    return {c for sel in re.findall(r'([^{}]+)\{', s) if not sel.strip().startswith('@')
              for c in re.findall(r'\.([a-zA-Z][\w-]*)', sel)}
PERMITIDAS = {'hecha', 'on'}  # se comparten a propósito
rep = (clases('style.css') & (clases('tareas.css') | clases('notas.css'))) - PERMITIDAS
for c in sorted(rep): print(f"  ❌ .{c} existe en los dos: una pisa a la otra (ponle otro nombre)")
if rep: sys.exit(1)
print("  ✅ ninguna repetida")
EOF2

echo "2c) .map(funcion) con una función de 2+ datos (le llegaría el índice: así se rompió el marcador)"
python3 - "$APP/static" <<'EOF2' || FALLAS=$((FALLAS + 1))
import re, sys, pathlib
src = {f.name: f.read_text() for f in pathlib.Path(sys.argv[1]).glob('*.js')}
params = {}
for t in src.values():
    for m in re.finditer(r'(?:function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)|const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(([^)]*)\)\s*=>)', t):
        nombre = m.group(1) or m.group(3); ps = (m.group(2) if m.group(1) else m.group(4)) or ''
        params[nombre] = [p for p in ps.split(',') if p.strip()]
malos = [f"{f}:{n}: .{m.group(1)}({m.group(2)})" for f, t in src.items() for n, linea in enumerate(t.splitlines(), 1)
         for m in re.finditer(r'\.(map|filter|forEach|some|every|find|findIndex|flatMap)\(\s*([A-Za-z_$][\w$]*)\s*\)', linea)
         if len(params.get(m.group(2), [])) >= 2]
for x in malos: print(f"  ❌ {x} → usa .map(x => {x.split('(')[-1].rstrip(')')}(x))")
if malos: sys.exit(1)
print("  ✅ ninguno")
EOF2

echo "3) Copia de prueba: abrir cada pestaña"
LIFEBOT_DB="$TMP/prueba.db" LIFEBOT_PORT=$PUERTO LIFEBOT_HOST=127.0.0.1 python3 "$APP/server.py" >"$TMP/server.log" 2>&1 &
PID=$!
for _ in $(seq 30); do curl -s -o /dev/null "http://127.0.0.1:$PUERTO/" && break; sleep 0.2; done
for ruta in "/api/tareas" "/api/clases" "/api/eventos" "/api/proyectos" "/api/paginas" "/api/dias?desde=2026-01-01&hasta=2026-01-31" "/api/calendario?desde=2026-01-01&hasta=2026-01-08" "/api/ayuda"; do
  codigo=$(curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:$PUERTO$ruta")
  [ "$codigo" = "200" ] && ok "$ruta" || falla "$ruta respondió $codigo"
done
# pestaña → algo que tiene que aparecer en la página si cargó bien
# 📚 Notas: un proyecto y una página con bloques, para abrir el editor de verdad (y ver que sale su .md)
curl -s -o /dev/null -X POST "http://127.0.0.1:$PUERTO/api/proyectos" -d '{"nombre":"Prueba","estado":"en_curso"}'
codigo=$(curl -s -o /dev/null -w "%{http_code}" -X POST "http://127.0.0.1:$PUERTO/api/paginas" \
  -d '{"titulo":"Prueba","bloques":[{"id":"a","t":"h1","x":"Hola"},{"id":"b","t":"toggle","x":"Más","o":true,"hijos":[{"id":"c","t":"todo","x":"x"}]},{"id":"d","t":"table","filas":[["a","b"]]}]}')
[ "$codigo" = "201" ] && ok "crear página con bloques" || falla "crear página respondió $codigo"
ls "$TMP"/notas/2-*.md >/dev/null 2>&1 && ok "copia .md de las notas" || falla "no se escribió la copia .md de la página"
for par in "/|data-sec=\"sueno\"" "/#tareas/calendario|cal-grid" "/#tareas/todo|n-board" "/#tareas/uni|cl-grid" "/#tareas/notas|nt-tabla" "/#tareas/notas/2|bk-toggle"; do
  ruta="${par%%|*}"; busca="${par#*|}"
  "$CHROME" --headless=new --disable-gpu --no-first-run --user-data-dir="$TMP/chrome" \
    --enable-logging=stderr --v=0 --virtual-time-budget=4000 --dump-dom \
    "http://127.0.0.1:$PUERTO$ruta" >"$TMP/dom.html" 2>"$TMP/chrome.log"
  errores=$(grep -E "Uncaught|SyntaxError|ReferenceError|TypeError" "$TMP/chrome.log" | grep -v "favicon" | head -3)
  if [ -n "$errores" ]; then falla "pestaña $ruta tiene errores:"; echo "$errores" | sed 's/^/       /'
  elif ! grep -q "$busca" "$TMP/dom.html"; then falla "pestaña $ruta no se dibujó"
  else ok "pestaña $ruta"; fi
done
grep -q "⚠️" "$TMP/server.log" && { falla "el servidor de prueba anotó errores:"; grep "⚠️" "$TMP/server.log" | head -5; }

echo
if [ "$FALLAS" -gt 0 ]; then echo "⛔ $FALLAS problema(s). No se subió nada."; exit 1; fi
echo "Todo bien ✨"
[ "${1:-}" = "--solo-revisar" ] && exit 0

echo "4) Guardar en git y subir a GitHub"
cd "$AQUI"
[ "$(git branch --show-current)" = "main" ] || { echo "  ❌ No estás en la rama main: no subo nada."; exit 1; }
if [ -n "$(git status --porcelain)" ]; then
  # archivos NUEVOS que van a ir a GitHub: se muestran para que veas que no se cuele nada privado
  NUEVOS="$(git ls-files --others --exclude-standard)"
  [ -n "$NUEVOS" ] && { echo "  📄 Archivos nuevos que se suben:"; echo "$NUEVOS" | sed 's/^/     /'; }
  git add -A
  git commit -q -m "${1:-Subida del $(date '+%Y-%m-%d %H:%M')}" 2>"$TMP/err" && ok "commit: $(git log -1 --format='%h %s')" \
    || { echo "  ❌ git commit falló: no subo nada."; cat "$TMP/err"; exit 1; }
else
  ok "no había cambios nuevos para guardar"
fi
git push -q origin main 2>"$TMP/err" && ok "GitHub al día" \
  || { echo "  ❌ git push falló (¿GitHub tiene algo que tu Mac no? prueba: git pull):"; cat "$TMP/err"; exit 1; }
VERSION="$(git rev-parse HEAD)"

echo "5) Subir al servidor"
SSH="ssh -i $LLAVE -o BatchMode=yes -o ConnectTimeout=10"
$SSH "$SERVIDOR" true 2>/dev/null || { echo "  ❌ No llego al servidor. ¿Tailscale está prendido en la Mac?"; exit 1; }
# copia de la base antes de cambiar nada (se guardan las últimas 5)
$SSH "$SERVIDOR" 'cd ~/LifeBot/data && python3 -c "import sqlite3; a=sqlite3.connect(\"lifebot.db\"); b=sqlite3.connect(\"respaldos/antes-de-subir-$(date +%Y%m%d-%H%M).db\"); a.backup(b)" && ls -t respaldos/antes-de-subir-*.db | tail -n +6 | xargs -r rm' \
  && ok "copia de tu base hecha" || { echo "  ❌ No pude respaldar la base: no subo nada."; exit 1; }
# el servidor baja de GitHub (--ff-only: si alguien cambió algo a mano allá, se detiene en vez de mezclar)
$SSH "$SERVIDOR" 'cd ~/LifeBot && git pull -q --ff-only' 2>"$TMP/err" \
  || { echo "  ❌ El servidor no pudo hacer git pull (¿hay cambios a mano allá? mira: git status):"; cat "$TMP/err"; exit 1; }
EN_SERVIDOR="$($SSH "$SERVIDOR" 'cd ~/LifeBot && git rev-parse HEAD')"
[ "$EN_SERVIDOR" = "$VERSION" ] && ok "servidor en la versión ${VERSION:0:7}" \
  || { echo "  ❌ El servidor quedó en otra versión: allá ${EN_SERVIDOR:0:7}, en tu Mac ${VERSION:0:7}. Mira allá: git status y git log -1"; exit 1; }
$SSH "$SERVIDOR" 'systemctl --user restart lifebot; sleep 2; systemctl --user is-active lifebot >/dev/null && curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8000/' | grep -q 200 \
  && ok "LifeBot reiniciado y respondiendo" || { echo "  ❌ LifeBot no arrancó. Mira: journalctl --user -u lifebot"; exit 1; }
echo "Listo 🚀"
