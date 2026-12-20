import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { FieldValue } from 'firebase-admin/firestore'
import { getAdminAuth, getAdminDb, verifySessionCookie } from '@/lib/firebase/server'
import { COLLECTIONS, SESSION_COOKIE_NAME } from '@/lib/firebase/collections'

const MASTER_ADMIN_EMAIL = 'azrielcohenca@gmail.com'
const FIVE_DAYS_MS = 5 * 24 * 60 * 60 * 1000
const FIVE_DAYS_SECONDS = 5 * 24 * 60 * 60

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null)
    const idToken = typeof body?.idToken === 'string' ? body.idToken.trim() : ''

    if (!idToken) {
      return NextResponse.json(
        { error: 'Missing idToken' },
        { status: 400 }
      )
    }

    const adminAuth = getAdminAuth()
    let decoded
    try {
      decoded = await adminAuth.verifyIdToken(idToken, true)
    } catch {
      return NextResponse.json(
        { error: 'Invalid or expired ID token' },
        { status: 401 }
      )
    }

    const email = (decoded.email || '').trim().toLowerCase()
    const isMasterAdmin =
      decoded.email_verified === true && email === MASTER_ADMIN_EMAIL
    const displayName =
      (typeof decoded.name === 'string' && decoded.name.trim()) ||
      (email ? email.split('@')[0] : 'User')

    const db = getAdminDb()
    const userRef = db.collection(COLLECTIONS.users).doc(decoded.uid)
    const userSnap = await userRef.get()

    let role: string
    let active = true
    let fullName = displayName

    if (!userSnap.exists) {
      // Check if a seeded user doc already exists by email (e.g. from seed_firestore.ts)
      let seededData: Record<string, unknown> | null = null
      if (email) {
        const byEmailSnap = await db
          .collection(COLLECTIONS.users)
          .where('email', '==', email)
          .limit(1)
          .get()
        if (!byEmailSnap.empty) {
          seededData = (byEmailSnap.docs[0].data() || {}) as Record<string, unknown>
        }
      }

      if (seededData) {
        if (seededData.active === false) {
          return NextResponse.json(
            { error: 'Your account has been deactivated. Please contact an administrator.' },
            { status: 403 }
          )
        }
        role = isMasterAdmin
          ? 'admin'
          : typeof seededData.role === 'string' && seededData.role.trim()
            ? seededData.role.trim()
            : 'viewer'
        fullName =
          (typeof seededData.full_name === 'string' && seededData.full_name.trim()) ||
          (typeof seededData.name === 'string' && seededData.name.trim()) ||
          displayName
        active = seededData.active !== false
        const vaadSession = seededData.vaad_session ?? null
        await userRef.set({
          ...seededData,
          id: decoded.uid,
          email,
          name: fullName,
          full_name: fullName,
          role,
          active,
          ...(vaadSession !== null ? { vaad_session: vaadSession } : {}),
          avatar_url:
            (typeof seededData.avatar_url === 'string' && seededData.avatar_url.trim()) ||
            (typeof decoded.picture === 'string' ? decoded.picture : null),
          created_at: seededData.created_at ?? FieldValue.serverTimestamp(),
          updated_at: FieldValue.serverTimestamp(),
        })
      } else {
        // Auto-provision minimal doc ONLY if absent; never grant admin unless verified master admin
        role = isMasterAdmin ? 'admin' : 'viewer'
        active = true
        await userRef.set({
          id: decoded.uid,
          email: decoded.email || '',
          name: displayName,
          full_name: displayName,
          role,
          active: true,
          avatar_url: typeof decoded.picture === 'string' ? decoded.picture : null,
          created_at: FieldValue.serverTimestamp(),
          updated_at: FieldValue.serverTimestamp(),
        })
      }
    } else {
      const data = userSnap.data() || {}
      if (data.active === false) {
        return NextResponse.json(
          { error: 'Your account has been deactivated. Please contact an administrator.' },
          { status: 403 }
        )
      }
      role = isMasterAdmin
        ? 'admin'
        : typeof data.role === 'string' && data.role.trim()
          ? data.role.trim()
          : 'viewer'
      fullName =
        (typeof data.full_name === 'string' && data.full_name.trim()) ||
        (typeof data.name === 'string' && data.name.trim()) ||
        displayName
      active = data.active !== false
    }

    const sessionCookie = await adminAuth.createSessionCookie(idToken, {
      expiresIn: FIVE_DAYS_MS,
    })

    const response = NextResponse.json({
      ok: true,
      user: {
        id: decoded.uid,
        email: decoded.email || '',
        name: fullName,
        full_name: fullName,
        role,
        active,
      },
    })

    response.cookies.set(SESSION_COOKIE_NAME, sessionCookie, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: FIVE_DAYS_SECONDS,
    })

    return response
  } catch (err) {
    console.error('[api/auth/session] POST error:', err)
    return NextResponse.json(
      { error: 'Failed to create session' },
      { status: 500 }
    )
  }
}

export async function DELETE(request: NextRequest) {
  const sessionCookie = request.cookies.get(SESSION_COOKIE_NAME)?.value

  if (sessionCookie) {
    try {
      const decoded = await verifySessionCookie(sessionCookie, false)
      if (decoded?.sub) {
        await getAdminAuth().revokeRefreshTokens(decoded.sub)
      }
    } catch {
      // Ignore revocation errors for expired/invalid cookies during sign-out
    }
  }

  const response = NextResponse.json({ ok: true })
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  })

  return response
}
