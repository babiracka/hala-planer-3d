import type { PackCar } from './packCar';

/** Drivable cars made out of the street traffic: models from scripts/build-civic-67.mjs, sizes printed by it, the rest by hand */
const CARS = {
  honda_civic_67: {
    name: 'Honda Civic 1967', short: 'Civic 67', width: 1.314, length: 3.206, height: 1.402, color: '#e8e4d6',
    hp: 45, gears: 4, engine: 'i2', rpm: 7000, tyre: { widthMm: 135, profile: 80, rimIn: 14 }, turnRadius: 4.2,
    // toGame() in scripts/assetto/lib/drive.mjs for 620 kg, 45 hp and 130 km/h; softer, on old narrow tyres
    drift: {
      drivetrain: 'FWD', maxSpeedOutside: 13.5, aeroDrag: 0.0007, maxSpeedInside: 6.5, maxReverseSpeed: 3.6, engineAccel: 5.4, brakeDecel: 11,
      maxSteerNormal: 0.6, maxSteerDrift: 0.76, frontStiffness: 5.2, rearStiffness: 4.7, frontGrip: 1.08, rearGrip: 1.17, throttleOversteer: 0.14,
      inertiaFactor: 0.74, rollFactor: 0.0085, pitchFactor: 0.0065, suspFreqHz: 1.5, suspZeta: 0.32, suspTravel: 0.07,
    },
    lights: {
      head: [[0.36, 0.6, 0.55, 0.79, 1.57, 1.61]],
      tail: [[0.47, 0.61, 0.81, 0.93, -1.52, -1.39], [0.5, 0.59, 0.59, 0.67, -1.58, -1.53]],
      stop: [[0.47, 0.61, 0.81, 0.93, -1.52, -1.39]],
    },
    cockpit: [0, 0, 0],
    // Right-hand drive, mirrors on the front wings
    mirror: [0.54, 0.672, 0.82, 0.945, 1.29, 1.36], wheel: [-0.211, 0.838, 0.332, 0.46], livery: false,
    dials: { speed: [-0.259, 0.893, 0.47, 0.2, 0.05], rpm: [-0.098, 0.893, 0.47, 0.2, 0.05] },
  },
} as const;

export type StreetCarKind = keyof typeof CARS;
export const STREET_CARS: Readonly<Record<StreetCarKind, PackCar>> = CARS as never;
export const STREET_CAR_KINDS = Object.keys(CARS) as StreetCarKind[];
