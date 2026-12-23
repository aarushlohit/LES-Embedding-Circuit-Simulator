import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { codeTableBuild } from './codeTableAlias.ts';
const { alias, outDir } = codeTableBuild(process.env); // production unless the E2E build sets LES_E2E_CODE_TABLE
// No source maps in production builds (blueprint §18). Strict port for Tauri devUrl.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  resolve: { alias },
  build: { sourcemap: false, target: 'es2022', outDir },
  worker: { format: 'es' },
});
