import { CatalogItem, HALL, ObjectKind } from '../types';

export type DrivetrainType = 'RWD' | 'AWD' | 'FWD';
export type DrivingCameraView = 'cockpit' | 'chase';

export interface CarDriftSpec {
  drivetrain: DrivetrainType;
  /** Top forward speed outside on the Smardzów yard (m/s) */
  maxSpeedOutside: number;
  /** Top forward speed inside the hall (m/s) */
  maxSpeedInside: number;
  /** Max reverse speed (m/s, positive magnitude) */
  maxReverseSpeed: number;
  /** Forward engine acceleration (m/s^2) */
  engineAccel: number;
  /** Service brake deceleration (m/s^2) */
  brakeDecel: number;
  /** Max steering angle in normal driving (rad) */
  maxSteerNormal: number;
  /** Max steering angle when drifting / counter-steering (rad) */
  maxSteerDrift: number;
  /** Front tire cornering stiffness */
  frontStiffness: number;
  /** Rear tire cornering stiffness */
  rearStiffness: number;
  /** Peak front lateral grip multiplier */
  frontGrip: number;
  /** Peak rear lateral grip multiplier (lower = easier oversteer) */
  rearGrip: number;
  /** How much full throttle reduces rear lateral grip (0..1) */
  throttleOversteer: number;
  /** Rotational inertia factor (lower = snappier yaw initiation) */
  inertiaFactor: number;
  /** Body roll multiplier (rad per m/s^2 lateral accel) */
  rollFactor: number;
  /** Body pitch multiplier (rad per m/s^2 longitudinal accel) */
  pitchFactor: number;
}

