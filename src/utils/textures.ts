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
 * Computes a seamless tileable tangent-space Normal Map canvas from a grayscale depth/height canvas
 * using a 3x3 Sobel filter with toroidal edge wrapping.
 */
export function createNormalMapFromDepthCanvas(
  depthCanvas: HTMLCanvasElement,
  strength = 2.4
): HTMLCanvasElement {
  const w = depthCanvas.width;
  const h = depthCanvas.height;
  const srcCtx = depthCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d')!;
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      // 3x3 Sobel derivative
      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);

      // Three.js tangent-space normal convention (+X right, +Y up in UV, +Z out)
      let nx = -dx * strength;
      let ny = dy * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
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
  const srcCtx = depthCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d')!;
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  for (let i = 0; i < src.length; i += 4) {
    const height = src[i] / 255;
    const rough = maxRough - height * (maxRough - minRough);
    const val = Math.max(0, Math.min(255, Math.round(rough * 255)));
    dst[i] = val;
    dst[i + 1] = val;
    dst[i + 2] = val;
    dst[i + 3] = 255;
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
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
    anisotropy = 8,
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
  const dCtx = depthCanvas.getContext('2d')!;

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
    repeatX,
    repeatY,
    normalStrength: 2.2,
    minRough: 0.48,
    maxRough: 0.82,
  });
}

/**
 * Generates an industrial troweled grey concrete floor texture + depth, normal & roughness maps.
 */
export function createConcreteFloorTextures(): PbrTextureSet {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const depthCanvas = document.createElement('canvas');
  depthCanvas.width = size;
  depthCanvas.height = size;
  const dCtx = depthCanvas.getContext('2d')!;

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
}

/**
 * Generates an industrial heavy-duty dark charcoal coin-grip rubber mat texture + depth, normal & roughness maps.
 */
export function createRubberMatTextures(): PbrTextureSet {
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
  const dCtx = depthCanvas.getContext('2d')!;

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
}

/**
 * Generates a realistic OSB (oriented strand board) wood-flake texture + depth, normal & roughness maps.
 */
export function createOsbTextures(): PbrTextureSet {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const depthCanvas = document.createElement('canvas');
  depthCanvas.width = size;
  depthCanvas.height = size;
  const dCtx = depthCanvas.getContext('2d')!;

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
}

/** Backwards-compatible helper returning only the diffuse OSB texture */
export function createOsbTexture(): THREE.CanvasTexture {
  return createOsbTextures().map;
}

/**
 * Generates a bright light-grey outdoor poured concrete yard texture + depth, normal & roughness maps.
 */
export function createYardConcreteTextures(repeatX = 10, repeatY = 8): PbrTextureSet {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const depthCanvas = document.createElement('canvas');
  depthCanvas.width = size;
  depthCanvas.height = size;
  const dCtx = depthCanvas.getContext('2d')!;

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
    repeatX,
    repeatY,
    normalStrength: 2.6,
    minRough: 0.72,
    maxRough: 0.96,
  });
}

export function createYardConcreteTexture(repeatX = 10, repeatY = 8): THREE.CanvasTexture {
  return createYardConcreteTextures(repeatX, repeatY).map;
}

/**
 * Generates a weathered reddish interlocking paving-stone (kostka brukowa) texture + depth, normal & roughness maps.
 */
export function createPavingStoneTextures(repeatX = 6, repeatY = 2): PbrTextureSet {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const depthCanvas = document.createElement('canvas');
  depthCanvas.width = size;
  depthCanvas.height = size;
  const dCtx = depthCanvas.getContext('2d')!;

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
}

/**
 * Generates a natural green grass / lawn texture + depth, normal & roughness maps.
 */
export function createGrassTextures(repeatX = 18, repeatY = 18): PbrTextureSet {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const depthCanvas = document.createElement('canvas');
  depthCanvas.width = size;
  depthCanvas.height = size;
  const dCtx = depthCanvas.getContext('2d')!;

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
}

export function createGrassTexture(repeatX = 18, repeatY = 18): THREE.CanvasTexture {
  return createGrassTextures(repeatX, repeatY).map;
}

/**
 * Generates a weathered dark asphalt road texture + depth, normal & roughness maps.
 */
export function createAsphaltRoadTextures(repeatX = 14): PbrTextureSet {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const depthCanvas = document.createElement('canvas');
  depthCanvas.width = size;
  depthCanvas.height = size;
  const dCtx = depthCanvas.getContext('2d')!;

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
}

export function createAsphaltRoadTexture(repeatX = 14): THREE.CanvasTexture {
  return createAsphaltRoadTextures(repeatX).map;
}
