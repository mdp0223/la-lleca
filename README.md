# 🚦 La Lleca (WebXR · Meta Quest 3)

Juego interactivo en **Realidad Mixta (MR)** y **Realidad Virtual (VR)** para jugar desde la ventana de tu pieza o el balcón con los autos que pasan por la calle.

👉 **Jugar en vivo:** https://faamdq95.github.io/la-lleca/

## Modos de juego
- **🎯 Solo Autos Rojos:** dispará a autos rojos (y deportivos dorados bonus) sin tocar los demás.
- **🚔 Esconderse de la Policía:** cuando pasa un patrullero con foco escaneando tu balcón, **agachate de verdad** (tracking 6DoF en Quest 3, o `C`/`Espacio` en PC).
- **💥 Caos / Combos:** todos los vehículos suman puntos con multiplicador de combo.
- **🔥 Rondas Combinadas:** cazá autos rojos para subir de ronda mientras te escondés de los patrulleros.

## Calibración en Realidad Mixta (Meta Quest 3)
1. Abrí **Realidad Mixta (Tu Calle Real)** mirando por tu ventana o balcón.
2. Apuntá al botón **📏 Calibrar** en el panel 3D superior.
3. Apuntá con el láser al extremo **izquierdo** de tu calle (gatillo) y luego al extremo **derecho** (gatillo).
4. La calibración se guarda en `localStorage` y podés hacer ajuste fino con los thumbsticks.

## Desarrollo local y prueba en vivo en Quest 3

```bash
npm install
npm run dev
```

Para probar tu servidor local en el Meta Quest 3 por HTTPS sin esperar el deploy:

```bash
cloudflared tunnel --url http://localhost:5173
```

## Deploy automático
Cada `git push` a `main` dispara `.github/workflows/deploy.yml`, compila con Vite y publica en GitHub Pages automáticamente.
