'use server'

import { cookies } from 'next/headers'
import { getAdminDb, verifySessionCookie } from '@/lib/firebase/server'
import { COLLECTIONS, SESSION_COOKIE_NAME } from '@/lib/firebase/collections'

const MASTER_ADMIN_EMAIL = 'azrielcohenca@gmail.com'

export interface AuthUser {
  id: string
  role: string
  active: boolean
  full_name: string
  name: string
  email: string
  avatarUrl?: string
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies()
  const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value

  if (!sessionCookie) {
    return null
  }

  const decoded = await verifySessionCookie(sessionCookie, true)
  if (!decoded) {
    return null
  }

  const email = (decoded.email || '').trim()
  const isMasterAdmin =
    decoded.email_verified === true && email.toLowerCase() === MASTER_ADMIN_EMAIL
  const fallbackName =
    (typeof decoded.name === 'string' && decoded.name.trim()) ||
    (email ? email.split('@')[0] : 'User')
  const fallbackAvatar =
    typeof decoded.picture === 'string' ? decoded.picture : undefined

  try {
    const userDoc = await getAdminDb()
      .collection(COLLECTIONS.users)
      .doc(decoded.uid)
      .get()

    if (userDoc.exists) {
      const data = userDoc.data() || {}
      if (data.active === false) {
        return null
      }

      const resolvedName =
        (typeof data.full_name === 'string' && data.full_name.trim()) ||
        (typeof data.name === 'string' && data.name.trim()) ||
        fallbackName
      const resolvedEmail =
        (typeof data.email === 'string' && data.email.trim()) || email
      const resolvedRole = isMasterAdmin
        ? 'admin'
        : typeof data.role === 'string' && data.role.trim()
          ? data.role.trim()
          : 'viewer'
      const resolvedAvatar =
        typeof data.avatar_url === 'string' && data.avatar_url.trim()
          ? data.avatar_url.trim()
          : fallbackAvatar

      return {
        id: decoded.uid,
        role: resolvedRole,
        active: data.active !== false,
        full_name: resolvedName,
        name: resolvedName,
        email: resolvedEmail,
        ...(resolvedAvatar ? { avatarUrl: resolvedAvatar } : {}),
      }
    }
  } catch (err) {
    console.error('[auth/authorization] Failed to load user doc:', err)
    // Fail closed for non-master-admin users when Firestore lookup fails
    if (!isMasterAdmin) {
      return null
    }
  }

  return {
    id: decoded.uid,
    role: isMasterAdmin ? 'admin' : 'viewer',
    active: true,
    full_name: fallbackName,
    name: fallbackName,
    email,
    ...(fallbackAvatar ? { avatarUrl: fallbackAvatar } : {}),
  }
}

export async function requireAdminRole(): Promise<AuthUser> {
  const user = await getCurrentUser()
  if (!user || user.role !== 'admin' || user.active === false) {
    throw new Error('Unauthorized: Admin role required')
  }
  return user
}
