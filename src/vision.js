// Motor de cámara IA + seguimiento de vehículos reales + detector de cámara frenada (Quest 3)

export async function createCarVision(basePath = './vision/', { threshold = 0.32 } = {}) {
  const baseUrl = new URL(basePath, window.location.href).href;
  const worker = new Worker(baseUrl + 'car-worker.js');

  await new Promise((resolve, reject) => {
    worker.onmessage = (e) => {
      if (e.data.tipo === 'listo') resolve();
      else if (e.data.tipo === 'error') reject(new Error(e.data.error));
    };
    worker.onerror = (e) => reject(new Error(e.message || 'No pudo arrancar el reconocedor IA'));
    worker.postMessage({ tipo: 'iniciar', base: baseUrl, umbral: threshold });
  });

  let busy = false;
  let seq = 0;
  let pendingResolve = null;
  let lastMs = 0;

  worker.onmessage = (e) => {
    if (e.data.tipo !== 'resultado' || !pendingResolve) return;
    const res = pendingResolve;
    pendingResolve = null;
    busy = false;
    lastMs = e.data.ms || 0;
    res(e.data.autos || []);
  };

  return {
    analyze(videoEl) {
      if (busy || !videoEl || videoEl.readyState < 2 || !videoEl.videoWidth) return null;
      busy = true;
      const targetW = Math.min(768, videoEl.videoWidth);
      const targetH = Math.max(2, Math.round((targetW * videoEl.videoHeight) / videoEl.videoWidth));
      return createImageBitmap(videoEl, {
        resizeWidth: targetW,
        resizeHeight: targetH,
        resizeQuality: 'medium'
      })
        .then(
          (bitmap) =>
            new Promise((resolve) => {
              pendingResolve = resolve;
              worker.postMessage({ tipo: 'cuadro', id: ++seq, imagen: bitmap }, [bitmap]);
            })
        )
        .catch(() => {
          busy = false;
          pendingResolve = null;
          return [];
        });
    },
    getLastMs: () => lastMs,
    close() {
      worker.terminate();
    }
  };
}

export async function listVideoDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === 'videoinput');
}

export async function openCameraStream(deviceId = null) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Este navegador no permite acceso a la cámara (requiere HTTPS).');
  }
  const videoConstraints = deviceId
    ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
    : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } };

  try {
    return await navigator.mediaDevices.getUserMedia({ audio: false, video: videoConstraints });
  } catch (err) {
    // Fallback if facingMode/deviceId constraints were rejected on desktop/Quest
    if (deviceId || err?.name === 'OverconstrainedError') {
      return await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
    }
    throw err;
  }
}

// Multi-frame smoothed tracker for real detected cars (works in normalized 0..1 or angular coords)
export class CarTracker {
  constructor({ maxDist = 0.14, ttlMs = 900 } = {}) {
    this.maxDist = maxDist;
    this.ttlMs = ttlMs;
    this.nextId = 1;
    this.tracks = [];
    this.cooldowns = [];
  }

  addCooldown(cx, cy, radius = 0.1, durationMs = 2400) {
    this.cooldowns.push({ cx, cy, radius, until: performance.now() + durationMs });
  }

  isInCooldown(cx, cy, now = performance.now()) {
    for (let i = this.cooldowns.length - 1; i >= 0; i--) {
      if (this.cooldowns[i].until < now) {
        this.cooldowns.splice(i, 1);
        continue;
      }
      const c = this.cooldowns[i];
      if (Math.hypot(c.cx - cx, c.cy - cy) < c.radius) return true;
    }
    return false;
  }

