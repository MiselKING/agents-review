// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { appServers } from './playwright.servers.ts';

describe('appServers', () => {
  it('starts the web app with Vite allowed to run alongside `pnpm dev` of the same folder', () => {
    const servers = appServers({
      appDir: '/repo/apps/web',
      apiPort: 4001,
      webPort: 5174,
      reuse: false,
    });

    const web = servers.find((server) => server.name === 'Web');

    expect(web?.command.split(' ')).toContain('--bypass-lock');
  });
});
