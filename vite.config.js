import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));

function injectRuntimeConfigPlugin() {
  return {
    name: 'inject-runtime-config',
    closeBundle() {
      const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
      const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
      const apiBaseUrl = process.env.API_BASE_URL || process.env.VITE_API_BASE_URL || '';
      if (!supabaseUrl && !supabaseAnonKey && !apiBaseUrl) return;
      const payload = {
        apiBaseUrl,
        supabaseUrl,
        supabaseAnonKey,
        audioMaxSeconds: Math.max(5, Math.min(25, Number(process.env.AUDIO_MAX_SECONDS || 25)))
      };
      const outFile = path.join(root, 'dist', 'config.js');
      fs.writeFileSync(
        outFile,
        `window.DS_CONFIG=${JSON.stringify(payload).replace(/</g, '\\u003c')};\n`,
        'utf8'
      );
    }
  };
}

export default defineConfig({
  root: path.join(root, 'web'),
  plugins: [injectRuntimeConfigPlugin()],
  build: {
    outDir: path.join(root, 'dist'),
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: { input: path.join(root, 'web/index.html') }
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:8080',
      '/config.js': 'http://127.0.0.1:8080',
      '/healthz': 'http://127.0.0.1:8080'
    }
  }
});
