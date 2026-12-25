# KroppAudio — Product Requirements Document

> **Estado:** Borrador v1.0  
> **Fecha:** Abril 2026  
> **Proyecto:** KroppAudio — Biblioteca moderna de corte y mezcla de audio para la web  
> **Repositorio:** `poc/autio-cut`

---

## Tabla de Contenidos

1. [Visión y Objetivo del Producto](#1-visión-y-objetivo-del-producto)
2. [Público Objetivo](#2-público-objetivo)
3. [Diferenciadores Clave](#3-diferenciadores-clave)
4. [Arquitectura de Alto Nivel](#4-arquitectura-de-alto-nivel)
5. [Requisitos Funcionales por Fase](#5-requisitos-funcionales-por-fase)
6. [Requisitos No Funcionales](#6-requisitos-no-funcionales)
7. [Diseño de la Superficie de API](#7-diseño-de-la-superficie-de-api)
8. [Formatos de Audio](#8-formatos-de-audio)
9. [Roadmap Detallado](#9-roadmap-detallado)
10. [Riesgos y Mitigaciones](#10-riesgos-y-mitigaciones)
11. [Métricas de Éxito](#11-métricas-de-éxito)
12. [Apéndices](#12-apéndices)

---

## 1. Visión y Objetivo del Producto

### 1.1 Declaración de Visión

KroppAudio es una biblioteca TypeScript-first de código abierto que permite a desarrolladores web integrar capacidades profesionales de **corte y mezcla de audio** directamente en el navegador, sin dependencias de servidor ni plugins nativos.

### 1.2 Problema que Resuelve

Hoy en día, las opciones para edición de audio en el navegador son limitadas:

- **WaveSurfer.js** es excelente como reproductor y visualizador, pero **no está diseñado como editor DAW**. Su multi-track vive en un paquete separado (`wavesurfer-multitrack`) y su arquitectura de plugins no soporta flujos de edición complejos de forma nativa.
- **Tone.js** y **Howler.js** son bibliotecas de audio enfocadas en reproducción y síntesis, no en edición.
- Las soluciones basadas en **Web Audio API directa** requieren un conocimiento profundo y cientos de líneas de código para operaciones básicas como cortar un clip o mezclar dos pistas.

**No existe una biblioteca moderna, ligera, type-safe y con multi-track nativo** que un desarrollador pueda integrar en su app Angular/React/Vue en minutos.

### 1.3 Objetivo del Producto

Construir la biblioteca de referencia para **corte y mezcla de audio en el navegador**, con las siguientes prioridades:

1. **Multi-track nativo desde el core** — No como plugin ni paquete aparte. Las pistas múltiples son un ciudadano de primera clase.
2. **Headless por defecto** — El core no depende del DOM. Se puede usar en Web Workers, tests unitarios y Node.js (para SSR o pre-procesamiento).
3. **Renderer intercambiable** — Canvas 2D por defecto, con la posibilidad de reemplazar por WebGL o incluso un renderer basado en DOM/SVG.
4. **TypeScript-first** — Tipos completos, generics donde tenga sentido, sin `any` en la API pública.
5. **Framework-agnostic, Angular-first** — Funciona en cualquier framework, pero la experiencia de desarrollo en Angular es la prioridad.

### 1.4 Nombre del Producto

**KroppAudio** — Marca personal que evoca profesionalismo y solidez en audio. Corto, memorable, disponible en npm.

---

## 2. Público Objetivo

### 2.1 Persona Principal: Desarrollador Frontend Integrando Audio

| Atributo | Descripción |
|----------|-------------|
| **Rol** | Desarrollador frontend / fullstack |
| **Framework principal** | Angular (prioridad), React, Vue, Svelte |
| **Nivel de conocimiento de audio** | Básico a intermedio — sabe qué es un WAV, un sample rate, pero no es ingeniero de audio |
| **Necesidad** | "Necesito que mis usuarios puedan recortar clips de audio y mezclar pistas dentro de mi aplicación web" |
| **Frustración actual** | WaveSurfer.js es visualizador, no editor. Web Audio API es demasiado bajo nivel. No hay nada intermedio. |

### 2.2 Persona Secundaria: Desarrollador de Aplicaciones de Podcasting

Necesita: cargar un episodio, recortar secciones, añadir intro/outro como pistas separadas, ajustar volúmenes, exportar el resultado como WAV.

### 2.3 Persona Terciaria: Desarrollador de Herramientas Educativas

Necesita: grabar audio del alumno, superponer audio de referencia como segunda pista, comparar y exportar.

### 2.4 No es Público Objetivo

- Ingenieros de audio profesionales que necesitan un DAW completo (Ableton, Audacity web no es el target)
- Desarrolladores que solo necesitan **reproducir** audio (para eso están Howler.js, Tone.js o el propio `<audio>`)
- Aplicaciones de streaming en tiempo real (WebRTC)

---

## 3. Diferenciadores Clave

### 3.1 Matriz Comparativa

| Característica | KroppAudio | WaveSurfer.js | Tone.js | Web Audio API |
|---|---|---|---|---|
| **Multi-track nativo** | ✅ Desde el core | ❌ Paquete separado | ⚠️ Posible pero manual | ❌ Manual |
| **Corte/trim de regiones** | ✅ API dedicada | ⚠️ Via plugins | ❌ No | ⚠️ Manual con `AudioBuffer` |
| **Headless (sin DOM)** | ✅ Core puro | ❌ Depende de canvas | ✅ | ✅ |
| **Export WAV** | ✅ Built-in | ❌ Requiere código extra | ❌ | ⚠️ Manual con `OfflineAudioContext` |
| **Mezcla multi-track a archivo** | ✅ Mixdown nativo | ❌ No soportado | ⚠️ Posible pero manual | ⚠️ Manual |
| **TypeScript-first** | ✅ | ✅ | ✅ | ❌ |
| **Framework wrappers** | ✅ Angular, React, Vue | ⚠️ Comunidad | ❌ | N/A |
| **Tamaño del core** | < 90KB gzip | ~50KB | ~200KB | 0 (nativo) |
| **Curva de aprendizaje** | Baja | Media | Alta | Muy alta |

### 3.2 Propuesta de Valor Única

> **"KroppAudio es la única biblioteca que te permite cargar, cortar, mezclar múltiples pistas y exportar audio en menos de 10 líneas de código, con tipos TypeScript completos y sin depender del DOM."**

El diferenciador #1 es **multi-track como ciudadano de primera clase**. No es un addon, no es un plugin, no es un paquete separado. Desde el día uno, la API está diseñada para manejar múltiples pistas de audio simultáneas.

---

## 4. Arquitectura de Alto Nivel

### 4.1 Principios Arquitectónicos

1. **Separación estricta core/renderer** — El core no sabe nada de pixeles, canvas ni DOM. El renderer no sabe nada de decodificación de audio ni exportación.
2. **Arquitectura orientada a eventos** — Comunicación entre capas vía EventEmitter tipado, sin acoplamiento directo.
3. **Inmutabilidad de datos de audio** — Los `AudioBuffer` originales nunca se modifican. Todas las operaciones trabajan sobre vistas o copias.
4. **Composición sobre herencia** — Funcionalidad extendida vía plugins que implementan interfaces, no vía herencia de clases base.
5. **Lazy loading por defecto** — Decodificación de audio y generación de peaks bajo demanda, no upfront.

### 4.2 Diagrama de Capas

```
┌─────────────────────────────────────────────────────┐
│                  Framework Layer                      │
│  (Angular wrapper · React hook · Vue composable)     │
├─────────────────────────────────────────────────────┤
│                   Renderer Layer                      │
│  (Canvas2DRenderer · WebGLRenderer · CustomRenderer)  │
├─────────────────────────────────────────────────────┤
│                    Plugin Layer                       │
│  (Effects · Formats · UI Components · Automations)    │
├─────────────────────────────────────────────────────┤
│                    Core (Headless)                    │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌─────────┐ │
│  │  Engine   │ │  Track   │ │ Timeline │ │ Export   │ │
│  │ (AudioCtx)│ │ Manager  │ │  (Time)  │ │ (WAV/…)  │ │
│  └──────────┘ └──────────┘ └──────────┘ └─────────┘ │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐             │
│  │  Region   │ │  Clip    │ │  EventBus│             │
│  │ Manager   │ │ (Audio)  │ │ (Typed)  │             │
│  └──────────┘ └──────────┘ └──────────┘             │
├─────────────────────────────────────────────────────┤
│              Platform Abstraction Layer               │
│  (Web Audio API · AudioContext · OfflineAudioContext) │
└─────────────────────────────────────────────────────┘
```

### 4.3 Módulos del Core (Headless)

| Módulo | Responsabilidad | Dependencias |
|--------|----------------|--------------|
| `KroppAudioEngine` | Punto de entrada principal. Orquesta todos los módulos. | Todos |
| `TrackManager` | Gestiona la colección de pistas (agregar, remover, reordenar). | EventBus |
| `Track` | Representa una pista individual con su clip de audio, volumen, pan, mute/solo. | Clip, RegionManager |
| `Clip` | Contenedor de datos de audio (`AudioBuffer`), offset, loop points. | Ninguna |
| `RegionManager` | Gestiona regiones/selecciones en una pista. | EventBus |
| `Region` | Región temporal con inicio, fin, metadata, tipo (selection, marker, loop). | Ninguna |
| `Timeline` | Gestiona el tiempo global del proyecto (playhead, zoom, scroll). | EventBus |
| `Exporter` | Genera archivos de audio exportados usando `OfflineAudioContext`. | TrackManager, Timeline |
| `EventBus` | Sistema de eventos tipado. El único mecanismo de comunicación entre módulos. | Ninguna |
| `Decoder` | Decodifica archivos de audio a `AudioBuffer`. Maneja streaming y lazy loading. | Platform Abstraction |
| `PeakProvider` | Calcula y cachea picos del waveform para el renderer. | Decoder |

### 4.4 Módulos del Renderer

| Módulo | Responsabilidad |
|--------|----------------|
| `Canvas2DRenderer` | Renderer por defecto. Dibuja waveforms, regiones, playhead en Canvas 2D. |
| `RendererAdapter` | Interfaz que cualquier renderer debe implementar. Permite renderers custom. |
| `WaveformDrawer` | Dibuja la forma de onda de una pista. Soporta zoom levels. |
| `RegionOverlay` | Dibuja las regiones/selecciones sobre el waveform. |
| `MouseControls` | Selección, cursor, zoom y desplazamiento vertical con el ratón. |
| `KeyboardControls` | Reproducción, edición y navegación entre regiones con el teclado. |
| `ScreenReader` | Descripción del editor y avisos para lectores de pantalla. |
| `TimeRuler` | Dibuja la regla de tiempo en la parte superior. |
| `TrackLane` | Representa visualmente una pista en el timeline multi-track. |

### 4.5 Flujo de Datos Típico

```
Usuario carga archivo → Decoder.decode(file) → AudioBuffer
                                              ↓
                                    Clip.create(buffer)
                                              ↓
                                    Track.addClip(clip)
                                              ↓
TrackManager.addTrack(track) → EventBus.emit('track:added')
                                              ↓
                              PeakProvider.compute(buffer) → Float32Array[]
                                              ↓
                               Renderer.render(track, peaks)
```

### 4.6 Procesamiento Backend Opcional

KroppAudio soporta delegar operaciones pesadas a un backend externo proporcionado por el usuario. Esto es especialmente útil para:
- Archivos de audio grandes (>50MB o >30 minutos)
- Dispositivos con recursos limitados (móviles, tablets)
- Procesamiento por lotes o automatizado

**Principio clave:** La experiencia de edición (UI, waveform, selección, preview) siempre se ejecuta en el cliente. Solo las operaciones pesadas de render/finalización pueden delegarse al backend.

**Arquitectura:**

```
                    KroppAudio Core
                         │
                ProcessorAdapter (interface)
                   ┌─────┴──────────┐
          LocalProcessor      RemoteProcessor
          (default, core)     (@kropp-audio/processor-remote)
          Web Audio API       API Backend del usuario
```

**ProcessorAdapter** es una interfaz mínima definida en el core:

```typescript
interface ProcessorAdapter {
  cut(request: CutRequest): Promise<CutResult>;
  mix(request: MixRequest): Promise<MixResult>;
  export(request: ExportRequest): Promise<ExportResult>;
  getCapabilities?(): Promise<ProcessorCapabilities>;
}
```

**LocalProcessor** (por defecto) usa Web Audio API y `OfflineAudioContext` para todas las operaciones. No requiere configuración.

**RemoteProcessor** (plugin separado) envía operaciones a la API del usuario usando un modelo de jobs:

```typescript
import { RemoteProcessor } from '@kropp-audio/processor-remote';

const processor = new RemoteProcessor({
  endpoint: 'https://mi-api.com/audio',
  apiKey: 'optional-api-key',
  // polling config
  pollIntervalMs: 1000,
  timeoutMs: 300000, // 5 min max
});
```

**Contrato de la API Backend (el usuario lo implementa):**

| Endpoint | Método | Descripción |
|----------|--------|-------------|
| `/capabilities` | GET | Devuelve formatos soportados, tamaño máximo, operaciones disponibles |
| `/jobs` | POST | Crea un job con el edit graph (tracks, cortes, offsets, volúmenes, formato de salida) |
| `/jobs/:id` | GET | Estado del job (`queued`, `processing`, `completed`, `failed`) + progreso % |
| `/jobs/:id/result` | GET | Descarga del resultado procesado |
| `/jobs/:id` | DELETE | Cancela un job en progreso |

**Payload del job (modelo declarativo):**

```typescript
interface JobRequest {
  idempotencyKey?: string;
  operation: 'cut' | 'mix' | 'export';
  assets: Array<{
    id: string;
    url: string;  // URL del archivo de audio original
    format: string;
  }>;
  timeline: {
    tracks: Array<{
      assetId: string;
      offsetMs: number;
      volume: number;
      pan: number;
      muted: boolean;
      regions: Array<{
        type: 'keep' | 'remove';
        startMs: number;
        endMs: number;
      }>;
    }>;
    durationMs: number;
  };
  output: {
    format: 'wav' | 'mp3' | 'ogg';
    bitDepth?: number;
    sampleRate?: number;
  };
}
```

**Flujo de uso:**

1. El usuario edita localmente (waveform, selección, preview) — todo client-side
2. Al ejecutar una operación pesada (mix, export), el engine usa el Processor configurado
3. Si es LocalProcessor → procesa en el navegador con Web Audio API
4. Si es RemoteProcessor → envía el edit graph al backend y hace polling del resultado
5. El resultado final se recibe como Blob o URL de descarga

### 4.7 Estrategia de Plugins

Los plugins se registran en el engine y se comunican vía EventBus:

```typescript
interface KroppAudioPlugin {
  name: string;
  install(engine: KroppAudioEngine, options?: Record<string, unknown>): void;
  destroy(): void;
}
```

Tipos de plugins planeados:
- **Format plugins**: Export a MP3, OGG, FLAC
- **Effect plugins**: Reverb, EQ, compressor, noise gate
- **UI plugins**: Spectogram view, keyboard shortcuts, drag-and-drop
- **Integration plugins**: WaveSurfer.js compatibility layer
- **Processing plugins**: Remote processor para delegar a backend propio, FFmpeg WASM processor

---

## 5. Requisitos Funcionales por Fase

### 5.1 Fase 1 — MVP: Corte Mono-Track

**Objetivo:** Un desarrollador puede cargar un archivo de audio, visualizar la forma de onda, seleccionar una región, recortar y exportar como WAV.

**Duración estimada:** 6-8 semanas

#### 5.1.1 RF-1.1 — Carga de Audio

| ID | Requisito | Prioridad | Criterios de Aceptación |
|----|-----------|-----------|------------------------|
| RF-1.1.1 | Cargar audio desde `File` (input del usuario) | P0 | Soporta archivos WAV (16/24-bit, 44.1/48kHz), MP3, OGG, FLAC |
| RF-1.1.2 | Cargar audio desde URL | P0 | Soporta CORS. Stream decoding para archivos > 50MB |
| RF-1.1.3 | Cargar audio desde `ArrayBuffer` / `AudioBuffer` | P1 | Permite integración con otros orígenes (IndexedDB, WebSocket) |
| RF-1.1.4 | Reportar progreso de decodificación | P1 | Evento `decode:progress` con porcentaje (0-100) |
| RF-1.1.5 | Manejar errores de formato no soportado | P0 | Error tipado `UnsupportedFormatError` con formato detectado y formatos soportados |
| RF-1.1.6 | Detectar automáticamente sample rate, canales, duración | P0 | Metadatos disponibles antes de completar decodificación completa |
| RF-1.1.7 | Unir varios archivos seguidos en una sola pista | P0 | En el orden indicado, sin huecos ni repeticiones. Una selección puede ir de un archivo al siguiente |

#### 5.1.2 RF-1.2 — Visualización de Waveform

| ID | Requisito | Prioridad | Criterios de Aceptación |
|----|-----------|-----------|------------------------|
| RF-1.2.1 | Dibujar waveform de una pista usando Canvas 2D | P0 | Renderizado en < 100ms para archivos de hasta 30 minutos |
| RF-1.2.2 | Zoom horizontal (más detalle / menos detalle) | P0 | Niveles de zoom desde "vista completa" hasta ~10ms por pixel |
| RF-1.2.3 | Scroll horizontal cuando el audio excede el viewport | P0 | Scroll fluido a 60fps |
| RF-1.2.4 | Cálculo de peaks lazy y progresivo | P1 | Solo calcula peaks para la porción visible. Cache en memoria. |
| RF-1.2.5 | Regla de tiempo (time ruler) | P1 | Muestra marcas de tiempo adaptativas según zoom level |
| RF-1.2.6 | Color de waveform configurable | P2 | Al menos color de onda, centro y fondo customizable |
| RF-1.2.7 | Pre-decoded peaks aceptados como input | P2 | Permite pasar peaks pre-calculados para evitar re-cómputo en SSR |

#### 5.1.3 RF-1.3 — Selección de Regiones

| ID | Requisito | Prioridad | Criterios de Aceptación |
|----|-----------|-----------|------------------------|
| RF-1.3.1 | Crear selección arrastrando sobre el waveform | P0 | Click + drag define región con start y end precisos |
| RF-1.3.2 | Ajustar selección arrastrando los bordes | P0 | Handles visibles en los bordes de la región |
| RF-1.3.3 | Mover selección completa arrastrando el centro | P1 | Click dentro de región + drag la mueve |
| RF-1.3.4 | Selección via API programática | P0 | `track.setSelection(startMs, endMs)` |
| RF-1.3.5 | Selección via input de tiempo exacto | P2 | Campos numéricos para start/end en ms o formato MM:SS.mmm |
| RF-1.3.6 | Múltiples regiones marcadoras (markers) | P2 | Se pueden crear markers nombrados sobre la pista |
| RF-1.3.7 | Selección múltiple: agregar regiones adicionales con Ctrl+Click+Drag o via API | P0 | Ctrl+Click+Drag añade región al conjunto seleccionado. API: `track.addSelection(startMs, endMs)`. Las regiones se resaltan visualmente de forma diferenciada. |
| RF-1.3.8 | Indicador visual diferenciado para cada región seleccionada en modo multi-región | P1 | Cada región tiene borde/handle con color o patrón distinto al de una selección única |
| RF-1.3.9 | Deseleccionar región individual o limpiar toda la selección | P0 | Click en región existente la remueve del conjunto. API: `track.clearSelections()` limpia todas. Escape también limpia. |

#### 5.1.4 RF-1.4 — Operaciones de Corte

| ID | Requisito | Prioridad | Criterios de Aceptación |
|----|-----------|-----------|------------------------|
| RF-1.4.1 | Cortar: eliminar regiones seleccionadas (una o varias) | P0 | Elimina todas las regiones seleccionadas. Los gaps entre regiones eliminadas se cierran (el audio se une automáticamente). Resultado: uno o más clips contiguos. Undo como acción atómica. |
| RF-1.4.2 | Recortar: mantener solo las regiones seleccionadas (una o varias) | P0 | Elimina todo el audio fuera de las regiones seleccionadas. Las regiones conservadas se concatenan en un solo clip (los gaps entre regiones se eliminan). Undo como acción atómica. |
| RF-1.4.3 | Dividir en el punto del cursor | P1 | Corta en la posición exacta del playhead sin necesidad de selección |
| RF-1.4.4 | Undo/Redo de operaciones de corte | P0 | Stack de undo con límite configurable (default: 50 niveles) |
| RF-1.4.5 | Vista previa de la selección antes de cortar | P1 | Reproducir solo la región seleccionada (loop opcional) |
| RF-1.4.6 | Snap to zero-crossing al cortar | P2 | Evita clicks en los puntos de corte encontrando cruces por cero |
| RF-1.4.7 | Undo/Redo de operaciones multi-región como acción atómica | P0 | Cortar o recortar múltiples regiones cuenta como una sola operación en el stack de undo. Un solo undo revierte todas las regiones de una vez. |

#### 5.1.5 RF-1.5 — Reproducción

| ID | Requisito | Prioridad | Criterios de Aceptación |
|----|-----------|-----------|------------------------|
| RF-1.5.1 | Play/Pause toggle | P0 | Reproduce desde la posición del playhead |
| RF-1.5.2 | Stop (volver al inicio) | P0 | Resetea playhead a posición 0 o inicio de selección |
| RF-1.5.3 | Reproducir solo selección | P0 | Loop de la región seleccionada |
| RF-1.5.4 | Seek (saltar a posición) | P0 | Click en waveform o via API |
| RF-1.5.5 | Control de volumen de reproducción | P1 | Volume de monitorización (no afecta exportación) |
| RF-1.5.6 | Indicador visual de playhead en movimiento | P0 | Línea vertical animada a 60fps durante reproducción |

#### 5.1.6 RF-1.6 — Exportación WAV

| ID | Requisito | Prioridad | Criterios de Aceptación |
|----|-----------|-----------|------------------------|
| RF-1.6.1 | Exportar como WAV 16-bit PCM | P0 | Archivo válido reproducible en cualquier player |
| RF-1.6.2 | Exportar como WAV 24-bit PCM | P1 | Mayor fidelidad para aplicaciones profesionales |
| RF-1.6.3 | Exportar región seleccionada | P0 | Solo exporta la porción seleccionada |
| RF-1.6.4 | Exportar todo el proyecto | P0 | Exporta el audio completo (post-edición) |
| RF-1.6.5 | Reportar progreso de exportación | P1 | Evento `export:progress` con porcentaje |
| RF-1.6.6 | Generar `Blob` o `ArrayBuffer` como output | P0 | No escribe a disco directamente (eso es responsabilidad del framework/app) |
| RF-1.6.7 | Usar `OfflineAudioContext` para render offline | P0 | No bloquea el hilo principal |

#### 5.1.7 RF-1.7 — Abstracción de Procesamiento

| ID | Requisito | Prioridad | Criterios de Aceptación |
|----|-----------|-----------|------------------------|
| RF-1.7.1 | Interfaz `ProcessorAdapter` con métodos `cut`, `mix`, `export` | P0 | Interface TypeScript definida en core. LocalProcessor la implementa por defecto. |
| RF-1.7.2 | `LocalProcessor` como implementación por defecto | P0 | Usa Web Audio API y OfflineAudioContext. Se activa sin configuración. |
| RF-1.7.3 | Configuración del engine con processor custom | P1 | `new KroppAudioEngine({ processor: myProcessor })`. Si no se especifica, usa LocalProcessor. |
| RF-1.7.4 | La mezcla y la exportación pasan por ProcessorAdapter | P0 | Ninguna mezcla ni exportación bypassa el adapter. Cortar, recortar y dividir son ediciones locales y no lo usan (ver §4.6). |

---

### 5.2 Fase 2 — Multi-Track Nativo

**Objetivo:** Múltiples pistas de audio simultáneas con mezcla, volumen individual y exportación de mezcla (mixdown).

**Duración estimada:** 8-10 semanas

#### 5.2.1 RF-2.1 — Gestión de Pistas Múltiples

| ID | Requisito | Prioridad | Criterios de Aceptación |
|----|-----------|-----------|------------------------|
| RF-2.1.1 | Agregar múltiples pistas al proyecto | P0 | Sin límite duro. Warnings para > 16 pistas (performance). |
| RF-2.1.2 | Remover pistas | P0 | Con confirmación si la pista tiene ediciones |
| RF-2.1.3 | Reordenar pistas (drag & drop visual) | P1 | Cambio de orden visual y lógico |
| RF-2.1.4 | Nombrar/renombrar pistas | P0 | Nombre por defecto: "Track 1", "Track 2"... |
| RF-2.1.5 | Pistas con colores diferenciados | P1 | Color automático asignado de una paleta predefinida |
| RF-2.1.6 | Vista de pistas apiladas verticalmente | P0 | Cada pista en su lane con waveform independiente |

#### 5.2.2 RF-2.2 — Control por Pista

| ID | Requisito | Prioridad | Criterios de Aceptación |
|----|-----------|-----------|------------------------|
| RF-2.2.1 | Control de volumen individual por pista | P0 | Slider de 0% a 200% con valor por defecto 100% |
| RF-2.2.2 | Mute/Solo por pista | P0 | Mute silencia la pista. Solo silencia todas excepto las en solo. |
| RF-2.2.3 | Pan (left/right) por pista | P1 | Slider de -100% (left) a +100% (right) |
| RF-2.2.4 | Offset temporal por pista | P0 | Posicionar el inicio de un clip en cualquier punto del timeline |
| RF-2.2.5 | Indicador visual de nivel (VU meter) | P2 | Pequeño medidor de nivel por pista durante reproducción |

#### 5.2.3 RF-2.3 — Mezcla y Mixdown

| ID | Requisito | Prioridad | Criterios de Aceptación |
|----|-----------|-----------|------------------------|
| RF-2.3.1 | Mezcla en tiempo real durante reproducción | P0 | Todas las pistas no-muteadas se mezclan via `AudioContext` |
| RF-2.3.2 | Mixdown a WAV (exportar mezcla) | P0 | Usa `OfflineAudioContext` para renderizar la mezcla completa |
| RF-2.3.3 | Mixdown respeta volumen, pan, mute/solo | P0 | La exportación refleja exactamente lo que se escucha |
| RF-2.3.4 | Crossfade automático en solapes | P1 | Cuando clips de diferentes pistas se solapan, aplica crossfade corto |
| RF-2.3.5 | Duración del proyecto = duración de la pista más larga | P0 | Automático, no configurable |
| RF-2.3.6 | Exportar pista individual (solo) | P1 | Opción de exportar una sola pista sin mezclar |

#### 5.2.4 RF-2.4 — Timeline Compartido

| ID | Requisito | Prioridad | Criterios de Aceptación |
|----|-----------|-----------|------------------------|
| RF-2.4.1 | Zoom y scroll sincronizado entre pistas | P0 | Todas las pistas comparten el mismo eje temporal |
| RF-2.4.2 | Playhead global sincronizado | P0 | Una sola línea de playhead que cruza todas las pistas |
| RF-2.4.3 | Regla de tiempo compartida | P0 | Una regla que gobierna todas las pistas |
| RF-2.4.4 | Snap to grid en el timeline | P2 | Opcional: snap a beats, segundos, o markers |

#### 5.2.5 RF-2.5 — Undo/Redo Multi-Track

| ID | Requisito | Prioridad | Criterios de Aceptación |
|----|-----------|-----------|------------------------|
| RF-2.5.1 | Undo/Redo afecta todas las operaciones de todas las pistas | P0 | Historial unificado, no por pista |
| RF-2.5.2 | Agrupar operaciones atómicas | P1 | Ej: "agregar pista + cargar clip" es una sola operación de undo |

#### 5.2.6 RF-2.6 — Procesamiento Remoto (Plugin)

| ID | Requisito | Prioridad | Criterios de Aceptación |
|----|-----------|-----------|------------------------|
| RF-2.6.1 | Paquete `@kropp-audio/processor-remote` | P0 | Implementa ProcessorAdapter. Envía operaciones a API backend vía HTTP. |
| RF-2.6.2 | Job-based API: crear, consultar estado, obtener resultado, cancelar | P0 | Contrato REST documentado que el usuario implementa en su backend |
| RF-2.6.3 | Modelo declarativo de timeline en el payload del job | P0 | Assets, tracks, offsets, volúmenes, regiones (keep/remove), formato de salida |
| RF-2.6.4 | Polling de progreso con evento `remote:progress` | P1 | Evento tipado que actualiza la UI durante procesamiento remoto |
| RF-2.6.5 | Manejo de errores y reintentos | P0 | Timeout, network errors, server errors con mensajes accionables |
| RF-2.6.6 | Capabilities endpoint para detección de formato/operaciones soportadas | P2 | `GET /capabilities` devuelve qué puede hacer el backend |
| RF-2.6.7 | Subida de assets al backend (URLs o upload directo) | P1 | Assets se pasan como URLs accesibles por el backend o se suben con multipart |
| RF-2.6.8 | Documentación del contrato API para implementadores de backend | P0 | Spec OpenAPI/Swagger + guía de implementación |

---

### 5.3 Fase 3 — Efectos y Automatización

**Objetivo:** Cadena de efectos de audio por pista, curvas de automatización y manipulación avanzada.

**Duración estimada:** 10-12 semanas

#### 5.3.1 RF-3.1 — Cadena de Efectos

| ID | Requisito | Prioridad | Criterios de Aceptación |
|----|-----------|-----------|------------------------|
| RF-3.1.1 | Arquitectura de effects chain por pista | P0 | Cada pista tiene una cadena ordenada de efectos |
| RF-3.1.2 | Efectos built-in: Gain, Pan, Fade In/Out | P0 | Incluidos en el core sin plugins adicionales |
| RF-3.1.3 | Efecto built-in: 3-band EQ (low, mid, high) | P1 | Filtros biquad estándar |
| RF-3.1.4 | Efecto built-in: Compressor | P1 | Compressor con threshold, ratio, attack, release |
| RF-3.1.5 | Efecto built-in: Normalización | P1 | Normalizar a peak o LUFS target |
| RF-3.1.6 | Efecto built-in: Silence trimming | P2 | Detectar y eliminar silencios automáticamente |
| RF-3.1.7 | Reordenar efectos en la cadena | P0 | Drag & drop o API para cambiar orden |
| RF-3.1.8 | Bypass individual de efectos | P0 | Activar/desactivar sin eliminar |
| RF-3.1.9 | Efectos via plugins (reverb, delay, etc.) | P1 | API para registrar efectos custom |

#### 5.3.2 RF-3.2 — Fade In / Fade Out

| ID | Requisito | Prioridad | Criterios de Aceptación |
|----|-----------|-----------|------------------------|
| RF-3.2.1 | Fade in visual sobre el waveform | P0 | Handle arrastrable en el inicio del clip |
| RF-3.2.2 | Fade out visual sobre el waveform | P0 | Handle arrastrable al final del clip |
| RF-3.2.3 | Curvas de fade configurables (linear, exponential, S-curve) | P1 | Selector de tipo de curva |
| RF-3.2.4 | Fade via API programática | P0 | `clip.setFadeIn(durationMs, curveType)` |

#### 5.3.3 RF-3.3 — Automatización

| ID | Requisito | Prioridad | Criterios de Aceptación |
|----|-----------|-----------|------------------------|
| RF-3.3.1 | Puntos de automatización para volumen | P0 | Crear keyframes de volumen a lo largo del timeline |
| RF-3.3.2 | Puntos de automatización para pan | P1 | Keyframes de pan a lo largo del timeline |
| RF-3.3.3 | Editor visual de curvas de automatización | P0 | Línea editable sobre la pista con puntos de control |
| RF-3.3.4 | Interpolación entre puntos (linear, smooth) | P1 | Tipo de interpolación configurable |
| RF-3.3.5 | Automatización para parámetros de efectos | P2 | Keyframes para cualquier parámetro de efecto |

---

### 5.4 Fase 4 — Integraciones con Frameworks

**Objetivo:** Wrappers oficiales para Angular, React y Vue con experiencia de desarrollador óptima.

**Duración estimada:** 6-8 semanas

#### 5.4.1 RF-4.1 — Angular Wrapper

| ID | Requisito | Prioridad | Criterios de Aceptación |
|----|-----------|-----------|------------------------|
| RF-4.1.1 | Componente `<kropp-audio-editor>` standalone | P0 | Componente Angular standalone con inputs/outputs tipados |
| RF-4.1.2 | Servicio `KroppAudioService` injectable | P0 | Servicio Angular con gestión del lifecycle del engine |
| RF-4.1.3 | Integración con `NgZone` para performance | P0 | Eventos del engine corren fuera de Angular zone |
| RF-4.1.4 | Directiva `kroppAudioTrack` para tracks en template | P1 | Directiva estructural para definir tracks declarativamente |
| RF-4.1.5 | Compatible con Angular 17+ (signals, control flow) | P0 | Usa signals donde aplique, `@for`/`@if` en templates |
| RF-4.1.6 | Soporte para SSR/SSG (Angular Universal) | P2 | Detecta plataforma y usa headless core en servidor |

#### 5.4.2 RF-4.2 — React Wrapper

| ID | Requisito | Prioridad | Criterios de Aceptación |
|----|-----------|-----------|------------------------|
| RF-4.2.1 | Hook `useKroppAudio()` | P0 | Hook principal con ref al contenedor canvas |
| RF-4.2.2 | Componente `<KroppAudioEditor>` | P0 | Componente React con props tipadas |
| RF-4.2.3 | Hook `useTrack()` para gestión de pistas | P1 | Hook para operaciones sobre una pista individual |
| RF-4.2.4 | Compatible con React 18+ (concurrent features) | P1 | Limpieza correcta en StrictMode (double mount) |

#### 5.4.3 RF-4.3 — Vue Wrapper

| ID | Requisito | Prioridad | Criterios de Aceptación |
|----|-----------|-----------|------------------------|
| RF-4.3.1 | Composable `useKroppAudio()` | P0 | Composable principal con ref al contenedor canvas |
| RF-4.3.2 | Componente `<KroppAudioEditor>` | P0 | Componente Vue 3 con props/emits tipados |
| RF-4.3.3 | Compatible con Vue 3 Composition API | P0 | No soporta Options API intencionalmente |

---

## 6. Requisitos No Funcionales

### 6.1 Performance

| ID | Requisito | Target | Medición |
|----|-----------|--------|----------|
| RNF-6.1.1 | Bundle size core headless (gzipped) | < 90 KB | `size-limit` en CI |
| RNF-6.1.2 | Bundle size renderer base Canvas2D (gzipped) | < 60 KB | `size-limit` en CI |
| RNF-6.1.3 | Bundle size total máximo con multi-track (gzipped) | < 170 KB | `size-limit` en CI |
| RNF-6.1.4 | Primer render de waveform (30 min de audio) | < 200 ms | Lighthouse / manual |
| RNF-6.1.5 | Latencia de inicio de reproducción | < 50 ms | Web Audio API `baseLatency` + medición |
| RNF-6.1.6 | Export de 5 min de audio mono WAV | < 3 s | `OfflineAudioContext` timing |
| RNF-6.1.7 | Renderizado del playhead | 60 fps | `requestAnimationFrame` metrics |
| RNF-6.1.8 | Consumo de memoria para 10 pistas de 5 min | < 500 MB | Chrome DevTools Memory |
| RNF-6.1.9 | Operaciones de corte (cualquier duración) | < 100 ms | Performance marks |
| RNF-6.1.10 | Carga de archivo de 100 MB | < 5 s (streaming decode) | Progress events timing |

### 6.2 Compatibilidad de Navegadores

| Navegador | Versión Mínima | Notas |
|-----------|---------------|-------|
| Chrome | 90+ | Target principal |
| Firefox | 90+ | Web Audio API completo |
| Safari | 15+ | `AudioContext` requiere gesture del usuario |
| Edge | 90+ | Basado en Chromium |
| Safari iOS | 15+ | Limitaciones de AudioContext en background |
| Chrome Android | 90+ | Performance reducida en dispositivos low-end |

**No se soporta:** IE11, Opera Mini, UC Browser.

### 6.3 Accesibilidad

| ID | Requisito | Prioridad |
|----|-----------|-----------|
| RNF-6.3.1 | Canvas con ARIA labels descriptivos | P0 |
| RNF-6.3.2 | Controles de teclado: Space (play/pause), Delete (cortar selección), Ctrl+Z (undo), Ctrl+Shift+Z (redo) | P0 |
| RNF-6.3.3 | Contraste mínimo WCAG 2.1 AA en todos los elementos visuales | P1 |
| RNF-6.3.4 | Screen reader announcements para acciones (corte, export, etc.) | P1 |
| RNF-6.3.5 | Navegación por teclado entre regiones (Tab / Shift+Tab) | P1 |

### 6.4 Seguridad

| ID | Requisito | Notas |
|----|-----------|-------|
| RNF-6.4.1 | Sin dependencias con vulnerabilidades conocidas | `npm audit` en CI |
| RNF-6.4.2 | Audio procesado localmente, sin envío a servidores | Arquitectura 100% client-side |
| RNF-6.4.3 | Sanitización de URLs para carga de audio remoto | Validación de origins permitidos |

### 6.5 Calidad de Código

| ID | Requisito | Target |
|----|-----------|--------|
| RNF-6.5.1 | Cobertura de tests unitarios | > 80% en core, > 70% en renderer |
| RNF-6.5.2 | Tests de integración por fase | Mínimo 5 por fase |
| RNF-6.5.3 | Zero `any` en API pública | Enforced por Biome |
| RNF-6.5.4 | Documentación de API generada | TypeDoc / API Extractor |
| RNF-6.5.5 | Strict mode TypeScript | `strict: true` en tsconfig |

### 6.6 Developer Experience

| ID | Requisito | Notas |
|----|-----------|-------|
| RNF-6.6.1 | Tree-shakeable | Imports nombrados, sin side effects en core |
| RNF-6.6.2 | Mensajes de error accionables | Cada error incluye qué pasó, por qué, y cómo solucionarlo |
| RNF-6.6.3 | DevTools integration | Logger mode con eventos detallados |
| RNF-6.6.4 | StackBlitz / CodeSandbox examples | Al menos 3 ejemplos editables por fase |

---

## 7. Diseño de la Superficie de API

### 7.1 Core API — Uso Básico (Fase 1)

```typescript
import { KroppAudioEngine } from '@kropp-audio/core';

// Con procesamiento local (default)
const engine = new KroppAudioEngine({
  sampleRate: 44100,
  channels: 2,
});

// Con procesamiento remoto (opcional)
import { RemoteProcessor } from '@kropp-audio/processor-remote';

const engine = new KroppAudioEngine({
  sampleRate: 44100,
  channels: 2,
  processor: new RemoteProcessor({
    endpoint: 'https://mi-api.com/audio',
    apiKey: 'optional-api-key',
  }),
});

// Cargar audio
const track = await engine.addTrackFromFile(file);

// Crear selección
track.setSelection(5000, 15000); // 5s a 15s (selección única)
// o multi-región:
track.addSelection(5000, 15000);  // primera región
track.addSelection(25000, 35000); // segunda región

// Escuchar eventos
engine.on('selection:changed', (region) => {
  console.log(`Selección: ${region.start}ms - ${region.end}ms`);
});

engine.on('selections:changed', ({ regions }) => {
  console.log(`${regions.length} regiones seleccionadas`);
});

engine.on('playback:time', (timeMs) => {
  console.log(`Playhead en: ${timeMs}ms`);
});

// Reproducir selección
engine.playSelection();

// Recortar (mantener solo la selección)
track.trimToSelection();

// Exportar
const wavBlob = await engine.exportWAV({
  bitDepth: 16,
  sampleRate: 44100,
});

// Descargar
const url = URL.createObjectURL(wavBlob);
// ... (responsabilidad de la app/framework)
```

### 7.2 Core API — Multi-Track (Fase 2)

```typescript
const engine = new KroppAudioEngine();

// Agregar múltiples pistas
const voiceTrack = await engine.addTrackFromFile(voiceFile, { name: 'Voice' });
const bgTrack = await engine.addTrackFromFile(bgFile, { name: 'Background' });

// Offset: el background empieza desde el inicio, la voz a los 2 segundos
voiceTrack.setOffset(2000);

// Control individual
bgTrack.setVolume(0.3); // 30% volumen
voiceTrack.setVolume(1.0); // 100% volumen
bgTrack.setPan(-0.2); // Ligeramente a la izquierda

// Mute/solo
bgTrack.mute();
bgTrack.unmute();
voiceTrack.solo();

// Reproducir todo
engine.play();

// Exportar mezcla completa (mixdown)
const mixdownBlob = await engine.exportWAV({
  mixdown: true,
  bitDepth: 24,
});
```

### 7.3 Core API — Efectos (Fase 3)

```typescript
// Agregar efectos a una pista
const gain = voiceTrack.addEffect('gain', { amount: 1.5 });
const eq = voiceTrack.addEffect('eq', {
  low: -3,
  mid: 0,
  high: 2,
});
const compressor = voiceTrack.addEffect('compressor', {
  threshold: -20,
  ratio: 4,
});

// Automatización de volumen
voiceTrack.addAutomationPoint('volume', 0, 0); // inicio en silencio
voiceTrack.addAutomationPoint('volume', 2000, 1.0); // fade in a 2s
voiceTrack.addAutomationPoint('volume', 28000, 1.0); // mantener
voiceTrack.addAutomationPoint('volume', 30000, 0); // fade out a 30s

// Reordenar efectos
voiceTrack.moveEffect(eq, 0); // EQ primero en la cadena
```

### 7.4 Renderer API

```typescript
import { KroppAudioEngine } from '@kropp-audio/core';
import { Canvas2DRenderer } from '@kropp-audio/renderer-canvas';

const engine = new KroppAudioEngine();
const container = document.getElementById('editor');

// Adjuntar renderer
const renderer = new Canvas2DRenderer(engine, container, {
  waveColor: '#4a90d9',
  selectionColor: 'rgba(255, 180, 0, 0.3)',
  playheadColor: '#ff0000',
  backgroundColor: '#1a1a2e',
  trackHeight: 120,
  timeRulerHeight: 30,
});

// El renderer se subscribe a eventos del engine y actualiza automáticamente
renderer.destroy(); // Limpieza
```

### 7.5 Eventos del Engine

```typescript
// Eventos del motor
type KroppAudioEvents = {
  // Lifecycle
  'engine:ready': void;
  'engine:destroy': void;

  // Tracks
  'track:added': { track: Track; index: number };
  'track:removed': { track: Track; index: number };
  'track:reordered': { tracks: Track[] };
  'track:changed': { track: Track }; // Nombre, mezcla, clip, offset o regiones

  // Timeline
  'timeline:changed': void; // Duración, cursor, zoom o desplazamiento

  // Selección
  'selection:changed': { trackId: string; region: Region | null };
  'selections:changed': { trackId: string; regions: Region[] };
  'selections:cleared': { trackId: string };

  // Reproducción
  'playback:started': void;
  'playback:paused': { timeMs: number };
  'playback:stopped': void;
  'playback:time': { timeMs: number };
  'playback:ended': void;

  // Edición
  'edit:cut': { trackId: string; regions: Region[] };
  'edit:trim': { trackId: string; regions: Region[] };
  'edit:split': { trackId: string; timeMs: number };
  'edit:undo': { action: string };
  'edit:redo': { action: string };

  // Exportación
  'export:start': { format: string };
  'export:progress': { percent: number };
  'export:complete': { blob: Blob; duration: number };
  'export:error': { error: Error };

  // Decodificación
  'decode:start': { trackId: string };
  'decode:progress': { trackId: string; percent: number };
  'decode:complete': { trackId: string; duration: number };
  'decode:error': { trackId: string; error: Error };

  // Efectos (Fase 3)
  'effect:added': { trackId: string; effect: Effect };
  'effect:removed': { trackId: string; effect: Effect };
  'effect:bypassed': { trackId: string; effect: Effect; bypassed: boolean };
};
```

### 7.6 Configuración del Engine

```typescript
interface KroppAudioEngineOptions {
  sampleRate?: number; // Default: 44100
  channels?: number; // Default: 2
  autoCreateAudioContext?: boolean; // Default: true (false para SSR)
  maxUndoLevels?: number; // Default: 50
  crossfadeDurationMs?: number; // Default: 10
  peakCacheSize?: number; // Default: 100 (number of peak arrays cached)
  processor?: ProcessorAdapter; // Default: LocalProcessor
}

interface TrackOptions {
  name?: string;
  volume?: number; // 0-2, default 1
  pan?: number; // -1 to 1, default 0
  muted?: boolean;
  solo?: boolean;
  color?: string;
}

interface ExportOptions {
  bitDepth?: 16 | 24 | 32; // Default: 16
  sampleRate?: number; // Default: project sampleRate
  trackId?: string; // Export only this track, even if muted
  format?: 'wav'; // Más formatos via plugins
  mixdown?: boolean; // Default: true. false without trackId: first audible track
  region?: { startMs: number; endMs: number }; // Part of the timeline to export
}

interface RendererOptions {
  waveColor?: string;
  selectionColor?: string;
  playheadColor?: string;
  backgroundColor?: string;
  trackHeight?: number; // px, default 120
  timeRulerHeight?: number; // px, default 30
  headerWidth?: number; // px, default 150. 0 when the page has its own headers
  minZoom?: number; // pixels per second, default 1
  maxZoom?: number; // pixels per second, default 1000
  snapToGrid?: boolean;
  gridSizeMs?: number; // default 1000
  onVerticalScroll?: (scrollTop: number) => void; // The user scrolls the tracks
}
```

---

## 8. Formatos de Audio

### 8.1 Formatos de Entrada (Decodificación)

| Formato | Soporte | Notas |
|---------|---------|-------|
| **WAV (PCM)** | ✅ Built-in, Fase 1 | Decodificado via Web Audio API. 8/16/24/32-bit, cualquier sample rate. |
| **MP3** | ✅ Built-in, Fase 1 | Decodificado via Web Audio API (decoder nativo del navegador). |
| **OGG Vorbis** | ✅ Built-in, Fase 1 | Decodificado via Web Audio API. Safari no soporta OGG. |
| **FLAC** | ⚠️ Fase 2 | Via plugin o decoder JS puro (libflac.js). |
| **AAC/M4A** | ⚠️ Fase 2 | Via Web Audio API donde el navegador lo soporte. |
| **WebM (audio)** | ⚠️ Fase 2 | Solo en Chrome/Edge. |

### 8.2 Formatos de Salida (Exportación)

| Formato | Soporte | Notas |
|---------|---------|-------|
| **WAV 16-bit PCM** | ✅ Built-in, Fase 1 | Formato de exportación principal. Universal. |
| **WAV 24-bit PCM** | ✅ Built-in, Fase 1 | Mayor fidelidad. |
| **WAV 32-bit float** | ⚠️ Built-in, Fase 2 | Para interoperabilidad con DAWs. |
| **MP3** | 🔌 Plugin (Fase 2+) | Via `@kropp-audio/plugin-mp3` (usando lamejs o Web Codecs). |
| **OGG Vorbis** | 🔌 Plugin (Fase 2+) | Via `@kropp-audio/plugin-ogg` (usando libvorbis.js). |
| **FLAC** | 🔌 Plugin (Fase 3+) | Via `@kropp-audio/plugin-flac`. |

### 8.3 Estrategia de Decodificación

Para archivos grandes (> 50MB o > 10 minutos):

1. **Streaming decode**: Decodificar en chunks usando `AudioContext.decodeAudioData()` parcialmente cuando sea posible.
2. **Web Worker**: Mover la decodificación a un Web Worker para no bloquear el hilo principal.
3. **Pre-computed peaks**: Aceptar peaks pre-calculados (desde servidor o cache) para evitar decodificación completa solo para visualización.
4. **Lazy decode**: Solo decodificar completamente cuando se necesita editar/exportar. Para visualización, basta con los peaks.

**SharedArrayBuffer**: Se tratará como optimización opcional (requiere headers `COOP/COEP`). No es requisito para funcionamiento básico.

---

## 9. Roadmap Detallado

### 9.1 Timeline General

```
Fase 1: MVP Mono-Track        [Semanas 1-8]    ████░░░░░░░░░░░░░░░░░░░░░░░░░░░
Fase 2: Multi-Track Nativo    [Semanas 9-18]   ░░░░░░░░████░░░░░░░░░░░░░░░░░░
Fase 3: Efectos y Automation  [Semanas 19-30]  ░░░░░░░░░░░░░░██████░░░░░░░░░░
Fase 4: Framework Integrations[Semanas 31-38]  ░░░░░░░░░░░░░░░░░░░░░░████░░░░
                               Total: ~38 semanas (~9 meses)
```

### 9.2 Fase 1 — MVP (Semanas 1-8)

| Semana | Milestone | Entregable |
|--------|-----------|------------|
| 1-2 | Scaffolding + Core base | Repo con monorepo (Turborepo), CI/CD, `@kropp-audio/core` con `EventBus`, `Track`, `Clip`, `Decoder` |
| 3 | Decoder + PeakProvider | Decodificación de WAV/MP3/OGG. Cálculo de peaks. Tests unitarios. |
| 4 | Renderer Canvas 2D base | Waveform rendering, zoom, scroll. Sin interacción aún. |
| 5 | Selección de regiones | Creación, ajuste y movimiento de regiones via mouse y API. |
| 6 | Operaciones de corte | Cut, trim, split. Undo/redo stack. |
| 7 | Reproducción + Export WAV | Play/pause/stop, selección play. Export WAV 16-bit. |
| 8 | Polish + documentación | Error handling, dev tools, README, ejemplos básicos. Release alpha. |

**Entregable de fase:** `@kropp-audio/core@0.1.0` + `@kropp-audio/renderer-canvas@0.1.0` publicados en npm.

### 9.3 Fase 2 — Multi-Track (Semanas 9-18)

| Semana | Milestone | Entregable |
|--------|-----------|------------|
| 9-10 | TrackManager + Timeline | Gestión de múltiples pistas. Timeline compartido. |
| 11-12 | Renderer multi-track | Vista de pistas apiladas, zoom/scroll sincronizado, colores. |
| 13-14 | Controles por pista | Volumen, pan, mute/solo, offset temporal. UI básica. |
| 15-16 | Mezcla en tiempo real | AudioContext multi-source, summing node. |
| 17 | Mixdown (export multi-track) | OfflineAudioContext para render. Export mezcla completa. |
| 18 | Polish + tests integración | Crossfade, edge cases, performance. Release beta. |

**Entregable de fase:** `@kropp-audio/core@0.2.0` + `@kropp-audio/renderer-canvas@0.2.0` con multi-track completo.

### 9.4 Fase 3 — Efectos y Automatización (Semanas 19-30)

| Semana | Milestone | Entregable |
|--------|-----------|------------|
| 19-20 | Effects chain architecture | Interfaces de efectos, cadena por pista, bypass. |
| 21-22 | Efectos built-in | Gain, Pan, Fade, EQ, Compressor, Normalización. |
| 23-24 | Fade in/out visual | Handles arrastrables, curvas configurables. |
| 25-27 | Automatización | Keyframes, interpolación, editor visual de curvas. |
| 28 | Plugin de efectos API | Registro de efectos custom. Documentación. |
| 29-30 | Polish + rendimiento | Optimización de render, memory, edge cases. Release RC. |

**Entregable de fase:** `@kropp-audio/core@0.3.0` con effects y automation.

### 9.5 Fase 4 — Framework Integrations (Semanas 31-38)

| Semana | Milestone | Entregable |
|--------|-----------|------------|
| 31-33 | Angular wrapper | Componente, servicio, directiva. Angular 17+ standalone. |
| 34-35 | React wrapper | Hook, componente. React 18+ compatible. |
| 36 | Vue wrapper | Composable, componente. Vue 3 only. |
| 37 | Documentación + Storybook | Docs site, API reference, playgrounds interactivos. |
| 38 | Release 1.0 | Release estable. Breaking changes policy. Announcement. |

**Entregable de fase:** `@kropp-audio/angular@1.0.0`, `@kropp-audio/react@1.0.0`, `@kropp-audio/vue@1.0.0`.

### 9.6 Post-1.0 (Backlog)

- WebCodecs API para encode/decode más eficiente
- WebGL renderer para waveforms muy largas
- Colaboración en tiempo real (WebRTC + CRDT)
- Soporte para MIDI (Fase 5 tentativa)
- Integración con Cloud Storage (S3, GCS)
- Plugin de transcripción (Web Speech API)
- Plugin de noise reduction (RNNoise WASM)

---

## 10. Riesgos y Mitigaciones

### 10.1 Riesgos Técnicos

| # | Riesgo | Probabilidad | Impacto | Mitigación |
|---|--------|-------------|---------|------------|
| R1 | **Límites de memoria del navegador** con archivos grandes (>100MB o >30 min). Decodificar audio completo a `AudioBuffer` puede agotar la memoria. | Alta | Alto | Streaming decode en chunks. Pre-computed peaks para visualización. Lazy decode completo solo al editar/exportar. Documentar límites recomendados. |
| R2 | **Latencia de Web Audio API** en dispositivos móviles, especialmente Safari iOS donde `AudioContext` requiere gesture del usuario y tiene comportamiento distinto en background. | Media | Alto | Documentar workaround del gesture. Implementar `audioContext.resume()` en primer click. Tests específicos en iOS. |
| R3 | **Inconsistencias entre navegadores** en la decodificación de formatos (Safari no soporta OGG, codecs varían). | Media | Medio | Detección de capacidades en runtime. Fallback a decoder JS puro (aurora.js o similar) cuando el nativo no soporta el formato. Tabla de compatibilidad documentada. |
| R4 | **Performance del Canvas 2D** con muchas pistas (>8) y zoom alto, especialmente en dispositivos de gama baja. | Media | Medio | Renderizado progresivo (solo pistas visibles). Culling de regiones fuera del viewport. Opción de reducir calidad en dispositivos lentos (fewer peaks). |
| R5 | **Sincronización precisa** entre múltiples pistas durante reproducción. Desfase perceptible si las `AudioBufferSourceNode` no arrancan exactamente al mismo tiempo. | Baja | Alto | Usar un único `AudioContext.currentTime` como reloj maestro. Arrancar todos los sources con el mismo timestamp. Tests con tolerancia de < 5ms. |
| R6 | **OfflineAudioContext** tiene bugs conocidos en algunos navegadores (especialmente Safari) con efectos complejos. | Media | Medio | Fallback a render online con muting de output. Workarounds específicos por navegador documentados. |
| R13 | **Drift entre resultados locales y remotos**: El modelo declarativo del timeline puede interpretarse distinto en el backend vs el procesamiento local, produciendo resultados diferentes. | Media | Alto | Usar el mismo modelo de edit graph para ambos paths. Tests de integración que comparan output de LocalProcessor vs contrato del backend. Documentar diferencias conocidas. |
| R14 | **Latencia de upload** para archivos grandes al backend puede eliminar la ventaja de no procesar localmente. | Media | Medio | Soportar URLs de assets pre-existentes (no requiere upload). Compresión de payload. Benchmark de upload vs procesamiento local para guiar al developer cuándo conviene cada path. |

### 10.2 Riesgos de Producto

| # | Riesgo | Probabilidad | Impacto | Mitigación |
|---|--------|-------------|---------|------------|
| R7 | **Scope creep**: la Fase 3 (efectos) puede expandirse indefinidamente si se intenta cubrir todos los efectos posibles. | Alta | Medio | Definir un set cerrado de efectos built-in (6-8). Todo lo demás via plugins. No implementar efectos que requieran WASM complejo en esta fase. |
| R8 | **Competencia**: WaveSurfer.js podría agregar capacidades de edición más robustas o multi-track nativo. | Baja | Medio | Diferenciarse en la arquitectura headless y la experiencia de API. Moverse rápido en multi-track (nuestro core value). |
| R9 | **Adopción lenta** si la documentación o developer experience no es excelente. | Media | Alto | Invertir en docs desde Fase 1. Ejemplos ejecutables (StackBlitz). Guía paso a paso. API intuitiva con buenos defaults. |
| R10 | **Breaking changes** entre fases que alienen early adopters. | Media | Alto | Semantic versioning estricto. Changelog detallado. Migration guides entre versiones. `deprecated` warnings con al menos 1 versión de anticipación. |

### 10.3 Riesgos de Dependencias

| # | Riesgo | Probabilidad | Impacto | Mitigación |
|---|--------|-------------|---------|------------|
| R11 | **Web Audio API changes**: Aunque es estable, extensiones nuevas podrían cambiar comportamiento. | Baja | Medio | Mantener abstracción sobre la API nativa. Polyfills donde sea necesario. |
| R12 | **Dependencia de lamejs** (para MP3 export) — biblioteca con mantenimiento limitado. | Media | Bajo | Evaluar alternativas (WebCodecs API cuando esté disponible). El encoder WASM como fallback. MP3 export es plugin, no core. |

---

## 11. Métricas de Éxito

### 11.1 Métricas Técnicas

| Métrica | Target (Fase 1) | Target (Fase 4 / 1.0) |
|---------|-----------------|----------------------|
| Bundle size core (gzip) | < 90 KB | < 90 KB |
| Bundle size renderer (gzip) | < 60 KB | < 60 KB |
| Test coverage core | > 70% | > 85% |
| Test coverage renderer | > 60% | > 75% |
| Zero `any` en API pública | ✅ | ✅ |
| Build time (CI) | < 3 min | < 5 min |
| Lighthouse performance (demo page) | > 90 | > 95 |

### 11.2 Métricas de Adopción

| Métrica | Target 6 meses post-1.0 | Target 12 meses post-1.0 |
|---------|------------------------|-------------------------|
| npm downloads semanales | 500+ | 2,000+ |
| GitHub stars | 200+ | 800+ |
| Issues abiertos | < 30 | < 50 |
| PRs de la comunidad | 5+ | 20+ |
| StackOverflow questions | 10+ | 50+ |

### 11.3 Métricas de Developer Experience

| Métrica | Target |
|---------|--------|
| Tiempo de "hello world" (load + render waveform) | < 10 minutos |
| Líneas de código para carga + corte + export | < 15 |
| Tiempo hasta primer audio exportado funcional | < 30 minutos |
| Documentación pages | > 20 en 1.0 |
| Ejemplos ejecutables | > 10 en 1.0 |

### 11.4 Métricas de Calidad

| Métrica | Target |
|---------|--------|
| Bug reports críticos en primer mes post-release | < 5 |
| Tiempo medio de resolución de bugs críticos | < 48 horas |
| Breaking changes no anunciados | 0 |
| Semantic versioning violations | 0 |

---

## 12. Apéndices

### 12.1 Estructura de Paquetes (Monorepo)

```
kropp-audio/
├── packages/
│   ├── core/                    # @kropp-audio/core — Headless engine
│   │   ├── src/
│   │   │   ├── engine.ts
│   │   │   ├── track.ts
│   │   │   ├── clip.ts
│   │   │   ├── region.ts
│   │   │   ├── timeline.ts
│   │   │   ├── decoder.ts
│   │   │   ├── exporter.ts
│   │   │   ├── peak-provider.ts
│   │   │   ├── effects-chain.ts
│   │   │   ├── automation.ts
│   │   │   ├── event-bus.ts
│   │   │   └── types.ts
│   │   └── package.json
│   │
│   ├── renderer-canvas/         # @kropp-audio/renderer-canvas — Canvas 2D renderer
│   │   ├── src/
│   │   │   ├── canvas2d-renderer.ts
│   │   │   ├── waveform-drawer.ts
│   │   │   ├── region-overlay.ts
│   │   │   ├── mouse-controls.ts
│   │   │   ├── keyboard-controls.ts
│   │   │   ├── screen-reader.ts
│   │   │   ├── time-ruler.ts
│   │   │   ├── track-lane.ts
│   │   │   ├── playhead.ts
│   │   │   └── types.ts
│   │   └── package.json
│   │
│   ├── angular/                 # @kropp-audio/angular — Angular wrapper
│   │   ├── src/
│   │   │   ├── kropp-audio-editor.component.ts
│   │   │   ├── kropp-audio.service.ts
│   │   │   ├── kropp-audio-track.directive.ts
│   │   │   └── types.ts
│   │   └── package.json
│   │
│   ├── react/                   # @kropp-audio/react — React wrapper
│   │   ├── src/
│   │   │   ├── use-kropp-audio.ts
│   │   │   ├── use-track.ts
│   │   │   ├── kropp-audio-editor.tsx
│   │   │   └── types.ts
│   │   └── package.json
│   │
│   ├── vue/                     # @kropp-audio/vue — Vue wrapper
│   │   ├── src/
│   │   │   ├── use-kropp-audio.ts
│   │   │   ├── kropp-audio-editor.vue
│   │   │   └── types.ts
│   │   └── package.json
│   │
│   └── plugins/                 # @kropp-audio/plugin-*
│       ├── plugin-mp3/
│       ├── plugin-ogg/
│       ├── plugin-flac/
│       ├── plugin-reverb/
│       └── processor-remote/    # @kropp-audio/processor-remote — Backend processing adapter
│           ├── src/
│           │   ├── remote-processor.ts
│           │   ├── job-client.ts
│           │   ├── types.ts
│           │   └── contract.ts   # API contract types
│           └── package.json
│
├── apps/
│   └── demo/                    # App de demostración (Vite + TypeScript)
│
├── docs/                        # Documentación (VitePress o Astro)
│
├── turbo.json                   # Turborepo config
├── package.json                 # Workspace root
├── tsconfig.base.json           # TS config compartido
└── .github/
    └── workflows/
        ├── ci.yml
        └── release.yml
```

### 12.2 Stack Tecnológico

| Categoría | Tecnología | Justificación |
|-----------|-----------|---------------|
| Lenguaje | TypeScript 5.x (strict) | Type safety, DX, ecosystem |
| Build | Turborepo + tsup | Monorepo eficiente, builds rápidos |
| Testing | Vitest + Testing Library | Rápido, compatible con Vite y Bun |
| Linting | Biome | Reemplazo único de ESLint + Prettier. Rust-based, 25x más rápido. 450+ reglas, 97% compatibilidad Prettier. Formato + lint en una sola herramienta. |
| Formatting | Biome (mismo tool) | Integrado con linter, sin herramienta separada |
| CI/CD | GitHub Actions | Integrado con el ecosistema |
| Package manager | Bun | Runtime + package manager + bundler ultra-rápido. Compatible con workspaces. |
| Docs | VitePress | Rápido, basado en Vue, markdown-first |
| Bundle analysis | size-limit + statoscope | Control de tamaño estricto |
| Canvas | Canvas 2D API | Amplio soporte, rendimiento suficiente |
| Audio | Web Audio API | Estándar, ampliamente soportado |

### 12.3 Convenciones de Naming

| Elemento | Convención | Ejemplo |
|----------|-----------|---------|
| Packages npm | `@kropp-audio/*` | `@kropp-audio/core` |
| Clases | PascalCase | `KroppAudioEngine`, `TrackManager` |
| Interfaces | PascalCase sin prefijo I | `TrackOptions`, `ExportOptions` |
| Tipos de eventos | kebab-case con prefijo de dominio | `track:added`, `export:progress` |
| Métodos públicos | camelCase | `addTrack()`, `exportWAV()` |
| Constantes | UPPER_SNAKE_CASE | `MAX_UNDO_LEVELS` |
| Archivos | kebab-case | `peak-provider.ts`, `waveform-drawer.ts` |

### 12.4 Decisiones de Diseño Registradas

| # | Decisión | Alternativas Consideradas | Razón |
|---|---------|--------------------------|-------|
| D1 | Core headless propio (no wrapper de WaveSurfer) | Wrapper sobre WaveSurfer.js; Fork de WaveSurfer | Control total del API, sin heredar decisiones de arquitectura de player. Multi-track nativo desde diseño. |
| D2 | Canvas 2D como renderer por defecto | WebGL; SVG; DOM elements | Soporte universal, complejidad menor, rendimiento adecuado para la mayoría de casos. WebGL como futuro opt-in. |
| D3 | Multi-track desde el core (Fase 2) | Multi-track como plugin; Post-1.0 | Es el diferenciador clave. Si no está en el core desde la Fase 2, no hay ventaja sobre WaveSurfer. |
| D4 | WAV como único formato built-in de export | Incluir MP3 built-in | WAV es sin pérdidas, universal, y no requiere encoder externo. MP3/OGG son necesidades reales pero añaden complejidad y tamaño → plugins. |
| D5 | EventBus tipado como mecanismo de comunicación | RxJS; Callbacks directas; Signals | EventBus es simple, sin dependencias, type-safe con generics. RxJS es overkill para este caso. Signals son buena opción a futuro (Angular signals compatible). |
| D6 | Monorepo con paquetes separados | Single package; Multi-repo | Tree-shaking natural (users solo importan lo que usan). Separación clara de responsabilidades. Turborepo maneja la complejidad. |
| D7 | `OfflineAudioContext` para exportación | Web Worker manual con PCM | `OfflineAudioContext` es el estándar, maneja efectos nativos, y es más rápido que procesar sample por sample en JS. |
| D8 | ProcessorAdapter definido en MVP (core) | Definirlo después como plugin; Hard-codear procesamiento local | Definir la interfaz desde día 1 previene que el core asuma procesamiento siempre local. El costo de la abstracción es mínimo (una interfaz) y el beneficio es enorme: RemoteProcessor es drop-in sin refactoring. |
| D9 | RemoteProcessor como plugin separado | Incluirlo en core | Mantiene el core ligero (<90KB). HTTP/fetch/auth no pertenecen al core headless. Los usuarios que no necesitan backend no pagan el costo. |
| D10 | Bun como package manager y runtime | pnpm; npm; yarn | Bun es el más rápido en installs (3-10x vs pnpm), tiene bundler nativo, y es compatible con Turborepo workspaces. Menor tiempo de CI/CD. |
| D11 | Biome como linter + formatter | ESLint + Prettier | Biome reemplaza ambas herramientas con una sola (Rust-based, 25x más rápido). 450+ reglas, 97% compatibilidad Prettier. Menor configuración, menor mantenimiento. |

### 12.5 Glosario

| Término | Definición |
|---------|-----------|
| **Headless** | Sin dependencias de DOM/visualización. Puede ejecutarse en Web Worker o Node.js. |
| **Multi-track** | Capacidad de manejar múltiples pistas de audio simultáneas con mezcla. |
| **Mixdown** | Proceso de combinar múltiples pistas en un solo archivo de audio. |
| **Waveform** | Representación visual de la amplitud del audio a lo largo del tiempo. |
| **Peaks** | Valores máximos/mínimos del audio muestreados a intervalos regulares, usados para dibujar waveforms eficientemente. |
| **Region** | Segmento temporal definido en una pista (inicio y fin en milisegundos). |
| **Clip** | Contenedor de datos de audio (`AudioBuffer`) con metadatos (offset, loop points). |
| **Automation** | Variación programada de un parámetro (volumen, pan, etc.) a lo largo del tiempo. |
| **Crossfade** | Transición suave entre dos clips de audio donde uno baja mientras el otro sube. |
| **Snap to zero-crossing** | Ajustar un punto de corte al cruce por cero más cercano para evitar clicks. |

---

> **Documento generado como parte de la fase de exploración de KroppAudio.**  
> **Próximo paso:** Revisión con stakeholders → Aprobación → Inicio de Fase 1.
