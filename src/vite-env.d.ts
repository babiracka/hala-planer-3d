/// <reference types="vite/client" />

/** Short commit hash of this build (vite.config.ts `define`) */
declare const __APP_VERSION__: string;
/** Content hashes of files in public/, see utils/assetUrl.ts */
declare const __ASSET_HASHES__: Record<string, string>;
/** Build timestamp in ms (vite.config.ts `define`) */
declare const __APP_BUILD_TIME__: number;
