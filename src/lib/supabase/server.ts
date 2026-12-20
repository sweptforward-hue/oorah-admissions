/**
 * Server-side Firebase compatibility wrapper for legacy `@/lib/supabase/server` imports.
 * Delegates directly to the real Firebase Admin Firestore/Auth/Storage adapter
 * and reads Next.js request cookies so `auth.getUser()` verifies `__session`.
 */

import { createFirestoreAdapter } from '../firebase/adapter'

async function getNextCookie(name: string): Promise<string | undefined> {
  try {
    const { cookies } = await import('next/headers')
    const cookieStore = await cookies()
    return cookieStore.get(name)?.value
  } catch {
    return undefined
  }
}

export async function createClient() {
  return createFirestoreAdapter({ getCookieValue: getNextCookie })
}

export function createAdminClient() {
  return createFirestoreAdapter()
}

/**
 * Universal Server Firebase-backed Client.
 * Backwards compatible with both sync `createServerSupabaseClient()` and
 * awaited `await createServerSupabaseClient()` callers.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createServerSupabaseClient(): any {
  return createFirestoreAdapter({ getCookieValue: getNextCookie })
}

export default createServerSupabaseClient