  update(detections, now = performance.now()) {
    const matched = new Set();

    for (const d of detections) {
      const cx = d.x + d.w / 2;
      const cy = d.y + d.h / 2;
      if (this.isInCooldown(cx, cy, now)) continue;

      let best = null;
      let bestDist = Infinity;
      for (const tr of this.tracks) {
        if (matched.has(tr.id)) continue;
        const dt = Math.min(0.4, (now - tr.lastSeen) / 1000);
        const predX = tr.cx + tr.vx * dt;
        const predY = tr.cy + tr.vy * dt;
        const dist = Math.hypot(predX - cx, predY - cy);
        const limit = Math.max(this.maxDist, Math.max(tr.w, d.w) * 0.95);
        if (dist < bestDist && dist < limit) {
          bestDist = dist;
          best = tr;
        }
      }

      if (!best) {
        best = {
          id: `real-${this.nextId++}`,
          cx,
          cy,
          w: d.w,
          h: d.h,
          vx: 0,
          vy: 0,
          hits: 0,
          redEma: d.isRed ? 1 : 0,
          goldEma: d.isGold ? 1 : 0,
          policeEma: d.isPolice ? 1 : 0,
          category: d.category,
          label: d.label,
          colorName: d.colorName,
          colorHex: d.colorHex,
          score: d.score,
          lastSeen: now,
          extra: d.extra || null
        };
        this.tracks.push(best);
      } else {
        const dt = Math.max(0.03, (now - best.lastSeen) / 1000);
        const instVx = (cx - best.cx) / dt;
        const instVy = (cy - best.cy) / dt;
        best.vx = best.vx * 0.65 + instVx * 0.35;
        best.vy = best.vy * 0.65 + instVy * 0.35;
        best.cx += (cx - best.cx) * 0.65;
        best.cy += (cy - best.cy) * 0.65;
        best.w += (d.w - best.w) * 0.55;
        best.h += (d.h - best.h) * 0.55;
        best.redEma = best.redEma * 0.55 + (d.isRed ? 1 : 0) * 0.45;
        best.goldEma = best.goldEma * 0.6 + (d.isGold ? 1 : 0) * 0.4;
        best.policeEma = best.policeEma * 0.65 + (d.isPolice ? 1 : 0) * 0.35;
        best.category = d.category;
        best.label = d.label;
        best.colorName = d.colorName;
        best.colorHex = d.colorHex;
        best.score = d.score;
        best.lastSeen = now;
        if (d.extra) best.extra = d.extra;
      }

      best.hits += 1;
      matched.add(best.id);
    }

    for (let i = this.tracks.length - 1; i >= 0; i--) {
      if (now - this.tracks[i].lastSeen > this.ttlMs) {
        this.tracks.splice(i, 1);
      }
    }
  }

  predictStep(dt) {
    for (const tr of this.tracks) {
      tr.cx += tr.vx * dt * 0.45;
      tr.cy += tr.vy * dt * 0.45;
    }
  }

  classify(tr) {
    if (tr.policeEma >= 0.45) return 'police';
    if (tr.redEma >= 0.42) return 'red';
    if (tr.goldEma >= 0.45) return 'gold';
    return 'other';
  }

  remove(tr) {
    const idx = this.tracks.indexOf(tr);
    if (idx >= 0) this.tracks.splice(idx, 1);
  }

  clear() {
    this.tracks.length = 0;
    this.cooldowns.length = 0;
  }
}

// Detects if Meta Quest pauses getUserMedia frames while inside an immersive WebXR session
export function createCameraWatchdog(videoEl) {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 12;
  const g = c.getContext('2d', { willReadFrequently: true });
  let prev = null;
  let lastChange = performance.now();
  let lastCheck = 0;

  return {
    tick(now = performance.now()) {
      if (now - lastCheck < 450) return;
      lastCheck = now;
      if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth) return;
      g.drawImage(videoEl, 0, 0, 16, 12);
      const data = g.getImageData(0, 0, 16, 12).data;
      let diff = 0;
      if (prev) {
        for (let i = 0; i < data.length; i += 4) {
          diff += Math.abs(data[i] - prev[i]) + Math.abs(data[i + 1] - prev[i + 1]);
        }
      }
      if (!prev || diff > 8) {
        lastChange = now;
      }
      prev = data;
    },
    reset() {
      prev = null;
      lastChange = performance.now();
    },
    isFrozen(now = performance.now()) {
      return !videoEl || videoEl.readyState < 2 || now - lastChange > 1800;
    }
  };
}
