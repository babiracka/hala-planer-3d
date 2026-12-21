/**
 * Shared sun direction (world space, pointing from the scene towards the sun).
 * Used by the shadow-casting key light and by the Ray Tracing mode's Sky so both agree.
 * It sits to the side of the default orbit camera, not behind it, so shadows stay visible.
 */
export const SUN_DIR: [number, number, number] = [18, 26, -14];
