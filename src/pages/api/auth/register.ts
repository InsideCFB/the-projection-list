import type { APIRoute } from 'astro';
import { AuthError, createSession, registerUser, setSessionCookie } from '../../../lib/auth';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const form = await request.formData();
  const email = String(form.get('email') ?? '');
  const password = String(form.get('password') ?? '');
  const displayName = String(form.get('displayName') ?? '');
  const username = String(form.get('username') ?? '');

  try {
    const user = await registerUser(email, password, displayName, username);
    const token = await createSession(user.id);
    setSessionCookie(cookies, token);
    return redirect('/lists');
  } catch (error) {
    if (error instanceof AuthError && error.code === 'username') {
      return redirect('/register?error=username');
    }
    if (error instanceof AuthError && error.code === 'invalid') {
      return redirect('/register?error=invalid');
    }
    return redirect('/register?error=exists');
  }
};
