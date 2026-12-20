'use client'

import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app'
import {
  getAuth,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  type Auth,
  type UserCredential,
} from 'firebase/auth'
import { getFirestore, type Firestore } from 'firebase/firestore'
import { getStorage, type FirebaseStorage } from 'firebase/storage'
import { getFirebaseConfig } from './config'

let app: FirebaseApp | null = null
let auth: Auth | null = null
let db: Firestore | null = null
let storage: FirebaseStorage | null = null

function assertBrowser(caller: string): void {
  if (typeof window === 'undefined') {
    throw new Error(
      `[firebase/client] ${caller}() must only be called in a browser environment.`
    )
  }
}

export function getFirebaseApp(): FirebaseApp {
  assertBrowser('getFirebaseApp')
  if (!app) {
    app = getApps().length > 0 ? getApp() : initializeApp(getFirebaseConfig())
  }
  return app
}

export function getFirebaseAuth(): Auth {
  assertBrowser('getFirebaseAuth')
  if (!auth) {
    auth = getAuth(getFirebaseApp())
  }
  return auth
}

export function getFirebaseDb(): Firestore {
  assertBrowser('getFirebaseDb')
  if (!db) {
    db = getFirestore(getFirebaseApp())
  }
  return db
}

export function getFirebaseStorageInstance(): FirebaseStorage {
  assertBrowser('getFirebaseStorageInstance')
  if (!storage) {
    storage = getStorage(getFirebaseApp())
  }
  return storage
}

/**
 * Simple Google Sign-In using ONLY standard identity scopes (`email`, `profile`, `openid`).
 * Does NOT request Drive access, offline access, or forced consent prompts.
 */
export async function signInWithGoogleSimple(): Promise<UserCredential> {
  const clientAuth = getFirebaseAuth()
  const provider = new GoogleAuthProvider()
  provider.addScope('email')
  provider.addScope('profile')
  provider.addScope('openid')
  return signInWithPopup(clientAuth, provider)
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<UserCredential> {
  return signInWithEmailAndPassword(getFirebaseAuth(), email, password)
}

export async function signOutClient(): Promise<void> {
  await firebaseSignOut(getFirebaseAuth())
}

export async function getCurrentIdToken(
  forceRefresh = false
): Promise<string | null> {
  const clientAuth = getFirebaseAuth()
  const currentUser = clientAuth.currentUser
  if (!currentUser) return null
  return currentUser.getIdToken(forceRefresh)
}

export const firebaseApp = getFirebaseApp
export const firebaseAuth = getFirebaseAuth
export const firestore = getFirebaseDb
export const firebaseStorage = getFirebaseStorageInstance
