/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';

/**
 * Content Security Policy, injected only into the production build.
 * GitHub Pages can't send headers, so it goes in a <meta> tag.
 * Only the app's own origin is allowed. In phase 5 the Worker URL is added to connect-src.
 */
const WORKER_ORIGIN = process.env.PERYO_WORKER_ORIGIN ?? '';
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self'${WORKER_ORIGIN ? ' ' + WORKER_ORIGIN : ''}`,
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

function cspPlugin(): Plugin {
  return {
    name: 'peryo-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace('<!--%CSP%-->', `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`);
    },
  };
}

// Relative base so the app works on any GitHub Pages path (user.github.io/<repo>/).
export default defineConfig({
  base: './',
  define: {
    // The sync server's origin (https://peryo-sync.<name>.workers.dev), set by the deploy workflow. Empty = no sync.
    __WORKER_URL__: JSON.stringify(WORKER_ORIGIN),
  },
  plugins: [preact(), cspPlugin()],
  build: {
    target: 'safari16',
    sourcemap: false,
    // keep CSS in files (no inline <style>) so the strict CSP holds
    cssCodeSplit: false,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'worker/**/*.test.ts', 'widget/**/*.test.ts'],
  },
});
