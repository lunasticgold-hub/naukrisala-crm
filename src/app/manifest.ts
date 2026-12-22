import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'NaukriSala CRM', short_name: 'NaukriSala', start_url: '/', display: 'standalone',
    background_color: '#F5EFE4', theme_color: '#3252A4',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
  }
}
