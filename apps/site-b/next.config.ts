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

  // Strict mode for catching rendering issues early.
  reactStrictMode: true
}

export default nextConfig
