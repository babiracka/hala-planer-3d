/**
 * Physically based clear-sky model (Rayleigh + Mie + ozone, after Bruneton 2008 / Hillaire 2020),
 * evaluated on the CPU into a small sky-view table. Pure functions, no three.js, no DOM.
 *
 * Why the CPU: the same numbers must drive the sky shader, the fog, the ambient light probe and the
 * key light, without reading anything back from the GPU. The sky is symmetric around the sun's azimuth
 * and the sharp Mie peak is applied later in the shader, so 32 x 20 directions are enough (~1-2 ms,
 * cached per sun altitude, see `getSkyState`).
 *
 * Distances are in kilometres; the solar irradiance at the top of the atmosphere is 1.
 */

export type Rgb = [number, number, number];

const R_GROUND = 6360;
const R_TOP = 6460;
const H_RAYLEIGH = 8;
const H_MIE = 1.2;
const BETA_R: Rgb = [5.802e-3, 13.558e-3, 33.1e-3];
const BETA_M_SCA = 3.996e-3 * 1.35;
const BETA_M_EXT = 4.44e-3 * 1.35;
// Red is averaged over the broad red primary (its short-wave part sits on the ozone peak); the usual
// 680 nm value turns twilight zeniths purple
const BETA_O3: Rgb = [1.65e-3, 1.75e-3, 0.085e-3];
const GROUND_ALBEDO = 0.25;
const OBSERVER_ALT = 0.15;

function densities(h: number): [number, number, number] {
  return [Math.exp(-h / H_RAYLEIGH), Math.exp(-h / H_MIE), Math.max(0, 1 - Math.abs(h - 25) / 15)];
}

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

/** Distance along (r, mu) to a sphere of radius `rs` seen from inside (or -1) */
function toSphereOut(r: number, mu: number, rs: number): number {
  const d = r * r * (mu * mu - 1) + rs * rs;
  return d < 0 ? -1 : Math.max(0, -r * mu + Math.sqrt(d));
}
/** Near intersection with the ground, or -1 */
function toGround(r: number, mu: number): number {
  const d = r * r * (mu * mu - 1) + R_GROUND * R_GROUND;
  if (d < 0 || mu >= 0) return -1;
  return Math.max(0, -r * mu - Math.sqrt(d));
}

// ---------------------------------------------------------------------------
// Transmittance towards the top of the atmosphere (altitude x angle above the horizon)
// ---------------------------------------------------------------------------

const T_MU = 80;
const T_H = 24;
const transLut = new Float32Array(T_MU * T_H * 3);

function horizonMu(r: number): number {
  const s = R_GROUND / r;
  return -Math.sqrt(Math.max(0, 1 - s * s));
}

function buildTransmittance(): void {
  for (let j = 0; j < T_H; j++) {
    const h = (j / (T_H - 1)) ** 2 * (R_TOP - R_GROUND);
    const r = R_GROUND + h;
    const muH = horizonMu(r);
    for (let i = 0; i < T_MU; i++) {
      const mu = muH + (1 - muH) * (i / (T_MU - 1)) ** 2;
      const len = toSphereOut(r, mu, R_TOP);
      const steps = 32;
      let r0 = 0;
      let m0 = 0;
      let o0 = 0;
      let prev = 0;
      for (let s = 0; s < steps; s++) {
        // Denser samples near the start, where the air is thickest
        const next = len * ((s + 1) / steps) ** 2;
        const t = (prev + next) * 0.5;
        const dt = next - prev;
        prev = next;
        const hs = Math.max(0, Math.sqrt(r * r + t * t + 2 * r * t * mu) - R_GROUND);
        const d = densities(hs);
        r0 += d[0] * dt;
        m0 += d[1] * dt;
        o0 += d[2] * dt;
      }
      const k = (j * T_MU + i) * 3;
      for (let c = 0; c < 3; c++) transLut[k + c] = Math.exp(-(BETA_R[c] * r0 + BETA_M_EXT * m0 + BETA_O3[c] * o0));
    }
  }
}

