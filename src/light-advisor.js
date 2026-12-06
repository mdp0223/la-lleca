// Analizador de luminosidad ambiental y de cámara con recomendaciones para VR / MR / Cámara IA

const SHARED_STORAGE_KEY = 'vr-hub.lastLightSample.v1';
const SHARED_TTL_MS = 5 * 60 * 1000;

export const LIGHT_LEVELS = {
  pitch_dark: {
    id: 'pitch_dark',
    icon: '🌑',
    label: 'Muy oscuro',
    shortLabel: 'Muy oscuro',
    tone: 'danger',
    preferVR: true,
    poorForCamera: true,
    poorForMR: true
  },
  low_light: {
    id: 'low_light',
    icon: '🌆',
    label: 'Poca luz',
    shortLabel: 'Poca luz',
    tone: 'warn',
    preferVR: true,
    poorForCamera: true,
    poorForMR: true
  },
  backlight: {
    id: 'backlight',
    icon: '🌤️',
    label: 'Contraluz fuerte',
    shortLabel: 'Contraluz',
    tone: 'warn',
    preferVR: false,
    poorForCamera: true,
    poorForMR: false
  },
  overexposed: {
    id: 'overexposed',
    icon: '☀️',
    label: 'Exceso de luz / Sol directo',
    shortLabel: 'Mucha luz',
    tone: 'warn',
    preferVR: true,
    poorForCamera: true,
    poorForMR: true
  },
  moderate: {
    id: 'moderate',
    icon: '💡',
    label: 'Luz moderada',
    shortLabel: 'Luz media',
    tone: 'info',
    preferVR: false,
    poorForCamera: false,
    poorForMR: false
  },
  optimal: {
    id: 'optimal',
    icon: '✨',
    label: 'Luz óptima',
    shortLabel: 'Luz óptima',
    tone: 'good',
    preferVR: false,
    poorForCamera: false,
    poorForMR: false
  }
};

const SOURCE_LABELS = {
  'camera-live': 'Cámara en vivo',
  camera: 'Medición cámara',
  xr: 'Sensor luz MR',
  sensor: 'Sensor de luz',
  shared: 'Medición reciente',
  clock: 'Estimación horaria'
};

