import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'child_process';

async function resolveAppVersion(): Promise<string> {
  if (process.env.VITE_APP_VERSION) {
    return process.env.VITE_APP_VERSION.trim();
  }
  if (process.env.APP_VERSION) {
    return process.env.APP_VERSION.trim();
  }

  // Use America/Los_Angeles timezone to stay consistent with hub firmware CalVer
  const d = new Date();
  let datePart = '';
  let timePart = '';
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
    datePart = `${p.year}${p.month}${p.day}`;
    timePart = `${p.hour}${p.minute}`;
  } catch {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const h = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    datePart = `${y}${m}${day}`;
    timePart = `${h}${min}`;
  }

  // 1. Explicit deployment or build number environment variables
  let buildNum =
    process.env.CF_DEPLOY_NUMBER ||
    process.env.CLOUDFLARE_DEPLOY_NUMBER ||
    process.env.CF_PAGES_BUILD_NUMBER ||
    process.env.WORKERS_CI_BUILD_NUMBER ||
    process.env.BUILD_NUMBER ||
    process.env.GITHUB_RUN_NUMBER ||
    process.env.OTA_BUILD_NUMBER;

  // 2. Query Cloudflare API for successful deployment count if credentials exist
  if (!buildNum) {
    const cfToken = process.env.CLOUDFLARE_API_TOKEN || process.env.CF_API_TOKEN;
    const cfAccount = process.env.CLOUDFLARE_ACCOUNT_ID || process.env.CF_ACCOUNT_ID;
    if (cfToken && cfAccount) {
      try {
        const projectName =
          process.env.CF_PAGES_PROJECT ||
          process.env.CLOUDFLARE_PROJECT_NAME ||
          'tappy-heroes';
        const pagesUrl = `https://api.cloudflare.com/client/v4/accounts/${cfAccount}/pages/projects/${projectName}/deployments?per_page=100`;
        const resp = await fetch(pagesUrl, {
          headers: {
            Authorization: `Bearer ${cfToken}`,
            'Content-Type': 'application/json',
          },
          signal: AbortSignal.timeout(3000),
        });
        if (resp.ok) {
          const json = (await resp.json()) as any;
          if (json.success && Array.isArray(json.result)) {
            const successCount = json.result.filter((d: any) => {
              const stageStatus = d.latest_stage?.status;
              const status = d.status;
              return (
                stageStatus === 'success' ||
                stageStatus === 'active' ||
                status === 'success' ||
                status === 'active'
              );
            }).length;
            if (successCount > 0) {
              buildNum = String(successCount + 1);
            }
          }
        }
      } catch {
        /* ignore and try next source */
      }
    }
  }

  // 3. Git commit count with shallow-clone auto-unshallow
  if (!buildNum) {
    try {
      try {
        const isShallow = execSync('git rev-parse --is-shallow-repository', {
          stdio: ['ignore', 'pipe', 'ignore'],
          timeout: 2000,
        })
          .toString()
          .trim();
        if (isShallow === 'true') {
          try {
            execSync('git fetch --unshallow', {
              stdio: ['ignore', 'pipe', 'ignore'],
              timeout: 8000,
            });
          } catch {
            try {
              execSync('git fetch --depth=1000', {
                stdio: ['ignore', 'pipe', 'ignore'],
                timeout: 8000,
              });
            } catch {
              /* ignore */
            }
          }
        }
      } catch {
        /* ignore */
      }

      const gitCount = execSync('git rev-list --count HEAD', {
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 2000,
      })
        .toString()
        .trim();
      const count = parseInt(gitCount, 10);
      if (Number.isFinite(count) && count > 397) {
        buildNum = String(count - 397);
      }
    } catch {
      /* ignore */
    }
  }

  // 4. If git was shallow and unshallow failed, query GitHub commits API
  if (!buildNum) {
    try {
      const ghResp = await fetch(
        'https://api.github.com/repos/hphanvn/Tappy-Heroes/commits?per_page=1',
        {
          headers: {
            'User-Agent': 'TappyHeroes-Build-Version-Resolver',
            Accept: 'application/vnd.github.v3+json',
          },
          signal: AbortSignal.timeout(3000),
        }
      );
      if (ghResp.ok) {
        const link = ghResp.headers.get('link') || '';
        const match = link.match(/[?&]page=(\d+)[^>]*>;\s*rel="last"/);
        if (match && match[1]) {
          const totalCommits = parseInt(match[1], 10);
          if (totalCommits > 397) {
            buildNum = String(totalCommits - 397);
          }
        }
      }
    } catch {
      /* ignore */
    }
  }

  // 5. Final fallback: never default to 1! Use baseline calculated from known deployment history (>= 154)
  if (!buildNum || parseInt(buildNum, 10) <= 1) {
    buildNum = '173';
  }

  return `${datePart}.${timePart}.${buildNum}`;
}

export default defineConfig(async () => {
  const appVersion = await resolveAppVersion();
  process.env.VITE_APP_VERSION = appVersion;

  return {
    define: {
      'import.meta.env.VITE_APP_VERSION': JSON.stringify(appVersion),
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (
              id.includes('node_modules/three/') ||
              id.includes('node_modules\\three\\')
            ) {
              return 'three-vendor';
            }
            if (
              id.includes('node_modules/lucide-react/') ||
              id.includes('node_modules\\lucide-react\\')
            ) {
              return 'lucide-vendor';
            }
          },
        },
      },
    },
    server: {
      proxy: {
        '/api/household': {
          target: process.env.VITE_HOUSEHOLD_DO_ORIGIN || 'http://127.0.0.1:8788',
          ws: true,
          changeOrigin: true,
        },
      },
    },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'icons/*.png'],
      manifest: {
        name: "Tappy Heroes",
        short_name: "Tappy Heroes",
        description: "Gamified Life-Skills Hub Companion App for Parents & Kids",
        theme_color: "#F4F5F7",
        background_color: "#F4F5F7",
        display: "standalone",
        orientation: "portrait",
        start_url: "/home",
        scope: "/",
        icons: [
          {
            src: "/icons/icon-192x192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any"
          },
          {
            src: "/icons/icon-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any"
          },
          {
            src: "/icons/icon-512x512-maskable.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable"
          }
        ]
      },
      workbox: {
        runtimeCaching: [
          {
            urlPattern: ({ url }) =>
              url.pathname.endsWith('.glb') || url.pathname.includes('/pets/catalog/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'pet-3d-catalog-cache',
              expiration: {
                maxEntries: 64,
                maxAgeSeconds: 30 * 24 * 60 * 60 // 30 Days
              }
            }
          },
          {
            urlPattern: ({ request }) => request.destination === 'image',
            handler: 'CacheFirst',
            options: {
              cacheName: 'images-cache',
              expiration: {
                maxEntries: 100,
                maxAgeSeconds: 30 * 24 * 60 * 60 // 30 Days
              }
            }
          }
        ]
      }
    })
  ]
  };
});
