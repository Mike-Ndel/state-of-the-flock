import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'State of the Flock — First Love Church',
  description: 'Church management platform for First Love Church.',
  icons: { icon: '/logo.jpg' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
