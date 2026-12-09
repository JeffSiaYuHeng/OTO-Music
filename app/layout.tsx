import type { Metadata, Viewport } from 'next';
import './globals.css';
import PwaSetup from '@/components/PwaSetup';

export const metadata: Metadata = {
  title: 'OTO Music',
  description: 'Self-hosted music node — search, download, tag and stream.',
  manifest: '/manifest.webmanifest',
  applicationName: 'OTO Music',
  appleWebApp: {
    capable: true,
    title: 'OTO',
    // black-translucent lets the artwork run under the status bar, which is what
    // makes a music app feel native on iOS.
    statusBarStyle: 'black-translucent',
  },
  icons: {
    icon: [
      { url: '/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180' }],
  },
  formatDetection: { telephone: false, email: false, address: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0A0A0D' },
    { media: '(prefers-color-scheme: light)', color: '#F7F7FA' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        {/* iOS ignores the manifest's display mode; these are still required for
            a standalone launch from the home screen. */}
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="OTO" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        {/* Tells the browser the page is a music surface, which keeps audio
            alive when the screen locks on Android. */}
        <meta name="theme-color" content="#0A0A0D" />
      </head>
      <body className="min-h-dvh bg-base text-label antialiased">
        <PwaSetup />
        {children}
      </body>
    </html>
  );
}
