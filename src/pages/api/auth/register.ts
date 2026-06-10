import type { APIRoute } from 'astro';
import { createSession, registerUser, setSessionCookie } from '../../../lib/auth';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const form = await request.formData();
  const email = String(form.get('email') ?? '');
  const password = String(form.get('password') ?? '');
  const displayName = String(form.get('displayName') ?? '');

  if (!email || password.length < 8) {
    return redirect('/register?error=invalid');
  }

  try {
    const user = await registerUser(email, password, displayName);
    const token = await createSession(user.id);
    setSessionCookie(cookies, token);
    return redirect('/lists');
  } catch {
    return redirect('/register?error=exists');
  }
};
