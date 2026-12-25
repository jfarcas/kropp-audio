# Changelog

## [Sin publicar]

### Añadido

- Demo: botones para dividir, fade y bajada de volumen, control de pan y panel de efectos. Fade y bajada de volumen todavía no cambian el sonido.
- Tests en Chromium para `@kropp-audio/core` (0.0.3) y `@kropp-audio/renderer-canvas` (0.0.2), también en la CI.

### Cambiado

- `@kropp-audio/core` 0.1.0: cortar, recortar y dividir ya no copian audio. Cada `Clip` guarda la lista de trozos que conserva del original (`segments`) y se edita con `keepRanges()` y `removeRanges()`.
- Cortar una pista entera deja un clip vacío (`Clip.isEmpty`), que se omite al reproducir y exportar. `getAudioBuffer()` lanza un error en un clip vacío.
- `Track.cut()` devuelve `[]` y no cambia nada si la selección no contiene audio.

### Eliminado

- `@kropp-audio/core` 0.1.0: `Clip.extractRegion`, `Clip.removeRegion` y `Clip.concat`. En su lugar, `keepRanges()` y `removeRanges()`.

### Corregido

- `@kropp-audio/core` 0.1.0: reproducir y exportar la mezcla funciona después de editar una pista o con efectos activos.
- `@kropp-audio/core` 0.1.0: las regiones solapadas se cuentan una sola vez al cortar y recortar.
- `@kropp-audio/core` 0.0.2: errores de lint y tipos `any` en `EffectsChain` y `Track`.
- Dependencias de desarrollo fijadas a la versión de `bun.lock`: con `latest`, cada instalación traía versiones distintas. La CI instala con `--frozen-lockfile`.

### Documentación

- El procesamiento remoto (M3) queda confirmado para después de M2.
- Plan de remediación en `REMEDIATION_PLAN.md`.
- Estado real por requisito en `PRD_STATUS.md`, licencia MIT y README con todos los paquetes y la demo.
- PRD: los cortes son ediciones locales y no pasan por `ProcessorAdapter` (RF-1.7.4).
