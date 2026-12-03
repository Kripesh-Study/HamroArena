import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// The /api proxy lets the website talk to the backend through the same
// address in local dev and in GitHub Codespaces (where "localhost:5000"
// in the browser would point at the wrong machine).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: { '/api': 'http://localhost:5000' },
  },
});
