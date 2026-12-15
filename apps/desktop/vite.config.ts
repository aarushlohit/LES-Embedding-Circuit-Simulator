import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// No source maps in production builds (blueprint §18). Strict port for Tauri devUrl.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  build: { sourcemap: false, target: 'es2022' },
  worker: { format: 'es' },
});
