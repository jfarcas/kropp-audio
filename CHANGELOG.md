# Changelog

## [Sin publicar]

### Añadido

- Demo: botones para dividir, fade y bajada de volumen, control de pan y panel de efectos. Fade y bajada de volumen todavía no cambian el sonido.

### Corregido

- `@kropp-audio/core` 0.0.2: errores de lint y tipos `any` en `EffectsChain` y `Track`.
- Dependencias de desarrollo fijadas a la versión de `bun.lock`: con `latest`, cada instalación traía versiones distintas. La CI instala con `--frozen-lockfile`.

### Documentación

- Plan de remediación en `REMEDIATION_PLAN.md`.
- PRD: los cortes son ediciones locales y no pasan por `ProcessorAdapter` (RF-1.7.4).
