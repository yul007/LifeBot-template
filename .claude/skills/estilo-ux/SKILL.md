---
name: estilo-ux
description: Reglas de diseño UX/UI de la dueña de LifeBot. Úsala para crear, cambiar o revisar cualquier pantalla, tarjeta, botón o ventana de la app.
disable-model-invocation: true
---

# Estilo UX/UI de LifeBot

Aplica estas reglas a la pantalla o al cambio que te pidan.
Si te pasan algo para revisar, di qué regla rompe cada parte y propón el arreglo.

## Las 12 reglas

1. **Cero relleno.** Nada de textos que explican, repiten o sobran (ej. "GMT-5", subtítulos, notas de ayuda).
   Si una etiqueta o caja no aporta, se quita.
2. **Un mismo diseño para la misma idea.** Todo progreso usa el anillo verde `anillo()` (tareas.js).
   Toda escala usa el slider (`campoSlider`). No inventes otro estilo para algo que ya existe.
3. **Una sola puerta.** Un botón con ícono que abre una ventana (como 📊 Progreso o 🎤 Charlas).
   No hagas una ventana distinta por cada cosa. Primero se ve todo junto ("🌈 Todas"); al elegir uno, solo ese.
4. **Lo pendiente, arriba.** Lo hecho o cerrado baja al final, para no hacer scroll por lo que ya está listo.
5. **Cada control junto a lo suyo.** El botón va al lado del dato que cambia (ej. "La tomé" junto a "Día X de 28").
6. **En el celular, poco alto.** Pestañas con íconos fijos, sin nombres que aparecen o desaparecen.
   Cuando hay muchas tarjetas o datos: una fila que se desliza a la derecha, no una lista que baja.
   Lo que se toca (casilla) queda fijo mientras lo demás se desliza.
7. **La app hace el trabajo.** Pon valores solos cuando se pueda (hora de ahora, prioridad Alta en pruebas, semestre de hoy).
   Ella siempre puede cambiarlos después.
8. **El color dice cuánto importa.** Rojo solo para lo que de verdad pesa (pruebas, proyectos, prioridad alta).
   Lo menos importante no debe asustar (deber con peso = oliva; prioridad baja = gris).
9. **Suave con ella.** Nada de notificaciones si no las pide; mejor un texto en "Mi día".
   Nunca P0/P1/P2. Palabras amables, sin presión.
10. **Contexto a la mano.** Muestra el dato del pasado que ayuda a decidir hoy (ej. el mismo día del ciclo pasado).
11. **Sus datos se cuidan.** No borres nada sin preguntar. Si cambia un nombre u opción, migra también los registros viejos.
12. **Look Notion, oscuro.** Seguir los colores y clases que ya existen (`tareas.css`, `style.css`); clases nuevas con prefijo único.

## Al terminar

- Prueba en tamaño computadora y celular (375 px) en la copia de prueba.
- Sube solo con `./deploy.sh`.
- Responde corto, con pasos numerados: qué cambió y cómo lo ve ella.
