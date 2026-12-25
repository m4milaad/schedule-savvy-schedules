import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import fs from "fs";
import { componentTagger } from "lovable-tagger";

/**
 * Custom Vite plugin that runs after the production build completes.
 * Replaces the __BUILD_HASH__ placeholder in the service worker.
 */
function serviceWorkerInject(): Plugin {
  return {
    name: "service-worker-inject",
    apply: "build",
    closeBundle() {
      const swPath = path.resolve(__dirname, "dist/service-worker.js");
      if (!fs.existsSync(swPath)) return;

      let content = fs.readFileSync(swPath, "utf-8");
      const buildHash =
        process.env.GITHUB_SHA?.slice(0, 12) ||
        process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ||
        Date.now().toString(36);
      content = content.replace(/__BUILD_HASH__/g, buildHash);
      fs.writeFileSync(swPath, content);
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode, command, isPreview }) => {
  const local = command === "serve" && !isPreview && mode === "development";
  return {
  base: './', 
  server: {
    host: "127.0.0.1",
    strictPort: true,
    cors: false,
    headers: {
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
    },
    proxy: local ? { "/api/": { target: "http://127.0.0.1:8092", changeOrigin: false } } : undefined,
    port: 8080,
    fs: {
      // Exclude android folder from Vite's file system access
      deny: ['**/android/**', '**/.env*', '**/*.local', '**/*.{crt,pem,key}', '**/.git/**', '**/.taste-skill/**']
    }
  },
  plugins: [
    react(),
    mode === 'development' && componentTagger(),
    !local && serviceWorkerInject(),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          'radix-ui': [
            '@radix-ui/react-dialog',
            '@radix-ui/react-select',
            '@radix-ui/react-tabs',
            '@radix-ui/react-alert-dialog',
            '@radix-ui/react-dropdown-menu',
          ],
          'utils': ['date-fns', 'clsx', 'tailwind-merge'],
        },
      },
    },
    chunkSizeWarningLimit: 1000,
    sourcemap: mode === 'development',
  },
  optimizeDeps: {
    entries: ['index.html'],
    // Exclude android folder from dependency optimization
    exclude: ['android']
  },
  };
});
