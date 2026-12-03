// Web Worker de visión IA para La Lleca
// Detecta autos, camionetas, camiones, colectivos y motos en tiempo real
// y clasifica el color dominante (rojo, amarillo/taxi, azul, blanco, etc.)
// usando MediaPipe Tasks Vision + EfficientDet-Lite0 (COCO).

var exports = {};
importScripts('mediapipe.js');

(() => {
  const mp = exports;
  let detector = null;
  const sampleCanvas = new OffscreenCanvas(48, 48);
  const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });

  const VEHICLE_LABELS = {
    car: 'Auto',
    truck: 'Camión',
    bus: 'Colectivo',
    motorcycle: 'Moto'
  };

  function rgbToHsv(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    const s = max === 0 ? 0 : d / max;
    const v = max;
    let h = 0;
    if (d !== 0) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    return [h, s, v];
  }

  function classifyVehicleColor(img, box) {
    // Inner crop avoids asphalt below and sky/roof background on the edges
    const sx = Math.max(0, Math.floor(box.originX + box.width * 0.16));
    const sy = Math.max(0, Math.floor(box.originY + box.height * 0.2));
    const sw = Math.max(4, Math.floor(box.width * 0.68));
    const sh = Math.max(4, Math.floor(box.height * 0.6));

    ctx.clearRect(0, 0, 48, 48);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, 48, 48);
    const data = ctx.getImageData(0, 0, 48, 48).data;

    let total = 0;
    let red = 0;
    let yellow = 0;
    let blue = 0;
    let green = 0;
    let white = 0;
    let dark = 0;
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;

    // Sample every 2nd pixel for speed (~1152 samples)
    for (let i = 0; i < data.length; i += 8) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const [h, s, v] = rgbToHsv(r, g, b);
      total++;
      rSum += r;
      gSum += g;
      bSum += b;

      if (v < 0.22) {
        dark++;
      } else if (s < 0.2 && v > 0.72) {
        white++;
      } else if ((h <= 19 || h >= 338) && s >= 0.34 && v >= 0.2 && r > g * 1.25 && r > b * 1.25) {
        red++;
      } else if (h >= 34 && h <= 66 && s >= 0.36 && v >= 0.3) {
        yellow++;
      } else if (h >= 190 && h <= 255 && s >= 0.3 && v >= 0.2) {
        blue++;
      } else if (h >= 78 && h <= 165 && s >= 0.28 && v >= 0.2) {
        green++;
      }
    }

    if (total === 0) {
      return { colorName: 'Gris', colorHex: '#94a3b8', isRed: false, isGold: false, isPolice: false, redRatio: 0 };
    }

    const redR = red / total;
    const yellowR = yellow / total;
    const blueR = blue / total;
    const greenR = green / total;
    const whiteR = white / total;
    const darkR = dark / total;

    // Heuristic for red cars (tuned for outdoor sunlight & shadow from a balcony)
    const isRed = redR >= 0.14 || (redR >= 0.095 && redR > blueR * 1.6 && redR > greenR * 1.6 && redR > yellowR * 1.3);
    const isGold = !isRed && yellowR >= 0.16;
    // Heuristic for blue+white police-like vehicles (or strong blue + red lightbar)
    const isPolice = !isRed && ((blueR >= 0.11 && whiteR >= 0.16) || (blueR >= 0.08 && redR >= 0.04 && whiteR >= 0.15));

    let colorName = 'Gris';
    let colorHex = '#94a3b8';

    if (isPolice) {
      colorName = 'Patrullero';
      colorHex = '#3b82f6';
    } else if (isRed) {
      colorName = 'Rojo';
      colorHex = '#ef4444';
    } else if (isGold) {
      colorName = 'Amarillo';
      colorHex = '#facc15';
    } else if (blueR >= 0.14) {
      colorName = 'Azul';
      colorHex = '#38bdf8';
    } else if (greenR >= 0.14) {
      colorName = 'Verde';
      colorHex = '#4ade80';
    } else if (whiteR >= 0.32) {
      colorName = 'Blanco';
      colorHex = '#e2e8f0';
    } else if (darkR >= 0.45) {
      colorName = 'Oscuro';
      colorHex = '#64748b';
    } else {
      const avgR = Math.round(rSum / total);
      const avgG = Math.round(gSum / total);
      const avgB = Math.round(bSum / total);
      colorHex = `rgb(${avgR},${avgG},${avgB})`;
    }

    return { colorName, colorHex, isRed, isGold, isPolice, redRatio: redR };
  }

  onmessage = async (e) => {
    const m = e.data;
    if (m.tipo === 'iniciar') {
      try {
        const fs = await mp.FilesetResolver.forVisionTasks(m.base + 'wasm');
        detector = await mp.ObjectDetector.createFromOptions(fs, {
          baseOptions: {
            modelAssetPath: m.base + 'efficientdet_lite0.tflite',
            delegate: 'CPU'
          },
          scoreThreshold: m.umbral ?? 0.32,
          maxResults: 10,
          runningMode: 'IMAGE',
          categoryAllowlist: ['car', 'truck', 'bus', 'motorcycle']
        });
        postMessage({ tipo: 'listo' });
      } catch (err) {
        postMessage({ tipo: 'error', error: String((err && err.message) || err) });
      }
      return;
    }

    if (m.tipo === 'cuadro') {
      const img = m.imagen;
      const W = img.width;
      const H = img.height;
      const t0 = performance.now();
      const autos = [];

      try {
        if (detector) {
          const detections = detector.detect(img).detections || [];
          for (const d of detections) {
            const b = d.boundingBox;
            if (!b || b.width < 12 || b.height < 10) continue;
            const cat = (d.categories && d.categories[0] && d.categories[0].categoryName) || 'car';
            const score = (d.categories && d.categories[0] && d.categories[0].score) || 0;
            const color = classifyVehicleColor(img, b);
            const baseLabel = VEHICLE_LABELS[cat] || 'Vehículo';
            const label = color.isPolice
              ? 'Patrullero'
              : color.isRed
                ? `${baseLabel} rojo`
                : color.isGold
                  ? `${baseLabel} amarillo`
                  : baseLabel;

            autos.push({
              x: b.originX / W,
              y: b.originY / H,
              w: b.width / W,
              h: b.height / H,
              score,
              category: cat,
              label,
              colorName: color.colorName,
              colorHex: color.colorHex,
              isRed: color.isRed,
              isGold: color.isGold,
              isPolice: color.isPolice,
              redRatio: color.redRatio
            });
          }
        }
      } catch (err) {
        postMessage({ tipo: 'error', error: String((err && err.message) || err) });
      } finally {
        img.close();
      }

      postMessage({ tipo: 'resultado', id: m.id, autos, ms: performance.now() - t0 });
    }
  };
})();
