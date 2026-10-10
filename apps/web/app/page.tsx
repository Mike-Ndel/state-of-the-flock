import { redirect } from 'next/navigation';

/**
 * Root route — redirects to the dashboard.
 *
 * The mobile layout's AuthProvider handles the downstream auth checks:
 *   - No token → /login
 *   - mustChangePassword → /change-password
 *   - Authenticated → renders /dashboard
 */
export default function RootPage() {
  redirect('/dashboard');
}
