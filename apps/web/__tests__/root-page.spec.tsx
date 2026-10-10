/**
 * @jest-environment node
 */
import { redirect } from 'next/navigation';

jest.mock('next/navigation', () => ({
  redirect: jest.fn(),
}));

describe('Root page (/)', () => {
  it('calls redirect to /dashboard', async () => {
    // Import after mocks are set up
    const { default: RootPage } = await import('../app/page');
    RootPage();
    expect(redirect).toHaveBeenCalledWith('/dashboard');
  });
});
