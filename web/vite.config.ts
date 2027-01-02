import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Match Spring's local port without sending course requests to Coordica.
const apiPort = process.env.SERVER_PORT ?? '18080';
if (!/^[1-9]\d{0,4}$/.test(apiPort) || Number(apiPort) > 65535) {
  throw new Error('SERVER_PORT 必须是 1 到 65535 之间的端口号');
}

const proxy = { '/api': `http://127.0.0.1:${apiPort}` };
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy },
  preview: { proxy },
  build: { sourcemap: false, chunkSizeWarningLimit: 1000 },
});
