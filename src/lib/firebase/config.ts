/**
 * Shared Firebase client configuration.
 * Reads `NEXT_PUBLIC_FIREBASE_*` environment variables only.
 * Never provides fake/demo API keys or secrets.
 */

export const DEFAULT_FIREBASE_PROJECT_ID = 'enhanced-victor-470022-a2'

export interface FirebaseConfig {
  apiKey: string
  authDomain: string
  projectId: string
  storageBucket: string
  messagingSenderId: string
  appId: string
}

export function getFirebaseProjectId(): string {
  return (
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() ||
    DEFAULT_FIREBASE_PROJECT_ID
  )
}

export function getFirebaseStorageBucket(): string {
  const explicit = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim()
  if (explicit) return explicit
  return `${getFirebaseProjectId()}.firebasestorage.app`
}

export function getFirebaseConfig(): FirebaseConfig {
  const projectId = getFirebaseProjectId()
  return {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim() || '',
    authDomain:
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() ||
      `${projectId}.firebaseapp.com`,
    projectId,
    storageBucket: getFirebaseStorageBucket(),
    messagingSenderId:
      process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID?.trim() || '',
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.trim() || '',
  }
}

export function isFirebaseClientConfigured(): boolean {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim()
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim()
  const appId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.trim()
  return Boolean(apiKey && projectId && appId)
}
