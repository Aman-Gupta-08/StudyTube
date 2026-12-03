import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  manifest: {
    name: 'StudyTube AI',
    description:
      'Identify the highest-quality study videos on YouTube search results using hybrid engagement metrics and local/in-browser AI comment analysis.',
    version: '0.1.0',
    permissions: ['offscreen', 'storage', 'activeTab', 'declarativeNetRequest'],
    host_permissions: [
      'https://www.youtube.com/*',
      'https://youtubei.googleapis.com/*',
      'https://www.googleapis.com/*',
      'http://localhost:11434/*',
    ],
    content_security_policy: {
      extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';",
    },
  },
});
