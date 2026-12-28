# KroppAudio — Estado real frente al PRD

> **Fecha:** 28 de diciembre de 2026
> **Método:** lectura del código, y comprobación en Chrome de los fallos principales.
> **Siguiente paso:** [REMEDIATION_PLAN.md](REMEDIATION_PLAN.md)

Cargar, cortar, deshacer, mezclar, reproducir y exportar audio funciona, también con varias pistas, fades, automatización y efectos. El renderer dibuja todas las pistas, se actualiza solo y permite editar con el ratón y el teclado. El audio de hasta 130 minutos se puede cortar sin decodificarlo.

Ninguna fase está terminada del todo. En las tres primeras quedan requisitos parciales y extras. Los wrappers de la fase 4 están incompletos y no se publican.

`@kropp-audio/core` y `@kropp-audio/renderer-canvas` están preparados para npm, sin publicar todavía.

## Resumen

✅ hecho · 🟡 parcial · ❌ sin hacer · ➖ descartado

| Fase | ✅ | 🟡 | ❌ | ➖ |
|---|---|---|---|---|
| Fase 1 — Corte mono-track | 36 | 8 | 1 | 4 |
| Fase 2 — Multi-track | 20 | 0 | 2 | 9 |
| Fase 3 — Efectos y automatización | 14 | 1 | 3 | 0 |
| Fase 4 — Frameworks | 1 | 6 | 6 | 0 |
| **Total** | **71** | **15** | **12** | **13** |

## Fase 1 — Corte mono-track

