# KroppAudio — Plan de remediación

> **Fecha:** 25 de diciembre de 2026
> **Objetivo:** que cargar, cortar, deshacer, reproducir y exportar funcione de verdad en un navegador, y que la demo lo muestre bien.
> **Alcance comprometido:** M0, M1, M2 y M3. El resto se decide después de M2. M5 espera a que el editor multimedia use la librería.
> **Referencia:** [PRD.md](PRD.md)

## Punto de partida

Comprobado el 25/12/2026 ejecutando el core y el renderer en Chrome:

| Situación | Resultado actual |
|---|---|
| Reproducir después de cortar | `TypeError`: el código crea un `AudioBuffer` falso y Chrome lo rechaza |
| Reproducir con cualquier efecto activo | El mismo `TypeError` |
| Exportar la mezcla después de cortar | El mismo `TypeError` |
| `canUndo()` después de cortar | `false`: nada se guarda en el historial |
| Eventos `edit:cut` y `selection:*` | No se emiten nunca |
| Exportar una pista con volumen, offset o `sampleRate` | Se ignoran los tres |
| Cortar 0–3 s y 1–2 s de un clip de 4 s | Quedan 2 s; debería quedar 1 s |
| Recortar a 0–2 s y 1–3 s | Salen 4 s; deberían ser 3 s |
| Cortar el 100 % del clip | El clip queda intacto |
| Cambiar el volumen durante la reproducción | No tiene efecto |
| Mover el cursor a 2 s y reproducir | Empieza en 0 |
| `addTrackFromUrl('/audio/a.wav')` | `TypeError: Invalid URL` |
| Dibujar dos pistas | La onda de la segunda no se ve |

Los 259 tests pasan porque usan una imitación de la Web Audio API que acepta lo que el navegador rechaza. `bun run lint` falla con 9 errores: 3 en el código confirmado y 6 en los cambios de la demo sin confirmar.

---

## Decisiones de diseño

### D1. Los cortes se guardan como una lista de trozos

El audio original no se modifica. Cada `Clip` guarda una referencia a él y la lista de trozos que se conservan:

```
original: cancion.mp3 (60 s)
trozos:   0–10 s, 20–60 s
```

- Los límites se guardan en **muestras enteras**, no en milisegundos, para no acumular errores de redondeo.
- Cortar, recortar y dividir devuelven un `Clip` nuevo que comparte el audio original. Deshacer consiste en volver a poner el `Clip` anterior.
- Un clip sin trozos es válido: dura 0 y se omite al reproducir y exportar. Los navegadores no permiten un `AudioBuffer` de longitud 0, así que nunca se intenta crear.
- `getAudioBuffer()` mantiene su firma. Devuelve el original si no hay cortes; si los hay, une los trozos en un `AudioBuffer` real cuando se le pide, sin guardarlo. Unir 5 minutos en estéreo tarda unos 50–70 ms en Chrome en esta máquina.

**Motivo:** guardar una copia por cada paso de deshacer costaría unos 100 MB con 5 minutos en estéreo, y hasta 5 GB con los 50 pasos por defecto. Además, un backend necesita saber qué trozos del original se conservan. Encaja con el principio 3 del PRD §4.1 (los `AudioBuffer` originales nunca se modifican).

### D2. Un solo grafo de audio para reproducir y exportar

Una única función conecta fuentes, efectos, fades, volumen, pan y salida, en ese orden. La automatización se aplica al volumen y al pan. La usan `play()` con `AudioContext` y `exportWAV()` con `OfflineAudioContext`. Así lo que se oye y lo que se exporta coincide por construcción.

El `StereoPannerNode` se configura con `channelCount = 2` y `channelCountMode = 'explicit'`. Con la configuración por defecto, una pista mono centrada pierde 3 dB (0,5 pasa a 0,354). Con esta configuración, el panner suma los dos canales iguales de una pista mono al moverla a un lado, así que su volumen se compensa para que ningún lado supere el nivel original.

### D3. Tests en un navegador real

- Vitest en modo navegador con Chromium para todo lo que toque Web Audio o canvas.
- Los tests actuales en Node se mantienen para la lógica pura: trozos, regiones, historial y eventos.
- El código de producción no incluye ningún `AudioBuffer` falso para Node.
- El audio de prueba se genera en el propio test (tonos y silencios), sin archivos binarios.

