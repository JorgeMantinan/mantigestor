// La Content-Security-Policy (con nonce) se genera por petición en
// middleware.ts — no puede vivir aquí porque el nonce cambia en cada request.

/** @type {import('next').NextConfig} */
const nextConfig = {
  compress: true,
  poweredByHeader: false,
  reactStrictMode: true,
  // Nunca publicar source maps del navegador (expone el código fuente)
  productionBrowserSourceMaps: false,
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.supabase.co',
      },
    ],
  },
  // Paquetes que resuelven sus ficheros internos por __dirname (worker/core de
  // tesseract.js, sharp, pdf-parse). Si webpack los empaqueta, tesseract.js busca
  // `.next/worker-script/node/index.js`, no encuentra el worker, la promesa se
  // cuelga y Vercel devuelve504 FUNCTION_INVOCATION_TIMEOUT (bug de
  // /api/ocr-image y /api/ocr). Con externals se requieren de node_modules.
  serverExternalPackages: ['tesseract.js', 'tesseract.js-core', 'sharp', 'pdf-parse'],
  // tesseract.js-core carga su binario .wasm con fs desde su carpeta real de
  // pnpm; el tracer de Next solo sigue require()s, así que el .wasm no llegaba
  // al lambda → ENOENT `tesseract-core-relaxedsimd.wasm` y el OCR moría.
  // (Globs resueltos con cwd = apps/web; la raíz de trazado es la del monorepo.)
  outputFileTracingIncludes: {
    '/api/ocr*': ['../../node_modules/.pnpm/tesseract.js-core@*/node_modules/tesseract.js-core/**/*.wasm'],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '50mb',
    },
    optimizePackageImports: ['lucide-react', 'recharts', '@radix-ui/react-dialog', '@radix-ui/react-dropdown-menu', '@radix-ui/react-tooltip', '@radix-ui/react-avatar', '@radix-ui/react-separator', '@radix-ui/react-label', '@radix-ui/react-slot'],
  },
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      {
        source: '/swagger/:path*',
        headers: [
          // Assets estáticos versionados por dependencia: cachear un día
          // (el postinstall recopia tras actualizar swagger-ui-dist)
          { key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' },
        ],
      },
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-XSS-Protection', value: '0' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains; preload' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(), payment=(self), usb=(), browsing-topics=()' },
        ],
      },
    ]
  },
}

module.exports = nextConfig