| RF | Prioridad | Requisito | Estado | Detalle |
|---|---|---|---|---|
| 1.1.1 | P0 | Cargar audio desde `File` (input del usuario) | 🟡 | Carga desde archivo. FLAC depende del navegador |
| 1.1.2 | P0 | Cargar audio desde URL | 🟡 | Carga desde URL, también con rutas relativas. No decodifica por partes: para archivos grandes está `addTrackFromMedia` |
| 1.1.3 | P1 | Cargar audio desde `ArrayBuffer` / `AudioBuffer` | 🟡 | `addTrack` acepta un `AudioBuffer` dentro de un `Clip`; desde `ArrayBuffer` solo con `Decoder` |
| 1.1.4 | P1 | Reportar progreso de decodificación | 🟡 | Avisa al 0 % y al 100 % en archivos; en URL, durante la descarga |
| 1.1.5 | P0 | Manejar errores de formato no soportado | ✅ | `UnsupportedFormatError` si falla la decodificación |
| 1.1.6 | P0 | Detectar automáticamente sample rate, canales, duración | 🟡 | Los datos están disponibles solo al terminar de decodificar. Con `addTrackFromMedia` los da la aplicación, junto con los picos |
| 1.1.7 | P0 | Unir varios archivos seguidos en una sola pista | ✅ | `addTrackFromFiles` y `Clip.join` |
| 1.1.8 | P0 | Editar audio de hasta 130 minutos sin decodificarlo | ✅ | `addTrackFromMedia`, como única pista. En cada corte puede quedar un hueco corto al reproducir. Sin pan, efectos, automatización, offset ni exportación. Probado en Chromium y Firefox, con archivos locales |
| 1.2.1 | P0 | Dibujar waveform de una pista usando Canvas 2D | ✅ |  |
| 1.2.2 | P0 | Zoom horizontal (más detalle / menos detalle) | ✅ | Con la rueda, alrededor del puntero |
| 1.2.3 | P0 | Scroll horizontal cuando el audio excede el viewport | ✅ | Con las flechas o `scrollMs` |
| 1.2.4 | P1 | Cálculo de peaks lazy y progresivo | 🟡 | Se calculan una vez por audio y se guardan, pero no solo los de la parte visible |
| 1.2.5 | P1 | Regla de tiempo (time ruler) | ✅ |  |
| 1.2.6 | P2 | Color de waveform configurable | 🟡 | Onda y fondo; falta la línea central |
| 1.2.7 | P2 | Pre-decoded peaks aceptados como input | 🟡 | `TrackLane` y `WaveformDrawer` los aceptan; `Canvas2DRenderer` usa los de `addTrackFromMedia`, y en las demás pistas los calcula |
| 1.3.1 | P0 | Crear selección arrastrando sobre el waveform | ✅ |  |
| 1.3.2 | P0 | Ajustar selección arrastrando los bordes | ✅ |  |
| 1.3.3 | P1 | Mover selección completa arrastrando el centro | ✅ |  |
| 1.3.4 | P0 | Selección via API programática | ✅ |  |
| 1.3.5 | P2 | Selección via input de tiempo exacto | ✅ | En la demo, en ms o MM:SS.mmm |
| 1.3.6 | P2 | Múltiples regiones marcadoras (markers) | ✅ | Con su nombre. Se crean por API, y en la demo |
| 1.3.7 | P0 | Selección múltiple: agregar regiones adicionales con Ctrl+Click+Drag o via API | ✅ | También con Cmd en Mac |
| 1.3.8 | P1 | Indicador visual diferenciado para cada región seleccionada en modo multi-región | ✅ | Borde de otro color |
| 1.3.9 | P0 | Deseleccionar región individual o limpiar toda la selección | ✅ |  |
| 1.4.1 | P0 | Cortar: eliminar regiones seleccionadas (una o varias) | ✅ |  |
| 1.4.2 | P0 | Recortar: mantener solo las regiones seleccionadas (una o varias) | ✅ |  |
| 1.4.3 | P1 | Dividir en el punto del cursor | ✅ | `engine.splitAtPlayhead(trackId)` |
| 1.4.4 | P0 | Undo/Redo de operaciones de corte | ✅ |  |
| 1.4.5 | P1 | Vista previa de la selección antes de cortar | ✅ | `playSelection()`, con repetición opcional y sin lo que hay entre las regiones si se pide. En la demo, con las casillas «Loop selection» y «Skip gaps» |
| 1.4.6 | P2 | Snap to zero-crossing al cortar | ❌ | Fuera del plan |
| 1.4.7 | P0 | Undo/Redo de operaciones multi-región como acción atómica | ✅ |  |
| 1.5.1 | P0 | Play/Pause toggle | ✅ |  |
| 1.5.2 | P0 | Stop (volver al inicio) | ✅ |  |
| 1.5.3 | P0 | Reproducir solo selección | ✅ | Repetición opcional con `loop` |
| 1.5.4 | P0 | Seek (saltar a posición) | ✅ |  |
| 1.5.5 | P1 | Control de volumen de reproducción | ✅ |  |
| 1.5.6 | P0 | Indicador visual de playhead en movimiento | ✅ |  |
| 1.6.1 | P0 | Exportar como WAV 16-bit PCM | ✅ |  |
| 1.6.2 | P1 | Exportar como WAV 24-bit PCM | ✅ |  |
| 1.6.3 | P0 | Exportar región seleccionada | ✅ |  |
| 1.6.4 | P0 | Exportar todo el proyecto | ✅ |  |
| 1.6.5 | P1 | Reportar progreso de exportación | ✅ | Avisa cada 10 s de audio |
| 1.6.6 | P0 | Generar `Blob` o `ArrayBuffer` como output | ✅ | Devuelve `Blob`; `blob.arrayBuffer()` da el `ArrayBuffer` |
| 1.6.7 | P0 | Usar `OfflineAudioContext` para render offline | ✅ |  |
| 1.6.8 | P0 | Describir los cortes y los fades de una pista con datos | ✅ | `track.getEdit()`. Falla si la pista tiene volumen, pan, automatización o efectos activos |
| 1.7.1 | P0 | Interfaz `ProcessorAdapter` con métodos `cut`, `mix`, `export` | ➖ | Descartado: la librería no usa procesadores |
| 1.7.2 | P0 | `LocalProcessor` como implementación por defecto | ➖ | Descartado: la librería no usa procesadores |
| 1.7.3 | P1 | Configuración del engine con processor custom | ➖ | Descartado: la librería no usa procesadores |
| 1.7.4 | P0 | La mezcla y la exportación pasan por ProcessorAdapter | ➖ | Descartado: la librería no usa procesadores |

## Fase 2 — Multi-track

