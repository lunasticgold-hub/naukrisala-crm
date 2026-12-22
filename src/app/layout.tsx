import type { Metadata, Viewport } from 'next'
import { cookies } from 'next/headers'
import './globals.css'

export const metadata: Metadata = {
  title: { default: 'NaukriSala CRM', template: '%s | NaukriSala CRM' },
  description: 'Leads, calls and team tasks in one place.',
  appleWebApp: { capable: true, title: 'NaukriSala' },
}
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#3252A4' }

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const dark = (await cookies()).get('crm_theme')?.value === 'dark'
  return (
    <html lang="en-IN" className={dark ? 'dark' : undefined}>
      <body>{children}<script dangerouslySetInnerHTML={{ __html: "if('serviceWorker' in navigator)addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}))" }} /></body>
    </html>
  )
}
