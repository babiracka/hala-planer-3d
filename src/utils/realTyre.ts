/**
 * Brush tyre of the realistic driving mode: carcass that bends, combined slip, friction that falls with sliding speed
 * and depends on temperature. The same code for asphalt and gravel, only the ground's numbers differ.
 */
export interface TyreParams {
  /** Rolling radius (m) */
  radius: number;
  /** Load the other numbers are given for (N) */
  fz0: number;
  /** Slip stiffness per newton of load: along (1/slip) and across (1/rad) */
  cLong: number;
  cLat: number;
  muPeak: number;
  /** Friction of a fully sliding tyre as a share of the peak */
  slideRatio: number;
  /** Sliding speed over which friction falls (m/s) */
  vFall: number;
  /** Friction lost per share of load above `fz0` */
  loadSens: number;
  /** Relaxation length (m) */
  relax: number;
  /** Half of the contact patch at `fz0` (m) */
  halfPatch: number;
  /** Best temperature (°C) */
  tempOpt: number;
}

/** Ground under one wheel */
export interface TyreGround {
  mu: number;
  /** 1 = sliding costs grip as on asphalt, 0 = not at all */
  fall: number;
  stiffness: number;
  /** Drag of a tyre digging in, per newton of load */
  plough: number;
}

export interface TyreState {
  /** Bend of the carcass (m) */
  ux: number;
  uy: number;
  temp: number;
}

/** Result of the last `stepTyre` (module scratch): forces along and across the wheel (N), aligning moment (N·m), 0..1 use of the grip */
export const TYRE_OUT = { fx: 0, fy: 0, mz: 0, use: 0 };

/** `vr`: speed of the tread, `vsx` / `vsy`: sliding speed of the contact patch over the ground (m/s) */
export function stepTyre(p: TyreParams, g: TyreGround, st: TyreState, vr: number, vsx: number, vsy: number, fz: number, dt: number): void {
  const out = TYRE_OUT;
  if (fz <= 1) {
    const k = Math.exp(-20 * dt);
    st.ux *= k;
    st.uy *= k;
    out.fx = out.fy = out.mz = out.use = 0;
    return;
  }
  // The carcass bends also when the car stands or the wheel is locked
  const decay = 1 + (Math.abs(vr) * dt) / p.relax;
  st.ux = (st.ux + vsx * dt) / decay;
  st.uy = (st.uy + vsy * dt) / decay;

  const vs = Math.hypot(vsx, vsy);
  const heat = (st.temp - p.tempOpt) / 100;
  const mu0 = p.muPeak * g.mu * Math.max(0.4, 1 - p.loadSens * (fz / p.fz0 - 1)) * Math.max(0.8, 1 - 0.25 * heat * heat);
  const limit = mu0 * fz;
  const cx = (p.cLong * g.stiffness * fz) / p.relax;
  const cy = (p.cLat * g.stiffness * fz) / p.relax;
  let tx = cx * st.ux;
  let ty = cy * st.uy;
  let psi = Math.hypot(tx, ty) / (3 * limit);
  if (psi > 1) {
    // Full slide: the carcass cannot bend any further
    st.ux /= psi;
    st.uy /= psi;
    tx /= psi;
    ty /= psi;
    psi = 1;
  }
  const muSlide = mu0 * (1 - (1 - p.slideRatio) * g.fall);
  const mu = muSlide + (mu0 - muSlide) * Math.exp((-vs * psi * psi) / p.vFall);
  const f = mu * fz * psi * (3 - 3 * psi + psi * psi);

  // Gripping: against the bend weighted by stiffness; sliding: against the bend itself
  const tn = Math.max(Math.hypot(tx, ty), 1e-9);
  const sn = Math.max(Math.hypot(st.ux, st.uy), 1e-9);
  const b = psi * psi;
  const dx = (tx / tn) * (1 - b) + (st.ux / sn) * b;
  const dy = (ty / tn) * (1 - b) + (st.uy / sn) * b;
  const dn = Math.max(Math.hypot(dx, dy), 1e-9);
  let fx = (-f * dx) / dn;
  let fy = (-f * dy) / dn;

  // Damping of the carcass near standstill, never beyond the grip
  const low = Math.max(0, 1 - Math.abs(vr) / 3) * (1 - psi);
  fx -= 2500 * low * vsx;
  fy -= 2500 * low * vsy;
  const n = Math.hypot(fx, fy);
  if (n > limit) {
    fx *= limit / n;
    fy *= limit / n;
  }

  const q = 1 - psi;
  out.mz = (-fy * p.halfPatch * Math.sqrt(fz / p.fz0) * q * q * q) / (3 * (1 - psi + (psi * psi) / 3));

  const work = 0.5 * Math.abs(fx * vsx + fy * vsy);
  st.temp += ((work - (40 + 6 * Math.abs(vr)) * (st.temp - 25)) / 1800) * dt;

  if (g.plough > 0 && vs > 1e-6) {
    const k = (g.plough * fz) / (vs + 3);
    fx -= k * vsx;
    fy -= k * vsy;
  }
  out.fx = fx;
  out.fy = fy;
  out.use = psi;
}