| RF | Prioridad | Requisito | Estado | Detalle |
|---|---|---|---|---|
| 2.1.1 | P0 | Agregar múltiples pistas al proyecto | ✅ | Sin límite. El evento `track:count-high` avisa al pasar de 16 |
| 2.1.2 | P0 | Remover pistas | ✅ | La demo pide confirmación |
| 2.1.3 | P1 | Reordenar pistas (drag & drop visual) | ✅ | Arrastrando la cabecera. También por API, y con botones en la demo |
| 2.1.4 | P0 | Nombrar/renombrar pistas | ✅ | Sin nombre, «Track 1», «Track 2»… |
| 2.1.5 | P1 | Pistas con colores diferenciados | ✅ |  |
| 2.1.6 | P0 | Vista de pistas apiladas verticalmente | ✅ |  |
| 2.2.1 | P0 | Control de volumen individual por pista | ✅ |  |
| 2.2.2 | P0 | Mute/Solo por pista | ✅ |  |
| 2.2.3 | P1 | Pan (left/right) por pista | ✅ |  |
| 2.2.4 | P0 | Offset temporal por pista | ✅ | `Track.setOffset(ms)` |
| 2.2.5 | P2 | Indicador visual de nivel (VU meter) | ❌ | Fuera del plan |
| 2.3.1 | P0 | Mezcla en tiempo real durante reproducción | ✅ |  |
| 2.3.2 | P0 | Mixdown a WAV (exportar mezcla) | ✅ |  |
| 2.3.3 | P0 | Mixdown respeta volumen, pan, mute/solo | ✅ | También los fades, la automatización y los efectos |
| 2.3.4 | P1 | Crossfade automático en solapes | ➖ | Se descarta: contradice lo que hace una mezcla |
| 2.3.5 | P0 | Duración del proyecto = duración de la pista más larga | ✅ |  |
| 2.3.6 | P1 | Exportar pista individual (solo) | ✅ | `exportWAV({ trackId })` |
| 2.4.1 | P0 | Zoom y scroll sincronizado entre pistas | ✅ |  |
| 2.4.2 | P0 | Playhead global sincronizado | ✅ |  |
| 2.4.3 | P0 | Regla de tiempo compartida | ✅ |  |
| 2.4.4 | P2 | Snap to grid en el timeline | ❌ | Fuera del plan |
| 2.5.1 | P0 | Undo/Redo afecta todas las operaciones de todas las pistas | ✅ | También mezcla, nombre, marcadores, fades, automatización y efectos. Las selecciones quedan fuera |
| 2.5.2 | P1 | Agrupar operaciones atómicas | ✅ |  |
| 2.6.1 | P0 | Paquete `@kropp-audio/processor-remote` | ➖ | Descartado: lo hace la aplicación con su backend |
| 2.6.2 | P0 | Job-based API: crear, consultar estado, obtener resultado, cancelar | ➖ | Descartado: lo hace la aplicación con su backend |
| 2.6.3 | P0 | Modelo declarativo de timeline en el payload del job | ➖ | Descartado: lo hace la aplicación con su backend |
| 2.6.4 | P1 | Polling de progreso con evento `remote:progress` | ➖ | Descartado: lo hace la aplicación con su backend |
| 2.6.5 | P0 | Manejo de errores y reintentos | ➖ | Descartado: lo hace la aplicación con su backend |
| 2.6.6 | P2 | Capabilities endpoint para detección de formato/operaciones soportadas | ➖ | Descartado: lo hace la aplicación con su backend |
| 2.6.7 | P1 | Subida de assets al backend (URLs o upload directo) | ➖ | Descartado: lo hace la aplicación con su backend |
| 2.6.8 | P0 | Documentación del contrato API para implementadores de backend | ➖ | Descartado: lo hace la aplicación con su backend |

## Fase 3 — Efectos y automatización

| RF | Prioridad | Requisito | Estado | Detalle |
|---|---|---|---|---|
| 3.1.1 | P0 | Arquitectura de effects chain por pista | ✅ | Los cambios se oyen durante la reproducción |
| 3.1.2 | P0 | Efectos built-in: Gain, Pan, Fade In/Out | ✅ |  |
| 3.1.3 | P1 | Efecto built-in: 3-band EQ (low, mid, high) | ✅ | Bandas separadas en 300 y 3000 Hz |
| 3.1.4 | P1 | Efecto built-in: Compressor | ✅ |  |
| 3.1.5 | P1 | Efecto built-in: Normalización | 🟡 | Solo por pico. Cuenta la ganancia anterior, pero no el EQ, los fades ni la compresión anteriores |
| 3.1.6 | P2 | Efecto built-in: Silence trimming | ❌ | Fuera del plan |
| 3.1.7 | P0 | Reordenar efectos en la cadena | ✅ | Por API |
| 3.1.8 | P0 | Bypass individual de efectos | ✅ |  |
| 3.1.9 | P1 | Efectos via plugins (reverb, delay, etc.) | ❌ |  |
| 3.2.1 | P0 | Fade in visual sobre el waveform | ✅ | Con el ratón |
| 3.2.2 | P0 | Fade out visual sobre el waveform | ✅ | Con el ratón |
| 3.2.3 | P1 | Curvas de fade configurables (linear, exponential, S-curve) | ✅ | Por API, y como efecto en la demo |
| 3.2.4 | P0 | Fade via API programática | ✅ | `Track.setFadeIn` y `Track.setFadeOut` |
| 3.3.1 | P0 | Puntos de automatización para volumen | ✅ |  |
| 3.3.2 | P1 | Puntos de automatización para pan | ✅ |  |
| 3.3.3 | P0 | Editor visual de curvas de automatización | ✅ | Con el ratón. `editMode` elige volumen o pan |
| 3.3.4 | P1 | Interpolación entre puntos (linear, smooth) | ✅ | Por API. También `step` |
| 3.3.5 | P2 | Automatización para parámetros de efectos | ❌ |  |

