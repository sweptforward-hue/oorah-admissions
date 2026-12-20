import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { SESSION_COOKIE_NAME } from '@/lib/firebase/collections'

function isAllowedForwardedHost(forwardedHost: string, request: NextRequest): boolean {
  const normalized = forwardedHost.trim().toLowerCase()
  if (!normalized || normalized.includes('/') || normalized.includes('@') || normalized.includes('\\')) {
    return false
  }
  const hostname = normalized.split(':')[0]

  // Allow localhost and 127.0.0.1
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return true
  }

  // Allow Firebase App Hosting domains
  if (hostname.endsWith('.hosted.app')) {
    return true
  }

  // Allow configured NEXT_PUBLIC_APP_URL host
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim()
  if (appUrl) {
    try {
      const configuredHost = new URL(appUrl).host.toLowerCase()
      if (normalized === configuredHost || hostname === configuredHost.split(':')[0]) {
        return true
      }
    } catch {
      // Ignore invalid NEXT_PUBLIC_APP_URL
    }
  }

  // Allow exact match with request host header
  const reqHost = request.headers.get('host')?.split(',')[0]?.trim().toLowerCase()
  if (reqHost && normalized === reqHost) {
    return true
  }

  return false
}

function getRequestOrigin(request: NextRequest): string {
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
  if (forwardedHost && isAllowedForwardedHost(forwardedHost, request)) {
    const rawProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
    const forwardedProto = rawProto === 'http' || rawProto === 'https' ? rawProto : 'https'
    return `${forwardedProto}://${forwardedHost}`
  }
  return request.nextUrl.origin
}

export function proxy(request: NextRequest) {
  const response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  })

  const { pathname, search } = request.nextUrl

  const protectedPrefixes = [
    '/admin',
    '/dashboard',
    '/campers',
    '/staff',
    '/kids',
    '/session-a',
    '/session-b',
  ]

  const isProtected = protectedPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  )

  // Edge-runtime-safe presence check only; full cryptographic verification
  // and RBAC happen on the server via verifySessionCookie() + Firestore.
  const hasSessionCookie = Boolean(request.cookies.get(SESSION_COOKIE_NAME)?.value)

  if (isProtected && !hasSessionCookie) {
    const origin = getRequestOrigin(request)
    const loginUrl = new URL('/login', origin)
    const nextPath = `${pathname}${search || ''}`
    if (nextPath && nextPath.startsWith('/') && !nextPath.startsWith('//')) {
      loginUrl.searchParams.set('next', nextPath)
    }
    return NextResponse.redirect(loginUrl)
  }

  return response
}

export const middleware = proxy
export default proxy

export const config = {
  matcher: [
    '/login',
    '/admin/:path*',
    '/dashboard',
    '/dashboard/:path*',
    '/campers',
    '/campers/:path*',
    '/staff',
    '/staff/:path*',
    '/kids',
    '/kids/:path*',
    '/session-a',
    '/session-a/:path*',
    '/session-b',
    '/session-b/:path*',
  ],
}
