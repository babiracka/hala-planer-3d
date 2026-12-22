import * as THREE from 'three';

/**
 * Complete PBR texture bundle generated from a diffuse canvas + grayscale depth/height map:
 * - map: sRGB albedo/diffuse texture
 * - depthMap: linear grayscale height/depth map (0 = recessed crevice, 255 = elevated surface)
 * - normalMap: tileable tangent-space normal map computed via 3x3 Sobel gradient from depthMap
 * - roughnessMap: linear roughness map derived from depthMap (crevices rougher, crests smoother)
 * - bumpMap: alias of depthMap for bump-only material compatibility
 */
export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  depthMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

/**
 * Depth canvases are read back with getImageData and their derived maps written with putImageData,
 * so keep both in CPU memory: a GPU-backed canvas stalls on every read-back during startup.
 * The flag only counts on the first getContext() call of a canvas.
 */
export const CPU_CANVAS: CanvasRenderingContext2DSettings = { willReadFrequently: true };

/**
 * Computes a seamless tileable tangent-space Normal Map canvas from a grayscale depth/height canvas
 * using a 3x3 Sobel filter with toroidal edge wrapping.
 */
export function createNormalMapFromDepthCanvas(
  depthCanvas: HTMLCanvasElement,
  strength = 2.4
): HTMLCanvasElement {
  const w = depthCanvas.width;
  const h = depthCanvas.height;
  const srcCtx = depthCanvas.getContext('2d', CPU_CANVAS)!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d', CPU_CANVAS)!;
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  // Pre-extract normalized grayscale height channel once for cache-friendly Sobel reads
  const pixelCount = w * h;
  const heights = new Float32Array(pixelCount);
  const inv255 = 1 / 255;
  for (let i = 0; i < pixelCount; i++) {
    heights[i] = src[i << 2] * inv255;
  }

  const isPow2W = (w & (w - 1)) === 0;
  const isPow2H = (h & (h - 1)) === 0;
  const maskW = w - 1;
  const maskH = h - 1;

  for (let y = 0; y < h; y++) {
    const ym1 = isPow2H ? (y - 1) & maskH : (y === 0 ? h - 1 : y - 1);
    const yp1 = isPow2H ? (y + 1) & maskH : (y === h - 1 ? 0 : y + 1);
    const rowPrev = ym1 * w;
    const rowCurr = y * w;
    const rowNext = yp1 * w;

    for (let x = 0; x < w; x++) {
      const xm1 = isPow2W ? (x - 1) & maskW : (x === 0 ? w - 1 : x - 1);
      const xp1 = isPow2W ? (x + 1) & maskW : (x === w - 1 ? 0 : x + 1);

      const tl = heights[rowPrev + xm1];
      const t = heights[rowPrev + x];
      const tr = heights[rowPrev + xp1];
      const l = heights[rowCurr + xm1];
      const r = heights[rowCurr + xp1];
      const bl = heights[rowNext + xm1];
      const b = heights[rowNext + x];
      const br = heights[rowNext + xp1];

      // 3x3 Sobel derivative
      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);

      // Three.js tangent-space normal convention (+X right, +Y up in UV, +Z out)
      const nx = -dx * strength;
      const ny = dy * strength;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1.0);

      const idx = (rowCurr + x) << 2;
      dst[idx] = ((nx * invLen * 0.5 + 0.5) * 255 + 0.5) | 0;
      dst[idx + 1] = ((ny * invLen * 0.5 + 0.5) * 255 + 0.5) | 0;
      dst[idx + 2] = ((invLen * 0.5 + 0.5) * 255 + 0.5) | 0;
      dst[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

/**
 * Generates a physically-motivated roughness map from a grayscale depth/height canvas:
 * recessed areas (depth -> 0) map toward maxRough, raised crests (depth -> 1) map toward minRough.
 */
export function createRoughnessMapFromDepthCanvas(
  depthCanvas: HTMLCanvasElement,
  minRough = 0.45,
  maxRough = 0.92
): HTMLCanvasElement {
  const w = depthCanvas.width;
  const h = depthCanvas.height;
  const srcCtx = depthCanvas.getContext('2d', CPU_CANVAS)!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d', CPU_CANVAS)!;
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const scale = (minRough - maxRough); // negative: higher height -> lower roughness
  const base = maxRough * 255;
  const len = src.length;

  for (let i = 0; i < len; i += 4) {
    let val = (base + src[i] * scale + 0.5) | 0;
    if (val < 0) val = 0;
    else if (val > 255) val = 255;
    dst[i] = val;
    dst[i + 1] = val;
    dst[i + 2] = val;
    dst[i + 3] = 255;
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

const pbrCache = new Map<string, PbrTextureSet>();

function getCachedPbr(key: string, factory: () => PbrTextureSet): PbrTextureSet {
  const existing = pbrCache.get(key);
  if (existing) return existing;
  const created = factory();
  pbrCache.set(key, created);
  return created;
}

/**
 * Reuse the exact same generated base canvases & GPU Texture.source image across repeat variants!
 * Eliminates duplicate 512x512 canvas draws, Sobel passes, and GPU VRAM texture uploads.
 */
function getSharedPbrVariant(
  baseKey: string,
  repeatX: number,
  repeatY: number,
  baseFactory: () => PbrTextureSet
): PbrTextureSet {
  const variantKey = `${baseKey}:${repeatX}:${repeatY}`;
  const existing = pbrCache.get(variantKey);
  if (existing) return existing;

  const base = getCachedPbr(`${baseKey}:__base__`, baseFactory);
  const cloneTex = (tex: THREE.CanvasTexture): THREE.CanvasTexture => {
    const c = tex.clone() as THREE.CanvasTexture;
    c.source = tex.source; // Share single GPU texture upload across all repeat variants
    c.repeat.set(repeatX, repeatY);
    c.needsUpdate = true;
    return c;
  };

  const depthMap = cloneTex(base.depthMap);
  const variant: PbrTextureSet = {
    map: cloneTex(base.map),
    depthMap,
    normalMap: cloneTex(base.normalMap),
    roughnessMap: cloneTex(base.roughnessMap),
    bumpMap: depthMap,
  };
  pbrCache.set(variantKey, variant);
  return variant;
}

/**
 * Packages diffuse + depth canvases into a synchronized set of Three.js CanvasTextures.
 */
export function buildPbrTextureSet(
  colorCanvas: HTMLCanvasElement,
  depthCanvas: HTMLCanvasElement,
  options: {
    repeatX?: number;
    repeatY?: number;
    wrapS?: THREE.Wrapping;
    wrapT?: THREE.Wrapping;
    normalStrength?: number;
    minRough?: number;
    maxRough?: number;
    anisotropy?: number;
  } = {}
): PbrTextureSet {
  const {
    repeatX = 1,
    repeatY = 1,
    wrapS = THREE.RepeatWrapping,
    wrapT = THREE.RepeatWrapping,
    normalStrength = 2.4,
    minRough = 0.45,
    maxRough = 0.9,
    anisotropy = 4,
  } = options;

  const normalCanvas = createNormalMapFromDepthCanvas(depthCanvas, normalStrength);
  const roughCanvas = createRoughnessMapFromDepthCanvas(depthCanvas, minRough, maxRough);

  const configure = (tex: THREE.CanvasTexture, isColor: boolean) => {
    tex.wrapS = wrapS;
    tex.wrapT = wrapT;
    tex.repeat.set(repeatX, repeatY);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = anisotropy;
    tex.needsUpdate = true;
    return tex;
  };

  const map = configure(new THREE.CanvasTexture(colorCanvas), true);
  const depthMap = configure(new THREE.CanvasTexture(depthCanvas), false);
  const normalMap = configure(new THREE.CanvasTexture(normalCanvas), false);
  const roughnessMap = configure(new THREE.CanvasTexture(roughCanvas), false);

  return {
    map,
    depthMap,
    normalMap,
    roughnessMap,
    bumpMap: depthMap,
  };
}

/**
 * Generates a white ribbed/fluted sandwich panel / PVC wall texture + depth, normal & roughness maps.
 */
export function createRibbedWallTextures(repeatX = 12, repeatY = 2): PbrTextureSet {
  return getSharedPbrVariant('ribbed', repeatX, repeatY, () => {
  const size = 512;

  // Color / diffuse map
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  ctx.fillStyle = '#f4f6f8';
  ctx.fillRect(0, 0, size, size);

  // Depth / height map (0 = deep joint/valley, 255 = raised rib crest)
  const depthCanvas = document.createElement('canvas');
  depthCanvas.width = size;
  depthCanvas.height = size;
  const dCtx = depthCanvas.getContext('2d', CPU_CANVAS)!;

  const ribCount = 16;
  const ribW = size / ribCount;
  for (let i = 0; i < ribCount; i++) {
    const x = i * ribW;
    const grad = ctx.createLinearGradient(x, 0, x + ribW, 0);
    grad.addColorStop(0.0, '#e3e7ec');
    grad.addColorStop(0.14, '#f7f9fb');
    grad.addColorStop(0.5, '#ffffff');
    grad.addColorStop(0.86, '#eff2f5');
    grad.addColorStop(1.0, '#dde2e8');
    ctx.fillStyle = grad;
    ctx.fillRect(x, 0, ribW, size);

    // Crisp trapezoidal sandwich-panel rib depth profile
    const dGrad = dCtx.createLinearGradient(x, 0, x + ribW, 0);
    dGrad.addColorStop(0.0, '#464646');
    dGrad.addColorStop(0.12, '#787878');
    dGrad.addColorStop(0.24, '#e4e4e4');
    dGrad.addColorStop(0.5, '#fafafa');
    dGrad.addColorStop(0.76, '#e4e4e4');
    dGrad.addColorStop(0.88, '#787878');
    dGrad.addColorStop(1.0, '#464646');
    dCtx.fillStyle = dGrad;
    dCtx.fillRect(x, 0, ribW, size);
  }

  // Subtle metallic micro-grain across sandwich steel cladding
  let seed = 1847;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 900; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = 110 + Math.floor(rand() * 45);
    dCtx.fillStyle = `rgba(${v}, ${v}, ${v}, 0.06)`;
    dCtx.fillRect(x, y, 2, 6);
  }

  // Deep tongue-and-groove panel joint seam every 8 ribs
  ctx.fillStyle = 'rgba(130, 142, 156, 0.32)';
  ctx.fillRect(0, 0, 3, size);
  ctx.fillRect(size / 2 - 1, 0, 3, size);

  dCtx.fillStyle = '#0e0e0e';
  dCtx.fillRect(0, 0, 3, size);
  dCtx.fillRect(size / 2 - 1, 0, 3, size);
  // Subtle chamfer next to joint seams
  dCtx.fillStyle = '#383838';
  dCtx.fillRect(3, 0, 2, size);
  dCtx.fillRect(size - 2, 0, 2, size);
  dCtx.fillRect(size / 2 - 3, 0, 2, size);
  dCtx.fillRect(size / 2 + 2, 0, 2, size);

  return buildPbrTextureSet(colorCanvas, depthCanvas, {
    repeatX: 1,
    repeatY: 1,
    normalStrength: 2.2,
    minRough: 0.48,
    maxRough: 0.82,
  });
  });
}

/**
 * Generates an industrial troweled grey concrete floor texture + depth, normal & roughness maps.
 */
export function createConcreteFloorTextures(): PbrTextureSet {
  return getCachedPbr('concrete-floor', () => {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const depthCanvas = document.createElement('canvas');
  depthCanvas.width = size;
  depthCanvas.height = size;
  const dCtx = depthCanvas.getContext('2d', CPU_CANVAS)!;

  ctx.fillStyle = '#a3a8ae';
  ctx.fillRect(0, 0, size, size);

  // Neutral mid-high troweled concrete plane
  dCtx.fillStyle = '#b8b8b8';
  dCtx.fillRect(0, 0, size, size);

  // Deterministic PRNG for synchronized diffuse + depth mottling
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Trowel swirls & subtle surface undulations
  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 6 + rand() * 34;
    const t = rand();
    const shade = 148 + Math.floor(t * 28);
    ctx.fillStyle = `rgba(${shade}, ${shade + 2}, ${shade + 5}, 0.08)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    // Matching gentle height variation in depth map
    const hVal = Math.round(140 + t * 80);
    const dGrad = dCtx.createRadialGradient(x, y, 0, x, y, r);
    dGrad.addColorStop(0, `rgba(${hVal}, ${hVal}, ${hVal}, 0.14)`);
    dGrad.addColorStop(1, `rgba(${hVal}, ${hVal}, ${hVal}, 0)`);
    dCtx.fillStyle = dGrad;
    dCtx.beginPath();
    dCtx.arc(x, y, r, 0, Math.PI * 2);
    dCtx.fill();
  }

  // Fine mineral grain & micro-pitting
  for (let i = 0; i < 2600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const t = rand();
    const shade = 125 + Math.floor(t * 65);
    ctx.fillStyle = `rgba(${shade}, ${shade}, ${shade}, 0.09)`;
    ctx.fillRect(x, y, 2, 2);

    const hVal = t < 0.25 ? 68 + Math.floor(t * 140) : 165 + Math.floor(t * 65);
    dCtx.fillStyle = `rgba(${hVal}, ${hVal}, ${hVal}, 0.22)`;
    dCtx.fillRect(x, y, 2, 2);
  }

  // Subtle hairline trowel marks / micro-cracks
  for (let i = 0; i < 18; i++) {
    const x0 = rand() * size;
    const y0 = rand() * size;
    const ang = rand() * Math.PI * 2;
    const len = 18 + rand() * 52;
    dCtx.strokeStyle = 'rgba(70, 70, 70, 0.28)';
    dCtx.lineWidth = 1.2;
    dCtx.beginPath();
    dCtx.moveTo(x0, y0);
    dCtx.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
    dCtx.stroke();
  }

  // Deeply cut expansion joint seams (tile edges) with soft bevel shoulders
  ctx.strokeStyle = 'rgba(72, 77, 84, 0.38)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(1.5, 1.5, size - 3, size - 3);

  dCtx.strokeStyle = 'rgba(78, 78, 78, 0.75)';
  dCtx.lineWidth = 7;
  dCtx.strokeRect(3.5, 3.5, size - 7, size - 7);
  dCtx.strokeStyle = '#121212';
  dCtx.lineWidth = 3;
  dCtx.strokeRect(1.5, 1.5, size - 3, size - 3);

  return buildPbrTextureSet(canvas, depthCanvas, {
    repeatX: 6,
    repeatY: 4,
    normalStrength: 2.0,
    minRough: 0.38,
    maxRough: 0.92,
  });
  });
}

/**
 * Generates an industrial heavy-duty dark charcoal coin-grip rubber mat texture + depth, normal & roughness maps.
 */
export function createRubberMatTextures(): PbrTextureSet {
  return getCachedPbr('rubber_mat_base', () => {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  ctx.fillStyle = '#2d323b';
  ctx.fillRect(0, 0, size, size);

  const depthCanvas = document.createElement('canvas');
  depthCanvas.width = size;
  depthCanvas.height = size;
  const dCtx = depthCanvas.getContext('2d', CPU_CANVAS)!;

  // Base recessed mat deck
  dCtx.fillStyle = '#484848';
  dCtx.fillRect(0, 0, size, size);

  // Subtle rubber micro-pebble grain on base deck
  let seed = 6021;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 2400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = 56 + Math.floor(rand() * 34);
    dCtx.fillStyle = `rgba(${v}, ${v}, ${v}, 0.25)`;
    dCtx.fillRect(x, y, 2, 2);
  }

  // Deep interlocking tile seam border
  ctx.strokeStyle = 'rgba(15, 18, 24, 0.6)';
  ctx.lineWidth = 5;
  ctx.strokeRect(2.5, 2.5, size - 5, size - 5);

  dCtx.strokeStyle = '#0a0a0a';
  dCtx.lineWidth = 6;
  dCtx.strokeRect(3, 3, size - 6, size - 6);

  // Raised circular coin-grip studs with smooth chamfered bevels for crisp 3D normals
  const grid = 8;
  const step = size / grid;
  for (let row = 0; row < grid; row++) {
    for (let col = 0; col < grid; col++) {
      const cx = (col + 0.5) * step;
      const cy = (row + 0.5) * step;
      const r = step * 0.29;

      // Diffuse coin stud with subtle top highlight and base AO ring
      ctx.fillStyle = '#383f4a';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(16, 20, 26, 0.58)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Beveled flat-top cylinder profile in depth map (high plateau + smooth bevel rim)
      const studGrad = dCtx.createRadialGradient(cx, cy, r * 0.72, cx, cy, r * 1.08);
      studGrad.addColorStop(0.0, '#f4f4f4');
      studGrad.addColorStop(0.55, '#dcdcdc');
      studGrad.addColorStop(0.85, '#686868');
      studGrad.addColorStop(1.0, '#484848');
      dCtx.fillStyle = studGrad;
      dCtx.beginPath();
      dCtx.arc(cx, cy, r * 1.08, 0, Math.PI * 2);
      dCtx.fill();
    }
  }

  return buildPbrTextureSet(colorCanvas, depthCanvas, {
    repeatX: 10,
    repeatY: 11,
    normalStrength: 3.4,
    minRough: 0.56,
    maxRough: 0.92,
  });
  });
}

/**
 * Generates a realistic OSB (oriented strand board) wood-flake texture + depth, normal & roughness maps.
 */
export function createOsbTextures(): PbrTextureSet {
  return getCachedPbr('osb_base', () => {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const depthCanvas = document.createElement('canvas');
  depthCanvas.width = size;
  depthCanvas.height = size;
  const dCtx = depthCanvas.getContext('2d', CPU_CANVAS)!;

  ctx.fillStyle = '#c89e64';
  ctx.fillRect(0, 0, size, size);

  dCtx.fillStyle = '#606060';
  dCtx.fillRect(0, 0, size, size);

  let seed = 9187;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const tones = ['#b58548', '#d3ad73', '#9d6f38', '#deb982', '#c19356', '#a87b42'];

  // Draw layered wood strands with toroidal wrap so seams never appear at tile borders
  for (let i = 0; i < 680; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 18 + rand() * 64;
    const h = 7 + rand() * 20;
    const angle = (rand() - 0.5) * Math.PI;
    const tone = tones[Math.floor(rand() * tones.length)];
    // Later flakes sit physically higher on top of earlier pressed layers
    const layerProgress = i / 680;
    const flakeHeight = Math.round(92 + layerProgress * 125 + (rand() - 0.5) * 32);
    const clampedH = Math.max(45, Math.min(248, flakeHeight));

    const drawFlake = (ox: number, oy: number) => {
      ctx.save();
      ctx.translate(x + ox, y + oy);
      ctx.rotate(angle);
      ctx.fillStyle = tone;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = 'rgba(72, 46, 18, 0.24)';
      ctx.lineWidth = 1.1;
      ctx.strokeRect(-w / 2, -h / 2, w, h);
      ctx.restore();

      dCtx.save();
      dCtx.translate(x + ox, y + oy);
      dCtx.rotate(angle);
      dCtx.fillStyle = `rgb(${clampedH}, ${clampedH}, ${clampedH})`;
      dCtx.fillRect(-w / 2, -h / 2, w, h);
      // Recessed wood-chip perimeter gap between overlapping strands
      const edgeH = Math.max(18, clampedH - 68);
      dCtx.strokeStyle = `rgb(${edgeH}, ${edgeH}, ${edgeH})`;
      dCtx.lineWidth = 1.8;
      dCtx.strokeRect(-w / 2, -h / 2, w, h);
      // Subtle wood-fiber striations along flake length
      const grainH = Math.min(255, clampedH + 14);
      dCtx.strokeStyle = `rgba(${grainH}, ${grainH}, ${grainH}, 0.28)`;
      dCtx.lineWidth = 0.9;
      dCtx.beginPath();
      dCtx.moveTo(-w * 0.45, 0);
      dCtx.lineTo(w * 0.45, 0);
      dCtx.stroke();
      dCtx.restore();
    };

    // Wrap flakes near edges for seamless tiling
    const offsetsX = [0];
    const offsetsY = [0];
    if (x < 48) offsetsX.push(size);
    if (x > size - 48) offsetsX.push(-size);
    if (y < 48) offsetsY.push(size);
    if (y > size - 48) offsetsY.push(-size);
    for (const ox of offsetsX) {
      for (const oy of offsetsY) {
        drawFlake(ox, oy);
      }
    }
  }

  return buildPbrTextureSet(canvas, depthCanvas, {
    repeatX: 2,
    repeatY: 2,
    normalStrength: 3.0,
    minRough: 0.6,
    maxRough: 0.95,
  });
  });
}

/** Backwards-compatible helper returning only the diffuse OSB texture */
export function createOsbTexture(): THREE.CanvasTexture {
  return createOsbTextures().map;
}

/**
 * Generates a bright light-grey outdoor poured concrete yard texture + depth, normal & roughness maps.
 */
export function createYardConcreteTextures(repeatX = 10, repeatY = 8): PbrTextureSet {
  return getSharedPbrVariant('yard_concrete', repeatX, repeatY, () => {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const depthCanvas = document.createElement('canvas');
  depthCanvas.width = size;
  depthCanvas.height = size;
  const dCtx = depthCanvas.getContext('2d', CPU_CANVAS)!;

  ctx.fillStyle = '#d3d6d2';
  ctx.fillRect(0, 0, size, size);

  dCtx.fillStyle = '#c2c2c2';
  dCtx.fillRect(0, 0, size, size);

  let seed = 7331;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Sunlit weathering patches + gentle concrete slab surface undulation
  for (let i = 0; i < 480; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 8 + rand() * 38;
    const t = rand();
    const shade = 194 + Math.floor(t * 30);
    ctx.fillStyle = `rgba(${shade}, ${shade + 1}, ${shade - 2}, 0.08)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    const hVal = Math.round(145 + t * 85);
    const dGrad = dCtx.createRadialGradient(x, y, 0, x, y, r);
    dGrad.addColorStop(0, `rgba(${hVal}, ${hVal}, ${hVal}, 0.16)`);
    dGrad.addColorStop(1, `rgba(${hVal}, ${hVal}, ${hVal}, 0)`);
    dCtx.fillStyle = dGrad;
    dCtx.beginPath();
    dCtx.arc(x, y, r, 0, Math.PI * 2);
    dCtx.fill();
  }

  // Coarse outdoor broom-finish aggregate speckle
  for (let i = 0; i < 2800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const t = rand();
    const shade = 155 + Math.floor(t * 70);
    ctx.fillStyle = `rgba(${shade}, ${shade}, ${shade}, 0.09)`;
    ctx.fillRect(x, y, 2, 2);

    const hVal = Math.round(105 + t * 135);
    dCtx.fillStyle = `rgba(${hVal}, ${hVal}, ${hVal}, 0.34)`;
    dCtx.fillRect(x, y, 2, 2);
  }

  // Concrete expansion slab joints (2x2 grid per tile) with deep recessed grooves
  ctx.strokeStyle = 'rgba(110, 115, 120, 0.36)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(1.5, 1.5, size - 3, size - 3);
  ctx.beginPath();
  ctx.moveTo(size / 2, 0);
  ctx.lineTo(size / 2, size);
  ctx.moveTo(0, size / 2);
  ctx.lineTo(size, size / 2);
  ctx.stroke();

  // Soft beveled shoulder + crisp dark expansion groove in depth map
  const drawJoint = (color: string, lw: number) => {
    dCtx.strokeStyle = color;
    dCtx.lineWidth = lw;
    dCtx.strokeRect(lw / 2, lw / 2, size - lw, size - lw);
    dCtx.beginPath();
    dCtx.moveTo(size / 2, 0);
    dCtx.lineTo(size / 2, size);
    dCtx.moveTo(0, size / 2);
    dCtx.lineTo(size, size / 2);
    dCtx.stroke();
  };
  drawJoint('rgba(84, 84, 84, 0.7)', 8);
  drawJoint('#141414', 3.5);

  return buildPbrTextureSet(canvas, depthCanvas, {
    repeatX: 1,
    repeatY: 1,
    normalStrength: 2.6,
    minRough: 0.72,
    maxRough: 0.96,
  });
  });
}

export function createYardConcreteTexture(repeatX = 10, repeatY = 8): THREE.CanvasTexture {
  return createYardConcreteTextures(repeatX, repeatY).map;
}

/**
 * Generates a weathered reddish interlocking paving-stone (kostka brukowa) texture + depth, normal & roughness maps.
 */
export function createPavingStoneTextures(repeatX = 6, repeatY = 2): PbrTextureSet {
  return getSharedPbrVariant('paving', repeatX, repeatY, () => {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const depthCanvas = document.createElement('canvas');
  depthCanvas.width = size;
  depthCanvas.height = size;
  const dCtx = depthCanvas.getContext('2d', CPU_CANVAS)!;

  // Sand-filled mortar joints
  ctx.fillStyle = '#735a50';
  ctx.fillRect(0, 0, size, size);
  dCtx.fillStyle = '#181818';
  dCtx.fillRect(0, 0, size, size);

  let seed = 8821;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const rows = 8;
  const cols = 4;
  const brickH = size / rows;
  const brickW = size / cols;
  const gap = 3;

  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 0 ? 0 : brickW * 0.5;
    for (let c = -1; c <= cols; c++) {
      const bx = c * brickW + offset;
      const by = r * brickH;
      const toneShift = Math.floor((rand() - 0.5) * 24);
      const cr = Math.min(255, Math.max(0, 166 + toneShift));
      const cg = Math.min(255, Math.max(0, 126 + Math.round(toneShift * 0.75)));
      const cb = Math.min(255, Math.max(0, 112 + Math.round(toneShift * 0.7)));

      ctx.fillStyle = `rgb(${cr}, ${cg}, ${cb})`;
      ctx.fillRect(bx + gap, by + gap, brickW - gap * 2, brickH - gap * 2);

      // Chamfered raised stone block in depth map
      const hTop = 185 + Math.floor(rand() * 55);
      dCtx.fillStyle = `rgb(${Math.round(hTop * 0.65)}, ${Math.round(hTop * 0.65)}, ${Math.round(hTop * 0.65)})`;
      dCtx.fillRect(bx + gap - 1, by + gap - 1, brickW - gap * 2 + 2, brickH - gap * 2 + 2);
      dCtx.fillStyle = `rgb(${hTop}, ${hTop}, ${hTop})`;
      dCtx.fillRect(bx + gap + 2, by + gap + 2, brickW - gap * 2 - 4, brickH - gap * 2 - 4);
    }
  }

  return buildPbrTextureSet(canvas, depthCanvas, {
    repeatX,
    repeatY,
    normalStrength: 3.2,
    minRough: 0.76,
    maxRough: 0.98,
  });
  });
}

/**
 * Generates a natural green grass / lawn texture + depth, normal & roughness maps.
 */
export function createGrassTextures(repeatX = 18, repeatY = 18): PbrTextureSet {
  return getSharedPbrVariant('grass', repeatX, repeatY, () => {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const depthCanvas = document.createElement('canvas');
  depthCanvas.width = size;
  depthCanvas.height = size;
  const dCtx = depthCanvas.getContext('2d', CPU_CANVAS)!;

  ctx.fillStyle = '#5f7d47';
  ctx.fillRect(0, 0, size, size);

  // Base soil / lower turf height
  dCtx.fillStyle = '#525252';
  dCtx.fillRect(0, 0, size, size);

  let seed = 3141;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Organic turf clumps & subtle soil mounds
  for (let i = 0; i < 500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 4 + rand() * 18;
    const t = rand();
    const g = 104 + Math.floor(t * 34);
    ctx.fillStyle = `rgba(${Math.round(g * 0.72)}, ${g}, ${Math.round(g * 0.52)}, 0.14)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    const hVal = Math.round(75 + t * 115);
    const dGrad = dCtx.createRadialGradient(x, y, 0, x, y, r);
    dGrad.addColorStop(0, `rgba(${hVal}, ${hVal}, ${hVal}, 0.25)`);
    dGrad.addColorStop(1, `rgba(${hVal}, ${hVal}, ${hVal}, 0)`);
    dCtx.fillStyle = dGrad;
    dCtx.beginPath();
    dCtx.arc(x, y, r, 0, Math.PI * 2);
    dCtx.fill();
  }

  // Dense raised grass blades
  for (let i = 0; i < 2200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const t = rand();
    const g = 92 + Math.floor(t * 52);
    ctx.fillStyle = `rgba(${Math.round(g * 0.68)}, ${g}, ${Math.round(g * 0.48)}, 0.18)`;
    ctx.fillRect(x, y, 2, 3);

    const bladeH = Math.round(110 + t * 145);
    dCtx.fillStyle = `rgba(${bladeH}, ${bladeH}, ${bladeH}, 0.45)`;
    dCtx.fillRect(x, y, 2, 4);
  }

  return buildPbrTextureSet(canvas, depthCanvas, {
    repeatX,
    repeatY,
    normalStrength: 3.0,
    minRough: 0.84,
    maxRough: 0.99,
  });
  });
}

export function createGrassTexture(repeatX = 18, repeatY = 18): THREE.CanvasTexture {
  return createGrassTextures(repeatX, repeatY).map;
}

/**
 * Generates a weathered dark asphalt road texture + depth, normal & roughness maps.
 */
export function createAsphaltRoadTextures(repeatX = 14): PbrTextureSet {
  return getSharedPbrVariant('asphalt', repeatX, 1, () => {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const depthCanvas = document.createElement('canvas');
  depthCanvas.width = size;
  depthCanvas.height = size;
  const dCtx = depthCanvas.getContext('2d', CPU_CANVAS)!;

  ctx.fillStyle = '#434850';
  ctx.fillRect(0, 0, size, size);

  dCtx.fillStyle = '#7c7c7c';
  dCtx.fillRect(0, 0, size, size);

  // Subtle worn wheel-track depressions along both lanes
  const drawTrack = (cy: number) => {
    const grad = dCtx.createLinearGradient(0, cy - 22, 0, cy + 22);
    grad.addColorStop(0, 'rgba(60, 60, 60, 0)');
    grad.addColorStop(0.5, 'rgba(42, 42, 42, 0.35)');
    grad.addColorStop(1, 'rgba(60, 60, 60, 0)');
    dCtx.fillStyle = grad;
    dCtx.fillRect(0, cy - 22, size, 44);
  };
  drawTrack(size * 0.28);
  drawTrack(size * 0.72);

  let seed = 5519;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Coarse crushed-stone asphalt aggregate pebbles
  for (let i = 0; i < 2800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const t = rand();
    const v = 54 + Math.floor(t * 34);
    ctx.fillStyle = `rgba(${v}, ${v + 2}, ${v + 5}, 0.25)`;
    ctx.fillRect(x, y, 2, 2);

    const hVal = Math.round(45 + t * 185);
    dCtx.fillStyle = `rgba(${hVal}, ${hVal}, ${hVal}, 0.55)`;
    dCtx.fillRect(x, y, 2, 2);
  }

  // Subtle white edge shoulder lines + slightly raised thermoplastic road paint depth
  ctx.fillStyle = 'rgba(235, 240, 245, 0.72)';
  ctx.fillRect(0, 12, size, 5);
  ctx.fillRect(0, size - 17, size, 5);

  dCtx.fillStyle = 'rgba(218, 218, 218, 0.72)';
  dCtx.fillRect(0, 12, size, 5);
  dCtx.fillRect(0, size - 17, size, 5);

  // Dashed center line
  ctx.fillStyle = 'rgba(245, 247, 250, 0.85)';
  ctx.fillRect(28, size / 2 - 3, 120, 6);

  dCtx.fillStyle = 'rgba(228, 228, 228, 0.78)';
  dCtx.fillRect(28, size / 2 - 3, 120, 6);

  return buildPbrTextureSet(canvas, depthCanvas, {
    repeatX,
    repeatY: 1,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    normalStrength: 3.1,
    minRough: 0.74,
    maxRough: 0.97,
  });
  });
}

export function createAsphaltRoadTexture(repeatX = 14): THREE.CanvasTexture {
  return createAsphaltRoadTextures(repeatX).map;
}

// ============================================================================
// CACHED PROCEDURAL PBR MATERIAL LIBRARY (wood, fabric, pegboard, metal, tiles, roofs, TV, shadows)
// ============================================================================

const singleTexCache = new Map<string, THREE.CanvasTexture>();

/** Cached rubber mat PBR texture set (shared across all 6 pitbox bays) */
export function getSharedRubberMatTextures(): PbrTextureSet {
  return getCachedPbr('rubber_mat', () => createRubberMatTextures());
}

/** Cached OSB PBR texture set */
export function getSharedOsbTextures(): PbrTextureSet {
  return getCachedPbr('osb', () => createOsbTextures());
}

/**
 * Generates warm laminated oak / butcher-block wood texture + depth, normal & roughness maps.
 */
export function getWoodGrainTextures(repeatX = 2, repeatY = 1): PbrTextureSet {
  return getSharedPbrVariant('wood', repeatX, repeatY, () => {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const depthCanvas = document.createElement('canvas');
    depthCanvas.width = size;
    depthCanvas.height = size;
    const dCtx = depthCanvas.getContext('2d', CPU_CANVAS)!;

    ctx.fillStyle = '#c4935a';
    ctx.fillRect(0, 0, size, size);
    dCtx.fillStyle = '#b4b4b4';
    dCtx.fillRect(0, 0, size, size);

    let seed = 2719;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // 8 butcher-block oak staves with slight tone variation
    const staves = 8;
    const staveH = size / staves;
    for (let s = 0; s < staves; s++) {
      const y0 = s * staveH;
      const shift = Math.round((rand() - 0.5) * 26);
      const r = Math.min(245, Math.max(120, 198 + shift));
      const g = Math.min(220, Math.max(85, 148 + Math.round(shift * 0.8)));
      const b = Math.min(180, Math.max(55, 92 + Math.round(shift * 0.6)));
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.fillRect(0, y0, size, staveH);

      const staveDepth = 168 + Math.round((rand() - 0.5) * 28);
      dCtx.fillStyle = `rgb(${staveDepth}, ${staveDepth}, ${staveDepth})`;
      dCtx.fillRect(0, y0, size, staveH);

      // Longitudinal oak grain fibers
      for (let f = 0; f < 42; f++) {
        const fy = y0 + rand() * staveH;
        const dark = rand() > 0.45;
        ctx.strokeStyle = dark ? 'rgba(84, 52, 22, 0.14)' : 'rgba(244, 214, 168, 0.12)';
        ctx.lineWidth = 0.8 + rand() * 1.8;
        ctx.beginPath();
        ctx.moveTo(0, fy);
        const amp = (rand() - 0.5) * 6;
        ctx.bezierCurveTo(size * 0.33, fy + amp, size * 0.66, fy - amp, size, fy);
        ctx.stroke();

        const fh = dark ? 112 : 206;
        dCtx.strokeStyle = `rgba(${fh}, ${fh}, ${fh}, 0.24)`;
        dCtx.lineWidth = 1.1;
        dCtx.beginPath();
        dCtx.moveTo(0, fy);
        dCtx.bezierCurveTo(size * 0.33, fy + amp, size * 0.66, fy - amp, size, fy);
        dCtx.stroke();
      }

      // Subtle dark plank seam groove
      ctx.fillStyle = 'rgba(72, 44, 18, 0.32)';
      ctx.fillRect(0, y0, size, 1.5);
      dCtx.fillStyle = '#3c3c3c';
      dCtx.fillRect(0, y0, size, 2.5);
    }

    return buildPbrTextureSet(canvas, depthCanvas, {
      repeatX,
      repeatY,
      normalStrength: 1.7,
      minRough: 0.44,
      maxRough: 0.78,
    });
  });
}

/**
 * Generates woven upholstery fabric texture + depth, normal & roughness maps for the corner sofa.
 */
export function getFabricTextures(repeatX = 5, repeatY = 5): PbrTextureSet {
  return getSharedPbrVariant('fabric', repeatX, repeatY, () => {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const depthCanvas = document.createElement('canvas');
    depthCanvas.width = size;
    depthCanvas.height = size;
    const dCtx = depthCanvas.getContext('2d', CPU_CANVAS)!;

    ctx.fillStyle = '#475569';
    ctx.fillRect(0, 0, size, size);
    dCtx.fillStyle = '#7c7c7c';
    dCtx.fillRect(0, 0, size, size);

    // Basket-weave upholstery pattern
    const step = 4;
    for (let y = 0; y < size; y += step) {
      for (let x = 0; x < size; x += step) {
        const horiz = ((x / step) + (y / step)) % 2 === 0;
        ctx.fillStyle = horiz ? 'rgba(255,255,255,0.065)' : 'rgba(15,23,42,0.09)';
        ctx.fillRect(x, y, horiz ? step : step - 1, horiz ? step - 1 : step);

        dCtx.fillStyle = horiz ? '#c8c8c8' : '#8e8e8e';
        dCtx.fillRect(x, y, step - 1, step - 1);
      }
    }

    // Subtle fabric mottling
    let seed = 4409;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 320; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 6 + rand() * 20;
      const v = rand() > 0.5 ? 255 : 0;
      ctx.fillStyle = `rgba(${v},${v},${v},0.025)`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    return buildPbrTextureSet(canvas, depthCanvas, {
      repeatX,
      repeatY,
      normalStrength: 2.1,
      minRough: 0.84,
      maxRough: 0.99,
    });
  });
}

/**
 * Generates perforated industrial tool pegboard texture + depth, normal & roughness maps.
 */
export function getPegboardTextures(repeatX = 4, repeatY = 2): PbrTextureSet {
  return getSharedPbrVariant('pegboard', repeatX, repeatY, () => {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const depthCanvas = document.createElement('canvas');
    depthCanvas.width = size;
    depthCanvas.height = size;
    const dCtx = depthCanvas.getContext('2d', CPU_CANVAS)!;

    // Powder-coated anthracite steel sheet
    ctx.fillStyle = '#253244';
    ctx.fillRect(0, 0, size, size);
    dCtx.fillStyle = '#dadada';
    dCtx.fillRect(0, 0, size, size);

    // Subtle panel frame border
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, size - 4, size - 4);
    dCtx.strokeStyle = '#525252';
    dCtx.lineWidth = 4;
    dCtx.strokeRect(2, 2, size - 4, size - 4);

    // Punched circular pegboard hole grid
    const grid = 12;
    const step = size / grid;
    for (let row = 0; row < grid; row++) {
      for (let col = 0; col < grid; col++) {
        const cx = (col + 0.5) * step;
        const cy = (row + 0.5) * step;
        const r = step * 0.21;

        ctx.fillStyle = '#0a0f17';
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();

        // Deep punched hole with metallic chamfer rim in depth map
        const hGrad = dCtx.createRadialGradient(cx, cy, r * 0.55, cx, cy, r * 1.45);
        hGrad.addColorStop(0.0, '#080808');
        hGrad.addColorStop(0.65, '#1a1a1a');
        hGrad.addColorStop(0.85, '#f2f2f2');
        hGrad.addColorStop(1.0, '#dadada');
        dCtx.fillStyle = hGrad;
        dCtx.beginPath();
        dCtx.arc(cx, cy, r * 1.45, 0, Math.PI * 2);
        dCtx.fill();
      }
    }

    return buildPbrTextureSet(canvas, depthCanvas, {
      repeatX,
      repeatY,
      normalStrength: 2.8,
      minRough: 0.42,
      maxRough: 0.96,
    });
  });
}

/**
 * Generates subtle brushed / powder-coated industrial steel texture + depth, normal & roughness maps.
 */
export function getBrushedMetalTextures(repeatX = 2, repeatY = 2): PbrTextureSet {
  return getSharedPbrVariant('brushed_metal', repeatX, repeatY, () => {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const depthCanvas = document.createElement('canvas');
    depthCanvas.width = size;
    depthCanvas.height = size;
    const dCtx = depthCanvas.getContext('2d', CPU_CANVAS)!;

    // Neutral white-grey so material color tints it cleanly
    ctx.fillStyle = '#f2f4f7';
    ctx.fillRect(0, 0, size, size);
    dCtx.fillStyle = '#a0a0a0';
    dCtx.fillRect(0, 0, size, size);

    let seed = 7717;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // Fine directional steel brushing streaks + subtle powder-coat orange-peel grain
    for (let i = 0; i < 650; i++) {
      const y = rand() * size;
      const x = rand() * size;
      const len = 18 + rand() * 80;
      const bright = rand() > 0.5;
      ctx.fillStyle = bright ? 'rgba(255,255,255,0.06)' : 'rgba(90,100,115,0.05)';
      ctx.fillRect(x, y, len, 1.2);

      const hVal = bright ? 185 : 122;
      dCtx.fillStyle = `rgba(${hVal},${hVal},${hVal},0.18)`;
      dCtx.fillRect(x, y, len, 1.5);
    }

    for (let i = 0; i < 1600; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const hVal = 115 + Math.floor(rand() * 75);
      dCtx.fillStyle = `rgba(${hVal},${hVal},${hVal},0.2)`;
      dCtx.fillRect(x, y, 2, 2);
    }

    return buildPbrTextureSet(canvas, depthCanvas, {
      repeatX,
      repeatY,
      normalStrength: 1.15,
      minRough: 0.34,
      maxRough: 0.62,
    });
  });
}

/**
 * Generates clean ceramic/gres floor tiles with recessed grout lines (for Biuro & WC).
 */
export function getCeramicTileTextures(repeatX = 5, repeatY = 5): PbrTextureSet {
  return getSharedPbrVariant('ceramic_tile', repeatX, repeatY, () => {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const depthCanvas = document.createElement('canvas');
    depthCanvas.width = size;
    depthCanvas.height = size;
    const dCtx = depthCanvas.getContext('2d', CPU_CANVAS)!;

    ctx.fillStyle = '#dde3ea';
    ctx.fillRect(0, 0, size, size);
    dCtx.fillStyle = '#e0e0e0';
    dCtx.fillRect(0, 0, size, size);

    let seed = 1303;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // Subtle stone/ceramic glaze clouds
    for (let i = 0; i < 180; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 8 + rand() * 28;
      const s = 206 + Math.floor(rand() * 34);
      ctx.fillStyle = `rgba(${s}, ${s + 3}, ${s + 7}, 0.1)`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2x2 tile grout grid
    const drawGrid = (c: CanvasRenderingContext2D, color: string, lw: number) => {
      c.strokeStyle = color;
      c.lineWidth = lw;
      c.strokeRect(lw / 2, lw / 2, size - lw, size - lw);
      c.beginPath();
      c.moveTo(size / 2, 0);
      c.lineTo(size / 2, size);
      c.moveTo(0, size / 2);
      c.lineTo(size, size / 2);
      c.stroke();
    };

    drawGrid(ctx, 'rgba(120, 132, 146, 0.55)', 3);
    drawGrid(dCtx, 'rgba(95, 95, 95, 0.7)', 7);
    drawGrid(dCtx, '#161616', 3);

    return buildPbrTextureSet(canvas, depthCanvas, {
      repeatX,
      repeatY,
      normalStrength: 2.3,
      minRough: 0.28,
      maxRough: 0.88,
    });
  });
}

/**
 * Generates corrugated trapezoidal steel sheeting texture + depth, normal & roughness maps
 * for exterior industrial roofs and neighboring warehouse facades.
 */
export function getCorrugatedMetalTextures(repeatX = 12, repeatY = 2): PbrTextureSet {
  return getSharedPbrVariant('corrugated', repeatX, repeatY, () => {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const depthCanvas = document.createElement('canvas');
    depthCanvas.width = size;
    depthCanvas.height = size;
    const dCtx = depthCanvas.getContext('2d', CPU_CANVAS)!;

    const ribs = 12;
    const ribW = size / ribs;
    for (let i = 0; i < ribs; i++) {
      const x = i * ribW;
      const cGrad = ctx.createLinearGradient(x, 0, x + ribW, 0);
      cGrad.addColorStop(0.0, '#c8ced6');
      cGrad.addColorStop(0.22, '#eef2f6');
      cGrad.addColorStop(0.5, '#ffffff');
      cGrad.addColorStop(0.78, '#e3e8ee');
      cGrad.addColorStop(1.0, '#bfc6cf');
      ctx.fillStyle = cGrad;
      ctx.fillRect(x, 0, ribW, size);

      const dGrad = dCtx.createLinearGradient(x, 0, x + ribW, 0);
      dGrad.addColorStop(0.0, '#242424');
      dGrad.addColorStop(0.2, '#484848');
      dGrad.addColorStop(0.32, '#ececec');
      dGrad.addColorStop(0.68, '#ececec');
      dGrad.addColorStop(0.8, '#484848');
      dGrad.addColorStop(1.0, '#242424');
      dCtx.fillStyle = dGrad;
      dCtx.fillRect(x, 0, ribW, size);
    }

    // Horizontal sheet overlap seam across middle
    ctx.fillStyle = 'rgba(40, 48, 60, 0.24)';
    ctx.fillRect(0, size / 2 - 1, size, 2);
    dCtx.fillStyle = '#181818';
    dCtx.fillRect(0, size / 2 - 1, size, 2.5);

    return buildPbrTextureSet(canvas, depthCanvas, {
      repeatX,
      repeatY,
      // Gentle ribs: at 200+ ribs per roof, strong normals alias into moire under IBL/sun specular
      // (the Sobel normal saturates, so the strength has to drop a lot to soften the slope)
      normalStrength: 0.3,
      minRough: 0.48,
      maxRough: 0.82,
    });
  });
}

/**
 * Generates a soft baked underbody + wheel-well contact shadow decal texture
 * so every parked or driving car sits heavily grounded on the floor/mat.
 */
export function getCarContactShadowTexture(): THREE.CanvasTexture {
  const key = 'car_contact_shadow';
  const existing = singleTexCache.get(key);
  if (existing) return existing;

  const W = 256;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);

  // Outer soft ambient penumbra
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(1, H / W);
  const outer = ctx.createRadialGradient(0, 0, W * 0.12, 0, 0, W * 0.49);
  outer.addColorStop(0.0, 'rgba(6, 10, 16, 0.72)');
  outer.addColorStop(0.58, 'rgba(8, 12, 18, 0.54)');
  outer.addColorStop(0.82, 'rgba(10, 14, 22, 0.22)');
  outer.addColorStop(1.0, 'rgba(10, 14, 22, 0.0)');
  ctx.fillStyle = outer;
  ctx.beginPath();
  ctx.arc(0, 0, W * 0.49, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Tight dark chassis footprint core
  const drawDarkBlob = (cx: number, cy: number, rx: number, ry: number, alpha: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
    g.addColorStop(0, `rgba(2, 4, 8, ${alpha})`);
    g.addColorStop(0.7, `rgba(4, 6, 12, ${alpha * 0.55})`);
    g.addColorStop(1, 'rgba(4, 6, 12, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  drawDarkBlob(W / 2, H / 2, W * 0.34, H * 0.36, 0.62);

  // Four tire contact patches (extra dark ambient occlusion right under wheels)
  const wheelXs = [W * 0.23, W * 0.77];
  const wheelYs = [H * 0.22, H * 0.78];
  for (const wx of wheelXs) {
    for (const wy of wheelYs) {
      drawDarkBlob(wx, wy, W * 0.14, H * 0.09, 0.78);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  singleTexCache.set(key, tex);
  return tex;
}

interface TvScreenBundle {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
}

let tvScreenBundle: TvScreenBundle | null = null;

function drawTvDriftCar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  bodyColor: string,
  accentColor: string,
  headlights = false
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  if (headlights) {
    const beam = ctx.createLinearGradient(44, 0, 130, 0);
    beam.addColorStop(0, 'rgba(254, 249, 195, 0.45)');
    beam.addColorStop(1, 'rgba(254, 249, 195, 0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(46, -12);
    ctx.lineTo(130, -34);
    ctx.lineTo(130, 34);
    ctx.lineTo(46, 12);
    ctx.closePath();
    ctx.fill();
  }

  // Chassis shadow
  ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
  ctx.fillRect(-50, -14, 106, 28);
  // Car body
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(-52, -16, 104, 24);
  ctx.fillStyle = bodyColor;
  ctx.fillRect(-46, -12, 92, 16);
  // Cabin windshield
  ctx.fillStyle = accentColor;
  ctx.fillRect(-18, -9, 34, 10);
  // Glowing tail lights
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(-52, -11, 10, 6);
  ctx.fillRect(-52, -1, 10, 6);
  // Front lights
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(44, -11, 7, 5);
  ctx.fillRect(44, -1, 7, 5);
  ctx.restore();
}

function drawEbisuTvFrame(ctx: CanvasRenderingContext2D, W: number, H: number, t: number): void {
  const CLIP_DURATION = 7.0;
  const clipIndex = Math.floor(t / CLIP_DURATION) % 3;
  const localT = t % CLIP_DURATION;
  const u = localT / CLIP_DURATION; // 0..1 within current clip

  // 1. Sky gradient per Ebisu circuit clip
  const sky = ctx.createLinearGradient(0, 0, 0, H * 0.56);
  if (clipIndex === 0) {
    // Ebisu Minami sunset
    sky.addColorStop(0, '#0f172a');
    sky.addColorStop(0.55, '#1e3a5f');
    sky.addColorStop(1, '#f97316');
  } else if (clipIndex === 1) {
    // Ebisu Kita twilight
    sky.addColorStop(0, '#090d16');
    sky.addColorStop(0.5, '#312e81');
    sky.addColorStop(1, '#db2777');
  } else {
    // Ebisu Touge night mountain pass
    sky.addColorStop(0, '#020617');
    sky.addColorStop(0.6, '#0f172a');
    sky.addColorStop(1, '#1e3a8a');
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H * 0.56);

  // 2. Parallax Fukushima mountain silhouette
  const mShift = (t * 28) % 240;
  ctx.fillStyle = clipIndex === 2 ? '#0b1120' : '#1e293b';
  ctx.beginPath();
  ctx.moveTo(0, H * 0.56);
  for (let x = -240; x <= W + 240; x += 60) {
    const px = x - mShift;
    const peakH = H * (0.31 + 0.14 * Math.sin(x * 0.019 + clipIndex * 1.7) * Math.cos(x * 0.011));
    ctx.lineTo(px, peakH);
  }
  ctx.lineTo(W, H * 0.56);
  ctx.closePath();
  ctx.fill();

  // 3. Asphalt & sweeping track corner
  ctx.fillStyle = '#1f2937';
  ctx.fillRect(0, H * 0.56, W, H * 0.44);
  ctx.fillStyle = clipIndex === 2 ? '#273244' : '#334155';
  const curveLift = Math.sin(u * Math.PI * 2) * 14;
  ctx.beginPath();
  ctx.moveTo(0, H * 0.64);
  ctx.quadraticCurveTo(W * 0.55, H * 0.52 + curveLift, W, H * 0.72);
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();

  // Scrolling FIA red/white rumble curbs (or Kita concrete wall)
  const curbScroll = (t * 210) % 76;
  if (clipIndex === 1) {
    // Concrete drift wall along Ebisu Kita
    ctx.fillStyle = '#64748b';
    ctx.fillRect(0, H * 0.51, W, 18);
    ctx.fillStyle = '#475569';
    ctx.fillRect(0, H * 0.565, W, 6);
    for (let i = -2; i < 16; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#facc15' : '#0f172a';
      ctx.fillRect(i * 38 - curbScroll, H * 0.515, 22, 6);
    }
  } else {
    for (let i = -2; i < 16; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#ef4444' : '#f8fafc';
      ctx.fillRect(i * 38 - curbScroll, H * 0.565, 34, 8);
    }
  }

  // Track skid marks
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.42)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(0, 224);
  ctx.quadraticCurveTo(W * 0.5, 198 + curveLift * 0.6, W, 238);
  ctx.stroke();

  // 4. Drifting car(s) + dynamic tire smoke plumes
  const drawSmoke = (originX: number, originY: number, count: number, spread: number) => {
    for (let i = 0; i < count; i++) {
      const age = (i + ((t * 7) % 1)) / count;
      const r = 12 + age * spread;
      const sx = originX - age * 210;
      const sy = originY + Math.sin(i * 1.4 + t * 5) * 9 - age * 14;
      const alpha = Math.max(0, (1 - age) * 0.36);
      ctx.fillStyle = `rgba(226, 232, 240, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  let hudTitle = 'LIVE • EBISU MINAMI';
  let speedKmh = 114;
  let gearText = '3RD';
  let rpmNorm = 0.84;

  if (clipIndex === 0) {
    // Minami jump & slide
    const carX = 275 + Math.sin(u * Math.PI * 2) * 58;
    const jumpArc = u > 0.2 && u < 0.45 ? -Math.sin(((u - 0.2) / 0.25) * Math.PI) * 18 : 0;
    const carY = 204 + jumpArc + Math.sin(t * 9) * 1.5;
    const driftAngle = -0.18 - Math.sin(u * Math.PI * 2) * 0.14;
    drawSmoke(carX - 24, carY + 6, 13, 38);
    drawTvDriftCar(ctx, carX, carY, driftAngle, '#38bdf8', '#0284c7');
    hudTitle = 'LIVE • EBISU MINAMI';
    speedKmh = Math.round(112 + Math.sin(t * 2.4) * 14);
    gearText = speedKmh > 118 ? '4TH' : '3RD';
    rpmNorm = 0.72 + Math.abs(Math.sin(t * 3.1)) * 0.26;
  } else if (clipIndex === 1) {
    // Kita wall tap with sparks!
    const carX = 290 + Math.sin(u * Math.PI * 2 - 0.4) * 46;
    const carY = 186 + Math.cos(u * Math.PI * 2) * 14;
    const driftAngle = -0.28 + Math.sin(u * Math.PI * 2) * 0.1;
    drawSmoke(carX - 26, carY + 4, 14, 42);
    drawTvDriftCar(ctx, carX, carY, driftAngle, '#ef4444', '#7f1d1d');
    // Wall-tap orange sparks when near the wall
    if (carY < 188) {
      for (let s = 0; s < 8; s++) {
        const sx = carX - 46 - ((t * 180 + s * 17) % 52);
        const sy = carY - 12 + Math.sin(s * 2.3 + t * 22) * 10;
        ctx.fillStyle = s % 2 === 0 ? '#fde047' : '#fb923c';
        ctx.fillRect(sx, sy, 6, 2.5);
      }
    }
    hudTitle = 'REPLAY • EBISU KITA';
    speedKmh = Math.round(94 + Math.cos(t * 2.1) * 12);
    gearText = '2ND';
    rpmNorm = 0.78 + Math.abs(Math.sin(t * 4.2)) * 0.21;
  } else {
    // Touge night tandem!
    const leadX = 345 + Math.sin(u * Math.PI * 2) * 34;
    const leadY = 194 + Math.sin(u * Math.PI * 2 + 0.5) * 12;
    const chaseX = leadX - 96 + Math.cos(u * Math.PI * 2) * 14;
    const chaseY = leadY + 24 + Math.sin(u * Math.PI * 2) * 8;
    const angle = -0.22 - Math.sin(u * Math.PI * 2) * 0.11;
    drawSmoke(leadX - 20, leadY + 6, 11, 34);
    drawTvDriftCar(ctx, leadX, leadY, angle, '#facc15', '#854d0e', true);
    drawSmoke(chaseX - 20, chaseY + 6, 11, 34);
    drawTvDriftCar(ctx, chaseX, chaseY, angle + 0.04, '#f8fafc', '#475569', true);
    hudTitle = 'TANDEM • EBISU TOUGE';
    speedKmh = Math.round(104 + Math.sin(t * 1.9) * 11);
    gearText = '3RD';
    rpmNorm = 0.75 + Math.abs(Math.sin(t * 2.8)) * 0.23;
  }

  // 5. Motorsport Broadcast HUD overlay
  ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
  ctx.fillRect(14, 14, 198, 34);
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(14, 14, 6, 34);
  // Blinking REC dot when animating
  if (t === 0 || Math.floor(t * 2) % 2 === 0) {
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(32, 31, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 13px Inter, sans-serif';
  ctx.fillText(hudTitle, 44, 36);

  // Telemetry RPM bar bottom right
  ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
  ctx.fillRect(W - 160, H - 56, 146, 42);
  const barW = Math.round(122 * Math.min(1, Math.max(0.15, rpmNorm)));
  ctx.fillStyle = '#22c55e';
  ctx.fillRect(W - 150, H - 28, Math.min(barW, 74), 7);
  if (barW > 74) {
    ctx.fillStyle = '#facc15';
    ctx.fillRect(W - 76, H - 28, Math.min(barW - 74, 28), 7);
  }
  if (barW > 102) {
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(W - 48, H - 28, barW - 102, 7);
  }
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 15px monospace';
  ctx.fillText(`${speedKmh} KM/H  ${gearText}`, W - 150, H - 35);
}

/**
 * Generates a vibrant 16:9 motorsport / Ebisu drift screen texture for the lounge 65" TV.
 * Call `updateTvScreenAnimation(timeSec)` while the user sits on the sofa to animate Ebisu clips.
 */
export function getTvScreenTexture(): THREE.CanvasTexture {
  if (tvScreenBundle) return tvScreenBundle.tex;

  const W = 512;
  const H = 288;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  drawEbisuTvFrame(ctx, W, H, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;

  tvScreenBundle = { canvas, ctx, tex };
  singleTexCache.set('lounge_tv_screen', tex);
  return tex;
}

/** Redraws the cached lounge 65" TV texture with live Ebisu drift animation clips */
export function updateTvScreenAnimation(timeSec: number): void {
  if (!tvScreenBundle) return;
  const { canvas, ctx, tex } = tvScreenBundle;
  drawEbisuTvFrame(ctx, canvas.width, canvas.height, timeSec);
  tex.needsUpdate = true;
}

/**
 * Generates a stylish framed vertical JDM / Tokyo Drift poster texture with customizable accent color.
 */
export function getJdmPosterTexture(accentColor = '#ef4444'): THREE.CanvasTexture {
  const key = `jdm_poster_${accentColor}`;
  const existing = singleTexCache.get(key);
  if (existing) return existing;

  const W = 384;
  const H = 560;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Deep midnight gradient background
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0b1020');
  bg.addColorStop(0.55, '#151c32');
  bg.addColorStop(1, '#090d16');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Inner cream poster border
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.18)';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, W - 36, H - 36);

  // Rising sun / retro neon disc
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.arc(W * 0.5, H * 0.42, 108, 0, Math.PI * 2);
  ctx.fill();

  // Horizontal retro synthwave scanlines across the bottom half of the sun
  ctx.fillStyle = '#12182b';
  for (let i = 0; i < 6; i++) {
    ctx.fillRect(W * 0.5 - 115, H * 0.42 + 18 + i * 15, 230, 3 + i * 1.1);
  }

  // Stylized Mt. Fuji silhouette
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(26, H * 0.62);
  ctx.lineTo(W * 0.36, H * 0.44);
  ctx.lineTo(W * 0.5, H * 0.44);
  ctx.lineTo(W * 0.64, H * 0.44);
  ctx.lineTo(W - 26, H * 0.62);
  ctx.closePath();
  ctx.fill();
  // Snow cap
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(W * 0.36, H * 0.44);
  ctx.lineTo(W * 0.44, H * 0.44);
  ctx.lineTo(W * 0.5, H * 0.48);
  ctx.lineTo(W * 0.56, H * 0.44);
  ctx.lineTo(W * 0.64, H * 0.44);
  ctx.lineTo(W * 0.59, H * 0.49);
  ctx.lineTo(W * 0.41, H * 0.49);
  ctx.closePath();
  ctx.fill();

  // Stylized JDM coupe rear 3/4 silhouette + glowing taillights
  ctx.fillStyle = '#070a12';
  ctx.beginPath();
  ctx.moveTo(64, H * 0.69);
  ctx.lineTo(96, H * 0.61);
  ctx.lineTo(148, H * 0.55);
  ctx.lineTo(246, H * 0.55);
  ctx.lineTo(298, H * 0.61);
  ctx.lineTo(320, H * 0.69);
  ctx.lineTo(320, H * 0.74);
  ctx.lineTo(64, H * 0.74);
  ctx.closePath();
  ctx.fill();
  // Rear wing
  ctx.fillStyle = accentColor;
  ctx.fillRect(88, H * 0.585, 208, 6);
  // Taillight bar
  ctx.fillStyle = '#ff2e4c';
  ctx.fillRect(82, H * 0.665, 58, 12);
  ctx.fillRect(244, H * 0.665, 58, 12);
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(164, H * 0.68, 56, 16);
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 12px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('CHUJ-86', W / 2, H * 0.68 + 12);

  // Header & Japanese drift typography
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 46px Impact, "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('DRIFT NA WSI', W / 2, 86, 330);

  ctx.fillStyle = accentColor;
  ctx.font = '800 22px Inter, Arial, sans-serif';
  ctx.fillText('SĄSIEDZI MAJĄ PRZEJEBANE', W / 2, 122, 330);

  // Bottom motorsport footer specs
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 22px monospace';
  ctx.fillText('SMARDZÓW ZAPIERDALA', W / 2, H - 82, 330);
  ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
  ctx.font = '700 18px monospace';
  ctx.fillText('BEZ OC • BEZ PRZEGLĄDU • BEZ SENSU', W / 2, H - 48, 330);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  singleTexCache.set(key, tex);
  return tex;
}