## Fase 4 — Frameworks

| RF | Prioridad | Requisito | Estado | Detalle |
|---|---|---|---|---|
| 4.1.1 | P0 | Componente `<kropp-audio-editor>` standalone | 🟡 | Existe y dibuja las pistas, pero no se compila con el compilador de Angular |
| 4.1.2 | P0 | Servicio `KroppAudioService` injectable | 🟡 | Existe, con la misma limitación de compilación |
| 4.1.3 | P0 | Integración con `NgZone` para performance | ❌ | Cada aviso de tiempo vuelve a entrar en la zona de Angular |
| 4.1.4 | P1 | Directiva `kroppAudioTrack` para tracks en template | ❌ |  |
| 4.1.5 | P0 | Compatible con Angular 17+ (signals, control flow) | ❌ | No usa signals |
| 4.1.6 | P2 | Soporte para SSR/SSG (Angular Universal) | ❌ |  |
| 4.2.1 | P0 | Hook `useKroppAudio()` | 🟡 | Recrea el engine si las opciones cambian de referencia, y no detecta la pausa |
| 4.2.2 | P0 | Componente `<KroppAudioEditor>` | 🟡 | Dibuja las pistas y permite editar con el ratón y el teclado; sin tests |
| 4.2.3 | P1 | Hook `useTrack()` para gestión de pistas | ❌ |  |
| 4.2.4 | P1 | Compatible con React 18+ (concurrent features) | 🟡 | Limpia al desmontar; sin tests |
| 4.3.1 | P0 | Composable `useKroppAudio()` | 🟡 | No detecta la pausa |
| 4.3.2 | P0 | Componente `<KroppAudioEditor>` | ❌ |  |
| 4.3.3 | P0 | Compatible con Vue 3 Composition API | ✅ |  |

## Requisitos no funcionales

| Área | Estado |
|---|---|
| Rendimiento (6.1) | Tamaño con gzip: core 30 KB y renderer 13 KB. Un MP3 de 130 minutos, sin decodificar y desde un archivo local, se abre en menos de 0,3 s y empieza en 2:09:00 en unos 0,2 s. Exportar 48 min en estéreo: 4,2 s y 1,5 GB de pico en Chromium. Exportar 12 pistas de 5 min, con EQ y compresor en 4: 7,8 s. El resto, sin medir. El objetivo de memoria no se puede cumplir con audio decodificado (ver el plan) |
| Navegadores (6.2) | Tests automáticos en Chromium, Firefox y WebKit para Linux, con el mismo sonido en los tres. Sin probar en Safari ni en móviles |
| Accesibilidad (6.3) | Teclado, etiquetas ARIA y avisos, con textos en inglés. Sin comprobar el contraste ni probar con un lector de pantalla |
| Seguridad (6.4) | Los paquetes publicables no tienen dependencias externas. Las de desarrollo tienen avisos en `bun audit`, sin revisar. Sin auditoría en la CI |
| Calidad (6.5) | Modo estricto y sin `any`; cobertura sin medir |
| Experiencia de desarrollo (6.6) | README con un ejemplo en core y en el renderer, y una demo. Sin documentación de API generada |

## Opciones declaradas que no hacen nada

- `KroppAudioEngineOptions.channels` y `crossfadeDurationMs`.
- `RendererOptions.snapToGrid` y `gridSizeMs`.
