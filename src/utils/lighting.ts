import * as THREE from 'three';

/**
 * Shared sun direction (world space, pointing from the scene towards the sun).
 * Used by the shadow-casting key light and by the Ray Tracing mode's Sky so both agree.
 * It sits to the side of the default orbit camera, not behind it, so shadows stay visible.
 */
export const SUN_DIR: [number, number, number] = [18, 26, -14];

/**
 * Off-screen holder for the baked IBL cube map. SceneEnvironment bakes into this scene
 * instead of the main one, so the main scene.environment stays null in the default mode:
 * a global environment doubled the GPU cost per frame (every wall, roof and floor fragment
 * sampled the PMREM). Cars pin `IBL_HOLDER.environment` onto their own materials, and
 * Ray Tracing mode promotes it to the whole scene.
 */
export const IBL_HOLDER = new THREE.Scene();
