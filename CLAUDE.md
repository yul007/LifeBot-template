# LifeBot 💜

Plantilla de LifeBot: app personal para registrar el día (sueño, ánimo, energía, dolor, comida, ejercicio, hábitos),
tareas, calendario, clases de la U y notas. Una IA lee esos datos y ayuda a organizarse.
La base de datos empieza vacía: se crea sola en `data/lifebot.db` la primera vez que corre la app.

## Reglas de comunicación (siempre)
- Español. Textos cortos.
- Todo **gratis** (aunque cueste más pasos). Preferir open source o hecho a mano.
- Los datos de salud **nunca** se usan para marketing ni para vender algo.

## Arquitectura
| Pieza | Qué es | Estado |
|---|---|---|
| `app/` | Formulario diario (web, se instala en el iPhone/iPad). Python **solo con la librería estándar** + SQLite | ✅ v1 |
| `data/lifebot.db` | Base de datos: `dias`, `ajustes`, `tareas`, `clases`, `notas_clase`, `eventos`, `proyectos`, `paginas`, `imagenes` (migraciones en `app/db.py`) | ✅ |
| 📚 Notas | Base de conocimiento tipo Notion dentro de LifeBot (ver abajo) | ✅ 2026-12-15 |
| Tareas | 3 pestañas estilo Notion: 📅 Calendario · ☰ To Do · 🎓 Uni (ver abajo) | ✅ 2026-12-12 |
| Ventana de hábitos | Tocar un emoji de arriba → qué es + estadísticas con 2 gráficos (`app/static/habitos.js`) | ✅ 2026-12-10 |
| Servidor | Laptop del hermano (ASUS ROG G14, Linux Mint 22.3). Corre la app 24/7 | ✅ 2026-12-05 |
| Tailscale | Para entrar a la app desde fuera de casa (gratis, privado) | ✅ |
| Cerebro | Claude Code (plan Pro) + Telegram con *Claude Code channels* (`--channels plugin:telegram@claude-plugins-official`). Necesita una sesión abierta → la corre el servidor | ⏳ |
| Audios | Audio por Telegram → Whisper local (gratis) → Claude rellena el día | ⏳ |
| Dashboard | Resumen del día, alertas, scoreboard y leaderboard | ⏳ |
| Predicción | Primero reglas con sus disparadores; con 2-3 meses de datos, regresión logística | ⏳ |

## Cuándo y prioridad de las tareas
Cuándo = 🔥 Hoy · ☀️ Mañana · 📅 Esta semana (próximos 7 días) · 🌙 Cuando pueda · ✅ Lista. **Nada de P0/P1/P2.** (El 2026-12-15 ella pidió un campo "Prioridad" alta/media/baja: ese nombre sí está bien.)

## Servidor (funcionando desde 2026-12-05)
- **Enlace de LifeBot:** https://yulks-rog-zephyrus-g14-ga402xv-ga402xv.taild72477.ts.net (solo con Tailscale prendido)
- SSH desde la Mac: `ssh -i ~/.ssh/lifebot yulks@100.104.114.18` (usuario `yulks`). sudo pide contraseña: solo ella la escribe.
- Datos en el servidor: `~/LifeBot/data/lifebot.db`. La copia de la Mac ya NO es la oficial.
- Actualizar código: **siempre** `./deploy.sh` desde la Mac (revisa sintaxis, nombres repetidos entre .js y abre cada pestaña en Chrome invisible; si todo va bien hace commit + `git push` a GitHub, respalda la base, el servidor hace `git pull --ff-only` y reinicia). `./deploy.sh "mensaje"` usa ese mensaje de commit. `./deploy.sh --solo-revisar` solo revisa.
- **GitHub:** repo privado `yul007/LifeBot` (rama `main`). Mac → GitHub por HTTPS (gh); servidor → GitHub por SSH con deploy key de solo lectura `~/.ssh/github_lifebot`. `data/` nunca se sube (.gitignore). Nunca editar código a mano en el servidor: rompe el `pull --ff-only`. Pestaña nueva → agregarla a la lista "for par in" del script.
- Compu del hermano → **Linux Mint 22.3 Cinnamon** (ella autorizó borrarla). Sin cable de red: usa Wi-Fi.
- `servidor/lifebot.service`: corre la app en `127.0.0.1:8000` (solo se entra por Tailscale, no por el Wi-Fi de la casa: no tiene contraseña).
- `servidor/lifebot-respaldo.timer`: corre `app/respaldo.py` todos los días a las 3:00 y guarda 30 días en `data/respaldos/`.
- `servidor/instalar.sh`: instala los servicios, evita que la compu se duerma, activa las actualizaciones automáticas y deja el firewall abierto solo para Tailscale.
- HTTPS privado: `sudo tailscale serve --bg 8000`. La primera vez pide habilitar HTTPS en la consola de Tailscale (lo hace ella).
- Pasos: grabar USB → instalar Mint → Tailscale + openssh-server → SSH desde la Mac con llave → `rsync` de LifeBot sin `data/` → `instalar.sh` → mover `lifebot.db` (apagar antes el servidor de la Mac) → nuevo enlace en el iPhone → Claude Code + Telegram.
- Pendiente: segunda copia de los respaldos fuera del servidor (p. ej. que la Mac la jale).

