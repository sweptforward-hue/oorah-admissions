'use client'

/**
 * Browser-safe Firebase compatibility wrapper for legacy `@/lib/supabase/client` imports.
 * Uses Firebase Client SDK (`firebase/auth`, `firebase/firestore`, `firebase/storage`) only —
 * NEVER imports `firebase-admin`, `fs`, or `@supabase/*`.
 */

import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  type User,
} from 'firebase/auth'
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore'
import {
  deleteObject,
  getDownloadURL,
  ref as storageRef,
  uploadBytes,
} from 'firebase/storage'
import {
  getFirebaseAuth,
  getFirebaseDb,
  getFirebaseStorageInstance,
  signInWithEmail,
  signInWithGoogleSimple,
  signOutClient,
} from '../firebase/client'

type FilterOperator =
  | 'eq'
  | 'neq'
  | 'in'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'ilike'
  | 'is'
  | 'contains'

interface ClientFilter {
  field: string
  operator: FilterOperator
  value: unknown
}

interface ClientOrder {
  field: string
  ascending: boolean
}

function mapFirebaseUser(user: User | null) {
  if (!user) return null
  return {
    id: user.uid,
    email: user.email,
    role: 'authenticated' as const,
    user_metadata: {
      full_name: user.displayName ?? undefined,
      name: user.displayName ?? undefined,
      picture: user.photoURL ?? undefined,
    },
  }
}

function matchesClientFilter(
  item: Record<string, unknown>,
  f: ClientFilter
): boolean {
  const val = item[f.field]
  switch (f.operator) {
    case 'eq':
      return val === f.value
    case 'neq':
      return val !== f.value
    case 'in':
      return Array.isArray(f.value) ? f.value.includes(val) : val === f.value
    case 'gt':
      return val != null && f.value != null && (val as number | string) > (f.value as number | string)
    case 'gte':
      return val != null && f.value != null && (val as number | string) >= (f.value as number | string)
    case 'lt':
      return val != null && f.value != null && (val as number | string) < (f.value as number | string)
    case 'lte':
      return val != null && f.value != null && (val as number | string) <= (f.value as number | string)
    case 'ilike': {
      if (typeof val !== 'string' || typeof f.value !== 'string') return false
      const escaped = f.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const re = new RegExp('^' + escaped.replace(/%/g, '.*').replace(/_/g, '.') + '$', 'i')
      return re.test(val)
    }
    case 'is':
      return f.value === null ? val === null || val === undefined : val === f.value
    case 'contains':
      return Array.isArray(val) && Array.isArray(f.value)
        ? f.value.every((v) => val.includes(v))
        : false
    default:
      return true
  }
}

class ClientFirestoreQueryBuilder<T = Record<string, unknown>> {
  private table: string
  private op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select'
  private payload: Record<string, unknown>[] = []
  private filters: ClientFilter[] = []
  private orders: ClientOrder[] = []
  private limitCount?: number
  private isSingle = false
  private isMaybeSingle = false

  constructor(table: string) {
    this.table = table
  }

  select(_columns = '*'): this {
    return this
  }

  insert(data: Record<string, unknown> | Record<string, unknown>[]): this {
    this.op = 'insert'
    this.payload = Array.isArray(data) ? data : [data]
    return this
  }

  update(data: Record<string, unknown>): this {
    this.op = 'update'
    this.payload = [data]
    return this
  }

  upsert(data: Record<string, unknown> | Record<string, unknown>[]): this {
    this.op = 'upsert'
    this.payload = Array.isArray(data) ? data : [data]
    return this
  }

  delete(): this {
    this.op = 'delete'
    return this
  }

  eq(field: string, value: unknown): this {
    this.filters.push({ field, operator: 'eq', value })
    return this
  }

  neq(field: string, value: unknown): this {
    this.filters.push({ field, operator: 'neq', value })
    return this
  }

  in(field: string, values: unknown[]): this {
    this.filters.push({ field, operator: 'in', value: values })
    return this
  }

  gt(field: string, value: unknown): this {
    this.filters.push({ field, operator: 'gt', value })
    return this
  }

  gte(field: string, value: unknown): this {
    this.filters.push({ field, operator: 'gte', value })
    return this
  }

  lt(field: string, value: unknown): this {
    this.filters.push({ field, operator: 'lt', value })
    return this
  }

  lte(field: string, value: unknown): this {
    this.filters.push({ field, operator: 'lte', value })
    return this
  }

  ilike(field: string, pattern: string): this {
    this.filters.push({ field, operator: 'ilike', value: pattern })
    return this
  }

  is(field: string, value: unknown): this {
    this.filters.push({ field, operator: 'is', value })
    return this
  }

  contains(field: string, value: unknown): this {
    this.filters.push({ field, operator: 'contains', value })
    return this
  }

