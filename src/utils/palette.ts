/**
 * One palette for artificial light, emissive glows and the picture grade.
 *
 * The physical sky, sun and moon (atmosphere.ts, dayCycle.ts) keep their own colours. Everything a
 * person made - hall lamps, street lamps, car lights, lit windows and doorways - and the post-processing
 * look (bloom, vignette) come from here, so the whole scene reads as one picture.
 *
 * Hex tokens are sRGB strings (THREE.Color, canvas, materials); `*_RGB` are scene-linear values for
 * shaders and light uniforms; `GRADING` is shared by the plain 3D mode and Ray Tracing.
 */

/** Warm interior light behind windows, glass doors and shop fronts */
export const GLOW = {
  /** Strongest lit interior, shop fronts, floodlights behind glass */
  bright: '#ffe2b0',
  /** Everyday warm window light */
  warm: '#ffd08a',
  /** Deeper amber: doorways, cellars, old sodium interiors */
  amber: '#ffc070',
  /** Neutral white: LEDs, signs, modern interiors */
  white: '#ffffff',
  /** Red neon signs */
  red: '#ff2a18',
} as const;

export const PALETTE = {
  /** Cool LED tubes over the hall floor */
  hallLampCool: '#f2f6ff',
  /** Gate floodlight when the gate stands open */
  hallLampWarm: '#ffe9cc',

  /** Yard and street lamps */
  lampPool: '#ffc98a',
  lampGlow: '#ffe2b0',
  lampHalo: '#fff4dc',
  lampBeam: '#fff1d6',

  /** Street lamp heads by kind (see city/lampFormat.ts): sodium, neutral LED, old halogen */
  streetSodium: '#ffb868',
  streetNeutral: '#ffe0b4',
  streetHalogen: '#ffb055',
} as const;

/** Linear colour x strength straight below the street lamp, by kind: sodium, neutral LED, old halogen */
export const STREET_LAMP_RGB: ReadonlyArray<readonly [number, number, number]> = [
  [6.2, 3.3, 1.15],
  [6.2, 4.7, 3.0],
  [4.6, 2.2, 0.62],
];

/** Yard wall lamps: linear colour x strength, and their glowing head */
export const YARD_LAMP_RGB = [4.6, 3.0, 1.6] as const;
export const YARD_HEAD_RGB = [1, 0.86, 0.62] as const;

/** Car lamps in linear RGB: headlight (times night/flash), twilight tail, braking, reversing */
export const CAR_LAMP_RGB = {
  head: [2.2, 2.05, 1.75],
  tail: [0.27, 0.008, 0.004],
  brake: [2, 0.1, 0.045],
  reverse: [1.3, 1.25, 1.15],
} as const;

/** Post-processing look: subtle bloom on bright objects and a gentle vignette */
export const GRADING = {
  bloom: {
    strength: 0.3,
    radius: 0.55,
    /** Luminance in linear HDR the picture has to pass to glow; the white ceiling of the hall needs more */
    threshold: 1.2,
    hallThreshold: 2,
  },
  vignette: {
    /** How far the corners darken (0..1) */
    strength: 0.26,
    /** Distance from the centre (0..1, corner = 1.41) where the falloff starts */
    start: 0.45,
    /** Distance where the falloff is complete */
    end: 1.15,
    /** The corners lean cool: display-space RGB multiplier */
    tint: [0.84, 0.88, 0.96] as const,
  },
} as const;