### D4. Cortar es local; la aplicación decide dónde genera el resultado

Con D1, cortar es editar una lista. La librería puede exportar un WAV en el navegador o describir la edición con datos, para que la aplicación genere el archivo donde quiera. No llama a ningún backend ni tiene una interfaz de procesador.

---

## Forma de trabajo

- Una rama y un PR por bloque numerado, nunca directamente sobre `main`.
- Cada corrección empieza con un test que falla por el motivo correcto.
- Cada PR añade una entrada en `CHANGELOG.md` y sube la versión. Los que solo tocan documentación no suben la versión.
- Antes de cerrar un PR: `bun run lint`, `bun run build` y `bun run test` sin errores.

---

## M0 — Base fiable

- [x] **0.1 Cambios de `apps/demo` sin confirmar.** Conservados en su propio PR.
- [x] **0.2 Lint en verde.** Quitar los `any` de `effects-chain.ts`, `track.ts` y `apps/demo/src/main.ts`, y el `!` de `effects-chain.ts:49`. Formatear con `bun run lint:fix`.
- [x] **0.3 Tests en navegador.**
  - Añadir `@vitest/browser-playwright` con la **misma versión** que el `vitest` instalado (4.1.5). La última publicada es la 5.1.2, y `latest` instalaría esa.
  - Separar en `packages/core` y `packages/renderer-canvas` los tests de Node y los de navegador.
  - Instalar Chromium en `ci.yml`.
  - Primer test: cargar un clip sin cortes, reproducirlo y exportarlo. Debe pasar ya.
- [x] **0.4 Documentación honesta.** Reescribir `PRD_STATUS.md` con el estado real por requisito. Añadir `LICENSE` (MIT). Completar el README con los 6 paquetes y cómo arrancar la demo.

**Terminado cuando:** lint, build y tests pasan, y al menos un test se ejecuta en Chromium.

---

## M1 — Core que funciona en el navegador

### 1.1 Cortes como lista de trozos (D1)
- [x] `Clip` guarda el audio original y sus trozos; `durationMs` se calcula a partir de ellos.
- [x] `getAudioBuffer()` y la exportación de una región crean `AudioBuffer` reales con `new AudioBuffer(...)`.
- [x] `cut()` y `trim()` unen primero las regiones solapadas y las limitan a la duración del clip.
- [x] Cortar el 100 % deja la pista con un clip vacío.
- [x] La copia de `effects-chain.ts` también usa un `AudioBuffer` real.
- [x] Eliminar `Clip.extractRegion`, `Clip.removeRegion` y `Clip.concat`, que dejan de usarse.

### 1.2 Deshacer y eventos
- [x] Guardar en el historial `cut`, `trim`, `split`, `addTrack`, `removeTrack` y `reorderTracks`. Un corte de varias regiones es un solo paso.
- [x] Emitir `edit:cut`, `edit:trim`, `edit:split`, `selection:changed`, `selections:changed` y `selections:cleared`. Los cambios hechos con `updateRegion` y `moveRegion` también avisan.
- [x] Emitir `engine:ready`, y `engine:destroy` antes de quitar los listeners. Exponer `off()` y `once()`.
- [x] Recalcular la duración del timeline tras cada edición, cambio de offset, deshacer y rehacer.
- [x] `splitAtPlayhead()`: la segunda mitad pasa a una pista nueva, como hace hoy la demo, y se deshace en un solo paso.

### 1.3 Reproducción (D2)
- [x] Extraer el grafo de audio compartido.
- [x] Corregir el inicio cuando la pista tiene offset y se reproduce desde la mitad.
- [x] Añadir `seek(timeMs)`, y que `play()` empiece donde está el cursor.
- [x] Aplicar al momento los cambios de volumen, pan, mute y solo.
- [x] `playSelection({ loop })` suma el offset de la pista: las regiones están en tiempo del clip y el cursor en tiempo del timeline.
- [x] `masterVolume` solo afecta a la escucha, no a la exportación (RF-1.5.5).
- [x] Respetar `sampleRate` del engine, y compartir un único `AudioContext` con el `Decoder`.
- [x] Las ediciones se oyen al momento durante la reproducción, y todas las pistas empiezan a la vez.

