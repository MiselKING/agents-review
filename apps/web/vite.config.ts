import { fileURLToPath } from 'node:url';

import { loadEnv } from '@agents-review/shared/env';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv as loadEnvFiles } from 'vite';

import { portsSchema } from './env.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig(({ mode }) => {
  // Load every variable (prefix '') from the repo-root .env; real env vars win.
  const ports = loadEnv(portsSchema, loadEnvFiles(mode, repoRoot, ''));

  return {
    plugins: [react(), tailwindcss()],
    envDir: repoRoot,
    server: {
      port: ports.WEB_PORT,
      // Exit with an error if the port is taken instead of silently picking another.
      strictPort: true,
      proxy: {
        '/graphql': `http://localhost:${ports.API_PORT}`,
      },
    },
  };
});
