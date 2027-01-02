import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Short build id shown in the multiplayer lobby; host and guests compare it on join
function resolveAppVersion(): string {
  const fromEnv = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA;
  if (fromEnv) return fromEnv.slice(0, 7);
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'dev';
  }
}

// Files in public/ fetched through src/utils/assetUrl.ts: models and the map data outside city/
function assetHashes(): Record<string, string> {
  const root = new URL('./public/', import.meta.url);
  const files = (readdirSync(root, { recursive: true }) as string[])
    .map((f) => f.replaceAll('\\', '/'))
    .filter((f) => /^models\/.+\.(glb|bin)$|^[^/]+-(city|poznan|a4)\.(bin|json)$/.test(f));
  const hashOf = (paths: string[]) => {
    const hash = createHash('sha1');
    for (const f of paths) hash.update(readFileSync(new URL(f, root)));
    return hash.digest('hex').slice(0, 8);
  };
  return Object.fromEntries([
    ...files.map((f) => [f, hashOf([f])]),
    // Hundreds of small squares each: one version for the whole folder
    ...['green', 'relief'].map((dir) => [dir, hashOf(readdirSync(new URL(`${dir}/`, root)).sort().map((f) => `${dir}/${f}`))]),
  ]);
}

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(resolveAppVersion()),
    __ASSET_HASHES__: JSON.stringify(assetHashes()),
    __APP_BUILD_TIME__: JSON.stringify(Date.now()),
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-three': ['three'],
        },
      },
    },
  },
});
