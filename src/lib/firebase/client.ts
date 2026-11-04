import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app'
import { getAuth, type Auth } from 'firebase/auth'
import { getFirestore, type Firestore } from 'firebase/firestore'
import { getStorage, type FirebaseStorage } from 'firebase/storage'
import { getFirebaseConfig } from './config'

let app: FirebaseApp | null = null
let auth: Auth | null = null
let db: Firestore | null = null
let storage: FirebaseStorage | null = null

export function getFirebaseApp(): FirebaseApp {
  if (typeof window === 'undefined') {
    // In server environments, initialize or reuse app
    return getApps().length === 0 ? initializeApp(getFirebaseConfig()) : getApp()
  }

  if (!app) {
    app = getApps().length === 0 ? initializeApp(getFirebaseConfig()) : getApp()
  }
  return app
}

export function getFirebaseAuth(): Auth {
  if (!auth) {
    auth = getAuth(getFirebaseApp())
  }
  return auth
}

export function getFirebaseDb(): Firestore {
  if (!db) {
    db = getFirestore(getFirebaseApp())
  }
  return db
}

export function getFirebaseStorageInstance(): FirebaseStorage {
  if (!storage) {
    storage = getStorage(getFirebaseApp())
  }
  return storage
}

export const firebaseApp = getFirebaseApp
export const firebaseAuth = getFirebaseAuth
export const firestore = getFirebaseDb
export const firebaseStorage = getFirebaseStorageInstance
