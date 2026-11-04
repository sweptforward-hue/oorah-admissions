# Oorah Admissions — Firebase Architecture & Migration Guide

## Overview
This document outlines the transition of the **Oorah Admissions Platform** from Supabase to **Firebase (Google Cloud Platform)** on the Blaze Plan.

---

## 1. Architecture Components

### Client-Side (`src/lib/firebase/client.ts`)
- **Modular Firebase SDK** (`firebase/app`, `firebase/auth`, `firebase/firestore`, `firebase/storage`).
- Real-time listeners on `campers` and `vaad_votes`.
- Secure client-side uploads to Firebase Storage.

### Server-Side (`src/lib/firebase/server.ts`)
- **Firebase Admin SDK** (`firebase-admin`).
- Service account credential authentication (`enhanced-victor-470022-a2-1840e43737ef.json` / environment variables).
- Privileged operations, user role enforcement, and session cookie validation.

### Universal Adapter (`src/lib/firebase/adapter.ts`)
- Provides a compatibility query builder mapping `.from(table).select().eq()...` to Firestore.
- Graceful offline fallback to local persistent store (`src/lib/persistence/store.ts`).

---

## 2. Firestore Collections & Security

- **`users`**: User records, roles (`admin`, `staff`), and active state.
- **`kids`**: Camper application records, status IDs, grade, school, and voting state.
- **`statuses`**: Admissions pipeline stages (Applied, Reviewing, Accepted, etc.).
- **`vaad_choices`**: Voting options (Approve, Hold, Decline).
- **`vaad_votes`**: Staff and admin votes on camper applications.
- **`audit_logs`**: Immutable audit logs of administrative actions.
- **`custom_fields`**: Dynamic custom form fields.

Security rules are codified in `firestore.rules` and storage access rules in `storage.rules`.

---

## 3. Environment Configuration

```env
# Client-side (Public)
NEXT_PUBLIC_FIREBASE_API_KEY=your_web_api_key
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=your_project.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=enhanced-victor-470022-a2
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=your_project.appspot.com
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=your_messaging_sender_id
NEXT_PUBLIC_FIREBASE_APP_ID=your_app_id

# Server-side (Private)
FIREBASE_PROJECT_ID=enhanced-victor-470022-a2
FIREBASE_CLIENT_EMAIL=codespace@enhanced-victor-470022-a2.iam.gserviceaccount.com
FIREBASE_SERVICE_ACCOUNT_KEY=enhanced-victor-470022-a2-1840e43737ef.json
```

---

## 4. Local Emulators & Development

To run the Firebase local emulators:
```bash
npx firebase emulators:start
```
The application will automatically detect emulator ports defined in `firebase.json`.
