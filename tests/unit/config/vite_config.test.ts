// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ViteConfigModule = typeof import('../../../vite.config.ts');

describe('vite.config.ts dev server hardening', () => {
  const EXPECTED_WATCH = {
    usePolling: true,
    interval: 200,
    ignored: ['**/dist/**', '**/.git/**', '**/node_modules/**'],
  };

  let originalViteDevHost: string | undefined;
  let originalViteDevAllowedHosts: string | undefined;
  let viteConfigModule: ViteConfigModule;

  beforeEach(async () => {
    originalViteDevHost = process.env.VITE_DEV_HOST;
    originalViteDevAllowedHosts = process.env.VITE_DEV_ALLOWED_HOSTS;

    delete process.env.VITE_DEV_HOST;
    delete process.env.VITE_DEV_ALLOWED_HOSTS;
    vi.resetModules();

    viteConfigModule = await import('../../../vite.config.ts');
  });

  afterEach(() => {
    if (originalViteDevHost === undefined) {
      delete process.env.VITE_DEV_HOST;
    } else {
      process.env.VITE_DEV_HOST = originalViteDevHost;
    }

    if (originalViteDevAllowedHosts === undefined) {
      delete process.env.VITE_DEV_ALLOWED_HOSTS;
    } else {
      process.env.VITE_DEV_ALLOWED_HOSTS = originalViteDevAllowedHosts;
    }
  });

  it('returns hardened loopback defaults for resolveDevServerOptions({})', () => {
    expect(viteConfigModule.resolveDevServerOptions({})).toEqual({
      host: '127.0.0.1',
      port: 5173,
      allowedHosts: [],
      watch: EXPECTED_WATCH,
    });
  });

  it('exports default viteConfig with loopback host and empty allowedHosts when env vars are unset', () => {
    const viteConfig = viteConfigModule.default;

    expect(viteConfig.base).toBe('./');
    expect(viteConfig.build?.target).toBe('es2022');
    expect(viteConfig.server?.host).toBe('127.0.0.1');
    expect(viteConfig.server?.host).not.toBe('0.0.0.0');
    expect(viteConfig.server?.allowedHosts).toEqual([]);
    expect(viteConfig.server?.allowedHosts).not.toBe(true);
    expect(viteConfig.server?.port).toBe(5173);
    expect(viteConfig.server?.watch).toEqual(EXPECTED_WATCH);
  });

  it('handles explicit VITE_DEV_HOST values and rejects false/blank back to 127.0.0.1', () => {
    const { resolveDevServerOptions } = viteConfigModule;

    expect(resolveDevServerOptions({ VITE_DEV_HOST: '0.0.0.0' }).host).toBe('0.0.0.0');
    expect(resolveDevServerOptions({ VITE_DEV_HOST: ' 0.0.0.0 ' }).host).toBe('0.0.0.0');
    expect(resolveDevServerOptions({ VITE_DEV_HOST: '  192.168.1.10  ' }).host).toBe('192.168.1.10');
    expect(resolveDevServerOptions({ VITE_DEV_HOST: 'true' }).host).toBe(true);
    expect(resolveDevServerOptions({ VITE_DEV_HOST: 'TRUE' }).host).toBe(true);
    expect(resolveDevServerOptions({ VITE_DEV_HOST: 'false' }).host).toBe('127.0.0.1');
    expect(resolveDevServerOptions({ VITE_DEV_HOST: 'FALSE' }).host).toBe('127.0.0.1');
    expect(resolveDevServerOptions({ VITE_DEV_HOST: '' }).host).toBe('127.0.0.1');
    expect(resolveDevServerOptions({ VITE_DEV_HOST: '   ' }).host).toBe('127.0.0.1');
  });

  it('parses comma-separated VITE_DEV_ALLOWED_HOSTS allowlists cleanly', () => {
    const { resolveDevServerOptions } = viteConfigModule;

    expect(
      resolveDevServerOptions({
        VITE_DEV_ALLOWED_HOSTS: ' .proxy.example.com, dev.internal , ',
      }).allowedHosts,
    ).toEqual(['.proxy.example.com', 'dev.internal']);

    expect(resolveDevServerOptions({ VITE_DEV_ALLOWED_HOSTS: undefined }).allowedHosts).toEqual([]);
    expect(resolveDevServerOptions({ VITE_DEV_ALLOWED_HOSTS: '' }).allowedHosts).toEqual([]);
    expect(resolveDevServerOptions({ VITE_DEV_ALLOWED_HOSTS: ' ,  , ' }).allowedHosts).toEqual([]);
  });

  it('fails closed when VITE_DEV_ALLOWED_HOSTS attempts to disable host-header validation', () => {
    const { resolveDevServerOptions } = viteConfigModule;

    for (const unsafeValue of ['true', 'TRUE', '*', '.proxy.example.com, *', 'dev.internal, true']) {
      expect(() =>
        resolveDevServerOptions({ VITE_DEV_ALLOWED_HOSTS: unsafeValue }),
      ).toThrow(/cannot disable host checking/i);
    }
  });

  it('fails closed when VITE_DEV_ALLOWED_HOSTS contains bare or malformed dot entries', () => {
    const { resolveDevServerOptions } = viteConfigModule;

    for (const malformedValue of ['.', '..', '...', '.proxy.example.com, .']) {
      expect(() =>
        resolveDevServerOptions({ VITE_DEV_ALLOWED_HOSTS: malformedValue }),
      ).toThrow(/bare or malformed dot/i);
    }
  });
});