export const CAR_DRIFT_SPECS: Record<ObjectKind, CarDriftSpec> = {
  // RWD Drift Kings
  bmw_e46_coupe: {
    drivetrain: 'RWD',
    maxSpeedOutside: 18.5, // ~67 km/h
    maxSpeedInside: 7.4,
    maxReverseSpeed: 4.2,
    engineAccel: 8.4,
    brakeDecel: 13.0,
    maxSteerNormal: 0.58,
    maxSteerDrift: 0.84, // ~48 deg angle kit feel
    frontStiffness: 5.4,
    rearStiffness: 4.5,
    frontGrip: 1.18,
    rearGrip: 0.92,
    throttleOversteer: 0.54,
    inertiaFactor: 0.92,
    rollFactor: 0.0062,
    pitchFactor: 0.0046,
  },
  bmw_e46_compact: {
    drivetrain: 'RWD',
    maxSpeedOutside: 17.8, // ~64 km/h
    maxSpeedInside: 7.2,
    maxReverseSpeed: 4.0,
    engineAccel: 8.1,
    brakeDecel: 13.0,
    maxSteerNormal: 0.6,
    maxSteerDrift: 0.85,
    frontStiffness: 5.5,
    rearStiffness: 4.3,
    frontGrip: 1.16,
    rearGrip: 0.88,
    throttleOversteer: 0.58,
    inertiaFactor: 0.84, // Short overhang -> eager tail!
    rollFactor: 0.0066,
    pitchFactor: 0.0048,
  },
  mazda_mx5_nb: {
    drivetrain: 'RWD',
    maxSpeedOutside: 17.5, // ~63 km/h
    maxSpeedInside: 7.2,
    maxReverseSpeed: 4.0,
    engineAccel: 8.3,
    brakeDecel: 13.5,
    maxSteerNormal: 0.62,
    maxSteerDrift: 0.86,
    frontStiffness: 5.8,
    rearStiffness: 4.6,
    frontGrip: 1.22,
    rearGrip: 0.9,
    throttleOversteer: 0.55,
    inertiaFactor: 0.78, // Lightweight roadster -> ultra-snappy transitions!
    rollFactor: 0.0054,
    pitchFactor: 0.0042,
  },
  // AWD Rally Powerslider
  subaru_forester_mk2: {
    drivetrain: 'AWD',
    maxSpeedOutside: 18.0, // ~65 km/h
    maxSpeedInside: 7.2,
    maxReverseSpeed: 4.0,
    engineAccel: 9.0, // Strong AWD launch & pull out of drifts
    brakeDecel: 12.5,
    maxSteerNormal: 0.58,
    maxSteerDrift: 0.8,
    frontStiffness: 5.2,
    rearStiffness: 4.7,
    frontGrip: 1.15,
    rearGrip: 0.96,
    throttleOversteer: 0.44,
    inertiaFactor: 0.98,
    rollFactor: 0.0082, // Taller SUV body roll
    pitchFactor: 0.0058,
  },
  // FWD Handbrake Sliders
  mini_cooper_2000: {
    drivetrain: 'FWD',
    maxSpeedOutside: 16.5, // ~59 km/h
    maxSpeedInside: 6.8,
    maxReverseSpeed: 3.8,
    engineAccel: 7.6,
    brakeDecel: 13.5,
    maxSteerNormal: 0.64,
    maxSteerDrift: 0.76,
    frontStiffness: 5.9,
    rearStiffness: 4.9,
    frontGrip: 1.22,
    rearGrip: 1.02,
    throttleOversteer: 0.16, // FWD needs handbrake / flick to kick rear out
    inertiaFactor: 0.82,
    rollFactor: 0.0052,
    pitchFactor: 0.0044,
  },
  nissan_cube: {
    drivetrain: 'FWD',
    maxSpeedOutside: 14.8, // ~53 km/h
    maxSpeedInside: 6.4,
    maxReverseSpeed: 3.6,
    engineAccel: 6.5,
    brakeDecel: 11.8,
    maxSteerNormal: 0.6,
    maxSteerDrift: 0.74,
    frontStiffness: 4.8,
    rearStiffness: 4.4,
    frontGrip: 1.1,
    rearGrip: 0.98,
    throttleOversteer: 0.18,
    inertiaFactor: 0.95,
    rollFactor: 0.0105, // Tall boxy body lean!
    pitchFactor: 0.0068,
  },
  // Fallback entries for non-car kinds & broken Trabant
  trabant: {
    drivetrain: 'FWD',
    maxSpeedOutside: 0,
    maxSpeedInside: 0,
    maxReverseSpeed: 0,
    engineAccel: 0,
    brakeDecel: 10,
    maxSteerNormal: 0.56,
    maxSteerDrift: 0.56,
    frontStiffness: 4.5,
    rearStiffness: 4.5,
    frontGrip: 1,
    rearGrip: 1,
    throttleOversteer: 0,
    inertiaFactor: 1,
    rollFactor: 0.008,
    pitchFactor: 0.006,
  },
  ravaglioli_kps32: getDefaultDriftSpec(),
  workbench: getDefaultDriftSpec(),
  tool_cabinet: getDefaultDriftSpec(),
  tire_rack: getDefaultDriftSpec(),
  tire_rack_tv: getDefaultDriftSpec(),
  parts_rack_bay: getDefaultDriftSpec(),
  compressor: getDefaultDriftSpec(),
  rubber_mat: getDefaultDriftSpec(),
  office_desk: getDefaultDriftSpec(),
  sofa: getDefaultDriftSpec(),
  bhp_lockers: getDefaultDriftSpec(),
  milling_machine: getDefaultDriftSpec(),
};

function getDefaultDriftSpec(): CarDriftSpec {
  return {
    drivetrain: 'RWD',
    maxSpeedOutside: 16.0,
    maxSpeedInside: 6.8,
    maxReverseSpeed: 3.8,
    engineAccel: 7.5,
    brakeDecel: 12.0,
    maxSteerNormal: 0.58,
    maxSteerDrift: 0.8,
    frontStiffness: 5.2,
    rearStiffness: 4.5,
    frontGrip: 1.15,
    rearGrip: 0.94,
    throttleOversteer: 0.45,
    inertiaFactor: 0.92,
    rollFactor: 0.0065,
    pitchFactor: 0.005,
  };
}

export interface DriftInput {
  throttle: number; // 0 or 1 (W / ArrowUp)
  brakeRev: number; // 0 or 1 (S / ArrowDown)
  steerLeft: number; // 0 or 1 (A / ArrowLeft)
  steerRight: number; // 0 or 1 (D / ArrowRight)
  handbrake: number; // 0 or 1 (Space)
  clutchKick: number; // 0 or 1 (Shift)
}

