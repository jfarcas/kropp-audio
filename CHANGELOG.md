# Changelog

## [Sin publicar]

### Añadido

- `@kropp-audio/core` 0.30.0: `engine.clearHistory()` vacía el historial de deshacer y rehacer, sin cambiar las pistas. Añadir una pista es un paso del historial, así que deshacer todo la quita. Si se llama después de cargar el audio, deshacer llega solo hasta ese punto. No emite ningún evento.

### Cambiado

- `@kropp-audio/renderer-canvas` 0.8.1: admite `core` 0.30. No tiene otros cambios.

### Documentación

- El README explica cómo instalar los paquetes desde npm. El plan y el estado recogen que ya están publicados.

## Primera versión en npm: core 0.29.0 y renderer-canvas 0.8.0 (28/12/2026)

Reúne todos los cambios hasta esta versión, también los de versiones anteriores que no llegaron a npm.

### Añadido

- `@kropp-audio/core` 0.28.0: `track.fadeSelections(direction, curve)` aplica un fade a cada región seleccionada, sin cambiar el audio de alrededor. Funciona también con el audio de `addTrackFromMedia`. Si después se corta parte de su audio, el fade recorre lo que queda. `track.rangeFades` da estos fades y `track.setRangeFades(fades)` los cambia o los quita, siempre con deshacer y rehacer. `getFadeValue` tiene un equivalente para ellos, `getRangeFadeValue(fade, timeMs)`.
- `@kropp-audio/core` 0.28.0: `getEdit()` incluye esos fades en `rangeFades`, en el tiempo del resultado. Quien genere el archivo fuera del navegador también tiene que aplicarlos.
- `@kropp-audio/renderer-canvas` 0.8.0: dibuja los fades de las selecciones, con la forma de su curva. No tienen tirador para cambiarlos con el ratón.
- Demo 0.3.0: «Help» abre en otra pestaña una página de ayuda, en inglés. Explica cómo usar el editor, sobre qué actúa cada botón, los atajos, lo que no admite el audio largo y cómo funciona por dentro.
- Demo 0.2.0: con una selección, «Fade In» y «Fade Out» se aplican a ella. Sin selección siguen en los extremos de la pista. «Clear Fades» quita los fades de selecciones: los que tocan la selección, o todos si no hay ninguna.
- Demo 0.1.0: «Try a Sample» abre una voz, música y un timbre, cada uno en su pista, y «Try 2 Hours of Audio» abre un audiolibro de dos horas sin decodificarlo. Si ya hay pistas, pregunta antes de sustituirlas. `bun run samples` descarga el audiolibro, que no está en el repositorio.
- `demo.yml`: al subir un tag `demo-vX.Y.Z` de `main`, la CI publica la demo en GitHub Pages.
- `@kropp-audio/core` 0.25.1 y `@kropp-audio/renderer-canvas` 0.6.1: listos para npm, con licencia, repositorio y README propios. Solo se publica el código compilado. Los paquetes de Angular, React y Vue quedan marcados como privados, para no publicarlos por error.
- `release.yml`: antes de publicar, comprueba que `bun.lock` tiene las versiones actuales. Si no, `renderer-canvas` pediría una versión anterior de `core` y no se podrían instalar juntos.
- `release.yml`: al subir un tag `core-vX.Y.Z` o `renderer-canvas-vX.Y.Z` de `main`, la CI comprueba y publica ese paquete en npm, sin guardar ningún token.
- Demo: «Open Long Audio» abre un audio de horas sin decodificarlo, junto con su archivo de picos, que crea `bun run peaks <audio>` con ffmpeg. Mientras está abierto, lo que no admite ese tipo de audio aparece desactivado.
- `@kropp-audio/core` 0.25.0: las pistas de `addTrackFromMedia` se pueden cortar y recortar, también durante la reproducción, con deshacer y rehacer, y admiten `playSelection({ skipGaps: true })`. `getEdit()` da lo mismo que en una pista decodificada con los mismos cortes. Al llegar a un corte, la reproducción salta el audio quitado, que no se oye, y puede quedar un hueco corto. Mover la pista en el tiempo sigue sin estar disponible.
- `@kropp-audio/core` 0.24.0: `engine.addTrackFromMedia({ url, peaks })` añade audio largo sin decodificarlo, con los picos que da la aplicación. Se puede dibujar, reproducir, buscar y seleccionar, y cambiar su volumen, su mute y sus fades. Tiene que ser la única pista, y el servidor tiene que aceptar peticiones de rango y CORS. Los cortes y `skipGaps` todavía no están disponibles. Lo que no se admite falla con `NotDecodedError`.
- `@kropp-audio/core` 0.24.0: evento `playback:error` cuando el audio de `addTrackFromMedia` no puede empezar o deja de llegar. La reproducción se pausa donde estaba.
- `@kropp-audio/core` 0.23.0: `playSelection({ skipGaps: true })` reproduce solo las regiones seleccionadas, una detrás de otra, y se puede combinar con `loop`. Las demás pistas también saltan lo que hay entre ellas. Suena igual que después de recortar, salvo los fades, que siguen en los extremos del clip. Por defecto se sigue reproduciendo desde la primera región hasta la última.
- Demo: la casilla «Skip gaps» reproduce solo las regiones seleccionadas al pulsar «Play Sel.».
- `@kropp-audio/core` 0.22.0: `track.getEdit()` describe con datos los cortes y los fades de una pista, para repetirlos fuera del navegador. Los tiempos son siempre los del audio original, también si la pista une varios archivos y uno se ha cortado entero. Falla si la pista tiene volumen, pan, automatización o efectos activos, que no puede describir.
- `@kropp-audio/core` 0.22.0: `Clip.originalDurationMs`, `Clip.originalNumberOfSamples` y `Clip.getOriginalRanges()`, y `sourceOffset` en cada trozo de un clip: dónde empieza su audio dentro del original.
- `@kropp-audio/core` 0.20.0: evento `track:count-high` al pasar de 16 pistas, con las que hay (`count`) y las recomendadas (`recommendedMax`). No es un límite: se pueden seguir añadiendo. Avisa una sola vez al añadir varias seguidas, y no al deshacer ni al rehacer.
- Demo: la casilla «Loop selection» repite la selección al pulsar «Play Sel.», y también se puede usar con el teclado. Mayús + clic sigue funcionando.
- Demo: aviso en la barra inferior al pasar de 16 pistas.
- `bun run typecheck` comprueba los tipos de todos los paquetes y de la demo, tests incluidos, también en la CI.
- Tests en Firefox y WebKit para `@kropp-audio/core`, `@kropp-audio/renderer-canvas` y la demo, también en la CI: `bun run test:firefox` y `bun run test:webkit`.
- `@kropp-audio/renderer-canvas` 0.6.0: los marcadores muestran su nombre junto a la línea, en la parte baja de la pista. Si no cabe antes del siguiente marcador, se recorta o se oculta.
- `@kropp-audio/renderer-canvas` 0.6.0: arrastrar la cabecera de una pista la cambia de orden, en un solo paso de deshacer. Una línea indica dónde quedará.
- `@kropp-audio/core` 0.19.0: deshacer y rehacer mute, solo, el nombre de la pista, y añadir, cambiar, mover y quitar marcadores y otras regiones. Las selecciones no entran en el historial.
- `@kropp-audio/core` 0.19.0: `createRegion(startMs, endMs, type, label)` crea una región con su nombre, y `removeRegions(ids)` quita varias. Cada una es un solo paso de deshacer.
- Demo: campos para seleccionar un tiempo exacto en la pista activa, en milisegundos o como MM:SS.mmm.
- Demo: poner nombre a los marcadores al añadirlos, y reordenar las pistas arrastrándolas en la lista.
- `@kropp-audio/renderer-canvas` 0.5.0: los fades se dibujan sobre la onda, con la forma de su curva y sombreando lo que atenúan. Un tirador en cada extremo del clip cambia su duración con el ratón y conserva la curva.
- `@kropp-audio/renderer-canvas` 0.5.0: editor de la automatización de volumen y pan. `renderer.editMode`, o la opción `editMode`, elige lo que edita el ratón: `'selection'` (por defecto), `'volume'` o `'pan'`. Pulsar sobre una pista añade un punto, arrastrarlo lo mueve y un doble clic lo quita. Mientras se edita la selección, la automatización que tiene puntos también se ve.
- `@kropp-audio/core` 0.18.0: `Automation.addPoints(points)` añade varios puntos en un solo paso de deshacer.
- `@kropp-audio/core` 0.18.0: `getFadeValue(t, curve)` y los tipos `Fades` y `FadeCurve` son públicos, para dibujar los fades con la misma curva que se oye.
- Demo: una lista elige lo que edita el ratón: la selección, el volumen o el pan.
- `@kropp-audio/core` 0.17.0: `setFadeIn()` y `setFadeOut()` cambian el sonido al reproducir y al exportar, con sus tres curvas. Los fades siguen en los extremos del clip después de cortar o recortar. Al dividir, la primera mitad conserva el fade in y la segunda el fade out.
- `@kropp-audio/core` 0.17.0: la automatización de volumen y pan cambia el sonido, con las tres interpolaciones. La de volumen multiplica el volumen de la pista y la de pan se suma a su pan. Va en el tiempo del clip y sigue en el mismo audio al mover, cortar, recortar o dividir.
- `@kropp-audio/core` 0.17.0: el efecto `pan` mueve el sonido. Antes no hacía nada.
- `@kropp-audio/core` 0.17.0: deshacer y rehacer los fades y la automatización, que también avisan con `track:changed`.
- Demo: efectos de ecualizador, compresor y pan, con sus controles. El botón «Vol. Drop» baja el volumen durante 2 s desde el cursor.
- `@kropp-audio/core` 0.16.0: deshacer y rehacer cambios de volumen, pan, offset y efectos. Los cambios seguidos de un mismo valor, como al arrastrar un control, son un solo paso.
- `@kropp-audio/core` 0.16.0: `track:changed` también avisa de los cambios en los efectos.
- `@kropp-audio/core` 0.15.0: `playSelection({ trackId })` reproduce la selección de esa pista. Sin `trackId`, la de la primera pista que tenga una, como hasta ahora.
- Demo: mover una pista en el tiempo, reordenar las pistas, cargar audio desde una URL y añadir marcadores.
- Demo: efectos de fade in, fade out y normalizar, controles para los parámetros de cada efecto y orden de los efectos.
- Demo: formato de la exportación (16, 24 o 32 bits, y 44,1, 48 o 96 kHz) y progreso de la carga y de la exportación.
- Demo: tests en Chromium, también en la CI.
- `@kropp-audio/core` 0.14.0: `engine.addTrackFromFiles(files)` une varios archivos seguidos en una sola pista, en el orden en que se pasan. Un corte puede ir de un archivo al siguiente, y el hueco se cierra. Si uno no se puede cargar, no se añade nada. Para que no se oiga la unión, el engine tiene que usar la misma frecuencia de muestreo que los archivos (opción `sampleRate`).
- `@kropp-audio/core` 0.14.0: `Clip.join(clips)` une clips sin copiar su audio, y cada trozo de un clip indica de qué audio sale (`source`).
- `@kropp-audio/core` 0.14.0: `UnsupportedFormatError` incluye el nombre del archivo que no se puede decodificar (`fileName`).
- Demo: al abrir varios archivos a la vez, se unen en una pista ordenados por nombre.
- `@kropp-audio/core` 0.13.0: `engine.cutSelections()` corta las regiones seleccionadas de todas las pistas en un solo paso de deshacer, y devuelve las pistas que cambian.
- `@kropp-audio/renderer-canvas` 0.4.0: edición con el teclado cuando el editor tiene el foco. Espacio reproduce y pausa, Supr corta las regiones seleccionadas, Escape limpia la selección, Ctrl+Z y Ctrl+Mayús+Z deshacen y rehacen, y las flechas desplazan el timeline. Tab recorre las regiones y después sale del editor.
- `@kropp-audio/renderer-canvas` 0.4.0: los lectores de pantalla describen las pistas del editor y anuncian los cortes, recortes, divisiones, deshacer, rehacer, las pistas que se añaden o quitan y el final de la exportación. Los textos están en inglés.
- `@kropp-audio/core` 0.12.0: `engine.isPlaying`.
- `@kropp-audio/renderer-canvas` 0.3.0: edición con el ratón. Arrastrar selecciona en la pista que está bajo el puntero, y Ctrl o Cmd + arrastrar añade otra región. Los bordes de una región la ajustan, el centro la mueve y un clic la quita. Un clic fuera de las regiones mueve el cursor, y la rueda cambia el zoom entre `minZoom` y `maxZoom`.
- `@kropp-audio/renderer-canvas` 0.3.0: desplazamiento vertical con Mayús + rueda o con `scrollTop`, para las pistas que no caben en el canvas. La opción `onVerticalScroll` avisa a las páginas que tienen sus propias cabeceras, y `getTrackFromY(y)` devuelve la pista que hay a esa altura.
- `@kropp-audio/core` 0.10.0: evento `track:changed` cuando cambia el nombre, la mezcla, el clip, el offset o las regiones de una pista, y evento `timeline:changed` cuando cambia la duración, el cursor, el zoom o el desplazamiento.
- `@kropp-audio/core` 0.9.0: `PeakProvider.getClipPeaks(clip)` devuelve los picos de un clip a partir de los del audio original, que se calculan una sola vez. Cortar, dividir o deshacer ya no obliga a recorrer el audio.
- `@kropp-audio/core` 0.9.0: `Clip.sourceBuffer`, el audio original de un clip, es público y de solo lectura.
- `@kropp-audio/renderer-canvas` 0.1.0: opción `headerWidth`, el ancho de las cabeceras de pista. Con 0 no se dibujan, para páginas que ya tienen las suyas.
- `@kropp-audio/renderer-canvas` 0.1.0: `offsetMs` en los datos de cada pista, para dibujar el clip y sus regiones en su sitio del timeline.
- `@kropp-audio/renderer-canvas` 0.1.0: los marcadores se dibujan, y varias selecciones a la vez tienen un borde distinto al de una sola.
- `@kropp-audio/core` 0.7.0: `UnsupportedFormatError` cuando el navegador no puede decodificar el audio, con el formato detectado (`format`) y los formatos habituales (`supportedFormats`). La extensión del archivo no impide cargarlo.
- `@kropp-audio/core` 0.6.0: `exportWAV({ trackId })` exporta solo esa pista, aunque esté silenciada.
- `@kropp-audio/core` 0.4.0: `engine.masterVolume`, de 0 a 1, cambia el volumen de escucha sin afectar a la exportación.
- Demo: control del volumen de escucha.
- `@kropp-audio/core` 0.3.0: `engine.seek(ms)` mueve el cursor, también durante la reproducción, y `playSelection({ loop: true })` repite la selección sin cortes hasta que se detiene.
- Demo: Mayús + clic en «Play Sel.» repite la selección, y un clic en la onda salta a ese punto durante la reproducción.
- `@kropp-audio/core` 0.2.0: deshacer y rehacer cortes, recortes, divisiones y añadir, quitar o reordenar pistas. Un corte de varias regiones es un solo paso.
- `@kropp-audio/core` 0.2.0: eventos `edit:cut`, `edit:trim`, `edit:split`, `selection:changed`, `selections:changed`, `selections:cleared` y `engine:ready`, y métodos `once()` y `off()` del engine.
- `@kropp-audio/core` 0.2.0: `engine.splitAtPlayhead(trackId)`, que pasa la segunda mitad a otra pista con el mismo volumen, pan, mute, solo y efectos, y `Track.setOffset(ms)`.
- Demo: botones para dividir, fade y bajada de volumen, control de pan y panel de efectos. Fade y bajada de volumen todavía no cambian el sonido.
- Tests en Chromium para `@kropp-audio/core` (0.0.3) y `@kropp-audio/renderer-canvas` (0.0.2), también en la CI.

