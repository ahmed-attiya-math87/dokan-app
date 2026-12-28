import './globals.css';

export const metadata = {
  metadataBase: new URL('https://dokan-app-three.vercel.app'),
  title: 'دكان — متجرك على واتساب',
  description: 'رابط متجر خاص، طلبات واتساب جاهزة، دفع وتتبع شحنة ومخزون وتقارير أرباح.',
  manifest: '/manifest.json',
  appleWebApp: { capable: true, title: 'دكان', statusBarStyle: 'default' },
  icons: {
    icon: [{ url: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { url: '/logo.webp', type: 'image/webp' }],
    shortcut: ['/icon-192.png'],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  openGraph: {
    title: 'دكان — متجرك على واتساب',
    description: 'رابط متجر خاص، طلبات واتساب جاهزة، دفع وتتبع شحنة ومخزون وتقارير أرباح.',
    images: [{ url: '/logo.webp' }],
    locale: 'ar_EG',
    type: 'website',
  },
};

export const viewport = { themeColor: '#074f43', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }) {
  return <html lang="ar" dir="rtl"><body>{children}</body></html>;
}
