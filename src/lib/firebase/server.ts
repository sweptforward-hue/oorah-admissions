/**
 * Server-only Firebase Admin SDK initialization.
 * Never import this module from client components.
 */

import * as admin from 'firebase-admin'
import fs from 'fs'
import path from 'path'
import { DEFAULT_FIREBASE_PROJECT_ID } from './config'

function assertServer(): void {
  if (typeof window !== 'undefined') {
    throw new Error(
      '[firebase/server] Firebase Admin SDK must never be imported or used in the browser.'
    )
  }
}

function resolveProjectId(): string {
  return (
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() ||
    DEFAULT_FIREBASE_PROJECT_ID
  )
}

function resolveStorageBucket(projectId: string): string {
  return (
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim() ||
    process.env.FIREBASE_STORAGE_BUCKET?.trim() ||
    `${projectId}.firebasestorage.app`
  )
}

function loadServiceAccountFromFile(filePath: string): admin.credential.Credential | undefined {
  if (!filePath || !fs.existsSync(filePath)) return undefined
  try {
    const content = fs.readFileSync(filePath, 'utf8')
    const parsed = JSON.parse(content)
    return admin.credential.cert(parsed)
  } catch (err) {
    console.warn(`[firebase/server] Failed reading service account file ${filePath}:`, err)
    return undefined
  }
}

function getServiceAccountCredential(projectId: string): admin.credential.Credential | undefined {
  // 1. Explicit env vars (FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY)
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim()
  const rawPrivateKey = process.env.FIREBASE_PRIVATE_KEY
  if (clientEmail && rawPrivateKey) {
    return admin.credential.cert({
      projectId,
      clientEmail,
      privateKey: rawPrivateKey.replace(/\\n/g, '\n'),
    })
  }

  // 2. Explicit FIREBASE_SERVICE_ACCOUNT_KEY file path
  const customKeyPath = process.env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim()
  if (customKeyPath) {
    const cred = loadServiceAccountFromFile(customKeyPath)
    if (cred) return cred
  }

  // 3. Standard GOOGLE_APPLICATION_CREDENTIALS file path
  const gacPath = process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()
  if (gacPath) {
    const cred = loadServiceAccountFromFile(gacPath)
    if (cred) return cred
  }

  // 4. Local workspace service account file (if present, never hardcoded)
  const localPath = path.join(
    process.cwd(),
    'enhanced-victor-470022-a2-1840e43737ef.json'
  )
  const localCred = loadServiceAccountFromFile(localPath)
  if (localCred) return localCred

  // 5. Application Default Credentials (Cloud Run / App Hosting / GCE)
  try {
    return admin.credential.applicationDefault()
  } catch {
    return undefined
  }
}

export function getAdminApp(): admin.app.App {
  assertServer()
  if (admin.apps.length > 0 && admin.apps[0]) {
    return admin.apps[0]
  }

  const projectId = resolveProjectId()
  const storageBucket = resolveStorageBucket(projectId)
  const credential = getServiceAccountCredential(projectId)

  return admin.initializeApp({
    ...(credential ? { credential } : {}),
    projectId,
    storageBucket,
  })
}

export function getAdminAuth(): admin.auth.Auth {
  return admin.auth(getAdminApp())
}

export function getAdminDb(): admin.firestore.Firestore {
  return admin.firestore(getAdminApp())
}

export function getAdminStorage(): admin.storage.Storage {
  return admin.storage(getAdminApp())
}

/**
 * Verifies a Firebase session cookie using Firebase Admin Auth.
 * Returns the decoded token on success, or `null` when missing/invalid/expired.
 * Never falls back to hardcoded fake users.
 */
export async function verifySessionCookie(
  cookie: string | undefined | null,
  checkRevoked = true
): Promise<admin.auth.DecodedIdToken | null> {
  assertServer()
  if (!cookie || !cookie.trim()) {
    return null
  }
  try {
    return await getAdminAuth().verifySessionCookie(cookie, checkRevoked)
  } catch {
    return null
  }
}

export const adminAuth = getAdminAuth
export const adminDb = getAdminDb
export const adminStorage = getAdminStorage