### Cambiado

- `@kropp-audio/core` 0.27.0: `engine.isPlaying` es `true` desde que se llama a `play()` o `playSelection()`, también mientras el navegador activa el audio. Antes no lo era hasta `playback:started`.
- `@kropp-audio/core` 0.24.0: el `source` de cada trozo de un clip (`clip.segments`) es `AudioBuffer | MediaAudio`. En las pistas decodificadas sigue siendo un `AudioBuffer`. `clip.sourceBuffer` y `clip.getAudioBuffer()` conservan su tipo y fallan si el audio no está decodificado. `clip.media` indica cuál de los dos es.
- `@kropp-audio/core` 0.19.0: las pistas sin nombre se llaman «Track 1», «Track 2»…, con el primer número libre, en lugar de usar su identificador interno.
- `@kropp-audio/core` 0.19.0: asignar a `name`, `muted`, `solo` o a una región que no es una selección el valor que ya tiene no emite `track:changed`.
- Demo: «Clear Markers» se deshace en un solo paso, y una pista no se puede quedar sin nombre.
- `@kropp-audio/core` 0.18.0: añadir un punto de automatización y arrastrarlo a continuación es un solo paso de deshacer.
- Demo: «Fade In» y «Fade Out» ponen un fade de 1 s en la pista activa, que se ve y se puede arrastrar, en lugar de añadir un efecto. Los efectos de fade siguen en la lista de efectos.
- `@kropp-audio/core` 0.17.0: los efectos son nodos del grafo de audio. Cambiar sus parámetros, añadirlos, quitarlos, moverlos o desactivarlos se oye al momento y sin clics, y las pistas con efectos ya no copian todo su audio.
- `@kropp-audio/core` 0.17.0: exportar 12 pistas de 5 min en estéreo, con ecualizador y compresor en 4, y fades y automatización en 6, bloquea la página 0,04 s en lugar de 1,3 s. Tarda 7,8 s en lugar de 3,4 s, porque ahora los efectos se procesan de verdad. Sin efectos tarda lo mismo que antes.
- `@kropp-audio/core` 0.17.0: con un compresor, la reproducción empieza unos 0,1 s después, y añadir, quitar o mover efectos y editar se oye unos 0,2 s después.
- `@kropp-audio/core` 0.17.0: `normalize` mide el pico del clip y el efecto `gain` anterior, pero no el ecualizador, los fades ni el compresor que tenga antes.
- `@kropp-audio/core` 0.16.0: la exportación se genera en trozos de 10 s. Con 48 minutos en estéreo, la página se bloquea 0,04 s en lugar de 1,5 s, y el pico de memoria baja de 4,1 GB a 1,5 GB. Tarda algo más: 4,2 s en lugar de 3,5 s.
- `@kropp-audio/core` 0.16.0: `export:progress` avisa después de cada trozo, no en dos puntos fijos.
- `@kropp-audio/core` 0.16.0: los marcadores siguen en el mismo audio al cortar, recortar o dividir. Los del audio que se quita desaparecen, y vuelven al deshacer.
- `@kropp-audio/core` 0.16.0: asignar `volume`, `pan` o el offset de una pista añade un paso al historial. Los valores iniciales de `addTrack` no lo hacen.
- Demo: los botones «Fade In» y «Fade Out» están activos y añaden el efecto a la pista activa.
- Demo: los bits de la exportación se eligen en una lista, en lugar de con Mayús + clic, y también se aplican a la mezcla.
- Demo: usa el teclado del renderer, así que los atajos solo funcionan cuando el editor tiene el foco. Supr corta las regiones seleccionadas de todas las pistas, no solo las de la activa.
- Demo: usa la edición con el ratón del renderer. Para añadir una región se usa Ctrl en lugar de Mayús, y al pulsar sobre una pista pasa a ser la activa.
- `@kropp-audio/angular` 0.0.3: los movimientos del ratón sobre el editor no activan la detección de cambios.
- `@kropp-audio/core` 0.11.0: el engine ya no asigna un color a cada pista. Las que no tienen `color` se dibujan con el `waveColor` del renderer. Al dividir una pista, la segunda mitad conserva su color.
- Demo: asigna un color distinto a cada audio que se carga.
- Demo: cortar, recortar, dividir, deshacer y rehacer conservan el zoom y el desplazamiento. El zoom se ajusta a todo el timeline al cargar un audio y con «Fit».
- Demo: cada pista lleva el nombre de su archivo, en lugar de un identificador.
- Demo: fade, bajada de volumen, EQ y compresor están desactivados hasta que cambien el sonido como deben.
- `@kropp-audio/renderer-canvas` 0.2.0: el renderer recibe el engine, `new Canvas2DRenderer(engine, container, options)`, y se redibuja solo cuando algo cambia, como mucho una vez por fotograma.
- `@kropp-audio/react` y `@kropp-audio/angular` 0.0.2: el editor dibuja las pistas. Antes solo creaba el canvas.
- `@kropp-audio/renderer-canvas` 0.1.0: `getTimeFromX()` y `getXFromTime()` cuentan el ancho de la cabecera, así que el tiempo 0 está en `headerWidth` (150 px por defecto) y no en 0.
- `@kropp-audio/renderer-canvas` 0.1.0: cada clip se dibuja con su duración real según el zoom, sin estirarlo a todo el ancho, y solo se dibuja la parte visible.
- `@kropp-audio/core` 0.8.0: el zoom de `Timeline` se mide siempre en píxeles por segundo, como en el renderer. `timeToPixels(timeMs)` y `pixelsToTime(px)` ya no reciben el ancho del contenedor, y `zoomToFit()` calcula el valor en esa unidad.
- `@kropp-audio/core` 0.8.0: el zoom máximo pasa de 100 a 1000 píxeles por segundo, así que un audio de 5 s puede ocupar 1000 px.
- `@kropp-audio/core` 0.6.0: al exportar una sola pista, el archivo empieza en el principio del timeline, así que incluye el silencio de su offset, y `region` va en tiempo del timeline. Al exportar la mezcla ya era así.
- `@kropp-audio/core` 0.6.0: la exportación usa por defecto el `sampleRate` del engine, no el de la primera pista. El archivo es mono si todas las pistas son mono y están centradas, y estéreo en los demás casos.
- `@kropp-audio/core` 0.5.0: cortar, recortar, dividir, mover, añadir y quitar pistas, deshacer y rehacer se oyen al momento durante la reproducción, sin interrumpir las demás pistas. Si no queda audio, la reproducción termina.
- `@kropp-audio/core` 0.4.0: los cambios de volumen, pan, mute y solo se oyen al momento durante la reproducción. Las pistas silenciadas también avanzan, así que `play()` empieza aunque todas lo estén.
- `@kropp-audio/core` 0.4.0: el engine decodifica y reproduce a `sampleRate`, 44100 Hz por defecto. Antes ignoraba la opción y usaba la frecuencia de la tarjeta de sonido. Si el navegador no admite el valor, el constructor lanza un error.
- `@kropp-audio/core` 0.4.0: con `autoCreateAudioContext: false`, el `AudioContext` se crea la primera vez que se carga o reproduce audio.
- `@kropp-audio/core` 0.3.0: `play()` empieza en el cursor, o en el principio si el cursor está al final.
- `@kropp-audio/core` 0.3.0: `playSelection()` sustituye a la reproducción en curso y no hace nada si la selección no contiene audio.
- `@kropp-audio/core` 0.1.0: cortar, recortar y dividir ya no copian audio. Cada `Clip` guarda la lista de trozos que conserva del original (`segments`) y se edita con `keepRanges()` y `removeRanges()`.
- Cortar una pista entera deja un clip vacío (`Clip.isEmpty`), que se omite al reproducir y exportar. `getAudioBuffer()` lanza un error en un clip vacío.
- `Track.cut()` devuelve `[]` y no cambia nada si la selección no contiene audio.

