# KroppAudio — Estado real frente al PRD

> **Fecha:** 25 de diciembre de 2026
> **Método:** lectura del código, y comprobación en Chrome de los fallos principales.
> **Siguiente paso:** [REMEDIATION_PLAN.md](REMEDIATION_PLAN.md)

El proyecto tiene la estructura de las cuatro fases, pero ninguna está terminada. Cargar, reproducir y exportar un audio **sin editar** funciona. Después de cortarlo, reproducirlo falla.

## Resumen

✅ hecho · 🟡 parcial · ❌ sin hacer · ➖ descartado

| Fase | ✅ | 🟡 | ❌ | ➖ |
|---|---|---|---|---|
| Fase 1 — Corte mono-track | 6 | 26 | 14 | 0 |
| Fase 2 — Multi-track | 1 | 16 | 13 | 1 |
| Fase 3 — Efectos y automatización | 2 | 6 | 10 | 0 |
| Fase 4 — Frameworks | 1 | 6 | 6 | 0 |
| **Total** | **10** | **54** | **43** | **1** |

## Fase 1 — Corte mono-track

| RF | Prioridad | Requisito | Estado | Detalle |
|---|---|---|---|---|
| 1.1.1 | P0 | Cargar audio desde `File` (input del usuario) | 🟡 | Carga desde archivo. FLAC depende del navegador |
| 1.1.2 | P0 | Cargar audio desde URL | 🟡 | Carga desde URL. Falla con rutas relativas y no decodifica por partes |
| 1.1.3 | P1 | Cargar audio desde `ArrayBuffer` / `AudioBuffer` | 🟡 | `addTrack` acepta un `AudioBuffer` dentro de un `Clip`; desde `ArrayBuffer` solo con `Decoder` |
| 1.1.4 | P1 | Reportar progreso de decodificación | 🟡 | Avisa al 0 % y al 100 % en archivos; en URL, durante la descarga |
| 1.1.5 | P0 | Manejar errores de formato no soportado | ❌ | No existe `UnsupportedFormatError` |
| 1.1.6 | P0 | Detectar automáticamente sample rate, canales, duración | 🟡 | Los datos están disponibles solo al terminar de decodificar |
| 1.2.1 | P0 | Dibujar waveform de una pista usando Canvas 2D | 🟡 | Solo se ve la onda de la primera pista, y desplazada |
| 1.2.2 | P0 | Zoom horizontal (más detalle / menos detalle) | ❌ | El zoom no cambia la onda, siempre ocupa todo el ancho |
| 1.2.3 | P0 | Scroll horizontal cuando el audio excede el viewport | ❌ | El desplazamiento no mueve la onda |
| 1.2.4 | P1 | Cálculo de peaks lazy y progresivo | 🟡 | Hay caché, pero se calculan todos los picos de una vez |
| 1.2.5 | P1 | Regla de tiempo (time ruler) | 🟡 | Funciona, pero está desplazada 150 px respecto a la onda |
| 1.2.6 | P2 | Color de waveform configurable | ❌ | Las opciones de color de la onda no se aplican |
| 1.2.7 | P2 | Pre-decoded peaks aceptados como input | ✅ | El renderer recibe los picos ya calculados |
| 1.3.1 | P0 | Crear selección arrastrando sobre el waveform | 🟡 | Solo en la demo |
| 1.3.2 | P0 | Ajustar selección arrastrando los bordes | 🟡 | Solo en la demo |
| 1.3.3 | P1 | Mover selección completa arrastrando el centro | 🟡 | Solo en la demo |
| 1.3.4 | P0 | Selección via API programática | 🟡 | Funciona, pero no emite eventos |
| 1.3.5 | P2 | Selección via input de tiempo exacto | ❌ |  |
| 1.3.6 | P2 | Múltiples regiones marcadoras (markers) | 🟡 | Se pueden crear, pero no se dibujan |
| 1.3.7 | P0 | Selección múltiple: agregar regiones adicionales con Ctrl+Click+Drag o via API | 🟡 | La API funciona; la demo usa Shift en lugar de Ctrl |
| 1.3.8 | P1 | Indicador visual diferenciado para cada región seleccionada en modo multi-región | ❌ |  |
| 1.3.9 | P0 | Deseleccionar región individual o limpiar toda la selección | 🟡 | API y Escape; el clic sobre una región no la quita |
| 1.4.1 | P0 | Cortar: eliminar regiones seleccionadas (una o varias) | 🟡 | Falla con regiones solapadas o si se corta todo. Después no se puede reproducir |
| 1.4.2 | P0 | Recortar: mantener solo las regiones seleccionadas (una o varias) | 🟡 | Duplica audio con regiones solapadas. Después no se puede reproducir |
| 1.4.3 | P1 | Dividir en el punto del cursor | 🟡 | Solo en la demo. Después no se puede reproducir |
| 1.4.4 | P0 | Undo/Redo de operaciones de corte | ❌ | El historial existe, pero nada lo usa |
| 1.4.5 | P1 | Vista previa de la selección antes de cortar | 🟡 | Sin repetición en bucle |
| 1.4.6 | P2 | Snap to zero-crossing al cortar | ❌ | Fuera del plan |
| 1.4.7 | P0 | Undo/Redo de operaciones multi-región como acción atómica | ❌ |  |
| 1.5.1 | P0 | Play/Pause toggle | 🟡 | Falla después de editar o con efectos, y no empieza en el cursor |
| 1.5.2 | P0 | Stop (volver al inicio) | ✅ |  |
| 1.5.3 | P0 | Reproducir solo selección | 🟡 | Sin repetición en bucle |
| 1.5.4 | P0 | Seek (saltar a posición) | ❌ | Mover el cursor no cambia el punto de inicio |
| 1.5.5 | P1 | Control de volumen de reproducción | ❌ |  |
| 1.5.6 | P0 | Indicador visual de playhead en movimiento | 🟡 | Se mueve, pero desplazado 150 px respecto a la onda |
| 1.6.1 | P0 | Exportar como WAV 16-bit PCM | ✅ |  |
| 1.6.2 | P1 | Exportar como WAV 24-bit PCM | ✅ |  |
| 1.6.3 | P0 | Exportar región seleccionada | ✅ |  |
| 1.6.4 | P0 | Exportar todo el proyecto | 🟡 | Con una sola pista ignora volumen, pan y offset. La mezcla falla después de editar |
| 1.6.5 | P1 | Reportar progreso de exportación | 🟡 | Solo avisa en tres puntos fijos |
| 1.6.6 | P0 | Generar `Blob` o `ArrayBuffer` como output | ✅ | Devuelve `Blob` |
| 1.6.7 | P0 | Usar `OfflineAudioContext` para render offline | 🟡 | Solo al mezclar varias pistas |
| 1.7.1 | P0 | Interfaz `ProcessorAdapter` con métodos `cut`, `mix`, `export` | 🟡 | La interfaz existe, pero no lleva ninguna referencia al audio |
| 1.7.2 | P0 | `LocalProcessor` como implementación por defecto | ❌ | Los métodos no procesan nada |
| 1.7.3 | P1 | Configuración del engine con processor custom | ❌ | La opción `processor` se ignora |
| 1.7.4 | P0 | La mezcla y la exportación pasan por ProcessorAdapter | ❌ |  |

