# Oorah Admissions — Firebase Architecture & Migration Guide

Target GCP / Firebase Project: **`enhanced-victor-470022-a2`**

## 1. Architecture Decisions

| Layer | Choice | Notes |
| :--- | :--- | :--- |
| **Hosting** | **Firebase App Hosting** (`apphosting.yaml`, backend `oorah-admissions`) | Managed Cloud Run SSR for Next.js App Router with Secret Manager integration. |
| **Database** | **Cloud Firestore** (Native mode) | Hardened rules in `firestore.rules`; composite indexes in `firestore.indexes.json`. |
| **Storage** | **Firebase Storage** | Camper media stored under `/campers/{camperId}/**` (images, videos, PDFs, max 50 MB). |
| **Auth** | **Firebase Authentication** | Email + Password + Google OAuth (`email profile openid` scopes only). |
| **AI** | **Gemini API** (`gemini-3.8-flash`) | Server-side only; `GEMINI_API_KEY` stored in Cloud Secret Manager. |
| **Data Strategy** | **Fresh DB + Canonical Seed** | Seed ONLY Master Admin (`Azrielcohenca@gmail.com`), Head Staff/Office, and VAAD Session A/B assignments. Zero dummy campers, messages, or votes. |

---

## 2. Canonical Collections & Security Rules

Security rules in [`firestore.rules`](../firestore.rules) follow default-deny and enforce `active != false`:

- **`users`**: Profile & RBAC records. Non-admin users **cannot** self-write `role`, `is_admin`, `active`, `vaad_session`, or `email`. Master Admin (`Azrielcohenca@gmail.com`) is protected from deletion.
- **`staff`**, **`vaad_members`**: Canonical roster & committee membership (admin write, active staff/VAAD read).
- **`client_categories`**, **`years`**, **`sessions`**, **`statuses`**, **`vaad_choices`**, **`custom_fields`**, **`custom_field_definitions`**: Reference/configuration collections (admin write, active read).
- **`campers`**, **`camper_years`**, **`camper_media`**, **`bunk_assignments`**, **`custom_field_values`**, **`exports`**: Core admissions data (staff/VAAD read, staff write, admin delete).
- **`camper_messages`**: Staff/VAAD camper discussion messages (author-scoped create/update, size-limited).
- **`vaad_votes`**: Committee votes per camper & session (voter-scoped for non-admins).
- **`status_history`**: Append-only status transition history.
- **`audit_log`**: Canonical append-only audit log (admin read, no client update or delete).
- **`notifications`**: Recipient-scoped notifications (owner can only toggle `read` / `read_at`).
- **`ai_conversations`**, **`ai_messages`**: Owner-scoped AI assistant threads.
- Legacy adapter collection aliases (`kids`, `kid_*`, `chat_messages`, etc.) remain scoped with matching rules during transition.

Storage rules in [`storage.rules`](../storage.rules):
- `/campers/{camperId}/**`: Active authenticated users read; active staff/admin upload (images, videos, PDFs, max 50 MB); admin delete.
- `/avatars/{userId}/**`: Active users read; owner/admin upload images (max 5 MB).
- All other paths default-deny.

---

## 3. GCP / Firebase Console Setup Checklist (`enhanced-victor-470022-a2`)

1. **Upgrade to Blaze Plan**
   - Firebase Console → Project `enhanced-victor-470022-a2` → Usage and billing → Blaze (Pay as you go). Required for Firebase App Hosting and Cloud Storage.
2. **Enable Firebase Authentication**
   - Enable **Email/Password** provider.
   - Enable **Google** provider using basic scopes only (`email`, `profile`, `openid`).
   - Add authorized domains (`localhost`, `<backend>--enhanced-victor-470022-a2.us-central1.hosted.app`, and any custom domain).
3. **Create Cloud Firestore Database**
   - Mode: **Native mode**.
   - Select production region (e.g., `us-central1`).
   - Deploy rules & indexes:
     ```bash
     npx firebase-tools@latest deploy --only firestore:rules,firestore:indexes
     ```
4. **Enable Firebase Storage**
   - Create default bucket (`enhanced-victor-470022-a2.firebasestorage.app`).
   - Deploy storage rules:
     ```bash
     npx firebase-tools@latest deploy --only storage
     ```
5. **Create Cloud Secret Manager Secrets** (referenced by `apphosting.yaml`)
   ```bash
   npx firebase-tools@latest apphosting:secrets:set NEXT_PUBLIC_FIREBASE_API_KEY
   npx firebase-tools@latest apphosting:secrets:set NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
   npx firebase-tools@latest apphosting:secrets:set NEXT_PUBLIC_FIREBASE_APP_ID
   npx firebase-tools@latest apphosting:secrets:set FIREBASE_CLIENT_EMAIL
   npx firebase-tools@latest apphosting:secrets:set FIREBASE_PRIVATE_KEY
   npx firebase-tools@latest apphosting:secrets:set GEMINI_API_KEY
   ```
   Grant access to the App Hosting backend once created:
   ```bash
   for s in NEXT_PUBLIC_FIREBASE_API_KEY NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID NEXT_PUBLIC_FIREBASE_APP_ID FIREBASE_CLIENT_EMAIL FIREBASE_PRIVATE_KEY GEMINI_API_KEY; do
     npx firebase-tools@latest apphosting:secrets:grantaccess "$s" --backend oorah-admissions
   done
   ```
6. **Create & Deploy Firebase App Hosting Backend**
   - Connect GitHub repo or deploy from source via `firebase.json` (`apphosting.backendId: oorah-admissions`, `rootDir: /`).
   - Run:
     ```bash
     npx firebase-tools@latest deploy --only apphosting
     ```
   - Update `NEXT_PUBLIC_APP_URL` in `apphosting.yaml` if using a custom domain.

---

## 4. Seeding the Canonical Roster

Run the idempotent seed script in dry-run mode first:
```bash
npx tsx scripts/seed_firestore.ts --dry-run
```
Then commit against `enhanced-victor-470022-a2` (with ADC or service-account env vars configured):
```bash
npx tsx scripts/seed_firestore.ts
```

This seeds only:
- 1 Master Admin (`Azrielcohenca@gmail.com`)
- 7 Head Staff / Office accounts
- 6 VAAD Committee assignments (3 Session A, 3 Session B)
- 0 dummy campers, messages, or votes

---

## 5. Local Emulators

Start Auth (9099), Firestore (8080), Storage (9199), and Emulator UI (4000):
```bash
npx firebase-tools@latest emulators:start
```