export function getSourceLabel(source) {
  return SOURCE_LABELS[source] || 'Análisis de luz';
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function classifyMetrics({
  meanLuma,
  p10,
  p50,
  p90,
  darkRatio,
  brightRatio,
  clippedRatio = 0,
  meanSat = 0.25,
  iso = null
}) {
  const contrast = Math.max(0, p90 - p10);
  // High ISO indicates camera auto-gain boosting a dim environment
  const isoFactor = iso && iso >= 1600 ? 0.78 : iso && iso >= 800 ? 0.88 : 1;
  const effectiveLuma = meanLuma * isoFactor;
  const score = Math.round(clamp((effectiveLuma / 255) * 100, 0, 100));

  let level = 'optimal';
  if (effectiveLuma < 28 || (p50 < 24 && darkRatio > 0.7)) {
    level = 'pitch_dark';
  } else if (darkRatio > 0.25 && brightRatio > 0.16 && contrast > 150) {
    level = 'backlight';
  } else if (effectiveLuma > 215 || brightRatio > 0.42 || clippedRatio > 0.3) {
    level = 'overexposed';
  } else if (
    effectiveLuma < 64 ||
    (p50 < 56 && darkRatio > 0.46) ||
    (effectiveLuma < 78 && meanSat < 0.12 && contrast < 45)
  ) {
    level = 'low_light';
  } else if (effectiveLuma < 102 || contrast < 36) {
    level = 'moderate';
  }

  return {
    level,
    score,
    meanLuma: Math.round(meanLuma),
    effectiveLuma: Math.round(effectiveLuma),
    contrast: Math.round(contrast),
    darkRatio: Number(darkRatio.toFixed(2)),
    brightRatio: Number(brightRatio.toFixed(2)),
    meanSat: Number(meanSat.toFixed(2)),
    iso: iso || null
  };
}

let sampleCanvas = null;
let sampleCtx = null;

function ensureSampleCtx() {
  if (!sampleCanvas) {
    sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 64;
    sampleCanvas.height = 48;
    sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  }
  return sampleCtx;
}

export function analyzeVideoLuminance(videoEl, track = null, source = 'camera-live') {
  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
    return null;
  }
  const ctx = ensureSampleCtx();
  const W = 64;
  const H = 48;
  ctx.drawImage(videoEl, 0, 0, W, H);
  const data = ctx.getImageData(0, 0, W, H).data;
  const hist = new Uint32Array(64);
  const total = W * H;

  let sumY = 0;
  let sumSat = 0;
  let darkPx = 0;
  let brightPx = 0;
  let clippedPx = 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sumY += y;
    hist[Math.min(63, y >> 2)]++;

    const mx = r > g ? (r > b ? r : b) : g > b ? g : b;
    const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
    if (mx > 0) sumSat += (mx - mn) / mx;

    if (y < 34) darkPx++;
    if (y > 235) brightPx++;
    if (r > 248 && g > 248 && b > 248) clippedPx++;
  }

  let acc = 0;
  let p10 = 0;
  let p50 = 0;
  let p90 = 255;
  let got10 = false;
  let got50 = false;
  for (let b = 0; b < 64; b++) {
    acc += hist[b];
    const lumaVal = b * 4 + 2;
    if (!got10 && acc >= total * 0.1) {
      p10 = lumaVal;
      got10 = true;
    }
    if (!got50 && acc >= total * 0.5) {
      p50 = lumaVal;
      got50 = true;
    }
    if (acc >= total * 0.9) {
      p90 = lumaVal;
      break;
    }
  }

  let iso = null;
  try {
    const settings = track?.getSettings?.();
    if (typeof settings?.iso === 'number' && settings.iso > 0) iso = settings.iso;
  } catch {}

  const metrics = classifyMetrics({
    meanLuma: sumY / total,
    p10,
    p50,
    p90,
    darkRatio: darkPx / total,
    brightRatio: brightPx / total,
    clippedRatio: clippedPx / total,
    meanSat: sumSat / total,
    iso
  });

  return {
    ...metrics,
    source,
    timestamp: Date.now()
  };
}

export function analyzeLux(lux) {
  if (typeof lux !== 'number' || !Number.isFinite(lux) || lux < 0) return null;
  let level = 'optimal';
  let score = 70;
  if (lux < 15) {
    level = 'pitch_dark';
    score = Math.round(clamp((lux / 15) * 14, 2, 14));
  } else if (lux < 65) {
    level = 'low_light';
    score = Math.round(15 + ((lux - 15) / 50) * 18);
  } else if (lux < 220) {
    level = 'moderate';
    score = Math.round(34 + ((lux - 65) / 155) * 20);
  } else if (lux > 25000) {
    level = 'overexposed';
    score = 96;
  } else {
    level = 'optimal';
    score = Math.round(clamp(55 + (Math.log10(lux / 220) / 2.1) * 30, 55, 86));
  }
  return {
    level,
    score,
    lux: Math.round(lux),
    source: 'sensor',
    timestamp: Date.now()
  };
}

