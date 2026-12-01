import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In development the API and the socket go to Ugo's backend (UGO_PORT, default 8792).
const backend = `127.0.0.1:${process.env.UGO_PORT ?? 8792}`;

export default defineConfig({
  plugins: [react()],
  server: {
    // Tests read the backend's direction and the archived one: prompt and parser must not diverge.
    fs: { allow: ['.', '../ugo/conversation', '../design/archivio'] },
    proxy: {
      '/api': `http://${backend}`,
      '/ws': { target: `ws://${backend}`, ws: true },
    },
  },
  // Node 25 has its own localStorage, empty without a file: tests use jsdom's instead.
  test: { execArgv: ['--no-webstorage'] },
});
