# CLAUDE.md — La Lleca (WebXR + Cámara IA)

Juego WebXR / MR de Three.js + Vite (`la-lleca/`) para Meta Quest 3 y escritorio.

## Comandos principales
- `npm run dev`: servidor Vite en desarrollo (sirve `/shared/` desde `../shared` si existe el workspace padre).
- `npm run build`: **obligatorio** después de editar código fuente, porque el Hub local sirve `dist/` cuando existe.

## Contratos compartidos obligatorios (`/shared/`)
Todos los módulos compartidos se importan dinámicamente en runtime (`import(/* @vite-ignore */ '/shared/...')`) dentro de `try/catch` para que no queden empaquetados por Vite:
- **`/shared/xr-kit.js` (`createSharedXRExperience`):** provee manos articuladas, Menú Universal, confort (solo yaw, viñeta), audio 3D, MR y el flujo FTUE (`onboardingSteps` en `src/main.js`). Mantené los pasos FTUE y el botón **🎓 Repetir guía** funcionando.
- **`/shared/map-loader.js`:** cargador de escaneos reales (`?map=<id>`). Nunca rompas el mapa por defecto cuando no hay mapa seleccionado.
- **`/shared/xr-permissions.js`:** botón/modal de verificación de permisos junto a **← Volver al índice** en `index.html`.
- **IWER en PC (`?emulate=1`):** `index.html` incluye el bootstrap de `/shared/iwer-loader.js` (y `/shared/vendor/iwer-dev.js` en Hub local). No elimines ni dupliques ese `<script>`.

## Reglas de gameplay y mecánicas recientes (no romper)
- **Balcón y Puente Illia (`src/environment.js`, `src/game.js`, `src/main.js`):**
  - La policía verifica **línea de visión real** (`StreetSystem.isPointHiddenFromPolice`) además de agacharse (`standingY` con piso mínimo para juego sentado).
  - Respetar colisión 6DoF de la cabeza contra muros (`StreetSystem.resolveHeadWallCollision`) y `wallFadeMesh` anti-clipping (`camera.near = 0.04`).
  - Mantener movimiento fluido en el stick analógico izquierdo (deadzone radial suave y escala curva, sin saltos angulares).
  - En Puente Illia: preservar comportamiento de peatones enojados, combate/KO, audio y alertas HUD (`src/pedestrians.js`, `src/tomatoes.js`, `src/xr-hud.js`, `src/audio.js`).

## Dirección de arte y presupuesto Meta Quest 3
- **Estilo:** «Dibujito Detallado» (cel-shading / ilustrado limpio, `ACESFilmicToneMapping`, `SRGBColorSpace`).
- **Presupuesto Quest 3 (90 Hz):** `< 120` draw calls objetivo (tope `200`), máximo `1` `DirectionalLight` con sombra `1024×1024`, sin `EffectComposer`, `renderer.xr.setFoveation(1)`, geometría estática combinada e `InstancedMesh`.

## Verificación y flujo Git
- Probá cambios en navegador con `?emulate=1` (IWER Quest 3) y ejecutá `npm run build` antes de commitear.
- Usá el MCP `metavr` (`.mcp.json`) para verificar APIs de Meta Quest / WebXR o inspeccionar logs/Perfetto si conectás un visor.
- Antes de editar: `git fetch origin && git pull --rebase`.
