import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon/favicon.ico', 'icon/apple-touch-icon.png'],
      manifest: {
        name: 'আকন্দ হিসাবপাতি',
        short_name: 'হিসাবপাতি',
        description: 'দোকান ও ডিপোর হিসাব এক জায়গায়',
        // Bengali app, LTR layout — lang 'bn', no dir:'rtl' (UI is NOT RTL).
        lang: 'bn',
        theme_color: '#0A2540',
        background_color: '#ffffff',
        display: 'standalone',
        icons: [
          {
            src: '/icon/icon-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: '/icon/icon-512x512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            src: '/icon/maskable-icon-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable'
          },
          {
            src: '/icon/maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      },
    
      workbox: {
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024, // ৫ মেগাবাইট পর্যন্ত ক্যাশ করতে দেবে
        // ভারী lazy chunk (PDF তৈরি ও বারকোড স্ক্যানার) প্রথম ইনস্টলের
        // precache-এ নয় — নইলে সব ব্যবহারকারীকে শুরুতেই ~১MB-এর বেশি
        // বাড়তি ডাউনলোড করতে হতো, যদিও এগুলো কদাচিৎ লাগে। দরকারের
        // সময় (PDF/স্ক্যান) নেট থেকে এসে নিচের runtime cache-এ জমবে,
        // পরের বার অফলাইনেও চলবে। বাকি সব ফাইল আগের মতোই precache।
        globIgnores: [
          '**/assets/jspdf*.js',
          '**/assets/html2canvas*.js',
          '**/assets/esm-*.js', // html5-qrcode
          '**/assets/index.es-*.js', // jspdf-এর নির্ভরতা
          '**/assets/purify.es-*.js', // jspdf-এর নির্ভরতা (DOMPurify)
          '**/sw.js',
          '**/workbox-*.js',
        ],
        runtimeCaching: [
          {
            urlPattern: ({ url }: { url: URL }) =>
              /\/assets\/(jspdf|html2canvas|esm-|index\.es-|purify\.es-)/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'hisabpati-heavy-chunks',
              expiration: {
                maxEntries: 16,
                maxAgeSeconds: 60 * 60 * 24 * 90, // ৯০ দিন
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      }
    })
  ],
})