import * as admin from 'firebase-admin'
import fs from 'fs'
import path from 'path'

function getServiceAccountCredential() {
  // 1. Explicit Service Account Path
  const customPath = process.env.FIREBASE_SERVICE_ACCOUNT_KEY
  if (customPath && fs.existsSync(customPath)) {
    try {
      const content = fs.readFileSync(customPath, 'utf8')
      return admin.credential.cert(JSON.parse(content))
    } catch (e) {
      console.warn('Failed reading FIREBASE_SERVICE_ACCOUNT_KEY:', e)
    }
  }

  // 2. Bundled Service Account in Workspace
  const bundledPath = path.join(process.cwd(), 'enhanced-victor-470022-a2-1840e43737ef.json')
  if (fs.existsSync(bundledPath)) {
    try {
      const content = fs.readFileSync(bundledPath, 'utf8')
      return admin.credential.cert(JSON.parse(content))
    } catch (e) {
      console.warn('Failed reading bundled service account:', e)
    }
  }

  // 3. Environment Variables
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n')
  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'enhanced-victor-470022-a2'

  if (clientEmail && privateKey) {
    return admin.credential.cert({
      projectId,
      clientEmail,
      privateKey,
    })
  }

  // 4. Default Application Default Credentials
  try {
    return admin.credential.applicationDefault()
  } catch {
    return undefined
  }
}

export function getAdminApp(): admin.app.App {
  if (admin.apps.length > 0 && admin.apps[0]) {
    return admin.apps[0]
  }

  const credential = getServiceAccountCredential()
  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'enhanced-victor-470022-a2'

  return admin.initializeApp({
    credential,
    projectId,
    storageBucket: `${projectId}.appspot.com`,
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

export const adminAuth = getAdminAuth
export const adminDb = getAdminDb
export const adminStorage = getAdminStorage