  order(field: string, options?: { ascending?: boolean }): this {
    this.orders.push({ field, ascending: options?.ascending !== false })
    return this
  }

  limit(count: number): this {
    this.limitCount = count
    return this
  }

  single(): this {
    this.isSingle = true
    this.limitCount = 1
    return this
  }

  maybeSingle(): this {
    this.isMaybeSingle = true
    this.limitCount = 1
    return this
  }

  private finalize(rows: Record<string, unknown>[]) {
    if (this.isSingle) {
      if (rows.length === 0) {
        return { data: null, error: new Error(`No row found in '${this.table}'`) }
      }
      return { data: rows[0] as unknown as T, error: null }
    }
    if (this.isMaybeSingle) {
      return { data: (rows[0] ?? null) as unknown as T, error: null }
    }
    return { data: rows as unknown as T, error: null }
  }

  async execute(): Promise<{ data: T | null; error: Error | null }> {
    try {
      const db = getFirebaseDb()
      const colRef = collection(db, this.table)
      const now = new Date().toISOString()

      if (this.op === 'select') {
        const idFilter = this.filters.find(
          (f) => f.field === 'id' && f.operator === 'eq' && typeof f.value === 'string'
        )
        let rows: Record<string, unknown>[] = []
        if (idFilter) {
          const snap = await getDoc(doc(db, this.table, idFilter.value as string))
          if (snap.exists()) {
            rows = [{ ...snap.data(), id: snap.data().id ?? snap.id }]
          }
        } else {
          const eqFilter = this.filters.find(
            (f) => f.operator === 'eq' && f.field !== 'id'
          )
          const q = eqFilter
            ? query(colRef, where(eqFilter.field, '==', eqFilter.value))
            : colRef
          const snap = await getDocs(q)
          rows = snap.docs.map((d) => ({ ...d.data(), id: d.data().id ?? d.id }))
        }

        rows = rows.filter((r) => this.filters.every((f) => matchesClientFilter(r, f)))

        if (this.orders.length > 0) {
          rows.sort((a, b) => {
            for (const o of this.orders) {
              const av = a[o.field] ?? ''
              const bv = b[o.field] ?? ''
              if (av < bv) return o.ascending ? -1 : 1
              if (av > bv) return o.ascending ? 1 : -1
            }
            return 0
          })
        }

        if (this.limitCount !== undefined) {
          rows = rows.slice(0, this.limitCount)
        }

        return this.finalize(rows)
      }

      if (this.op === 'insert' || this.op === 'upsert') {
        const batch = writeBatch(db)
        const written: Record<string, unknown>[] = []
        for (const raw of this.payload) {
          const id =
            typeof raw.id === 'string' && raw.id.trim()
              ? raw.id.trim()
              : crypto.randomUUID()
          const record: Record<string, unknown> = {
            ...raw,
            id,
            created_at: raw.created_at ?? now,
            updated_at: raw.updated_at ?? now,
          }
          batch.set(doc(db, this.table, id), record, {
            merge: this.op === 'upsert',
          })
          written.push(record)
        }
        await batch.commit()
        return this.finalize(written)
      }

      if (this.op === 'update') {
        const patch = { ...(this.payload[0] ?? {}), updated_at: now }
        const idFilter = this.filters.find(
          (f) => f.field === 'id' && f.operator === 'eq' && typeof f.value === 'string'
        )
        if (idFilter) {
          const ref = doc(db, this.table, idFilter.value as string)
          await setDoc(ref, patch, { merge: true })
          const snap = await getDoc(ref)
          return this.finalize(
            snap.exists() ? [{ ...snap.data(), id: snap.id }] : []
          )
        }
        const snap = await getDocs(colRef)
        const matched = snap.docs.filter((d) =>
          this.filters.every((f) =>
            matchesClientFilter({ ...d.data(), id: d.data().id ?? d.id }, f)
          )
        )
        const batch = writeBatch(db)
        const updated: Record<string, unknown>[] = []
        for (const d of matched) {
          batch.set(d.ref, patch, { merge: true })
          updated.push({ ...d.data(), id: d.id, ...patch })
        }
        await batch.commit()
        return this.finalize(updated)
      }

      if (this.op === 'delete') {
        const idFilter = this.filters.find(
          (f) => f.field === 'id' && f.operator === 'eq' && typeof f.value === 'string'
        )
        if (idFilter) {
          await deleteDoc(doc(db, this.table, idFilter.value as string))
          return { data: null, error: null }
        }
        const snap = await getDocs(colRef)
        const matched = snap.docs.filter((d) =>
          this.filters.every((f) =>
            matchesClientFilter({ ...d.data(), id: d.data().id ?? d.id }, f)
          )
        )
        const batch = writeBatch(db)
        for (const d of matched) batch.delete(d.ref)
        await batch.commit()
        return { data: null, error: null }
      }

      return { data: null, error: new Error(`Unsupported operation: ${this.op}`) }
    } catch (err) {
      return {
        data: null,
        error: err instanceof Error ? err : new Error(String(err)),
      }
    }
  }

