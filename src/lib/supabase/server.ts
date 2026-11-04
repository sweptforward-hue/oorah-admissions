import { createFirestoreAdapter } from '../firebase/adapter'

export async function createClient() {
  return createFirestoreAdapter()
}

export function createAdminClient() {
  return createFirestoreAdapter()
}

/**
 * Universal Server Firebase-backed Client.
 * Backwards compatible with legacy createServerSupabaseClient() calls.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createServerSupabaseClient(): any {
  return createFirestoreAdapter()
}

export default createServerSupabaseClient
