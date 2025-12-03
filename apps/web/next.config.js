import type { Config } from 'next'

const config: Config = {
  reactStrictMode: true,
  swcMinify: true,
  transpilePackages: ['@bounty-platform/shared'],
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001',
  },
}

export default config
