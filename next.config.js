/** @type {import('next').NextConfig} */

// Static export is the default: `next build` writes a fully static site to
// `out/` that any static host (e.g. Cloudflare Pages) can serve.
// Vercel sets VERCEL=1 during its builds; there we keep the previous server
// build so the existing Vercel deployment behaves exactly as before while both
// hosts run side by side. Remove this switch once Vercel is retired.
const isVercelBuild = process.env.VERCEL === '1';

const nextConfig = {
  ...(isVercelBuild
    ? {}
    : {
        output: 'export',
        // The default image optimizer needs a server; serve images as-is.
        images: { unoptimized: true },
      }),
  webpack: (config) => {
    config.resolve.fallback = { fs: false };
    return config;
  },
  transpilePackages: ['viem'],
};

module.exports = nextConfig;
