/**
 * Idempotent Firestore seed script for Oorah Admissions.
 *
 * Seeds ONLY canonical roster data (ZERO dummy campers, messages, or votes):
 *   - Master Admin: Azriel Cohenca (Azrielcohenca@gmail.com)
 *   - Head Staff & Office roster (Session A & B)
 *   - VAAD Committee assignments (Session A & B)
 *
 * Usage:
 *   npx tsx scripts/seed_firestore.ts --dry-run
 *   npx tsx scripts/seed_firestore.ts
 *
 * Authentication (when not using --dry-run):
 *   Uses Application Default Credentials (ADC) or FIREBASE_SERVICE_ACCOUNT_KEY
 *   or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY for project
 *   enhanced-victor-470022-a2.
 */

import * as fs from 'node:fs'
import * as admin from 'firebase-admin'

const PROJECT_ID =
  process.env.FIREBASE_PROJECT_ID ||
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
  'enhanced-victor-470022-a2'

const isDryRun = process.argv.includes('--dry-run')

type UserRole = 'admin' | 'staff' | 'vaad'
type VaadSession = 'A' | 'B'

interface SeedUserRecord {
  email: string
  display_name: string
  role: UserRole
  is_admin: boolean
  is_master_admin: boolean
  active: boolean
  vaad_sessions: VaadSession[]
  source: string
}

interface SeedStaffRecord {
  email: string
  name: string
  title: string
  active: boolean
  is_dual_vaad: boolean
}

interface SeedVaadMemberRecord {
  email: string
  name: string | null
  session: VaadSession
  active: boolean
  notes: string
}

const CANONICAL_USERS: SeedUserRecord[] = [
  {
    email: 'Azrielcohenca@gmail.com',
    display_name: 'Azriel Cohenca',
    role: 'admin',
    is_admin: true,
    is_master_admin: true,
    active: true,
    vaad_sessions: [],
    source: 'canonical_master_admin',
  },
  {
    email: 'Miriam.Silverman@oorah.org',
    display_name: 'Miriam Silverman',
    role: 'staff',
    is_admin: false,
    is_master_admin: false,
    active: true,
    vaad_sessions: [],
    source: 'canonical_head_staff_office',
  },
  {
    email: 'nuch12345@aol.com',
    display_name: 'nuch12345@aol.com',
    role: 'staff',
    is_admin: false,
    is_master_admin: false,
    active: true,
    vaad_sessions: [],
    source: 'canonical_head_staff_office',
  },
  {
    email: 'Avi.Levitin@oorah.org',
    display_name: 'Avi Levitin',
    role: 'staff',
    is_admin: false,
    is_master_admin: false,
    active: true,
    vaad_sessions: [],
    source: 'canonical_head_staff_office',
  },
  {
    email: 'Avrohom.Brog@thezone.org',
    display_name: 'Avrohom Brog',
    role: 'staff',
    is_admin: false,
    is_master_admin: false,
    active: true,
    vaad_sessions: [],
    source: 'canonical_head_staff_office',
  },
  {
    email: 'Dovid.Miller@thezone.org',
    display_name: 'Dovid Miller',
    role: 'staff',
    is_admin: false,
    is_master_admin: false,
    active: true,
    vaad_sessions: ['A'],
    source: 'canonical_head_staff_and_vaad_a',
  },
  {
    email: 'Tova.Kohanghadosh@oorah.org',
    display_name: 'Tova Kohanghadosh',
    role: 'staff',
    is_admin: false,
    is_master_admin: false,
    active: true,
    vaad_sessions: [],
    source: 'canonical_head_staff_office',
  },
  {
    email: 'ylevitin86@gmail.com',
    display_name: 'Yaakov Levitin',
    role: 'staff',
    is_admin: false,
    is_master_admin: false,
    active: true,
    vaad_sessions: [],
    source: 'canonical_head_staff_admin',
  },
  {
    email: 'chaim.brisman@oorah.org',
    display_name: 'chaim.brisman@oorah.org',
    role: 'vaad',
    is_admin: false,
    is_master_admin: false,
    active: true,
    vaad_sessions: ['A', 'B'],
    source: 'canonical_vaad_a_b',
  },
  {
    email: 'chaim.reichman@oorah.org',
    display_name: 'chaim.reichman@oorah.org',
    role: 'vaad',
    is_admin: false,
    is_master_admin: false,
    active: true,
    vaad_sessions: ['A', 'B'],
    source: 'canonical_vaad_a_b',
  },
  {
    email: 'chaimzevlan@gmail.com',
    display_name: 'chaimzevlan@gmail.com',
    role: 'vaad',
    is_admin: false,
    is_master_admin: false,
    active: true,
    vaad_sessions: ['B'],
    source: 'canonical_vaad_b',
  },
]

