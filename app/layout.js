import './globals.css';

export const metadata = {
  metadataBase: new URL('https://dokan-app-three.vercel.app'),
  title: 'دكان — متجرك على واتساب',
  description: 'رابط متجر خاص، طلبات واتساب جاهزة، دفع وتتبع شحنة ومخزون وتقارير أرباح.',
  icons: {
    icon: [{ url: '/logo.webp', type: 'image/webp' }],
    shortcut: ['/logo.webp'],
    apple: [{ url: '/logo.webp' }],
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