export interface DriftCarState {
  carId: string | null;
  x: number;
  z: number;
  rotY: number;
  /** World-space velocity (m/s) */
  vx: number;
  vz: number;
  /** Signed forward speed along car's local +Z axis (m/s) */
  vFwd: number;
  /** Signed lateral velocity along car's local +X (left) axis (m/s) */
  vLat: number;
  /** Angular velocity around Y axis (rad/s, positive = left turn) */
  yawRate: number;
  /** Front wheel steering angle (rad, positive = left) */
  steer: number;
  /** Smooth chassis roll angle (rad) */
  bodyRoll: number;
  /** Smooth chassis pitch angle (rad) */
  bodyPitch: number;
  /** Current slip angle magnitude (degrees) */
  slipAngleDeg: number;
  /** Signed slip angle (radians, velocity direction minus heading) */
  slipAngleRad: number;
  /** Rear wheel slip intensity [0..1] for skid marks & smoke */
  rearWheelSlip: number;
  /** Front wheel slip intensity [0..1] (AWD smoke / lockup) */
  frontWheelSlip: number;
  /** True when actively sustaining a drift */
  isDrifting: boolean;
  /** Active drift combo points */
  driftScore: number;
  /** Best single-drift score in current driving session */
  bestDriftScore: number;
  /** Grace timer (s) allowing smooth drift transitions (manji / S-bends) without resetting combo */
  driftGraceTimer: number;
  /** True when touching a wall/obstacle */
  colliding: boolean;
}

export function createInitialDriftState(
  carId: string | null = null,
  x = 0,
  z = 0,
  rotY = 0
): DriftCarState {
  return {
    carId,
    x,
    z,
    rotY,
    vx: 0,
    vz: 0,
    vFwd: 0,
    vLat: 0,
    yawRate: 0,
    steer: 0,
    bodyRoll: 0,
    bodyPitch: 0,
    slipAngleDeg: 0,
    slipAngleRad: 0,
    rearWheelSlip: 0,
    frontWheelSlip: 0,
    isDrifting: false,
    driftScore: 0,
    bestDriftScore: 0,
    driftGraceTimer: 0,
    colliding: false,
  };
}

/** Shared live data channel from 60 FPS physics loop to 3D DriftEffects (zero React re-renders) */
export interface DriftFxFrameData {
  active: boolean;
  carX: number;
  carZ: number;
  rotY: number;
  vx: number;
  vz: number;
  speed: number;
  rearWheelSlip: number;
  frontWheelSlip: number;
  carWidth: number;
  carLength: number;
  drivetrain: DrivetrainType;
}