export function analyzeXRLightEstimate(lightEstimate) {
  if (!lightEstimate) return null;
  const sh = lightEstimate.sphericalHarmonicsCoefficients;
  const p = lightEstimate.primaryLightIntensity;
  let amb = 0;
  let pri = 0;
  if (sh && sh.length >= 3) {
    amb = Math.max(0, 0.2126 * sh[0] + 0.7152 * sh[1] + 0.0722 * sh[2]);
  }
  if (p) {
    pri = Math.max(0, 0.2126 * (p.x || 0) + 0.7152 * (p.y || 0) + 0.0722 * (p.z || 0));
  }
  const est = amb + pri * 0.45;
  if (est <= 0.0001) return null;

  let level = 'optimal';
  let score = 68;
  if (est < 0.08) {
    level = 'pitch_dark';
    score = Math.round(clamp((est / 0.08) * 14, 3, 14));
  } else if (est < 0.22) {
    level = 'low_light';
    score = Math.round(15 + ((est - 0.08) / 0.14) * 18);
  } else if (est < 0.45) {
    level = 'moderate';
    score = Math.round(35 + ((est - 0.22) / 0.23) * 20);
  } else if (est > 2.6) {
    level = 'overexposed';
    score = 95;
  } else {
    level = 'optimal';
    score = Math.round(clamp(56 + ((est - 0.45) / 2.15) * 30, 56, 86));
  }

  return {
    level,
    score,
    source: 'xr',
    timestamp: Date.now()
  };
}

export function estimateLightFromClock(date = new Date()) {
  const h = date.getHours() + date.getMinutes() / 60;
  let level = 'optimal';
  let score = 68;
  if (h >= 20.5 || h < 6.2) {
    level = 'low_light';
    score = 22;
  } else if (h < 8 || h >= 18.2) {
    level = 'moderate';
    score = 44;
  }
  return {
    level,
    score,
    source: 'clock',
    hour: date.getHours(),
    timestamp: Date.now()
  };
}

export function saveSharedLightSample(sample) {
  if (!sample || sample.source === 'clock') return;
  try {
    sessionStorage.setItem(
      SHARED_STORAGE_KEY,
      JSON.stringify({
        level: sample.level,
        score: sample.score,
        meanLuma: sample.meanLuma,
        contrast: sample.contrast,
        lux: sample.lux,
        source: sample.source,
        timestamp: sample.timestamp || Date.now()
      })
    );
  } catch {}
}

export function loadSharedLightSample() {
  try {
    const raw = sessionStorage.getItem(SHARED_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !LIGHT_LEVELS[parsed.level]) return null;
    if (Date.now() - (parsed.timestamp || 0) > SHARED_TTL_MS) return null;
    return { ...parsed, source: 'shared' };
  } catch {
    return null;
  }
}

export function createLightMonitor({ intervalMs = 1000, confirmCount = 2 } = {}) {
  let lastTick = 0;
  let current = null;
  let pendingLevel = null;
  let pendingHits = 0;
  let emaScore = null;

  function pushReading(raw) {
    if (!raw) return { changed: false, state: current };
    emaScore = emaScore == null ? raw.score : emaScore * 0.65 + raw.score * 0.35;
    const smoothed = { ...raw, score: Math.round(emaScore) };

    if (!current) {
      current = smoothed;
      pendingLevel = null;
      pendingHits = 0;
      saveSharedLightSample(current);
      return { changed: true, state: current };
    }

    if (smoothed.level === current.level) {
      current = smoothed;
      pendingLevel = null;
      pendingHits = 0;
      return { changed: false, state: current };
    }

    if (pendingLevel === smoothed.level) {
      pendingHits++;
    } else {
      pendingLevel = smoothed.level;
      pendingHits = 1;
    }

    if (pendingHits >= confirmCount) {
      current = smoothed;
      pendingLevel = null;
      pendingHits = 0;
      saveSharedLightSample(current);
      return { changed: true, state: current };
    }

    current = { ...current, score: smoothed.score, timestamp: smoothed.timestamp };
    return { changed: false, state: current };
  }

  return {
    sampleVideo(videoEl, track = null, now = performance.now()) {
      if (now - lastTick < intervalMs) return { changed: false, state: current };
      lastTick = now;
      const reading = analyzeVideoLuminance(videoEl, track, 'camera-live');
      return pushReading(reading);
    },
    sampleXR(lightEstimate, now = performance.now()) {
      if (now - lastTick < intervalMs) return { changed: false, state: current };
      lastTick = now;
      const reading = analyzeXRLightEstimate(lightEstimate);
      return pushReading(reading);
    },
    reset() {
      lastTick = 0;
      current = null;
      pendingLevel = null;
      pendingHits = 0;
      emaScore = null;
    },
    getState: () => current
  };
}

