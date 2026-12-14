import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const server = process.env.IW_SERVER ?? 'http://127.0.0.1:4317';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': server,
      '/ws': { target: server.replace(/^http/, 'ws'), ws: true },
    },
  },
});