## Fase 2 — Multi-track

| RF | Prioridad | Requisito | Estado | Detalle |
|---|---|---|---|---|
| 2.1.1 | P0 | Agregar múltiples pistas al proyecto | 🟡 | Sin aviso al superar 16 pistas |
| 2.1.2 | P0 | Remover pistas | ✅ | La demo pide confirmación |
| 2.1.3 | P1 | Reordenar pistas (drag & drop visual) | 🟡 | Por API; sin arrastrar |
| 2.1.4 | P0 | Nombrar/renombrar pistas | 🟡 | El nombre por defecto usa el identificador interno, no «Track 1» |
| 2.1.5 | P1 | Pistas con colores diferenciados | 🟡 | Se asignan colores, pero el renderer no los usa |
| 2.1.6 | P0 | Vista de pistas apiladas verticalmente | ❌ | La onda de la segunda pista no se ve |
| 2.2.1 | P0 | Control de volumen individual por pista | 🟡 | No cambia durante la reproducción ni al exportar una sola pista |
| 2.2.2 | P0 | Mute/Solo por pista | 🟡 | No cambia durante la reproducción |
| 2.2.3 | P1 | Pan (left/right) por pista | 🟡 | No cambia durante la reproducción ni al exportar una sola pista |
| 2.2.4 | P0 | Offset temporal por pista | 🟡 | No se dibuja, y falla al reproducir desde la mitad |
| 2.2.5 | P2 | Indicador visual de nivel (VU meter) | ❌ | Fuera del plan |
| 2.3.1 | P0 | Mezcla en tiempo real durante reproducción | 🟡 | Falla después de editar o con efectos |
| 2.3.2 | P0 | Mixdown a WAV (exportar mezcla) | 🟡 | Falla después de editar o con efectos |
| 2.3.3 | P0 | Mixdown respeta volumen, pan, mute/solo | 🟡 | Ignora la automatización y los fades |
| 2.3.4 | P1 | Crossfade automático en solapes | ➖ | Se descarta: contradice lo que hace una mezcla |
| 2.3.5 | P0 | Duración del proyecto = duración de la pista más larga | 🟡 | No se recalcula después de cortar o recortar |
| 2.3.6 | P1 | Exportar pista individual (solo) | 🟡 | Exporta la primera pista audible; no se puede elegir |
| 2.4.1 | P0 | Zoom y scroll sincronizado entre pistas | ❌ | La onda no sigue el zoom ni el desplazamiento |
| 2.4.2 | P0 | Playhead global sincronizado | 🟡 | Desplazado 150 px respecto a la onda |
| 2.4.3 | P0 | Regla de tiempo compartida | 🟡 | Desplazada 150 px respecto a la onda |
| 2.4.4 | P2 | Snap to grid en el timeline | ❌ | Fuera del plan |
| 2.5.1 | P0 | Undo/Redo afecta todas las operaciones de todas las pistas | ❌ |  |
| 2.5.2 | P1 | Agrupar operaciones atómicas | ❌ |  |
| 2.6.1 | P0 | Paquete `@kropp-audio/processor-remote` | ❌ | El paquete solo contiene tipos |
| 2.6.2 | P0 | Job-based API: crear, consultar estado, obtener resultado, cancelar | ❌ |  |
| 2.6.3 | P0 | Modelo declarativo de timeline en el payload del job | 🟡 | Solo los tipos |
| 2.6.4 | P1 | Polling de progreso con evento `remote:progress` | ❌ |  |
| 2.6.5 | P0 | Manejo de errores y reintentos | ❌ |  |
| 2.6.6 | P2 | Capabilities endpoint para detección de formato/operaciones soportadas | ❌ |  |
| 2.6.7 | P1 | Subida de assets al backend (URLs o upload directo) | ❌ |  |
| 2.6.8 | P0 | Documentación del contrato API para implementadores de backend | ❌ |  |

