import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import fs from "fs";
import { componentTagger } from "lovable-tagger";

/**
 * Custom Vite plugin that runs after the production build completes.
 * Replaces __SUPABASE_URL__ and __BUILD_HASH__ placeholders in the
 * service worker with real values (env var + unique build hash).
 */
function serviceWorkerInject(mode: string): Plugin {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    name: "service-worker-inject",
    apply: "build",
    closeBundle() {
      const swPath = path.resolve(__dirname, "dist/service-worker.js");
      if (!fs.existsSync(swPath)) return;

      let content = fs.readFileSync(swPath, "utf-8");
      const buildHash =
        env.VITE_BUILD_HASH ||
        process.env.GITHUB_SHA?.slice(0, 12) ||
        process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ||
        "local-build";
      content = content
        .replace(/__SUPABASE_URL__/g, env.VITE_SUPABASE_URL || "")
        .replace(/__BUILD_HASH__/g, buildHash);
      fs.writeFileSync(swPath, content);
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode, command, isPreview }) => {
  const local = command === "serve" && !isPreview && mode === "development";
  const django = local || process.env.VITE_ACADEX_BACKEND === "v1";
  return {
  ...(django && {
    envDir: false,
    define: {
      "import.meta.env.VITE_ACADEX_BACKEND": JSON.stringify("v1"),
      "import.meta.env.VITE_SUPABASE_URL": "undefined",
      "import.meta.env.VITE_SUPABASE_ANON_KEY": "undefined",
    },
  }),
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
    !local && serviceWorkerInject(mode),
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
          'supabase': ['@supabase/supabase-js'],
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
