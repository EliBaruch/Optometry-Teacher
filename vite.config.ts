/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { fileURLToPath, URL } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/**
 * The static page shell per edition, so link previews (WhatsApp, Telegram…) and the first frame before
 * JavaScript boots are already in the edition's language and direction. Same words as APP_TEXT in
 * src/app/strings.ts (which main.tsx applies at runtime); tests/content-he.test.ts keeps the two in sync.
 */
export const EDITION_SHELL = {
  en: { lang: 'en', dir: 'ltr', title: 'Lumen · The Eye Clinic', description: 'Lumen — an animated optometry diagnosis game. Examine patients, master real clinical tests, and make the call.' },
  he: { lang: 'he', dir: 'rtl', title: 'לומן · מרפאת העיניים', description: 'לומן — משחק אבחון אופטומטרי. מקבלים מטופלים, מבצעים בדיקות קליניות אמיתיות ומחליטים מה יש להם.' },
} as const;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Rewrites index.html's <html lang/dir>, <title> and meta description for the edition being built. */
export function editionShell(locale: string | undefined): Plugin {
  const t = locale === 'he' ? EDITION_SHELL.he : EDITION_SHELL.en;
  return {
    name: 'lumen-edition-shell',
    transformIndexHtml: (html) =>
      html
        .replace(/<html\b[^>]*>/, `<html lang="${t.lang}" dir="${t.dir}">`)
        .replace(/<title>[^<]*<\/title>/, `<title>${esc(t.title)}</title>`)
        .replace(/(<meta name="description" content=")[^"]*(")/, `$1${esc(t.description)}$2`),
  };
}

/**
 * Content is pure data, one small module per case or diagnosis. Left alone, each would be its own
 * request; grouped, the game fetches one chunk for the clinical content and, in the Hebrew edition
 * only, one for its text overlays. The English edition never asks for `content-he` (discover.ts loads
 * overlays for the active locale only).
 *
 * Core gets a chunk of its own on purpose: Rollup moves every not-yet-assigned static dependency of
 * a manual chunk into it, so without this the engine would land in `content` and the entry (and so
 * the first paint) would have to download all the clinical content. Core imports nothing.
 */
export function contentChunk(id: string): string | undefined {
  const p = id.replace(/\\/g, '/');
  if (/\/src\/core\//.test(p)) return 'core';
  if (/\/src\/content\/he\//.test(p)) return 'content-he';
  if (/\/src\/content\/(cases|diagnoses)\//.test(p)) return 'content';
  return undefined;
}

export default defineConfig(({ mode }) => ({
  // Relative base so the build works on GitHub Pages, Netlify, or any sub-path.
  base: './',
  // The edition comes from VITE_LOCALE (shell env or a .env file), the same value main.tsx reads.
  plugins: [preact(), editionShell(process.env.VITE_LOCALE ?? loadEnv(mode, process.cwd(), 'VITE_').VITE_LOCALE)],
  resolve: {
    alias: {
      '@core': r('./src/core'),
      '@ui-kit': r('./src/ui-kit'),
      '@render': r('./src/render'),
      '@audio': r('./src/audio'),
      '@learning': r('./src/learning'),
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: contentChunk,
        // Keep each mini-game in an assets/minigames/ chunk so runtime error guards can attribute crashes.
        chunkFileNames: (chunk) =>
          chunk.facadeModuleId?.includes('/src/minigames/') ? 'assets/minigames/[name]-[hash].js' : 'assets/[name]-[hash].js',
      },
    },
  },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'tests/**/*.test.ts'],
  },
}));
