import { build } from 'esbuild';

/**
 * One file per program, with everything in it. The server uses a few modules of the game; those import others
 * (React, three.js), which it does not need. So: whatever is not used is left out, and packages of the game are
 * replaced with nothing, which also means that they need not be installed here.
 */
const onlyWhatIsUsed = {
  name: 'only-what-is-used',
  setup(b) {
    b.onResolve({ filter: /^\.\.?\// }, async (args) => {
      if (args.pluginData === 'done') return;
      const r = await b.resolve(args.path, { importer: args.importer, resolveDir: args.resolveDir, kind: args.kind, pluginData: 'done' });
      return r.errors.length || r.path.includes('node_modules') ? r : { path: r.path, sideEffects: false };
    });
    b.onResolve({ filter: /^(react|three|@react-three|peerjs|lucide-react)(\/|$)/ }, (args) => ({ path: args.path, namespace: 'left-out', sideEffects: false }));
    b.onLoad({ filter: /.*/, namespace: 'left-out' }, () => ({ contents: 'module.exports = {}', loader: 'js' }));
  },
};

const result = await build({
  entryPoints: { index: 'src/index.ts', load: 'src/load.ts', passwd: 'src/passwd.ts' },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  define: { 'import.meta.env.DEV': 'false' },
  // `ws` is CommonJS and asks for Node's own modules
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  plugins: [onlyWhatIsUsed],
  metafile: true,
});

if (process.argv.includes('--list')) {
  const used = Object.entries(result.metafile.outputs['dist/index.js'].inputs).filter(([, v]) => v.bytesInOutput > 0);
  for (const [file, v] of used.sort((a, b) => b[1].bytesInOutput - a[1].bytesInOutput)) console.log(v.bytesInOutput, file);
}
