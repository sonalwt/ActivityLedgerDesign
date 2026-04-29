import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [react(), tailwindcss()],
    define: {
      'process.env.API_BASE_URL': JSON.stringify(env.VITE_API_BASE_URL || 'http://localhost:8000'),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
        'firebase/app': path.resolve(__dirname, 'src/firebase-shim/app.ts'),
        'firebase/auth': path.resolve(__dirname, 'src/firebase-shim/auth.ts'),
        'firebase/firestore': path.resolve(__dirname, 'src/firebase-shim/firestore.ts'),
      },
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
    },
  };
});