const CANONICAL_STAFF: SeedStaffRecord[] = [
  {
    email: 'Miriam.Silverman@oorah.org',
    name: 'Miriam Silverman',
    title: 'Head Staff / Office',
    active: true,
    is_dual_vaad: false,
  },
  {
    email: 'nuch12345@aol.com',
    name: 'nuch12345@aol.com',
    title: 'Staff / Office',
    active: true,
    is_dual_vaad: false,
  },
  {
    email: 'Avi.Levitin@oorah.org',
    name: 'Avi Levitin',
    title: 'Head Staff / Office',
    active: true,
    is_dual_vaad: false,
  },
  {
    email: 'Avrohom.Brog@thezone.org',
    name: 'Avrohom Brog',
    title: 'Head Staff / Office',
    active: true,
    is_dual_vaad: false,
  },
  {
    email: 'Dovid.Miller@thezone.org',
    name: 'Dovid Miller',
    title: 'Head Staff / Office',
    active: true,
    is_dual_vaad: true,
  },
  {
    email: 'Tova.Kohanghadosh@oorah.org',
    name: 'Tova Kohanghadosh',
    title: 'Head Staff / Office',
    active: true,
    is_dual_vaad: false,
  },
  {
    email: 'ylevitin86@gmail.com',
    name: 'Yaakov Levitin',
    title: 'Head Staff / Administration',
    active: true,
    is_dual_vaad: false,
  },
]

const CANONICAL_VAAD_MEMBERS: SeedVaadMemberRecord[] = [
  // Session A
  {
    email: 'chaim.brisman@oorah.org',
    name: null,
    session: 'A',
    active: true,
    notes: 'Session A Committee',
  },
  {
    email: 'chaim.reichman@oorah.org',
    name: null,
    session: 'A',
    active: true,
    notes: 'Session A Committee',
  },
  {
    email: 'Dovid.Miller@thezone.org',
    name: 'Dovid Miller',
    session: 'A',
    active: true,
    notes: 'Session A Committee (Dual Head Staff & VAAD)',
  },
  // Session B
  {
    email: 'chaim.brisman@oorah.org',
    name: null,
    session: 'B',
    active: true,
    notes: 'Session B Committee',
  },
  {
    email: 'chaimzevlan@gmail.com',
    name: null,
    session: 'B',
    active: true,
    notes: 'Session B Committee',
  },
  {
    email: 'chaim.reichman@oorah.org',
    name: null,
    session: 'B',
    active: true,
    notes: 'Session B Committee',
  },
]

function emailToDocId(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '_')
}

function initAdmin(): admin.firestore.Firestore {
  if (admin.apps.length === 0) {
    const saPath = process.env.FIREBASE_SERVICE_ACCOUNT_KEY
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n')

    if (saPath && fs.existsSync(saPath)) {
      const parsed = JSON.parse(fs.readFileSync(saPath, 'utf8'))
      admin.initializeApp({
        credential: admin.credential.cert(parsed),
        projectId: PROJECT_ID,
      })
    } else if (clientEmail && privateKey) {
      admin.initializeApp({
        credential: admin.credential.cert({
          projectId: PROJECT_ID,
          clientEmail,
          privateKey,
        }),
        projectId: PROJECT_ID,
      })
    } else {
      admin.initializeApp({
        credential: admin.credential.applicationDefault(),
        projectId: PROJECT_ID,
      })
    }
  }
  return admin.firestore()
}

