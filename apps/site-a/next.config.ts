import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // Transpile the shared rendering package from the monorepo.
  // Required so Next.js processes @shelly/rendering TypeScript source
  // (the package is not pre-built in development).
  transpilePackages: ['@shelly/rendering'],

  images: {
    // Allow images served from the shared Supabase storage bucket.
    // Replace the hostname with the actual project ref from Supabase.
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'dhacfmfcgesjocigoqek.supabase.co',
        pathname: '/storage/v1/object/public/**'
      }
    ]
  },

  experimental: {
    // Asset uploads use a server action that receives File payloads.
    // Raise the request body cap above the 10MB per-file MVP limit.
    serverActions: {
      bodySizeLimit: '25mb',
    },
  },

  async rewrites() {
    return [
      // Some browsers still probe /favicon.ico directly even with metadata icons.
      // Rewrite to the app icon to avoid noisy 404s during hard refresh.
      {
        source: '/favicon.ico',
        destination: '/icon.svg'
      }
    ]
  },

  // Strict mode for catching rendering issues early.
  reactStrictMode: true
}

export default nextConfig
