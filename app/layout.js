import './globals.css';

export const metadata = { title: 'دكان — متجرك على واتساب', description: 'رابط متجر خاص، طلبات واتساب جاهزة، دفع وتتبع شحنة ومخزون وتقارير أرباح.' };

export default function RootLayout({ children }) {
  return <html lang="ar" dir="rtl"><body>{children}</body></html>;
}
