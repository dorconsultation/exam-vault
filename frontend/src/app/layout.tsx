import type { Metadata } from 'next';
import './globals.css';
import { AuthProvider } from '@/providers/auth-provider';
import { Sidebar } from '@/components/sidebar';

export const metadata: Metadata = {
  title: 'DOR Exam Vault | Secure Examination Integrity',
  description: 'Enterprise-grade blockchain-based examination integrity system',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="bg-gray-950 text-white min-h-screen">
        <AuthProvider>
          <Sidebar />
          <main className="lg:ml-64 min-h-screen">
            {children}
          </main>
        </AuthProvider>
      </body>
    </html>
  );
}