### 1.4 Exportación (D2)
- [x] Toda exportación pasa por `OfflineAudioContext` y respeta volumen, pan, offset y `sampleRate`.
- [x] Permitir elegir la pista con `trackId` y obtener `Blob` o `ArrayBuffer`. `exportWAV()` devuelve un `Blob`; el `ArrayBuffer` se obtiene con `await blob.arrayBuffer()`, sin una opción propia.

### 1.5 Carga
- [x] `addTrackFromUrl` acepta rutas relativas.
- [x] `UnsupportedFormatError` cuando **falla la decodificación**, no según la extensión: el navegador puede abrir formatos que no están en nuestra lista, como FLAC o AAC.

**Terminado cuando:** un test en Chromium hace cargar → cortar → deshacer → rehacer → reproducir → exportar y comprueba las muestras del WAV. Todas las filas del core en «Punto de partida» tienen su test.

---

## M2 — Renderer y demo

### 2.1 Dibujo correcto
- [x] Dibujar cada onda y sus regiones dentro de su pista.
- [x] Desplazar regla y cursor el ancho de la cabecera, **y también `getTimeFromX` y `getXFromTime`**. Si solo se mueve el dibujo, los clics caen 150 px desplazados.
- [x] Hacer configurable el ancho de la cabecera. La demo lo pone a 0, porque ya tiene sus propias cabeceras en HTML.
- [x] Dibujar cada clip en su offset y con su duración real, sin estirarlo a todo el ancho.
- [x] Aplicar los colores de `RendererOptions` y el color de cada pista.
- [x] Mostrar los marcadores y diferenciar la selección múltiple.

### 2.2 Zoom y desplazamiento
- [x] Una sola unidad de zoom: **píxeles por segundo**, en `Timeline` y en el renderer. Se hace antes de 2.1, que dibuja los clips con su duración real.
- [x] Subir el límite de 100 a 1000, el valor del PRD: ajustar un clip de 5 s a 1000 px necesita 200.
- [x] Dibujar solo la parte visible.
- [x] Los picos se calculan una vez sobre el audio original y se leen según los trozos.

### 2.3 Interacción y accesibilidad
- [x] Conectar el renderer al engine para que se actualice solo (PRD §7.4).
- [x] Mover del código de la demo al renderer: crear, ajustar y mover regiones, clic para posicionar y rueda para el zoom.
- [x] Desplazamiento vertical con `Shift` + rueda: las pistas que no caben en el canvas no se veían ni se podían editar.
- [x] `Ctrl` + arrastrar añade una región. Un clic sobre una región la quita de la selección.
- [x] Teclado: Espacio, Supr, Ctrl+Z, Ctrl+Shift+Z, Escape y Tab. Solo actúa cuando el editor tiene el foco.
- [x] Etiquetas ARIA y avisos para lectores de pantalla.

### 2.4 Demo
- [x] Activar los botones de zoom.
- [x] Evitar que Supr y Retroceso corten audio mientras se escribe en un campo.
- [x] Desactivar los botones de fade y automatización hasta M4: hoy dicen «aplicado», pero no cambian el sonido.
- [x] Desactivar también EQ y compresor: el EQ actual cambia el volumen por tramos de tiempo, no por frecuencia.
- [x] Mostrar todo lo que ya funciona en la librería. Los botones de fade vuelven a estar activos con los efectos `fade-in` y `fade-out`, que sí cambian el sonido. `setFadeIn`, `setFadeOut` y la automatización cambian el sonido desde M4.

**Terminado cuando:** el recorrido completo funciona en la demo en Chrome y Firefox, con dos pistas, una de ellas con offset. Hay tests en navegador de la posición de las ondas y de la conversión entre píxel y tiempo.

---

## Parada: decidir si se continúa

Después de M2 se revisa el resultado. M3 cambió el 26/12/2026, al conocer lo que necesita el editor multimedia: ya no es un cliente para un backend. M4 se confirmó el 26/12/2026, después de los límites del core (exportación por partes, marcadores y más pasos de deshacer). M6 está confirmado, y M5 espera a que el editor use la librería.

