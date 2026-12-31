import { NextRequest, NextResponse } from 'next/server';
import { getClientIp, authRateLimiter } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

/**
 * Initiates direct Google OAuth 2.0 authorization code flow.
 * Connects directly to Google OAuth without using Supabase OAuth intermediary.
 */
export async function GET(request: NextRequest) {
  // Accurately resolve origin for both localhost and production
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || request.nextUrl.host;
  const proto = request.headers.get('x-forwarded-proto') || (host.includes('localhost') ? 'http' : 'https');
  const origin = `${proto}://${host}`;

  // IP rate limiting against brute-force / DoS
  const clientIp = getClientIp(request);
  const rateCheck = authRateLimiter.check(`oauth_init_${clientIp}`);
  if (!rateCheck.success) {
    return NextResponse.redirect(
      `${origin}/?auth_error=${encodeURIComponent('Too many sign-in attempts. Please wait a few moments before trying again.')}`
    );
  }

  const clientId = (
    process.env.GOOGLE_CLIENT_ID ||
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
    ''
  ).replace(/['"]/g, '').trim();

  const ALLOWED_CALLBACK_PATHS = new Set([
    '/auth/callback/google',
    '/api/auth/google/callback',
    '/api/auth/callback/google',
  ]);

  const searchParams = request.nextUrl.searchParams;
  const rawRedirect = searchParams.get('redirect') || '/profile';
  // Prevent open redirects / phishing by allowing only internal relative paths
  const redirectTarget =
    rawRedirect.startsWith('/') &&
    !rawRedirect.startsWith('//') &&
    !rawRedirect.includes('\\')
      ? rawRedirect
      : '/profile';

  const rawCallback = searchParams.get('callback') || '/auth/callback/google';
  const callbackPath = ALLOWED_CALLBACK_PATHS.has(rawCallback)
    ? rawCallback
    : '/auth/callback/google';
  const redirectUri = process.env.GOOGLE_REDIRECT_URI || `${origin}${callbackPath}`;

  const stateData = {
    redirect: redirectTarget,
    origin,
    callbackPath,
  };
  const state = Buffer.from(JSON.stringify(stateData)).toString('base64url');

  const googleAuthUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  googleAuthUrl.searchParams.set('client_id', clientId);
  googleAuthUrl.searchParams.set('redirect_uri', redirectUri);
  googleAuthUrl.searchParams.set('response_type', 'code');
  googleAuthUrl.searchParams.set('scope', 'openid email profile');
  googleAuthUrl.searchParams.set('access_type', 'offline');
  googleAuthUrl.searchParams.set('prompt', 'select_account');
  googleAuthUrl.searchParams.set('state', state);

  return NextResponse.redirect(googleAuthUrl.toString());
}