## Fase 3 — Efectos y automatización

| RF | Prioridad | Requisito | Estado | Detalle |
|---|---|---|---|---|
| 3.1.1 | P0 | Arquitectura de effects chain por pista | 🟡 | La cadena existe, pero reproducir con un efecto activo falla |
| 3.1.2 | P0 | Efectos built-in: Gain, Pan, Fade In/Out | 🟡 | El efecto de pan no hace nada |
| 3.1.3 | P1 | Efecto built-in: 3-band EQ (low, mid, high) | ❌ | Cambia el volumen por tramos de tiempo, no por frecuencia |
| 3.1.4 | P1 | Efecto built-in: Compressor | 🟡 | Ignora `attack` y `release` |
| 3.1.5 | P1 | Efecto built-in: Normalización | 🟡 | Solo por pico |
| 3.1.6 | P2 | Efecto built-in: Silence trimming | ❌ | Fuera del plan |
| 3.1.7 | P0 | Reordenar efectos en la cadena | ✅ | Por API |
| 3.1.8 | P0 | Bypass individual de efectos | ✅ |  |
| 3.1.9 | P1 | Efectos via plugins (reverb, delay, etc.) | ❌ |  |
| 3.2.1 | P0 | Fade in visual sobre el waveform | ❌ |  |
| 3.2.2 | P0 | Fade out visual sobre el waveform | ❌ |  |
| 3.2.3 | P1 | Curvas de fade configurables (linear, exponential, S-curve) | 🟡 | Solo como efecto |
| 3.2.4 | P0 | Fade via API programática | ❌ | `setFadeIn` y `setFadeOut` guardan el valor, pero no se aplica |
| 3.3.1 | P0 | Puntos de automatización para volumen | ❌ | Los puntos se guardan, pero no se aplican |
| 3.3.2 | P1 | Puntos de automatización para pan | ❌ | Los puntos se guardan, pero no se aplican |
| 3.3.3 | P0 | Editor visual de curvas de automatización | ❌ |  |
| 3.3.4 | P1 | Interpolación entre puntos (linear, smooth) | 🟡 | Se calcula, pero no se aplica |
| 3.3.5 | P2 | Automatización para parámetros de efectos | ❌ |  |