export function isPositionInsideHall(x: number, z: number): boolean {
  return x >= -0.35 && x <= HALL.LENGTH + 0.35 && z >= -0.35 && z <= HALL.WIDTH + 0.35;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Step 2D slip-angle drift physics with 4 substeps per frame for rock-solid stability.
 * Seamlessly blends crisp Ackermann parking kinematics at low speed with realistic
 * RWD/AWD/FWD oversteer, handbrake initiation, clutch-kick wheelspin, and caster
 * self-aligning counter-steer at driving speeds.
 */
export function stepDriftPhysics(
  ds: DriftCarState,
  input: DriftInput,
  carSpec: CatalogItem,
  driftSpec: CarDriftSpec,
  dt: number,
  checkCollision: (nx: number, nz: number, nRotY: number) => boolean
): void {
  const insideHall = isPositionInsideHall(ds.x, ds.z);
  // Polished epoxy workshop floor is slightly slicker than outdoor rough concrete -> easier low-speed slides!
  const surfaceGrip = insideHall ? 0.86 : 1.0;
  const maxFwd = insideHall ? driftSpec.maxSpeedInside : driftSpec.maxSpeedOutside;
  const maxRev = insideHall ? Math.min(3.0, driftSpec.maxReverseSpeed) : driftSpec.maxReverseSpeed;

  const wheelbase = carSpec.length * 0.62;
  const lf = wheelbase * 0.48; // Front axle distance from CG
  const lr = wheelbase * 0.52; // Rear axle distance from CG

  const steerInput = input.steerLeft - input.steerRight; // +1 left, -1 right
  const totalSpeed = Math.hypot(ds.vx, ds.vz);

  // Determine current steering lock limit (wider lock when drifting for smooth keyboard counter-steer)
  const driftBlend = clamp((ds.slipAngleDeg - 8) / 20, 0, 1);
  const maxSteer =
    driftSpec.maxSteerNormal + (driftSpec.maxSteerDrift - driftSpec.maxSteerNormal) * driftBlend;

  // Update steering angle with natural front-wheel caster self-alignment during a drift
  const velSlipAngle = totalSpeed > 1.2 ? Math.atan2(ds.vLat, Math.max(Math.abs(ds.vFwd), 0.6)) : 0;
  if (steerInput !== 0) {
    // Faster steering response when counter-steering into a slide
    const isCounterSteering =
      Math.abs(ds.vLat) > 0.8 && Math.sign(steerInput) === Math.sign(ds.vLat);
    const steerRate = isCounterSteering ? 4.4 : 2.9;
    ds.steer = clamp(ds.steer + steerInput * steerRate * dt, -maxSteer, maxSteer);
  } else if (totalSpeed > 0.15) {
    // Caster self-aligning torque: when sliding forward, front wheels gently track the slide direction
    const casterTarget =
      ds.vFwd > 1.5 ? clamp(velSlipAngle * 0.68, -maxSteer * 0.88, maxSteer * 0.88) : 0;
    const alignRate = ds.isDrifting ? 4.2 : 2.8;
    const diff = casterTarget - ds.steer;
    const maxDelta = alignRate * dt;
    if (Math.abs(diff) <= maxDelta) ds.steer = casterTarget;
    else ds.steer += Math.sign(diff) * maxDelta;
  }

  const SUBSTEPS = 4;
  const subDt = dt / SUBSTEPS;

  let accumLatAccel = 0;
  let accumLongAccel = 0;
  let hitAnyWall = false;

  for (let step = 0; step < SUBSTEPS; step++) {
    const fx = Math.sin(ds.rotY);
    const fz = Math.cos(ds.rotY);
    const lx = Math.cos(ds.rotY);
    const lz = -Math.sin(ds.rotY);

    let vFwd = ds.vx * fx + ds.vz * fz;
    let vLat = ds.vx * lx + ds.vz * lz;
    let omega = ds.yawRate;

    const speedMag = Math.hypot(vFwd, vLat);
    const prevVFwd = vFwd;
    const prevVLat = vLat;

    // === 1. LONGITUDINAL FORCES (Throttle, Clutch-Kick, Braking, Handbrake, Drag) ===
    let accelFwd = 0;
    const clutchBoost = input.clutchKick && input.throttle ? 1.38 : 1.0;

    if (input.throttle) {
      if (vFwd < -0.25) {
        // Braking from reverse
        accelFwd = driftSpec.brakeDecel;
      } else {
        // Progressive torque curve (stronger launch / mid-range punch for drifting)
        const speedRatio = clamp(vFwd / Math.max(maxFwd, 0.1), 0, 1.15);
        const torqueScale = clamp(1.18 - 0.68 * speedRatio * speedRatio, 0.12, 1.18);
        accelFwd = driftSpec.engineAccel * torqueScale * clutchBoost;
        // Slight extra push when drifting in RWD/AWD so you can power through long corners
        if (ds.isDrifting && driftSpec.drivetrain !== 'FWD' && vFwd < maxFwd * 0.88) {
          accelFwd *= 1.12;
        }
      }
    } else if (input.brakeRev) {
      if (vFwd > 0.25) {
        // Service brakes (all 4 wheels)
        accelFwd = -driftSpec.brakeDecel;
      } else {
        // Reverse gear
        const revRatio = clamp(-vFwd / Math.max(maxRev, 0.1), 0, 1.1);
        accelFwd = -4.2 * clamp(1 - revRatio, 0, 1);
      }
    } else {
      // Engine braking + rolling resistance
      if (Math.abs(vFwd) > 0.04) {
        accelFwd = -Math.sign(vFwd) * (1.85 + 0.045 * Math.abs(vFwd));
      } else {
        vFwd = 0;
      }
    }

    // Handbrake longitudinal drag: locks rear wheels (slows car moderately, doesn't dead-stop at speed!)
    if (input.handbrake) {
      if (speedMag < 1.2 && !input.throttle) {
        // At parking speed without gas, handbrake holds car firmly stopped
        vFwd *= Math.max(0, 1 - 14 * subDt);
        vLat *= Math.max(0, 1 - 14 * subDt);
        omega *= Math.max(0, 1 - 14 * subDt);
      } else {
        // At driving speed, handbrake scrubs moderate speed while swinging the tail
        const hbDrag = input.throttle ? 1.9 : 4.8;
        accelFwd -= Math.sign(vFwd || 1) * hbDrag;
      }
    }

    // Aerodynamic + tire scrub drag during heavy sideways drift (realistic speed bleed unless on throttle)
    if (Math.abs(vLat) > 0.6 && !input.throttle) {
      accelFwd -= Math.sign(vFwd) * Math.min(2.6, Math.abs(vLat) * 0.35);
    }

    vFwd += accelFwd * subDt;
    vFwd = clamp(vFwd, -maxRev, maxFwd * (input.clutchKick ? 1.08 : 1.0));

    // === 2. LATERAL & YAW DYNAMICS (Hybrid Low-Speed Ackermann + High-Speed Slip-Angle Drift) ===
    const g = 9.81;

    // Dynamic blend: 0 at < 0.8 m/s (crisp parking), 1 at > 2.6 m/s (full drift physics)
    const dynamicBlend =
      vFwd >= -0.05 ? clamp((speedMag - 0.8) / 1.8, 0, 1) : 0;

    // Low-speed / reverse kinematic Ackermann yaw rate
    const kinematicOmega =
      Math.abs(vFwd) > 0.01 ? (vFwd / wheelbase) * Math.tan(ds.steer) : 0;

    if (dynamicBlend < 0.01) {
      // Pure crisp parking & reversing mode
      omega = kinematicOmega;
      vLat *= Math.max(0, 1 - 18 * subDt);
      if (Math.abs(vLat) < 0.01) vLat = 0;
    } else {
      // Full 2D Bicycle Slip-Angle Physics!
      const vDenom = Math.max(Math.abs(vFwd), 2.0);
      const slipFront = ds.steer - Math.atan2(vLat + omega * lf, vDenom);
      const slipRear = -Math.atan2(vLat - omega * lr, vDenom);

      // Compute dynamic rear grip reduction from:
      // 1) Handbrake (locks rear wheels -> massive drop in lateral grip!)
      // 2) Throttle oversteer (RWD/AWD friction circle: spinning rear wheels lose lateral grip!)
      // 3) Clutch-kick (Shift: sudden torque spike breaks rear traction immediately!)
      let rearGripMult = driftSpec.rearGrip * surfaceGrip;
      let frontGripMult = driftSpec.frontGrip * surfaceGrip;

      if (input.handbrake) {
        rearGripMult *= 0.24; // Tail snaps out cleanly on Space!
      }

      if (input.throttle) {
        const steerDemand = Math.abs(ds.steer) / Math.max(maxSteer, 0.1);
        const alreadySliding = clamp(Math.abs(vLat) / 2.2, 0, 1);
        const powerFactor = clamp(0.35 + 0.65 * Math.max(steerDemand, alreadySliding), 0, 1);
        const kickMult = input.clutchKick ? 1.48 : 1.0;

        if (driftSpec.drivetrain === 'RWD') {
          const loss = clamp(driftSpec.throttleOversteer * powerFactor * kickMult, 0, 0.72);
          rearGripMult *= 1 - loss;
        } else if (driftSpec.drivetrain === 'AWD') {
          const rearLoss = clamp(driftSpec.throttleOversteer * powerFactor * kickMult, 0, 0.62);
          rearGripMult *= 1 - rearLoss;
          frontGripMult *= 1 - rearLoss * 0.35; // 4-wheel rally drift!
        } else {
          // FWD: heavy throttle slightly understeers front unless handbrake is pulled
          frontGripMult *= 1 - 0.16 * powerFactor * (input.clutchKick ? 1.3 : 1.0);
        }
      }

      // Smooth Pacejka-like saturating lateral tire force (per unit mass, m/s^2)
      // Max lateral accel around grip * 1.15 * g (~10-12 m/s^2 on dry concrete)
      const peakFrontLat = frontGripMult * g * 1.15;
      const peakRearLat = rearGripMult * g * 1.15;

      const fyFront = peakFrontLat * Math.tanh(driftSpec.frontStiffness * slipFront);
      const fyRear = peakRearLat * Math.tanh(driftSpec.rearStiffness * slipRear);

      // Total lateral acceleration in car body frame (including centripetal term -vFwd * omega!)
      // Derivation: d(v_world)/dt = d(vFwd*F + vLat*L)/dt
      // Since dF/dt = omega*L and dL/dt = -omega*F:
      // a_fwd = dvFwd/dt - omega * vLat
      // a_lat = dvLat/dt + omega * vFwd
      // Therefore: dvLat/dt = a_lat_tires - omega * vFwd
      // Weight split 50/50 -> average lateral force (fyFront + fyRear) * 0.5
      let latAccelTires = (fyFront + fyRear) * 0.5;

      // Angular acceleration: torque = (lf * fyFront - lr * fyRear) / I_norm
      // Normalized moment of inertia I_norm ~ lf * lr * inertiaFactor * 1.35
      const invInertia = 1 / (lf * lr * driftSpec.inertiaFactor * 1.45);
      let yawAccel = (lf * fyFront - lr * fyRear) * 0.55 * invInertia;

      // Handbrake / Clutch-kick initiation assist when steering at speed (crisp keyboard flick!)
      if ((input.handbrake || (input.clutchKick && input.throttle && driftSpec.drivetrain !== 'FWD')) && Math.abs(steerInput) > 0 && speedMag > 2.2) {
        const kickStrength = input.handbrake ? 4.8 : 3.4;
        yawAccel += steerInput * kickStrength;
      }

      // RWD / AWD Donut capability at low-medium speed when full lock + full throttle (+ clutch kick)
      if (
        driftSpec.drivetrain !== 'FWD' &&
        input.throttle &&
        Math.abs(steerInput) > 0 &&
        speedMag > 1.2 &&
        speedMag < 7.5
      ) {
        const donutBoost = input.clutchKick ? 3.8 : 1.45;
        yawAccel += steerInput * donutBoost;
      }

      // Spin-out grace / angular damping so keyboard drifting holds glorious 35°-58° angles cleanly
      const currentSlipAbs = Math.abs(Math.atan2(vLat, Math.max(Math.abs(vFwd), 0.5)));
      const yawDamping = currentSlipAbs > 0.92 ? 4.6 : 1.65;
      yawAccel -= omega * yawDamping;

      // Integrate dynamic state
      const dynVLat = vLat + (latAccelTires - omega * vFwd) * subDt;
      const dynOmega = clamp(omega + yawAccel * subDt, -3.6, 3.6);

      // Blend smoothly from low-speed kinematic to high-speed dynamic
      vLat = dynVLat * dynamicBlend + vLat * (1 - dynamicBlend) * Math.max(0, 1 - 12 * subDt);
      omega = dynOmega * dynamicBlend + kinematicOmega * (1 - dynamicBlend);

      // Keep longitudinal centrifugal coupling gentle so speed stays predictable in tight drifts
      vFwd += omega * vLat * 0.22 * subDt;
      vFwd = clamp(vFwd, -maxRev, maxFwd * (input.clutchKick ? 1.08 : 1.0));
    }

    // Reconstruct world-space velocity & propose next pose
    const nextRotY = ds.rotY + omega * subDt;
    const nfx = Math.sin(nextRotY);
    const nfz = Math.cos(nextRotY);
    const nlx = Math.cos(nextRotY);
    const nlz = -Math.sin(nextRotY);

    const nextVx = vFwd * nfx + vLat * nlx;
    const nextVz = vFwd * nfz + vLat * nlz;

    const nextX = ds.x + nextVx * subDt;
    const nextZ = ds.z + nextVz * subDt;

    // === 3. COLLISION CHECK WITH SMOOTH WALL-SLIDING FALLBACK ===
    if (Math.hypot(nextX - ds.x, nextZ - ds.z) > 1e-5 || Math.abs(nextRotY - ds.rotY) > 1e-5) {
      if (!checkCollision(nextX, nextZ, nextRotY)) {
        ds.x = nextX;
        ds.z = nextZ;
        ds.rotY = nextRotY;
        ds.vx = nextVx;
        ds.vz = nextVz;
        ds.yawRate = omega;
      } else {
        hitAnyWall = true;
        // Try sliding along X or Z independently so drifting near walls doesn't hard-lock the car!
        if (!checkCollision(nextX, ds.z, ds.rotY)) {
          ds.x = nextX;
          ds.vx = nextVx * 0.6;
          ds.vz = 0;
          ds.yawRate *= 0.25;
        } else if (!checkCollision(ds.x, nextZ, ds.rotY)) {
          ds.z = nextZ;
          ds.vx = 0;
          ds.vz = nextVz * 0.6;
          ds.yawRate *= 0.25;
        } else if (!checkCollision(ds.x, ds.z, nextRotY)) {
          ds.rotY = nextRotY;
          ds.vx *= 0.2;
          ds.vz *= 0.2;
          ds.yawRate = omega * 0.4;
        } else {
          // Hard impact: stop cleanly
          ds.vx = 0;
          ds.vz = 0;
          ds.yawRate = 0;
        }
      }
    }

    accumLongAccel += (vFwd - prevVFwd) / subDt;
    accumLatAccel += ((vLat - prevVLat) / subDt + omega * vFwd);
  }

  // Recompute final car-frame velocity & telemetry metrics
  const fx = Math.sin(ds.rotY);
  const fz = Math.cos(ds.rotY);
  const lx = Math.cos(ds.rotY);
  const lz = -Math.sin(ds.rotY);
  ds.vFwd = ds.vx * fx + ds.vz * fz;
  ds.vLat = ds.vx * lx + ds.vz * lz;
  ds.colliding = hitAnyWall;

  const finalSpeed = Math.hypot(ds.vx, ds.vz);
  const slipRad =
    finalSpeed > 1.0 && ds.vFwd > -0.2
      ? Math.atan2(ds.vLat, Math.max(Math.abs(ds.vFwd), 0.35))
      : 0;
  ds.slipAngleRad = slipRad;
  ds.slipAngleDeg = Math.abs(slipRad) * (180 / Math.PI);

  // Rear & front wheel slip intensities (0..1) for tire smoke & rubber skid marks
  const lateralSlideNorm = clamp((Math.abs(ds.vLat) - 0.65) / 3.4, 0, 1);
  const handbrakeSlide = input.handbrake && finalSpeed > 1.6 ? 0.88 : 0;
  const wheelspinBurnout =
    input.throttle &&
    driftSpec.drivetrain !== 'FWD' &&
    (input.clutchKick || (Math.abs(ds.steer) > 0.32 && finalSpeed > 2.5))
      ? input.clutchKick
        ? 0.85
        : 0.45
      : 0;

  ds.rearWheelSlip = clamp(
    Math.max(lateralSlideNorm, handbrakeSlide, wheelspinBurnout * clamp(finalSpeed / 3.0, 0.35, 1)),
    0,
    1
  );
  ds.frontWheelSlip = clamp(
    driftSpec.drivetrain === 'AWD'
      ? ds.rearWheelSlip * 0.72
      : lateralSlideNorm * 0.45,
    0,
    1
  );

  // Active drift state & drift score accumulation
  const activelySliding =
    finalSpeed > 2.4 && ds.vFwd > 0.3 && ds.slipAngleDeg >= 11 && Math.abs(ds.vLat) > 0.75;

  if (activelySliding) {
    ds.isDrifting = true;
    ds.driftGraceTimer = 0.85; // Keep combo alive during S-curve transitions!
    // Points scale with slip angle and speed
    const angleMult = clamp(ds.slipAngleDeg / 25, 0.5, 2.4);
    const speedMult = clamp(finalSpeed / 7.5, 0.5, 2.2);
    ds.driftScore += Math.round(140 * angleMult * speedMult * dt);
    if (ds.driftScore > ds.bestDriftScore) {
      ds.bestDriftScore = ds.driftScore;
    }
  } else {
    ds.isDrifting = false;
    if (ds.colliding) {
      // Hitting a wall ends the current combo
      ds.driftGraceTimer = 0;
      ds.driftScore = 0;
    } else if (ds.driftGraceTimer > 0) {
      ds.driftGraceTimer = Math.max(0, ds.driftGraceTimer - dt);
      if (ds.driftGraceTimer === 0) {
        ds.driftScore = 0;
      }
    }
  }

  // Smooth suspension body roll & pitch (for realistic visual tilt in chase & cockpit view)
  const avgLatAccel = accumLatAccel / SUBSTEPS;
  const avgLongAccel = accumLongAccel / SUBSTEPS;
  // Positive latAccel (turning left) leans roof outward to the right (-X => positive Z roll)
  const targetRoll = clamp(avgLatAccel * driftSpec.rollFactor, -0.095, 0.095);
  // Positive accel squats rear (nose lifts -> negative X pitch around +X left axis)
  const targetPitch = clamp(-avgLongAccel * driftSpec.pitchFactor, -0.055, 0.055);
  const suspLerp = Math.min(1, dt * 10);
  ds.bodyRoll += (targetRoll - ds.bodyRoll) * suspLerp;
  ds.bodyPitch += (targetPitch - ds.bodyPitch) * suspLerp;
}
