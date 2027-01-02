import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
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

/**
 * The game's code is fetched and compiled while the account is checked or the sign-in form is filled in. It must not run
 * before that (src/account/account.ts), and `modulepreload` does not run it.
 */
function preloadGame(): Plugin {
  return {
    name: 'preload-game',
    transformIndexHtml: {
      order: 'post',
      handler: (_html, { bundle }) => {
        if (!bundle) return; // the dev server
        const game = Object.values(bundle).find((f) => f.type === 'chunk' && f.moduleIds.some((id) => id.endsWith('/src/App.tsx')));
        if (game?.type !== 'chunk') throw new Error('preload-game: src/App.tsx is in no chunk');
        const entry = Object.values(bundle).find((f) => f.type === 'chunk' && f.isEntry);
        const scripts = [game.fileName, ...game.imports].filter((f) => f !== entry?.fileName);
        const styles = [...(game.viteMetadata?.importedCss ?? [])];
        return [
          ...scripts.map((f) => ({ rel: 'modulepreload', href: `/${f}` })),
          ...styles.map((f) => ({ rel: 'preload', as: 'style', href: `/${f}` })),
        ].map((attrs) => ({ tag: 'link', attrs: { ...attrs, crossorigin: true, fetchpriority: 'low' }, injectTo: 'head' as const }));
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), preloadGame()],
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
