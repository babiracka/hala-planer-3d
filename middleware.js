const REALM = 'Planer Hali 3D';

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

const PUBLIC_PWA_PATHS = new Set([
  '/manifest.webmanifest',
  '/sw.js',
  '/icon-192.png',
  '/icon-512.png',
]);

export default function middleware(request) {
  const pathname = new URL(request.url).pathname;
  if (PUBLIC_PWA_PATHS.has(pathname)) {
    return new Response(null, {
      headers: { 'x-middleware-next': '1' },
    });
  }

  const user = process.env.BASIC_AUTH_USER || 'planer';
  const pass = process.env.BASIC_AUTH_PASS || 'haliniorze';
  const expected = 'Basic ' + btoa(`${user}:${pass}`);

  const authHeader = request.headers.get('authorization') || '';
  if (timingSafeEqual(authHeader, expected)) {
    return new Response(null, {
      headers: { 'x-middleware-next': '1' },
    });
  }

  return new Response('Authentication required', {
    status: 401,
    headers: {
      'WWW-Authenticate': `Basic realm="${REALM}", charset="UTF-8"`,
      'Cache-Control': 'no-store',
    },
  });
}

export const config = {
  matcher: ['/(.*)'],
};