## Fase 4 — Frameworks

| RF | Prioridad | Requisito | Estado | Detalle |
|---|---|---|---|---|
| 4.1.1 | P0 | Componente `<kropp-audio-editor>` standalone | 🟡 | Existe, pero no se compila con el compilador de Angular ni dibuja las pistas |
| 4.1.2 | P0 | Servicio `KroppAudioService` injectable | 🟡 | Existe, con la misma limitación de compilación |
| 4.1.3 | P0 | Integración con `NgZone` para performance | ❌ | Cada aviso de tiempo vuelve a entrar en la zona de Angular |
| 4.1.4 | P1 | Directiva `kroppAudioTrack` para tracks en template | ❌ |  |
| 4.1.5 | P0 | Compatible con Angular 17+ (signals, control flow) | ❌ | No usa signals |
| 4.1.6 | P2 | Soporte para SSR/SSG (Angular Universal) | ❌ |  |
| 4.2.1 | P0 | Hook `useKroppAudio()` | 🟡 | Recrea el engine si las opciones cambian de referencia, y no detecta la pausa |
| 4.2.2 | P0 | Componente `<KroppAudioEditor>` | 🟡 | Crea el canvas, pero no dibuja las pistas |
| 4.2.3 | P1 | Hook `useTrack()` para gestión de pistas | ❌ |  |
| 4.2.4 | P1 | Compatible con React 18+ (concurrent features) | 🟡 | Limpia al desmontar; sin tests |
| 4.3.1 | P0 | Composable `useKroppAudio()` | 🟡 | No detecta la pausa |
| 4.3.2 | P0 | Componente `<KroppAudioEditor>` | ❌ |  |
| 4.3.3 | P0 | Compatible con Vue 3 Composition API | ✅ |  |

## Requisitos no funcionales

| Área | Estado |
|---|---|
| Rendimiento (6.1) | Sin medir. El objetivo de memoria no se puede cumplir con audio decodificado (ver el plan) |
| Navegadores (6.2) | Tests automáticos solo en Chromium |
| Accesibilidad (6.3) | Atajos de teclado solo en la demo; sin ARIA |
| Seguridad (6.4) | Sin auditoría de dependencias en la CI |
| Calidad (6.5) | Modo estricto y sin `any`; cobertura sin medir |
| Experiencia de desarrollo (6.6) | Sin documentación de API ni ejemplos |
