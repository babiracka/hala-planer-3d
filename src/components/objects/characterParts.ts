import * as THREE from 'three';

/**
 * Body-part geometries shared by every procedural person in the scene (Pan Janek and the
 * multiplayer player avatars), so they share one rounded style and one set of GPU buffers.
 * Sizes are Pan Janek's: ~1.78 m tall, hips at 0.78 m, shoulders at 1.32 m, head pivot 1.46 m.
 * Create once at module level; never dispose (they live for the whole session).
 */
export const CHAR_GEO = {
  // Legs (pivot at the hip, parts hang below it)
  thigh: new THREE.CapsuleGeometry(0.102, 0.24, 8, 16),
  calf: new THREE.CapsuleGeometry(0.09, 0.24, 8, 16),
  cuffRing: new THREE.TorusGeometry(0.088, 0.022, 10, 18),
  cuffBand: new THREE.CylinderGeometry(0.094, 0.094, 0.055, 16),
  bootShaft: new THREE.CylinderGeometry(0.078, 0.084, 0.1, 14),
  bootToe: new THREE.CapsuleGeometry(0.062, 0.1, 8, 14),
  bootSole: new THREE.CapsuleGeometry(0.068, 0.125, 6, 14),

  // Torso
  hips: new THREE.SphereGeometry(0.21, 18, 14),
  chest: new THREE.CapsuleGeometry(0.205, 0.18, 10, 18),
  belly: new THREE.SphereGeometry(0.215, 18, 14),

  // Arms (pivot at the shoulder)
  shoulder: new THREE.SphereGeometry(0.082, 14, 12),
  upperArm: new THREE.CapsuleGeometry(0.068, 0.16, 8, 14),
  forearm: new THREE.CapsuleGeometry(0.056, 0.16, 8, 14),
  forearmShort: new THREE.CapsuleGeometry(0.056, 0.15, 8, 14),
  hand: new THREE.SphereGeometry(0.048, 12, 10),

  // Head (pivot at the base of the neck)
  neck: new THREE.CylinderGeometry(0.072, 0.088, 0.1, 14),
  head: new THREE.SphereGeometry(0.136, 20, 16),
  cheek: new THREE.SphereGeometry(0.042, 12, 10),
  chin: new THREE.SphereGeometry(0.068, 14, 12),
  ear: new THREE.SphereGeometry(0.032, 10, 10),
  hairBack: new THREE.SphereGeometry(0.124, 16, 14),
  hairSide: new THREE.SphereGeometry(0.034, 10, 10),
  nose: new THREE.SphereGeometry(0.025, 12, 10),
  eyeWhite: new THREE.SphereGeometry(0.017, 10, 10),
  pupil: new THREE.SphereGeometry(0.01, 10, 10),
  eyebrow: new THREE.CapsuleGeometry(0.008, 0.03, 6, 8),

  // Baseball cap
  capDome: new THREE.SphereGeometry(0.142, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56),
  capBrim: new THREE.SphereGeometry(0.105, 16, 10),
  capButton: new THREE.SphereGeometry(0.014, 10, 10),
  capStrap: new THREE.BoxGeometry(0.075, 0.02, 0.012),
} as const;

/** Skeleton anchor points (local to the character root, +Z = forward) */
export const CHAR_RIG = {
  hipY: 0.78,
  hipX: 0.122,
  shoulderY: 1.32,
  shoulderX: 0.275,
  headY: 1.46,
  headZ: 0.02,
  /** Joints of the player avatar: knee below the hip, ankle below the knee, elbow below the shoulder */
  kneeDrop: 0.32,
  ankleDrop: 0.38,
  elbowDrop: 0.235,
} as const;