async function main(): Promise<void> {
  const mode = isDryRun ? 'DRY RUN' : 'LIVE WRITE'
  console.log(`[seed_firestore] Project: ${PROJECT_ID} | Mode: ${mode}`)
  console.log(
    `[seed_firestore] Canonical counts -> users: ${CANONICAL_USERS.length}, staff: ${CANONICAL_STAFF.length}, vaad_members: ${CANONICAL_VAAD_MEMBERS.length}`
  )
  console.log('[seed_firestore] Dummy campers/messages/votes seeded: 0 (strictly forbidden)')

  if (isDryRun) {
    console.log('\n--- Planned writes: users ---')
    for (const u of CANONICAL_USERS) {
      console.log(`  users/${emailToDocId(u.email)} -> role=${u.role}, is_admin=${u.is_admin}, vaad_sessions=${JSON.stringify(u.vaad_sessions)}, email=${u.email.toLowerCase()}`)
    }
    console.log('\n--- Planned writes: staff ---')
    for (const s of CANONICAL_STAFF) {
      console.log(`  staff/${emailToDocId(s.email)} -> ${s.name} (${s.title})`)
    }
    console.log('\n--- Planned writes: vaad_members ---')
    for (const v of CANONICAL_VAAD_MEMBERS) {
      console.log(`  vaad_members/${v.session.toLowerCase()}_${emailToDocId(v.email)} -> session=${v.session}, email=${v.email.toLowerCase()}`)
    }
    console.log('\n[seed_firestore] Dry run complete. No writes performed.')
    return
  }

  const db = initAdmin()
  const now = admin.firestore.FieldValue.serverTimestamp()
  const batch = db.batch()

  for (const u of CANONICAL_USERS) {
    const emailLower = u.email.trim().toLowerCase()
    const docRef = db.collection('users').doc(emailToDocId(emailLower))
    batch.set(
      docRef,
      {
        email: emailLower,
        display_email: u.email,
        display_name: u.display_name,
        role: u.role,
        is_admin: u.is_admin,
        is_master_admin: u.is_master_admin,
        active: u.active,
        vaad_session: u.vaad_sessions.length > 0 ? u.vaad_sessions : null,
        vaad_sessions: u.vaad_sessions,
        source: u.source,
        updated_at: now,
        seeded_at: now,
      },
      { merge: true }
    )
  }

  for (const s of CANONICAL_STAFF) {
    const emailLower = s.email.trim().toLowerCase()
    const docRef = db.collection('staff').doc(emailToDocId(emailLower))
    batch.set(
      docRef,
      {
        email: emailLower,
        display_email: s.email,
        name: s.name,
        title: s.title,
        active: s.active,
        is_dual_vaad: s.is_dual_vaad,
        updated_at: now,
        seeded_at: now,
      },
      { merge: true }
    )
  }

  for (const v of CANONICAL_VAAD_MEMBERS) {
    const emailLower = v.email.trim().toLowerCase()
    const docId = `${v.session.toLowerCase()}_${emailToDocId(emailLower)}`
    const docRef = db.collection('vaad_members').doc(docId)
    batch.set(
      docRef,
      {
        email: emailLower,
        display_email: v.email,
        name: v.name,
        session: v.session,
        active: v.active,
        notes: v.notes,
        updated_at: now,
        seeded_at: now,
      },
      { merge: true }
    )
  }

  await batch.commit()
  console.log('[seed_firestore] Seed committed successfully (idempotent merge).')
}

main().catch((err) => {
  console.error('[seed_firestore] Fatal error:', err)
  process.exit(1)
})
