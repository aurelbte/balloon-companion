import { NextResponse, type NextRequest } from 'next/server';
import { FIXTURE_PREFIX, isRelayFixtureConfiguration } from './app/lib/relayFixtureConfig';

// This deployment serves synthetic fixtures only. Do not initialize the application.
export function proxy(request: NextRequest) {
  const denied = (status: number) => new Response(null, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
  if (!isRelayFixtureConfiguration(process.env)) return denied(503);
  if (request.method !== 'GET' || request.nextUrl.search) return denied(404);

  const path = request.nextUrl.pathname;
  if (path === '/') {
    return new Response('<!doctype html><meta charset="utf-8"><title>OpenAIP relay fixtures</title><h1>Protected OpenAIP relay fixtures</h1><p>Use the manual console validation script. No flight application is loaded.</p>', {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
  if (!path.startsWith(`/api/airspace-r2/${FIXTURE_PREFIX}`)) return denied(404);
  return NextResponse.next();
}