### Eliminado

- **Cambio incompatible.** `@kropp-audio/core` 0.29.0: los tipos `ClipData` y `TrackConfig` y el método `PeakProvider.setPreComputedPeaks()`. Ninguna función pública usaba esos tipos, y los picos que recibía el método no llegaban al dibujo. Para dar los picos ya calculados, `addTrackFromMedia({ url, peaks })`.
- **Cambio incompatible.** `@kropp-audio/core` 0.29.0: la opción `peakCacheSize` del engine, y `getCached()`, `setCached()` y el tamaño máximo de `PeakProvider`. Se aceptaban, pero el dibujo no usaba esa caché. Los picos de cada audio se siguen calculando una sola vez.
- **Cambio incompatible.** `@kropp-audio/core` 0.26.0: las opciones `channels` y `crossfadeDurationMs` del engine. Se aceptaban, pero no hacían nada.
- **Cambio incompatible.** `@kropp-audio/renderer-canvas` 0.7.0: las opciones `snapToGrid` y `gridSizeMs`. Se aceptaban, pero no hacían nada.
- **Cambio incompatible.** `@kropp-audio/core` 0.21.0: `ProcessorAdapter`, `LocalProcessor`, sus tipos (`CutRequest`, `CutResult`, `MixRequest`, `MixResult`, `ExportRequest`, `ExportResult` y `ProcessorCapabilities`) y la opción `processor` del engine, que no hacían nada. Para generar el archivo en el navegador, `exportWAV()`.
- **Cambio incompatible.** El paquete `@kropp-audio/processor-remote`, que solo tenía tipos. La librería no llama a ningún backend.
- `@kropp-audio/core` 0.18.0: `EffectsChain.applyEffects()`. Los efectos son nodos del grafo de audio desde la 0.17.0, así que ya no se aplican a un `AudioBuffer`. Para obtener el audio de una pista con sus efectos, `exportWAV({ trackId })`.
- `@kropp-audio/renderer-canvas` 0.2.0: `setData()`, `startAnimation()`, `stopAnimation()` y el tipo `RendererState`. Ya no hacen falta, porque el renderer lee el estado del engine.
- `@kropp-audio/core` 0.1.0: `Clip.extractRegion`, `Clip.removeRegion` y `Clip.concat`. En su lugar, `keepRanges()` y `removeRanges()`.

