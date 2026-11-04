import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

export async function proxy(request: NextRequest) {
  const response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  })

  const { pathname } = request.nextUrl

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

  // Dev cookie or Firebase session cookie
  const devAuth = request.cookies.get('oorah_dev_auth')?.value
  const sessionCookie = request.cookies.get('__session')?.value || request.cookies.get('session')?.value

  const isAuthenticated = devAuth === 'admin' || devAuth === 'staff' || Boolean(sessionCookie)
  const isAdmin = devAuth === 'admin' || (Boolean(sessionCookie) && request.cookies.get('oorah_role')?.value === 'admin')

  // Redirection for /login if already authenticated
  if (pathname === '/login') {
    if (isAuthenticated) {
      return NextResponse.redirect(new URL('/dashboard', request.url))
    }
    return response
  }

  // Enforcement for protected routes
  if (isProtected) {
    if (!isAuthenticated) {
      return NextResponse.redirect(new URL('/login', request.url))
    }

    if (pathname.startsWith('/admin') && !isAdmin && devAuth !== 'admin') {
      return NextResponse.redirect(new URL('/access-denied?reason=admin_required', request.url))
    }
  }

  return response
}

export const middleware = proxy
export default proxy

export const config = {
  matcher: [
    '/login',
    '/admin/:path*',
    '/dashboard/:path*',
    '/dashboard',
    '/campers/:path*',
    '/kids/:path*',
    '/session-a/:path*',
    '/session-b/:path*',
  ],
}
