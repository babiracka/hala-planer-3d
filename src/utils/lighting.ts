import * as THREE from 'three';

/**
 * Shared sun direction (world space, pointing from the scene towards the sun).
 * Start value of the shadow-casting key light until the day cycle takes over.
 * It sits to the side of the default orbit camera, not behind it, so shadows stay visible.
 */
export const SUN_DIR: [number, number, number] = [18, 26, -14];

/**
 * Off-screen holder for the IBL (PMREM of the live sky). SceneEnvironment writes into this scene
 * instead of the main one, so the main scene.environment stays null in the default mode:
 * a global environment doubled the GPU cost per frame (every wall, roof and floor fragment
 * sampled the PMREM). Cars pin `IBL_HOLDER.environment` onto their own materials, and
 * Ray Tracing mode promotes it to the whole scene.
 */
export const IBL_HOLDER = new THREE.Scene();
