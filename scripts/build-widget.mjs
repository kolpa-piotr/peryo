// Bundles the Scriptable widget (widget/script.ts + shared code + TweetNaCl) into one plain script
// served by GitHub Pages at /w/peryo-widget.js. The loader she pastes into Scriptable downloads it.
import { build } from 'esbuild';
await build({
  entryPoints: ['widget/script.ts'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  minify: true,
  legalComments: 'none',
  banner: { js: '// PERYO_WIDGET — Peryo widget for Scriptable. Loaded by the Peryo loader script.' },
  outfile: 'public/w/peryo-widget.js',
});
console.log('widget bundled → public/w/peryo-widget.js');
