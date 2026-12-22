import { defineConfig } from 'vite';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const appVersion = process.env.VITE_APP_VERSION || '1.0.0';

export interface DevServerOptions {
  host: string | boolean;
  port: number;
  allowedHosts: string[];
  watch: {
    usePolling: boolean;
    interval: number;
    ignored: string[];
  };
}

function resolveDevServerHost(rawValue: string | undefined): string | boolean {
  const trimmed = (rawValue ?? '').trim();
  const normalized = trimmed.toLowerCase();
  if (trimmed === '' || normalized === 'false') {
    return '127.0.0.1';
  }
  if (normalized === 'true') {
    return true;
  }
  return trimmed;
}

function resolveAllowedHosts(rawValue: string | undefined): string[] {
  const entries = (rawValue ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  for (const entry of entries) {
    const normalized = entry.toLowerCase();
    if (normalized === 'true' || normalized === '*') {
      throw new Error(
        'VITE_DEV_ALLOWED_HOSTS cannot disable host checking with "true" or "*"; specify explicit hostnames or leading-dot domain suffixes (e.g. ".proxy.example.com").',
      );
    }
    if (/^\.+$/.test(entry) || entry.startsWith('..')) {
      throw new Error(
        'VITE_DEV_ALLOWED_HOSTS cannot contain bare or malformed dot entries ("." or ".."); specify explicit hostnames or leading-dot domain suffixes (e.g. ".proxy.example.com").',
      );
    }
  }

  return entries;
}

export function resolveDevServerOptions(
  env: NodeJS.ProcessEnv = process.env,
): DevServerOptions {
  return {
    host: resolveDevServerHost(env.VITE_DEV_HOST),
    port: 5173,
    allowedHosts: resolveAllowedHosts(env.VITE_DEV_ALLOWED_HOSTS),
    watch: {
      usePolling: true,
      interval: 200,
      ignored: ['**/dist/**', '**/.git/**', '**/node_modules/**'],
    },
  };
}

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  plugins: [
    {
      name: 'inject-sw-version',
      closeBundle() {
        const swPath = resolve(__dirname, 'dist/sw.js');
        if (existsSync(swPath)) {
          let content = readFileSync(swPath, 'utf-8');
          content = content.replace(/__APP_VERSION__/g, appVersion);
          writeFileSync(swPath, content, 'utf-8');
        }
      },
    },
  ],
  build: {
    target: 'es2022',
    assetsInlineLimit: 4096,
    rollupOptions: {
      output: {
        manualChunks: undefined,
      },
    },
  },
  server: resolveDevServerOptions(process.env),
});