export async function measureLightOnce(openStreamFn) {
  const stream = await openStreamFn();
  const track = stream.getVideoTracks?.()[0] || null;
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;
  video.srcObject = stream;

  try {
    await video.play().catch(() => {});
    for (let i = 0; i < 30 && !video.videoWidth; i++) {
      await new Promise((r) => setTimeout(r, 60));
    }
    // Wait briefly for camera auto-exposure to settle, then average 3 frames
    await new Promise((r) => setTimeout(r, 380));
    const samples = [];
    for (let k = 0; k < 3; k++) {
      const s = analyzeVideoLuminance(video, track, 'camera');
      if (s) samples.push(s);
      if (k < 2) await new Promise((r) => setTimeout(r, 170));
    }
    if (!samples.length) throw new Error('La cámara no devolvió imagen para medir la luz.');

    const avg = {
      meanLuma: samples.reduce((a, s) => a + s.meanLuma, 0) / samples.length,
      p10: samples[samples.length - 1].meanLuma - samples[samples.length - 1].contrast * 0.45,
      p50: samples.reduce((a, s) => a + s.meanLuma, 0) / samples.length,
      p90: samples[samples.length - 1].meanLuma + samples[samples.length - 1].contrast * 0.45,
      darkRatio: samples.reduce((a, s) => a + s.darkRatio, 0) / samples.length,
      brightRatio: samples.reduce((a, s) => a + s.brightRatio, 0) / samples.length,
      meanSat: samples.reduce((a, s) => a + s.meanSat, 0) / samples.length,
      iso: samples[samples.length - 1].iso
    };
    const final = {
      ...classifyMetrics(avg),
      level: samples[samples.length - 1].level,
      score: Math.round(samples.reduce((a, s) => a + s.score, 0) / samples.length),
      source: 'camera',
      timestamp: Date.now()
    };
    saveSharedLightSample(final);
    return final;
  } finally {
    video.srcObject = null;
    for (const t of stream.getTracks()) t.stop();
  }
}

export function startAmbientLightSensor(onReading) {
  if (typeof window === 'undefined' || !('AmbientLightSensor' in window)) return () => {};
  try {
    const sensor = new window.AmbientLightSensor({ frequency: 0.5 });
    sensor.addEventListener('reading', () => {
      const r = analyzeLux(sensor.illuminance);
      if (r) {
        saveSharedLightSample(r);
        onReading(r);
      }
    });
    sensor.addEventListener('error', () => {});
    sensor.start();
    return () => {
      try {
        sensor.stop();
      } catch {}
    };
  } catch {
    return () => {};
  }
}

