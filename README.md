# 🚦 La Lleca (WebXR · Meta Quest 3)

Juego interactivo en **Realidad Mixta (MR)**, **Realidad Virtual (VR)** y **Cámara IA** para jugar desde la ventana o el balcón con los autos que pasan por la calle.

👉 **Jugar en vivo:** https://mdp0223.github.io/la-lleca/

## Modos de juego base
1. **🍅 Clásico:** arrojá proyectiles a los autos que pasan y agachate cuando pasa la policía.
2. **💥 Caos Total:** tráfico más denso y veloz, impactos explosivos y combos de hasta **×8** (fallar al piso no corta el combo).
3. **🎯 Solo Rojos:** puntería selectiva — solo suman los autos rojos y dorados; pegarle a un civil cuesta una vida.
4. **⚾ Bate Callejero:** elevá el proyectil en el aire y batealo con el bate hacia los autos para clavar jonrones.

## Opciones dentro de cada partida
- **🚔 Policía (`Con Policía` / `Sin Policía`):** activá o desactivá los patrulleros y el sigilo 6DoF (agacharse en Quest 3 o `C`/`Espacio` en PC).
- **🎒 Qué tirar (`Solo Tomates` / `Variado`):** jugá solo con tomates (`🍅`) o rotá entre Tomate (`🍅`), Huevo (`🥚`), Bomba de Agua (`🎈`) y Sandía (`🍉`).
- **🗺️ Mapa (VR / 3D):** elegí entre **Balcón Urbano**, **Puente Dr. Arturo Illia (MdP)** o cualquier escaneo real en `/shared/maps/`.

## Calibración en Realidad Mixta (Meta Quest 3)
1. Abrí **Realidad Mixta 3D** mirando por tu ventana o balcón.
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