### Corregido

- `@kropp-audio/core` 0.27.1: en Firefox, al reproducir una pista de `addTrackFromMedia` ya no se oye el principio del audio quitado en un corte. Antes podían oírse hasta unos 30 ms, sobre todo con la página ocupada. A cambio, el silencio empieza 12 ms antes del corte. `getEdit()` no cambia.
- `@kropp-audio/core` 0.27.1: si el audio de una pista de `addTrackFromMedia` se detiene un momento justo antes de un corte, ya no se pierde lo que queda por oír hasta el corte.
- Demo 0.1.3: incluye estas correcciones.
- `@kropp-audio/core` 0.27.0: pulsar Espacio dos veces seguidas pausa también mientras la reproducción empieza. Antes la segunda pulsación no hacía nada y el audio sonaba.
- `@kropp-audio/core` 0.27.0: `play()` y `playSelection()` ya no fallan si se llama a `destroy()` mientras la reproducción empieza.
- Demo 0.1.2: incluye estas correcciones.
- `@kropp-audio/core` 0.26.1: `pause()` y `stop()` cancelan una reproducción que todavía está empezando. Antes se ignoraban si se llamaban justo después de `play()` o `playSelection()`, y el audio sonaba igualmente.
- Demo 0.1.1: incluye esta corrección, así que «Pause» y «Stop» funcionan también justo después de «Play».
- `@kropp-audio/core` 0.20.0: `play()` y `playSelection()` reanudan el audio que Safari interrumpe, por ejemplo con una llamada de teléfono. Antes podían quedarse en silencio. Está probado con una interrupción simulada, no en Safari.
- `@kropp-audio/core` 0.20.0: editar durante la reproducción ya no produce un chasquido si el ordenador se queda ocupado un momento. Estos cambios se preparan con 50 ms de margen, en lugar de 20.
- `@kropp-audio/core` 0.20.0: la repetición de la selección termina si una edición deja sin audio la parte que se repite. Antes seguía en silencio hasta detenerla.
- Demo: los botones que mueven, desactivan y quitan un efecto conservan el foco del teclado. Si el botón ya no se puede usar, el foco pasa al más cercano.
- `@kropp-audio/core` 0.19.1: el compresor suena en Firefox igual que en los demás navegadores. Los agudos se comprimían aunque no llegaran al umbral, el audio suave empezaba a menos de la mitad de su nivel y se perdían los últimos 6 ms de la pista.
- `@kropp-audio/core` 0.19.1: en Firefox, los fades y la automatización cambian el sonido en la muestra exacta. Antes podían ir hasta media muestra desplazados.
- Demo: los botones que suben y bajan una pista conservan el foco del teclado después de moverla.
- Demo: «Vol. Drop» se deshace con una sola pulsación. Antes hacían falta cuatro.
- Demo: «Undo» y «Redo» se activan y desactivan con cualquier cambio de una pista, también al mover el volumen o el pan.
- `@kropp-audio/core` 0.17.0: el efecto `eq` es un ecualizador de tres bandas, separadas en 300 y 3000 Hz. Antes cambiaba el volumen por tramos de tiempo.
- `@kropp-audio/core` 0.17.0: el efecto `compressor` usa `attack` y `release`. El audio por debajo del umbral mantiene su nivel, y la pista sigue sincronizada con las demás.
- `@kropp-audio/core` 0.17.0: mover un efecto durante la reproducción se oye.
- Demo: los botones de fade ya no dicen que el cambio se oye la próxima vez que se reproduce.
- `@kropp-audio/core` 0.16.0: los cambios hechos durante una exportación no afectan al archivo.
- `@kropp-audio/core` 0.16.0: al exportar un clip con otra frecuencia de muestreo que el engine, se convierte con filtro y no se deforma.
- `@kropp-audio/core` 0.16.0: exportar más de 4 GB, el límite de un WAV, da un error claro.
- Demo: deshacer y rehacer actualizan los controles de volumen, pan y offset.
- Demo: el efecto de ganancia cambia el sonido. Antes se añadía con valor 1 y no se podía ajustar.
- Demo: «Cut» corta las regiones seleccionadas de todas las pistas, igual que Supr. Antes solo cortaba las de la activa.
- Demo: «Play Sel.» reproduce la selección de la pista activa, la misma que se muestra y se exporta.
- Demo: la barra inferior muestra la selección en el tiempo del timeline. Antes no contaba el offset de la pista.
- Demo: los botones que necesitan una pista se desactivan cuando no queda ninguna.
- `@kropp-audio/core` 0.13.1: reproducir, saltar a otro punto o cortar durante la reproducción ya no bloquea la página ni copia todo el audio cuando la pista tiene cortes. Con 60 minutos en estéreo tardaba medio segundo y ocupaba 1,2 GB cada vez. Las pistas con efectos activos se siguen copiando.
- `@kropp-audio/renderer-canvas` 0.4.1: Supr con regiones en varias pistas se deshace y se rehace con una sola pulsación. Antes hacía falta una por pista.
- Demo: escribir en un campo ya no corta audio con Supr o Retroceso.
- Demo: un clic en la onda ya no deja una selección vacía, que activaba «Cut» y «Export Selection».
- Demo: las regiones no se salen del clip al crearlas, ajustarlas o moverlas.
- Demo: los botones de zoom funcionan. Antes estaban siempre desactivados.
- Demo: al cargar un audio se ve todo el timeline desde el principio, y una edición que lo acorta no deja la vista más allá del final. Antes el desplazamiento no cambiaba.
- `@kropp-audio/renderer-canvas` 0.1.1: cada píxel de la onda muestra el pico más alto de su tramo. Antes mostraba uno cualquiera, y con poco zoom se perdían los sonidos cortos.
- `@kropp-audio/renderer-canvas` 0.1.0: cada onda y sus regiones se dibujan en su pista. Antes solo se veía la onda de la primera.
- `@kropp-audio/renderer-canvas` 0.1.0: la regla, el cursor, la onda y las regiones están alineados. Antes la onda se dibujaba 150 px desplazada.
- `@kropp-audio/renderer-canvas` 0.1.0: se aplican `waveColor`, `backgroundColor`, `selectionColor` y el color de cada pista, que tiene prioridad sobre `waveColor`.
- Demo: seleccionar con el ratón funciona en pistas con offset, y al cargar otra pista el zoom se ajusta a todo el timeline.
- `@kropp-audio/renderer-canvas` 0.0.3: las etiquetas de la regla de tiempo ya no se pisan. El intervalo entre ellas se adapta al zoom, de 100 ms a 1 hora.
- `@kropp-audio/core` 0.7.0: `addTrackFromUrl()` acepta rutas relativas.
- `@kropp-audio/core` 0.7.0: `Decoder.decodeUrl()` detecta el formato igual que `decodeFile()`: `aac` para `.m4a` y `unknown` para una extensión desconocida.
- `@kropp-audio/core` 0.6.1: una pista mono con pan mantiene su nivel en el lado hacia el que se mueve. Antes sonaba y se exportaba hasta al doble (+6 dB) y podía saturar.
- `@kropp-audio/core` 0.6.0: exportar una sola pista respeta su volumen, pan y offset.
- `@kropp-audio/core` 0.6.0: `exportWAV({ sampleRate })` convierte el audio a esa frecuencia. Antes se ignoraba.
- Demo: «Export WAV» exporta la pista activa. Antes exportaba siempre la primera pista audible.
- `@kropp-audio/core` 0.5.0: las pistas largas con cortes o efectos empiezan a la vez. Antes podían sonar desfasadas unos 20 ms.
- `@kropp-audio/core` 0.4.0: el engine y su `Decoder` comparten un único `AudioContext`.
- `@kropp-audio/core` 0.3.0: una pista con offset suena en su sitio al empezar desde la mitad o al reproducir la selección.
- `@kropp-audio/core` 0.3.0: las pistas mono centradas ya no pierden 3 dB al reproducir y al exportar la mezcla.
- `@kropp-audio/core` 0.3.0: llamar dos veces seguidas a `play()` ya no reproduce el audio dos veces.
- `@kropp-audio/core` 0.2.0: la duración del timeline se actualiza después de editar, deshacer, rehacer o mover un clip con `Track.setOffset()`, y el cursor no queda fuera de ella.
- `@kropp-audio/core` 0.2.0: `engine:destroy` llega a los listeners.
- Demo: la onda, la duración y las cabeceras de las pistas se actualizan después de cortar, dividir, deshacer y rehacer.
- `@kropp-audio/core` 0.1.0: reproducir y exportar la mezcla funciona después de editar una pista o con efectos activos.
- `@kropp-audio/core` 0.1.0: las regiones solapadas se cuentan una sola vez al cortar y recortar.
- `@kropp-audio/core` 0.0.2: errores de lint y tipos `any` en `EffectsChain` y `Track`.
- Dependencias de desarrollo fijadas a la versión de `bun.lock`: con `latest`, cada instalación traía versiones distintas. La CI instala con `--frozen-lockfile`.

### Documentación

- El PRD describe la API real: los ejemplos usaban métodos que no existen, y ahora compilan. Lo planeado sin implementar está marcado. Añade como requisitos el audio largo sin decodificar y `getEdit()`, que ya están hechos. `PRD_STATUS.md` y el plan están al día.
- El procesamiento remoto (M3) queda confirmado para después de M2.
- Plan de remediación en `REMEDIATION_PLAN.md`.
- Estado real por requisito en `PRD_STATUS.md`, licencia MIT y README con todos los paquetes y la demo.
- PRD: los cortes son ediciones locales y no pasan por `ProcessorAdapter` (RF-1.7.4).