export function getLaLlecaAdvice(
  report,
  { vrSupported = false, arSupported = false, mode = 'combined', inCamera2D = false } = {}
) {
  const meta = LIGHT_LEVELS[report?.level] || LIGHT_LEVELS.moderate;
  const isClock = report?.source === 'clock';
  const vrAction = vrSupported
    ? { id: 'vr', label: '🥽 Jugar VR ahora' }
    : { id: 'desktop', label: '💻📱 Jugar 3D virtual ahora' };

  switch (meta.id) {
    case 'pitch_dark':
      return {
        meta,
        headline: 'Ambiente muy oscuro: la Cámara IA y MR no van a distinguir bien los autos.',
        tips: [
          'Prendé una luz suave (el Quest necesita luz para el tracking) y jugá ahora en VR (Balcón o Puente Illia).',
          'Dejá Cámara IA y MR para cuando haya mejor luz de día.'
        ],
        primaryAction: vrAction,
        secondaryAction: inCamera2D && mode !== 'chaos' && mode !== 'tomatoes' && mode !== 'baseball' ? { id: 'chaos', label: '💥 Probar modo Caos' } : null,
        badgeTarget: 'vr',
        xrShortTip: '🌑 Muy oscuro para Cámara IA/MR · Prendé una luz o pasá a VR'
      };

    case 'low_light':
      return {
        meta,
        headline: isClock
          ? 'Es de noche: la Cámara IA y MR suelen perder precisión con poca luz.'
          : 'Poca luz: cuesta distinguir autos rojos y el passthrough MR pierde nitidez.',
        tips: [
          'Recomendado ahora: jugá en VR (mapa virtual) y reservá MR / Cámara IA para cuando haya más luz.',
          'Si igual usás cámara, acercate a una calle iluminada o cambiá al modo Caos (no depende del color rojo).'
        ],
        primaryAction: vrAction,
        secondaryAction: inCamera2D && mode !== 'chaos' && mode !== 'tomatoes' && mode !== 'baseball' ? { id: 'chaos', label: '💥 Cambiar a Caos' } : null,
        badgeTarget: 'vr',
        xrShortTip: '🌆 Poca luz para Cámara IA/MR · Jugá VR ahora o buscá mejor luz'
      };

    case 'backlight':
      return {
        meta,
        headline: 'Contraluz fuerte: el marco oscuro frente a la calle brillante complica la cámara.',
        tips: [
          'Acercate más a la ventana o salí al balcón para encuadrar solo la calle (o usá Mira ×2/×4).',
          'Si el reflejo no baja, podés jugar en VR ahora y dejar Cámara IA para otro horario.'
        ],
        primaryAction: vrAction,
        secondaryAction: null,
        badgeTarget: 'vr',
        xrShortTip: '🌤️ Contraluz fuerte · Acercate al vidrio o probá VR virtual'
      };

    case 'overexposed':
      return {
        meta,
        headline: 'Mucho reflejo o sol directo: lava el color rojo y encandila la cámara.',
        tips: [
          'Buscá sombra, bajá un poco la cortina o cambiá de ángulo (no expongas los lentes del Quest al sol).',
          'Mientras pegue el sol de frente, jugá cómodo en VR adentro.'
        ],
        primaryAction: vrAction,
        secondaryAction: null,
        badgeTarget: 'vr',
        xrShortTip: '☀️ Exceso de luz/sol · Buscá sombra o pasá a VR adentro'
      };

    case 'moderate':
      return {
        meta,
        headline: isClock
          ? 'Luz de atardecer/amanecer: medí la luz para elegir entre Cámara IA, MR o VR.'
          : 'Luz moderada: MR 3D y VR andan bien; en Cámara IA los autos lejanos pueden costar.',
        tips: [
          'En Cámara IA usá Mira ×2 si la calle está lejos, o acercate a una ventana más luminosa.',
          'Para una experiencia pareja ahora, MR 3D o VR funcionan muy bien.'
        ],
        primaryAction: arSupported ? { id: 'mr', label: '🪟 Jugar MR 3D' } : vrAction,
        secondaryAction: null,
        badgeTarget: arSupported ? 'mr' : 'vr',
        xrShortTip: ''
      };

    case 'optimal':
    default:
      return {
        meta,
        headline: isClock
          ? 'Horario diurno: tocá «Medir luz» para confirmar si la calle tiene buena luz.'
          : '¡Excelente luz! Momento ideal para Cámara IA (autos reales) y Realidad Mixta.',
        tips: [
          'Aprovechá esta iluminación para cazar autos rojos reales en Cámara IA o caminar tu balcón en MR.'
        ],
        primaryAction: isClock ? null : { id: 'ai-2d', label: '📷 Abrir Cámara IA ahora' },
        secondaryAction: null,
        badgeTarget: isClock ? null : 'ai',
        xrShortTip: ''
      };
  }
}
