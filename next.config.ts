import type { NextConfig } from 'next';

const coordinator = (process.env.BACKEND_URL ?? process.env.NEXT_PUBLIC_BACKEND_URL ?? 'http://127.0.0.1:4000').replace(/\/$/, '');

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${coordinator}/api/:path*` },
      { source: '/ws/:path*', destination: `${coordinator}/ws/:path*` },
    ];
  },
};

export default nextConfig;
