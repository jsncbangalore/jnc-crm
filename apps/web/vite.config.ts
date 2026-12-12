/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import path from 'path';
import crypto from 'crypto';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { PRODUCT_NAME } from './src/config/brand-constants';

export default defineConfig(({ command, mode }) => {
  const isDev = command === 'serve';
  const env = loadEnv(mode, process.cwd(), '');
  const productName = PRODUCT_NAME;
  const apiUrl = (env.VITE_API_URL || env.VITE_API_BASE_URL || '').trim();
  process.env.VITE_PRODUCT_NAME = productName;

  // Strict public VITE_ environment variable allowlist
  const ALLOWED_VITE_VARS = new Set([
    'VITE_API_URL',
    'VITE_API_BASE_URL',
    'VITE_PUBLIC_API_URL',
    'VITE_PRODUCT_NAME',
    'VITE_PRODUCT_LOGO_URL',
    'VITE_TERMS_URL',
    'VITE_PRIVACY_URL',
    'VITE_SUPPORT_URL',
    'VITE_APP_VERSION',
    'VITE_GIT_COMMIT',
    'VITE_INACTIVITY_TIMEOUT_MINUTES',
    'VITE_SESSION_TIMEOUT_COUNTDOWN',
    'VITE_SHOW_DEV_ACCOUNTS',
    'VITE_DEMO_LOGIN',
    'VITE_USER_NODE_ENV',
  ]);

  const allViteKeys = Array.from(
    new Set([...Object.keys(process.env), ...Object.keys(env)].filter((k) => k.startsWith('VITE_')))
  );
  const disallowedViteKeys = allViteKeys.filter((k) => !ALLOWED_VITE_VARS.has(k));
  if (disallowedViteKeys.length > 0) {
    throw new Error(
      `[SECURITY CONFIG ERROR] Non-allowed VITE_ environment variable(s) detected: ${disallowedViteKeys.join(
        ', '
      )}. The web build permits only whitelisted public VITE_ variables to protect secrets.`
    );
  }

  if (!isDev && mode === 'production') {
    if (!apiUrl) {
      throw new Error(
        '[BUILD CONFIG ERROR] Missing required environment variable: VITE_API_URL. ' +
        'In production, the web build requires VITE_API_URL to be set to the backend API endpoint ' +
        '(e.g. VITE_API_URL=https://api.jsnc.co.in/api/v1). Hidden fallbacks are disabled.'
      );
    }
  }

  let gitCommit = process.env.VITE_GIT_COMMIT || process.env.GIT_COMMIT || process.env.RENDER_GIT_COMMIT || '';
  if (!gitCommit) {
    try {
      const { execSync } = require('child_process');
      gitCommit = execSync('git rev-parse --short HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      gitCommit = 'dev-build';
    }
  }

  return {
    define: {
      'import.meta.env.VITE_GIT_COMMIT': JSON.stringify(gitCommit),
    },
    resolve: {
      alias: [
        { find: '@crm/shared-validation', replacement: path.resolve(__dirname, '../../packages/shared-validation/src/index.ts') },
        ...(!isDev ? [
          { find: /.*\/DevAccountsBox/, replacement: path.resolve(__dirname, 'src/components/auth/EmptyDevStub.tsx') },
        ] : []),
      ],
    },
    build: {
      sourcemap: false,
    },
    plugins: [
      react(),
      {
        // The PDF library uses this name only as a dummy base for reading relative links
        name: 'pdfjs-neutral-base-url',
        transform(code, id) {
          if (!id.includes('pdfjs-dist') || !code.includes('example.com')) return null;
          return { code: code.replaceAll('example.com', 'base.invalid'), map: null };
        },
      },
      {
        name: 'validate-no-placeholder-domains',
        generateBundle(_, bundle) {
          if (!isDev && mode === 'production') {
            const forbiddenStrings = ['example.com', 'example.test', '+1-800-555'];
            for (const [filename, item] of Object.entries(bundle)) {
              const code = item.type === 'chunk' ? item.code : typeof (item as any).source === 'string' ? (item as any).source : '';
              for (const forbidden of forbiddenStrings) {
                if (code.includes(forbidden)) {
                  throw new Error(`[PRODUCTION BUILD ERROR] Forbidden placeholder string "${forbidden}" found in bundled file: ${filename}`);
                }
              }
            }
          }
        },
      },
      {
        name: 'html-transform-csp',
        transformIndexHtml(html: string, ctx) {
          let modified = html.replace(/%VITE_PRODUCT_NAME%/g, productName);
          const devMode = isDev || Boolean(ctx?.server);

          const reqPath = (ctx?.originalUrl || ctx?.path || '/').split('?')[0].replace(/\/+$/, '') || '/';
          const isIndexOrLanding = reqPath === '/' || reqPath === '/landing';
          if (isIndexOrLanding) {
            modified = modified.replace(
              /<meta name="robots" content="[^"]*"\s*\/?>/,
              '<meta name="robots" content="index, follow" />',
            );
          } else {
            modified = modified.replace(
              /<meta name="robots" content="[^"]*"\s*\/?>/,
              '<meta name="robots" content="noindex, nofollow" />',
            );
          }

          if (devMode) {
            // Development: Allow blob: for Vite HMR and local server API ports
            modified = modified.replace(
              /script-src 'self' 'unsafe-inline'/,
              "script-src 'self' 'unsafe-inline' blob:",
            );
            modified = modified.replace(
              /connect-src ([^;]+);/,
              (match: string, current: string) => `${match.slice(0, -1)} http://localhost:3333 http://127.0.0.1:3333 ${apiBaseUrl};`.trim().replace(/\s+;/g, ';'),
            );
          } else {
            // Production: Allow configured API base URL if present
            if (apiUrl) {
              let connectHost = apiUrl;
              try {
                connectHost = new URL(apiUrl).origin;
              } catch {}
              modified = modified.replace(
                /connect-src ([^;]+);/,
                (match: string, current: string) => `${match.slice(0, -1)} ${connectHost};`,
              );
            }
            // Production: Calculate SHA-256 hash of the inline theme script and replace 'unsafe-inline'
            const inlineScriptMatch = modified.match(/<script>([\s\S]*?)<\/script>/);
            if (inlineScriptMatch) {
              const scriptBody = inlineScriptMatch[1];
              const hash = crypto.createHash('sha256').update(scriptBody, 'utf8').digest('base64');
              modified = modified.replace(
                /script-src 'self' 'unsafe-inline'/,
                `script-src 'self' 'sha256-${hash}'`,
              );
            }
          }
          return modified;
        },
      },
      {
        name: 'frame-security-headers',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const url = req.url || '';
            const pathOnly = url.split('?')[0].replace(/\/+$/, '') || '/';
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

            const isIndexOrLanding = pathOnly === '/' || pathOnly === '/landing';
            const isAsset = pathOnly.includes('.') && !pathOnly.endsWith('.html');
            if (!isIndexOrLanding && !isAsset) {
              res.setHeader('X-Robots-Tag', 'noindex, nofollow');
            }

            if (url.startsWith('/inquiry') || url.startsWith('/quote-request')) {
              res.setHeader('Content-Security-Policy', "frame-ancestors *;");
            } else {
              res.setHeader('X-Frame-Options', 'SAMEORIGIN');
            }
            next();
          });
        },
        configurePreviewServer(server) {
          server.middlewares.use((req, res, next) => {
            const url = req.url || '';
            const pathOnly = url.split('?')[0].replace(/\/+$/, '') || '/';
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

            const isIndexOrLanding = pathOnly === '/' || pathOnly === '/landing';
            const isAsset = pathOnly.includes('.') && !pathOnly.endsWith('.html');
            if (!isIndexOrLanding && !isAsset) {
              res.setHeader('X-Robots-Tag', 'noindex, nofollow');
            }

            if (url.startsWith('/inquiry') || url.startsWith('/quote-request')) {
              res.setHeader('Content-Security-Policy', "frame-ancestors *;");
            } else {
              res.setHeader('X-Frame-Options', 'SAMEORIGIN');
            }
            next();
          });
        },
      },
    ],
    server: {
      port: 5173,
      host: true,
      proxy: {
        '/api': {
          target: 'http://localhost:3333',
          changeOrigin: true,
        },
        '/uploads': {
          target: 'http://localhost:3333',
          changeOrigin: true,
        },
      },
    },
    preview: {
      port: 4173,
      proxy: {
        '/api': {
          target: 'http://localhost:3333',
          changeOrigin: true,
        },
        '/uploads': {
          target: 'http://localhost:3333',
          changeOrigin: true,
        },
      },
    },
  };
});
