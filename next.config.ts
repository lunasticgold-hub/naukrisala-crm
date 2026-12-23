import type { NextConfig } from 'next'

const config: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
      ],
    }, { source: '/whatsapp/connect', headers: [{ key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }] }] // Meta's setup window checks which site opened it
  },
}
export default config