/** Sun transmittance at altitude `h` (km) for a sun zenith cosine; 0 behind the Earth */
export function sunTransmittance(h: number, mu: number, out: Rgb): Rgb {
  const r = R_GROUND + h;
  const muH = horizonMu(r);
  // The sun is a disc (~0.27 deg radius): fade across the geometric horizon
  const vis = clamp((mu - muH + 0.0047) / 0.0094, 0, 1);
  if (vis <= 0) {
    out[0] = out[1] = out[2] = 0;
    return out;
  }
  const x = Math.sqrt(clamp((mu - muH) / (1 - muH), 0, 1)) * (T_MU - 1);
  const y = Math.sqrt(clamp(h / (R_TOP - R_GROUND), 0, 1)) * (T_H - 1);
  const x0 = Math.min(T_MU - 2, Math.floor(x));
  const y0 = Math.min(T_H - 2, Math.floor(y));
  const fx = x - x0;
  const fy = y - y0;
  const a = (y0 * T_MU + x0) * 3;
  const b = a + T_MU * 3;
  for (let c = 0; c < 3; c++) {
    const top = transLut[a + c] * (1 - fx) + transLut[a + 3 + c] * fx;
    const bot = transLut[b + c] * (1 - fx) + transLut[b + 3 + c] * fx;
    out[c] = (top * (1 - fy) + bot * fy) * vis;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Multiple scattering (Hillaire's isotropic infinite-bounce approximation)
// ---------------------------------------------------------------------------

const MS_MU = 32;
const MS_H = 8;
const msLut = new Float32Array(MS_MU * MS_H * 3);
const _t: Rgb = [0, 0, 0];

const msMu = (i: number) => {
  // Dense around the horizon, where twilight happens
  const x = (i / (MS_MU - 1)) * 2 - 1;
  return Math.sign(x) * x * x;
};
const msIndex = (mu: number) => (Math.sign(mu) * Math.sqrt(Math.abs(mu)) * 0.5 + 0.5) * (MS_MU - 1);

function buildMultiScattering(): void {
  const dirs = 24;
  const steps = 12;
  const iso = 1 / (4 * Math.PI);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let j = 0; j < MS_H; j++) {
    const h = (j / (MS_H - 1)) ** 2 * 60 + 0.05;
    const r = R_GROUND + h;
    for (let i = 0; i < MS_MU; i++) {
      const muS = msMu(i);
      const sinS = Math.sqrt(Math.max(0, 1 - muS * muS));
      const L2 = [0, 0, 0];
      const F = [0, 0, 0];
      for (let d = 0; d < dirs; d++) {
        const mu = 1 - (2 * (d + 0.5)) / dirs;
        const sin = Math.sqrt(1 - mu * mu);
        const dx = sin * Math.cos(d * golden);
        const tg = toGround(r, mu);
        const len = tg >= 0 ? tg : toSphereOut(r, mu, R_TOP);
        const through = [1, 1, 1];
        let prev = 0;
        for (let s = 0; s < steps; s++) {
          const next = len * ((s + 1) / steps) ** 2;
          const t = (prev + next) * 0.5;
          const dt = next - prev;
          prev = next;
          const rs = Math.sqrt(r * r + t * t + 2 * r * t * mu);
          const hs = Math.max(0, rs - R_GROUND);
          const muSun = clamp((r * muS + t * (mu * muS + dx * sinS)) / rs, -1, 1);
          const den = densities(hs);
          sunTransmittance(hs, muSun, _t);
          for (let c = 0; c < 3; c++) {
            const sca = BETA_R[c] * den[0] + BETA_M_SCA * den[1];
            const ext = BETA_R[c] * den[0] + BETA_M_EXT * den[1] + BETA_O3[c] * den[2];
            const seg = Math.exp(-ext * dt);
            const integ = ext > 1e-9 ? (through[c] * (1 - seg)) / ext : through[c] * dt;
            L2[c] += integ * sca * _t[c] * iso;
            F[c] += integ * sca;
            through[c] *= seg;
          }
        }
        if (tg >= 0) {
          const muG = clamp((r * muS + tg * (mu * muS + dx * sinS)) / R_GROUND, -1, 1);
          sunTransmittance(0, muG, _t);
          for (let c = 0; c < 3; c++) L2[c] += (through[c] * _t[c] * Math.max(0, muG) * GROUND_ALBEDO) / Math.PI;
        }
      }
      const k = (j * MS_MU + i) * 3;
      for (let c = 0; c < 3; c++) msLut[k + c] = L2[c] / dirs / (1 - Math.min(0.95, F[c] / dirs));
    }
  }
}

function multiScatter(h: number, mu: number, c: number): number {
  const x = msIndex(clamp(mu, -1, 1));
  const y = Math.sqrt(clamp((h - 0.05) / 60, 0, 1)) * (MS_H - 1);
  const x0 = Math.min(MS_MU - 2, Math.floor(x));
  const y0 = Math.min(MS_H - 2, Math.floor(y));
  const fx = x - x0;
  const fy = y - y0;
  const a = (y0 * MS_MU + x0) * 3 + c;
  const b = a + MS_MU * 3;
  return (msLut[a] * (1 - fx) + msLut[a + 3] * fx) * (1 - fy) + (msLut[b] * (1 - fx) + msLut[b + 3] * fx) * fy;
}

let tablesReady = false;
function ensureTables(): void {
  if (tablesReady) return;
  tablesReady = true;
  buildTransmittance();
  buildMultiScattering();
}

// ---------------------------------------------------------------------------
// Sky-view table
// ---------------------------------------------------------------------------

/** Azimuth from the sun 0..180 deg (columns) x elevation 0..90 deg, quadratic (rows) */
export const SKY_W = 20;
export const SKY_H = 32;

export interface SkyTable {
  sunAltDeg: number;
  /** Rayleigh (phase applied) + multiple scattering, RGB per texel */
  base: Float32Array;
  /** Mie in-scatter WITHOUT its phase function */
  mie: Float32Array;
  /** Cosine-weighted irradiance of the upper hemisphere */
  irradiance: Rgb;
}

export function createSkyTable(): SkyTable {
  return {
    sunAltDeg: NaN,
    base: new Float32Array(SKY_W * SKY_H * 3),
    mie: new Float32Array(SKY_W * SKY_H * 3),
    irradiance: [0, 0, 0],
  };
}

/** Mie phase (Cornette-Shanks). Must match skyShaders.ts */
export const MIE_G = 0.76;
export function miePhase(cos: number): number {
  const g = MIE_G;
  const k = (3 / (8 * Math.PI)) * ((1 - g * g) / (2 + g * g));
  return (k * (1 + cos * cos)) / (1 + g * g - 2 * g * cos) ** 1.5;
}

export function buildSkyTable(sunAltDeg: number, out: SkyTable): SkyTable {
  ensureTables();
  const alt = (sunAltDeg * Math.PI) / 180;
  const muS = Math.sin(alt);
  const sinS = Math.cos(alt);
  const r = R_GROUND + OBSERVER_ALT;
  const steps = 18;
  out.sunAltDeg = sunAltDeg;
  const irr: Rgb = [0, 0, 0];
  const rayK = 3 / (16 * Math.PI);
  let weightSum = 0;

  for (let j = 0; j < SKY_H; j++) {
    const el = (j / (SKY_H - 1)) ** 2 * (Math.PI / 2);
    const mu = Math.sin(el);
    const cosEl = Math.cos(el);
    const len = toSphereOut(r, mu, R_TOP);
    // Solid angle x cosine of this elevation ring
    const dEl = (((2 * j) / (SKY_H - 1) ** 2) || 0.3 / (SKY_H - 1) ** 2) * (Math.PI / 2);
    const w = mu * cosEl * dEl;
    for (let i = 0; i < SKY_W; i++) {
      const az = (i / (SKY_W - 1)) * Math.PI;
      const cosSun = mu * muS + cosEl * sinS * Math.cos(az);
      let tr = 1;
      let tg = 1;
      let tb = 1;
      const k = (j * SKY_W + i) * 3;
      const B = [0, 0, 0];
      const M = [0, 0, 0];
      const ray = rayK * (1 + cosSun * cosSun);
      let prev = 0;
      for (let s = 0; s < steps; s++) {
        const next = len * ((s + 1) / steps) ** 2.2;
        const t = (prev + next) * 0.5;
        const dt = next - prev;
        prev = next;
        const rs = Math.sqrt(r * r + t * t + 2 * r * t * mu);
        const hs = Math.max(0, rs - R_GROUND);
        const muSun = clamp((r * muS + t * cosSun) / rs, -1, 1);
        const dR = Math.exp(-hs / H_RAYLEIGH);
        const dM = Math.exp(-hs / H_MIE);
        const dO = Math.max(0, 1 - Math.abs(hs - 25) / 15);
        sunTransmittance(hs, muSun, _t);
        for (let c = 0; c < 3; c++) {
          const through = c === 0 ? tr : c === 1 ? tg : tb;
          const sR = BETA_R[c] * dR;
          const sM = BETA_M_SCA * dM;
          const ext = sR + BETA_M_EXT * dM + BETA_O3[c] * dO;
          const seg = Math.exp(-ext * dt);
          const integ = ext > 1e-9 ? (through * (1 - seg)) / ext : through * dt;
          B[c] += integ * (sR * ray * _t[c] + (sR + sM) * multiScatter(hs, muSun, c));
          M[c] += integ * sM * _t[c];
          if (c === 0) tr *= seg;
          else if (c === 1) tg *= seg;
          else tb *= seg;
        }
      }
      const pm = miePhase(cosSun);
      const wa = i === 0 || i === SKY_W - 1 ? 0.5 : 1;
      for (let c = 0; c < 3; c++) {
        out.base[k + c] = B[c];
        out.mie[k + c] = M[c];
        irr[c] += (B[c] + M[c] * Math.min(pm, 1.2)) * w * wa;
      }
      weightSum += w * wa;
    }
  }
  // Normalise the quadrature so a constant sky L gives PI * L
  for (let c = 0; c < 3; c++) out.irradiance[c] = (irr[c] / weightSum) * Math.PI;
  return out;
}

/** Radiance of the clear sky towards an elevation (rad, clamped at 0) and azimuth from the sun (rad) */
export function sampleSky(t: SkyTable, elevation: number, relAzimuth: number, out: Rgb): Rgb {
  const el = clamp(elevation, 0, Math.PI / 2);
  let az = Math.abs(relAzimuth) % (2 * Math.PI);
  if (az > Math.PI) az = 2 * Math.PI - az;
  const x = (az / Math.PI) * (SKY_W - 1);
  const y = Math.sqrt(el / (Math.PI / 2)) * (SKY_H - 1);
  const x0 = Math.min(SKY_W - 2, Math.floor(x));
  const y0 = Math.min(SKY_H - 2, Math.floor(y));
  const fx = x - x0;
  const fy = y - y0;
  const a = (y0 * SKY_W + x0) * 3;
  const b = a + SKY_W * 3;
  const alt = (t.sunAltDeg * Math.PI) / 180;
  const pm = Math.min(1.2, miePhase(Math.sin(el) * Math.sin(alt) + Math.cos(el) * Math.cos(alt) * Math.cos(az)));
  for (let c = 0; c < 3; c++) {
    const lerp2 = (arr: Float32Array) =>
      (arr[a + c] * (1 - fx) + arr[a + 3 + c] * fx) * (1 - fy) + (arr[b + c] * (1 - fx) + arr[b + 3 + c] * fx) * fy;
    out[c] = lerp2(t.base) + lerp2(t.mie) * pm;
  }
  return out;
}

export function luminance(c: readonly [number, number, number]): number {
  return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
}

// ---------------------------------------------------------------------------
// Exposed sky for a sun altitude
// ---------------------------------------------------------------------------

/**
 * Real daylight spans nine orders of magnitude between noon and night. The exposure below is a simple
 * eye-adaptation curve: it follows the total sky light with a power < 1, so dusk still reads as darker.
 */
export interface SkyState {
  /** Sky table in display (scene-linear) units, ready for the shader */
  table: SkyTable;
  exposure: number;
  /** Sky light relative to a high summer sun (physical, before exposure) */
  ratio: number;
}

const NOON_SKY_LIGHT = 0.068;
const NOON_EXPOSURE = 11;
const ADAPTATION = 0.75;
const MAX_EXPOSURE = 5000;

/** Cache nodes: 1 deg apart around the horizon, 3 deg apart higher up, nothing below astronomical dusk */
const MIN_ALT = -15;
const NODE_SPLIT = 12;
const nodeAlt = (i: number) => (i <= NODE_SPLIT - MIN_ALT ? MIN_ALT + i : NODE_SPLIT + (i - (NODE_SPLIT - MIN_ALT)) * 3);
const nodes: Array<SkyState | undefined> = [];

function skyNode(i: number): SkyState {
  let n = nodes[i];
  if (n) return n;
  const table = buildSkyTable(nodeAlt(i), createSkyTable());
  const ratio = Math.max(1e-9, luminance(table.irradiance) / NOON_SKY_LIGHT);
  const wanted = NOON_EXPOSURE * ratio ** -ADAPTATION;
  const exposure = 1 / (1 / wanted + 1 / MAX_EXPOSURE);
  for (let k = 0; k < table.base.length; k++) {
    table.base[k] *= exposure;
    table.mie[k] *= exposure;
  }
  for (let c = 0; c < 3; c++) table.irradiance[c] *= exposure;
  n = { table, exposure, ratio };
  nodes[i] = n;
  return n;
}

/** Exposed sky for any sun altitude, interpolated between cached nodes (cheap once both exist) */
export function getSkyState(sunAltDeg: number, out: SkyState): SkyState {
  const alt = clamp(sunAltDeg, MIN_ALT, 89);
  const split = NODE_SPLIT - MIN_ALT;
  const x = alt <= NODE_SPLIT ? alt - MIN_ALT : split + (alt - NODE_SPLIT) / 3;
  const i = Math.floor(x);
  const f = x - i;
  const a = skyNode(i);
  const b = f > 1e-4 ? skyNode(i + 1) : a;
  const t = out.table;
  t.sunAltDeg = alt;
  for (let k = 0; k < t.base.length; k++) {
    t.base[k] = a.table.base[k] + (b.table.base[k] - a.table.base[k]) * f;
    t.mie[k] = a.table.mie[k] + (b.table.mie[k] - a.table.mie[k]) * f;
  }
  for (let c = 0; c < 3; c++) t.irradiance[c] = a.table.irradiance[c] + (b.table.irradiance[c] - a.table.irradiance[c]) * f;
  out.exposure = a.exposure * (b.exposure / a.exposure) ** f;
  out.ratio = a.ratio * (b.ratio / a.ratio) ** f;
  return out;
}

export function createSkyState(): SkyState {
  return { table: createSkyTable(), exposure: 1, ratio: 1 };
}

/** Direct sunlight reaching altitude `h` km (ground: 0.15), relative to space */
export function directSun(h: number, sunAltDeg: number, out: Rgb): Rgb {
  ensureTables();
  return sunTransmittance(h, Math.sin((sunAltDeg * Math.PI) / 180), out);
}