| Hito | Contenido | Condición para hacerlo |
|---|---|---|
| **M3 Audio largo** | Editar hasta 130 minutos sin decodificar el audio, y describir la edición con datos. | Hecho |
| **M4 Efectos** | Fades, automatización, EQ y compresor con nodos reales dentro del grafo de D2. | Hecho: el sonido, y la edición de los fades y la automatización con el ratón |
| **M5 Wrappers** | Solo el framework que se vaya a usar. Angular es la prioridad del PRD y necesita compilarse con `ng-packagr`. | Solo Angular, cuando el editor use la librería |
| **M6 Publicación** | Documentación, límites de tamaño, cobertura y versión para npm. | En curso: publicado en npm. La documentación de API, los límites de tamaño y la cobertura quedan sin hacer |

### Orden de M3 y M6

Un PR para cada paso:

- [x] Quitar `ProcessorAdapter`, `LocalProcessor`, la opción `processor` y `@kropp-audio/processor-remote`.
- [x] `track.getEdit()`: los trozos que se conservan, en el tiempo del audio original, y los fades. También cuando la pista une varios archivos y uno de ellos se ha cortado entero.
- [x] `playSelection({ skipGaps: true })`: reproducir solo las regiones seleccionadas.
- [x] `engine.addTrackFromMedia({ url, peaks })`: dibujar, reproducir, buscar y seleccionar sin decodificar el audio.
- [x] Cortes, deshacer, fades, `getEdit()` y `skipGaps` en esas pistas. Lo que no admiten falla con un error claro.
- [x] La demo muestra un archivo largo.
- [x] Preparar `core` y `renderer-canvas` para npm, y publicarlos desde la CI al subir su tag.
- [x] Hacer público el repositorio y publicar la primera versión: `core` 0.29.0 y `renderer-canvas` 0.8.0.

### Pendiente: integrar la librería en un editor multimedia

El siguiente uso previsto es cortar audio en un editor multimedia. Hoy no usa la librería ninguna aplicación. Lo que sea específico del editor va en el editor, no en la librería.

### Fuera del plan

- **Crossfade automático entre pistas (RF-2.3.4):** que las pistas se solapen es justo lo que hace una mezcla. Aplicarlo bajaría la música cada vez que entra la voz. Conviene quitarlo del PRD.
- **Extras P2:** medidores VU, ajuste a la rejilla, recorte de silencios y corte en cruce por cero.
- **Decodificar por partes archivos de más de 50 MB (RF-1.1.2):** `decodeAudioData` necesita el archivo completo. Requiere otra tecnología y un análisis aparte.
- **Menos de 500 MB con 10 pistas de 5 minutos (RNF-6.1.8):** no se puede cumplir con audio decodificado en memoria a 44,1 kHz. Son unos 530 MB en mono y 1 GB en estéreo. Hay que revisar el objetivo.

---

## Decisiones tomadas (25/12/2026)

1. **Los cortes no pasan por `ProcessorAdapter`** (D4). El PRD ya está actualizado.
2. **`test.mp3` queda fuera de git**, en `.gitignore`.
3. **Repositorio remoto privado en GitHub:** `jfarcas/kropp-audio`.
4. **Se eliminan `Clip.extractRegion`, `Clip.removeRegion` y `Clip.concat`** en el bloque 1.1.
5. **Se conservan los cambios de `apps/demo`.** El control de pan ya sirve, aunque solo se aplica al empezar a reproducir (1.3). Dividir y el panel de efectos funcionan desde que se corrigió el `AudioBuffer` (1.1): la reproducción fallaba después de usarlos. Los botones de fade y «Vol. Drop» no cambian el sonido hasta M4 y se desactivan en 2.4.
6. **El procesamiento remoto (M3) se hará** después de M2. Los detalles del backend se concretan al llegar a ese hito.

## Decisiones tomadas (26/12/2026)

7. **M3 (remoto) y M5 (wrappers) esperan a que empiece el editor multimedia.** Con él se sabrá qué backend y qué framework hacen falta.
8. **La librería no llama a ningún backend.** Sustituye a las decisiones 6 y 7 en lo que se refiere a M3. La interfaz de procesador se elimina antes de publicar en npm.
9. **La primera versión admite audio de hasta 130 minutos**, en Chrome y Firefox. Safari es opcional y los móviles quedan fuera.
10. **La librería solo exporta WAV**, y será pública en npm.

## Decisiones tomadas (28/12/2026)

11. **Primero se publican `core` y `renderer-canvas`**, desde la CI. Los wrappers quedan privados.
12. **El repositorio será público.** Sustituye a la decisión 3.