  then<TResult1 = { data: T | null; error: Error | null }, TResult2 = never>(
    onfulfilled?:
      | ((value: { data: T | null; error: Error | null }) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?:
      | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
      | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected)
  }
}

function createClientAdapter() {
  return {
    from: (table: string) => new ClientFirestoreQueryBuilder(table),
    auth: {
      async getUser() {
        try {
          const user = mapFirebaseUser(getFirebaseAuth().currentUser)
          return { data: { user }, error: null }
        } catch (err) {
          return {
            data: { user: null },
            error: err instanceof Error ? err : new Error(String(err)),
          }
        }
      },
      async getSession() {
        try {
          const currentUser = getFirebaseAuth().currentUser
          const accessToken = currentUser ? await currentUser.getIdToken() : null
          return {
            data: {
              session: currentUser
                ? { access_token: accessToken, user: mapFirebaseUser(currentUser) }
                : null,
            },
            error: null,
          }
        } catch (err) {
          return {
            data: { session: null },
            error: err instanceof Error ? err : new Error(String(err)),
          }
        }
      },
      async signInWithPassword({ email, password }: { email: string; password: string }) {
        try {
          const cred = await signInWithEmail(email, password)
          return { data: { user: mapFirebaseUser(cred.user) }, error: null }
        } catch (err) {
          return {
            data: { user: null },
            error: err instanceof Error ? err : new Error(String(err)),
          }
        }
      },
      async signUp({ email, password }: { email: string; password: string }) {
        try {
          const cred = await createUserWithEmailAndPassword(
            getFirebaseAuth(),
            email,
            password
          )
          return { data: { user: mapFirebaseUser(cred.user) }, error: null }
        } catch (err) {
          return {
            data: { user: null },
            error: err instanceof Error ? err : new Error(String(err)),
          }
        }
      },
      async signInWithOAuth({ provider }: { provider: string }) {
        try {
          if (provider !== 'google') {
            return {
              data: null,
              error: new Error(`Unsupported OAuth provider: ${provider}`),
            }
          }
          const cred = await signInWithGoogleSimple()
          return { data: { user: mapFirebaseUser(cred.user) }, error: null }
        } catch (err) {
          return {
            data: null,
            error: err instanceof Error ? err : new Error(String(err)),
          }
        }
      },
      async setSession(_tokens: { access_token: string; refresh_token?: string }) {
        return { data: { session: null }, error: null }
      },
      onAuthStateChange(
        callback: (
          event: string,
          session: { user: ReturnType<typeof mapFirebaseUser> } | null
        ) => void
      ) {
        try {
          const unsubscribe = onAuthStateChanged(getFirebaseAuth(), (user) => {
            callback(
              user ? 'SIGNED_IN' : 'SIGNED_OUT',
              user ? { user: mapFirebaseUser(user) } : null
            )
          })
          return { data: { subscription: { unsubscribe } } }
        } catch {
          return { data: { subscription: { unsubscribe: () => {} } } }
        }
      },
      async signOut() {
        try {
          await signOutClient()
          return { error: null }
        } catch (err) {
          return { error: err instanceof Error ? err : new Error(String(err)) }
        }
      },
    },
    storage: {
      from: (bucket: string) => ({
        async upload(filePath: string, data: Blob | Uint8Array | ArrayBuffer) {
          try {
            const ref = storageRef(getFirebaseStorageInstance(), `${bucket}/${filePath}`)
            await uploadBytes(ref, data)
            return { data: { path: filePath }, error: null }
          } catch (err) {
            return {
              data: null,
              error: err instanceof Error ? err : new Error(String(err)),
            }
          }
        },
        async getPublicUrl(filePath: string) {
          const ref = storageRef(getFirebaseStorageInstance(), `${bucket}/${filePath}`)
          const url = await getDownloadURL(ref)
          return { data: { publicUrl: url } }
        },
        async remove(paths: string[]) {
          try {
            const storage = getFirebaseStorageInstance()
            await Promise.all(
              paths.map((p) => deleteObject(storageRef(storage, `${bucket}/${p}`)))
            )
            return { data: paths, error: null }
          } catch (err) {
            return {
              data: null,
              error: err instanceof Error ? err : new Error(String(err)),
            }
          }
        },
      }),
    },
  }
}

let browserClient: ReturnType<typeof createClientAdapter> | null = null

export function createBrowserClient() {
  if (!browserClient) {
    browserClient = createClientAdapter()
  }
  return browserClient
}

export const supabase = createBrowserClient()
export default supabase