## Cómo correr la app
```bash
python3 ~/LifeBot/app/server.py
```
Se abre en http://localhost:8000. Desde el celular, en el mismo Wi-Fi, usar la IP que imprime la consola.
Las secciones, íconos, colores y metas del día viven en `app/static/secciones.json`.
Tipos de campo: `escala` (círculos, una opción), `multi` (círculos, varias), `slider` (deslizar; cada número es un emoji),
`dolor` (0-10), `hora`, `numero`, `contador`, `texto`.
**Nunca cambiar `id` ni `v` de algo con datos guardados** (se pierde el historial). Íconos, textos, colores y orden sí se pueden cambiar.

## Tareas, calendario y uni (2026-12-12)
LifeBot es la **fuente de verdad**: ella mete sus datos a mano (desde 2026-12-17 ya no se importa nada de Notion).

**Backend**
- `app/db.py`: conexión + migraciones con `PRAGMA user_version` (para cambiar tablas: agregar `_v3` a `MIGRACIONES`, nunca editar las viejas).
- `app/recursos.py`: cada tabla se describe con `Campo(...)` (tipo, doc, opciones, límites). De ahí salen la validación,
  el CRUD genérico `/api/<recurso>[/<id>]` (tareas, clases, notas_clase, eventos) y `/api/ayuda` (manual para el cerebro IA).
- `GET /api/calendario?desde&hasta` junta tareas con fecha + clases (horario semanal) + eventos, ya con su color.
- Subtareas: `padre_id`, **un solo nivel**. La madre está hecha ⇔ todas sus subtareas; marcar la madre marca/desmarca todas.
  Heredan `area` y `clase_id` de la madre.
- "Cuándo" NO se guarda: se calcula con la fecha (⏰ Atrasadas · 🔥 Hoy · ☀️ Mañana · 📅 Esta semana · 🗓️ Más adelante · 🌙 Cuando pueda).

**Colores (los decidió ella)**: 🔴 pruebas y deberes/proyectos de gran peso · 🟡 horario de clases · 🟢 deberes livianos de la U ·
🟣 cualquier otro evento o tarea personal · ⚪ rutina (levantar, almuerzo, bib y dormir, comida de miaus). Regla en `color_tarea()`.

**Frontend** (`app/static/`, JS sin build; `app.js` carga al final)
- `tareas.js` estado y reglas compartidas (columnas, colores, rueda de progreso) · `tareas-panel.js` panel lateral (tarea/clase/evento)
- `vista-todo.js` tablero tipo Notion con filtro Ambas/Universidad/Personal/✅ Completadas. U y personal van **mezcladas** en las
  mismas columnas (sin carriles: a ella no le gustan). Las tarjetas NO muestran la fecha (la columna ya lo dice);
  en "Ambas" llevan al centro una etiqueta grande de sección (Universidad / Personal).
  Tampoco muestran la clase (le daba peso visual). Progreso = anillo verde continuo (`anillo()` en tareas.js), sin pedazos:
  en tareas con subtareas y en cada clase (`/api/clases` trae `progreso {total, hechas}` de sus tareas principales). Las hechas se tachan, se desvanecen y solo se ven en Completadas.
- `vista-calendario.js` estilo Notion Calendar: arrastrar = mover, borde de abajo = duración, "Todo el día" ↔ cuadrícula,
  clic en hueco = crear. Arrastrar un hueco a los lados (o 2 dedos en el trackpad) mueve el primer día de día en día
  (se dibujan 3 tandas de días: la de antes y la de después van escondidas). Clases y rutinas que se repiten no se arrastran (se editan en su panel).
- `vista-uni.js` Evaluaciones con filtro Faltan/Completas/Ambas (solo fecha, sin hora) · clases filtradas por **semestre**
  (`clases.semestre`, migración v3; empezó en el 6to) · tablero U con Pendientes/Completadas. Evaluaciones (mismos cortes que su fórmula de Notion: hoy / vencido / ≤5 urgente / ≤10 / ≤15 / ≤20 / más),
  tarjetas de clases con notas del profe, y el tablero solo universidad.
