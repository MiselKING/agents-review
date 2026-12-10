// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { appServers, requireLocalDatabase } from './playwright.servers.ts';

describe('appServers', () => {
  const servers = appServers({
    appDir: '/repo/apps/web',
    apiPort: 4001,
    webPort: 5174,
    reuse: false,
  });

  it('starts the web app with Vite allowed to run alongside `pnpm dev` of the same folder', () => {
    const web = servers.find((server) => server.name === 'Web');

    expect(web?.command.split(' ')).toContain('--bypass-lock');
  });

  it('gives both servers the ports they should listen on', () => {
    for (const server of servers) {
      expect(server.env).toEqual({ API_PORT: '4001', WEB_PORT: '5174' });
    }
  });
});

describe('requireLocalDatabase', () => {
  it('accepts a local database', () => {
    expect(() => requireLocalDatabase('postgres://u:p@localhost/db')).not.toThrow();
  });

  it('refuses any other host', () => {
    expect(() => requireLocalDatabase('postgres://u:p@db.example.com/db')).toThrow(
      /db\.example\.com/,
    );
  });
});