- `tareas.css` estilo Notion oscuro. Rutas: `#tareas/calendario|todo|uni` (`#recordatorios` = todo).
- En "Mi día" (hoy) sale un aviso con las tareas de hoy, y el botón 📝 abre las tareas.

## Tarjetas y hábitos (2026-12-10)
- Cada tarjeta se contrae con la flechita (o tocando el título). Se guarda en `ajustes.contraidas = {fecha: [ids]}`
  (solo 7 días): al día siguiente todas vuelven abiertas.
- Cada meta de `secciones.json` tiene `info` (qué es), `cuenta` (cuándo suma) y `unidad` opcional: eso sale en la ventana.
- Estadísticas: puntos por día (1 / ½ / 0) en barras y **compuesto** = suma acumulada (nunca baja). Rangos 7 / 30 / Todo.
  Días sin registro no restan (no hay barra).

## 2026-12-13 · día difícil, salud en el calendario, recordatorios e ícono
- **🫶 Día difícil** (botón en To Do, y en el aviso "Día suave" de Mi día): en Hoy quedan solo las pruebas/deberes/proyectos de la U que se entregan HOY; lo demás de Hoy y Atrasadas pasa a mañana. Abre un diálogo con lo que cambió + "Deshacer" (guarda las fechas viejas en localStorage `lifebot.dificil`, solo por ese día).
- **Salud en el calendario**: debajo de cada día, 🩷 n = dolor de Mi día (columna rosada si ≥ 4). Clases CSS con prefijo `cs-` (`.dolor` ya existe en style.css).
- **Recordatorios en el iPhone (Web Push)**: `app/push.py` (cifrado RFC 8291 + firma VAPID con la librería `cryptography` que trae Mint; llaves en `data/vapid.json`), migración v4 (`push_subs`, `push_enviados`), un hilo revisa cada minuto. Reglas en `que_avisar()`. Front: `static/sw.js` + `static/campana.js` (botón 🔕/🔔 arriba). En iPhone solo funciona abriendo LifeBot desde el ícono de la pantalla de inicio.
- **Ícono**: `static/icono.svg` → PNG con Chrome headless + `sips` (apple-touch-icon 180, icono-192/512, favicon).
- **Choques de nombres**: todos los .js comparten espacio y style.css + tareas.css también. `deploy.sh` revisa ambos.
- **Barra de pestañas única** (`header.n-top` fuera de #app-dia/#app-tareas): 🌈 Mi día · 📅 Calendario · ☰ To Do (con número de hoy) · 🎓 Uni + 🔔. Mi día ya no tiene su fila propia; su `.top` queda pegado debajo (top: 52px + safe-area). En ≤520px las 4 pestañas son solo íconos fijos (54px), sin nombres. En Mi día las tarjetas contraídas bajan al final (`.card.cerrada { order: 1 }`).
- "+ Nueva clase" está en la fila de semestres (ya no es tarjeta). Las metas ya no muestran la caja "Hoy".
- Todos los círculos de progreso usan `anillo()` (tareas.js), también el marcador de Mi día. Nada de anillos propios.
- Bug arreglado: `METAS.map(evaluar)` le pasaba el índice como datos (marcador en 0%). deploy.sh ahora busca ese patrón (2c).
- **Fechas de semestre**: ajuste `semestres` = {"6": {"inicio", "fin"}}. `calendario()` solo pone las clases de ese semestre entre esas fechas. Se editan en Uni con el chip "📅" junto a los semestres. 6to: 2027-01-11 → 2027-05-16.
- **Progreso** (habitos.js `abrirProgreso(meta?)`): una sola ventana para las estadísticas. Sin meta = "🌈 Todas" (puntos, promedio, mejor día, anillo por meta, marcador por día, compuesto); con meta = solo esa. Se abre con el botón 📊 junto a las metas, el anillo del marcador o cualquier emoji de meta. Ya no existe la ventana de info por hábito.
- **"🎯 Aún puedes lograr hoy"** (app.js `recordatoriosMetas` / `bannerMetas`): solo en Mi día de hoy, sin notificaciones. Según la hora muestra las metas que aún se pueden cumplir: 👗 hasta 12:00, 🍽️ desde 1 h antes hasta 19:30, 😴 desde 20:30 hasta 22:30, 💧/📚 de 8:00 a 22:00, 💭/📱/🚀 todo el día. Máx 4, ordenadas por cuál se acaba antes; ⏰ cuando quedan ≤3 h. Tocar una lleva a su tarjeta. Se refresca cada minuto.

## 🎤 Charlas (coloquios) — Uni
- Botón "🎤 N/40" en la cabecera de Uni → ventana (#modal) con anillo total, chips por semestre y lista.
- Se guardan en `ajustes.charlas = {"5": {"previas": 17, "lista": [{"n": "nombre", "f": "AAAA-MM-DD"}]}}`.
  `previas` = las que ya estaban contadas en Notion (Sem1 2, Sem2 4, Sem3 2, Sem4 7, Sem5 17 → 32).
- El semestre por defecto sale de `ajustes.semestres` (semestreHoy). Meta: 40.

## Dolor (2026-12-14)
- "¿Cuánto?" es un slider 0–10 (campoSlider muestra `o.v`). Se quitó Vientre (todo pasó a Pelvis en la BD) y se agregó 🚽 Constipación.
- Colores de tareas: prueba o proyecto con peso → rojo; deber con peso → `oliva` (naranja verdoso, --b-oliva #9fb83c); resto U → verde; personal → morado.
- Prioridad (2026-12-15, ella la pidió con ese nombre): columna `tareas.prioridad` alta|media|baja|null (migración _v5).
  Se ve en el borde del cuadrito (`.casilla.prio-*`): alta rojo, media naranja, baja/null gris. Prueba y proyecto → alta solos
  (al crear o al cambiar el tipo, si no mandan prioridad). Se cambia en el panel (🚩 Prioridad).
- Uni en celular (≤900px): clases en una fila que se desliza (.cl-grid flex + scroll-snap); cada evaluación en una línea deslizable con la casilla fija (sticky).
- Skill `/estilo-ux` (`.claude/skills/estilo-ux/SKILL.md`): sus 12 reglas de diseño. Solo se usa cuando ella la llama (disable-model-invocation). Está en git: va a GitHub y al servidor (allá no hace nada).

## 📚 Notas — base de conocimiento (2026-12-15)
Se quiso TODO en una sola app (no Obsidian ni SiYuan) y eligió **editor de bloques tipo Notion**. Empieza de 0 (no se importa Notion).
- **Datos** (migración _v6): `proyectos` (nombre, emoji, tipo proyecto|aprendizaje, estado idea|en_curso|pausado|terminado, meta, link, inicio, fin) ·
  `paginas` (titulo, emoji, padre_id = subpágina, proyecto_id, bloques JSON) · `imagenes` (BLOB, así entran en el respaldo diario) · `tareas.proyecto_id`.
- Cada proyecto nace con **su página** (paginas.proyecto_id, única). Nombre/ícono del proyecto ⇔ título/ícono de su página (se sincronizan en recursos.py).
  Borrar proyecto = se va su página; sus tareas quedan sin proyecto y sus subpáginas pasan a 📄 Páginas. Borrar página = sus subpáginas suben un nivel.
- `GET /api/paginas` NO trae los bloques (pesan): `GET /api/paginas/<id>` o `?con_bloques=1`. Búsqueda `?q=`. `/api/proyectos` trae progreso, pagina_id y siguiente tarea.
- **Copia en Markdown** (`app/notas_md.py`): cada página se escribe sola en `data/notas/<id>-<titulo>.md` (solo de ida; lo oficial es la base). Para que el cerebro IA lea con grep.
- **Front**: `vista-notas.js` (pestaña, barra lateral, tabla de proyectos, página con datos + tareas del proyecto) · `notas-editor.js` (`bkEditor`, hecho a mano, sin librerías) · `notas.css` (prefijos `nt-` y `bk-`).
  Rutas `#tareas/notas` y `#tareas/notas/<id>`. En el panel de una tarea sale 🚀 Proyecto.
- Editor: "/" menú · atajos `# ` `## ` `- ` `1. ` `[] ` `> ` (desplegable) `"` ``` ``` ``` `---` · ⌘B/I/U/E/K, ⇧⌘S · ⌘Z propio (agrupa lo escrito) · Tab sangría en listas · ⋮⋮ arrastrar/opciones ·
  pegar foto o arrastrarla (se achica a 1600 px) · pegar varias líneas = varios bloques. Se guarda solo (700 ms). `el()` solo aplana UN nivel: usar flatMap para listas anidadas.
- Pendiente / ideas: mover páginas arrastrando en la barra lateral, links a otras páginas (@), tabla con orden/filtros, que el cerebro IA use proyectos + tareas para decir qué hacer.
