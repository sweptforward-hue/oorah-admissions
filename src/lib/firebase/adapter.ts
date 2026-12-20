/**
 * Server-only Real Firebase Firestore & Auth Adapter.
 * Implements the chainable query interface used across Server Actions, Route Handlers,
 * and Server Components — backed directly by Cloud Firestore Admin SDK, Firebase Auth
 * session cookie verification, and Firebase Cloud Storage.
 *
 * ZERO `.data` mocks, ZERO hardcoded fallback users, ZERO fake URLs.
 */

import { randomUUID } from 'crypto'
import type { firestore } from 'firebase-admin'
import { COLLECTIONS, SESSION_COOKIE_NAME } from './collections'
import { getAdminDb, verifySessionCookie } from './server'
import {
  deleteCamperMedia,
  getMediaStream,
  getSignedMediaUrl,
  uploadCamperMedia,
} from './storage'

export type FilterOperator =
  | 'eq'
  | 'neq'
  | 'in'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'ilike'
  | 'like'
  | 'is'
  | 'contains'

export interface QueryFilter {
  field: string
  operator: FilterOperator
  value: unknown
}

export interface OrClause {
  clauses: QueryFilter[]
}

export interface QueryOrder {
  field: string
  ascending: boolean
}

export interface QueryResult<T = unknown> {
  data: T | null
  error: Error | null
  count?: number | null
}

export interface AdapterAuthUser {
  id: string
  email: string | null
  role: 'authenticated'
  user_metadata: {
    full_name?: string
    name?: string
    role?: string
    picture?: string
    [key: string]: unknown
  }
}

export interface FirestoreAdapterOptions {
  getCookieValue?: (
    name: string
  ) => Promise<string | undefined> | string | undefined
}

type Operation = 'select' | 'insert' | 'update' | 'upsert' | 'delete'

function patternToRegex(pattern: string, caseInsensitive: boolean): RegExp {
  const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const regexStr = '^' + escaped.replace(/%/g, '.*').replace(/_/g, '.') + '$'
  return new RegExp(regexStr, caseInsensitive ? 'i' : '')
}

function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
  if (!path.includes('.')) return obj[path]
  return path.split('.').reduce<unknown>((acc, key) => {
    if (acc && typeof acc === 'object' && key in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[key]
    }
    return undefined
  }, obj)
}

function matchesFilter(item: Record<string, unknown>, filter: QueryFilter): boolean {
  const itemVal = getNestedValue(item, filter.field)
  switch (filter.operator) {
    case 'eq':
      return itemVal === filter.value
    case 'neq':
      return itemVal !== filter.value
    case 'in': {
      const arr = Array.isArray(filter.value) ? filter.value : [filter.value]
      return arr.includes(itemVal)
    }
    case 'gt':
      if (itemVal === null || itemVal === undefined || filter.value === null || filter.value === undefined) return false
      return (itemVal as number | string) > (filter.value as number | string)
    case 'gte':
      if (itemVal === null || itemVal === undefined || filter.value === null || filter.value === undefined) return false
      return (itemVal as number | string) >= (filter.value as number | string)
    case 'lt':
      if (itemVal === null || itemVal === undefined || filter.value === null || filter.value === undefined) return false
      return (itemVal as number | string) < (filter.value as number | string)
    case 'lte':
      if (itemVal === null || itemVal === undefined || filter.value === null || filter.value === undefined) return false
      return (itemVal as number | string) <= (filter.value as number | string)
    case 'ilike':
      if (typeof itemVal !== 'string' || typeof filter.value !== 'string') return false
      return patternToRegex(filter.value, true).test(itemVal)
    case 'like':
      if (typeof itemVal !== 'string' || typeof filter.value !== 'string') return false
      return patternToRegex(filter.value, false).test(itemVal)
    case 'is':
      if (filter.value === null) return itemVal === null || itemVal === undefined
      return itemVal === filter.value
    case 'contains': {
      if (Array.isArray(itemVal)) {
        if (Array.isArray(filter.value)) {
          return filter.value.every((v) => itemVal.includes(v))
        }
        return itemVal.includes(filter.value)
      }
      if (
        itemVal &&
        typeof itemVal === 'object' &&
        filter.value &&
        typeof filter.value === 'object'
      ) {
        const target = itemVal as Record<string, unknown>
        return Object.entries(filter.value as Record<string, unknown>).every(
          ([k, v]) => target[k] === v
        )
      }
      return false
    }
    default:
      return true
  }
}

function parseOrExpression(expr: string): QueryFilter[] {
  const parts: string[] = []
  let current = ''
  let depth = 0
  for (const ch of expr) {
    if (ch === '(') depth++
    else if (ch === ')') depth = Math.max(0, depth - 1)
    if (ch === ',' && depth === 0) {
      if (current.trim()) parts.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  if (current.trim()) parts.push(current.trim())

  const filters: QueryFilter[] = []
  for (const part of parts) {
    const firstDot = part.indexOf('.')
    if (firstDot === -1) continue
    const field = part.slice(0, firstDot).trim()
    const rest = part.slice(firstDot + 1)
    const secondDot = rest.indexOf('.')
    if (secondDot === -1) continue
    const op = rest.slice(0, secondDot).trim() as FilterOperator
    const rawVal = rest.slice(secondDot + 1).trim()

    let value: unknown = rawVal
    if (rawVal === 'null') value = null
    else if (rawVal === 'true') value = true
    else if (rawVal === 'false') value = false
    else if (op === 'eq' || op === 'neq' || op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte') {
      const num = Number(rawVal)
      if (rawVal !== '' && Number.isFinite(num) && /^-?\d+(\.\d+)?$/.test(rawVal)) {
        value = num
      }
    }

    if (
      ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'ilike', 'like', 'is'].includes(op)
    ) {
      filters.push({ field, operator: op, value })
    }
  }
  return filters
}

function docToRecord(
  docSnap: firestore.DocumentSnapshot
): Record<string, unknown> {
  const data = (docSnap.data() ?? {}) as Record<string, unknown>
  return {
    ...data,
    id: data.id ?? docSnap.id,
  }
}

export class FirestoreQueryBuilder<T = Record<string, unknown>>
  implements PromiseLike<QueryResult<T>>
{
  private collectionName: string
  private operation: Operation = 'select'
  private payload: Record<string, unknown>[] = []
  private upsertOnConflict?: string
  private filters: QueryFilter[] = []
  private orClauses: OrClause[] = []
  private orderByClauses: QueryOrder[] = []
  private limitCount?: number
  private rangeStart?: number
  private rangeEnd?: number
  private isSingle = false
  private isMaybeSingle = false
  private wantCount = false
  private headOnly = false

  constructor(collection: string) {
    this.collectionName = collection
  }

  select(
    _columns = '*',
    options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }
  ): this {
    if (options?.count) this.wantCount = true
    if (options?.head) this.headOnly = true
    return this
  }

  insert(
    recordOrRecords: Record<string, unknown> | Record<string, unknown>[]
  ): this {
    this.operation = 'insert'
    this.payload = Array.isArray(recordOrRecords)
      ? recordOrRecords
      : [recordOrRecords]
    return this
  }

  update(updates: Record<string, unknown>): this {
    this.operation = 'update'
    this.payload = [updates]
    return this
  }

  upsert(
    recordOrRecords: Record<string, unknown> | Record<string, unknown>[],
    options?: { onConflict?: string }
  ): this {
    this.operation = 'upsert'
    this.payload = Array.isArray(recordOrRecords)
      ? recordOrRecords
      : [recordOrRecords]
    this.upsertOnConflict = options?.onConflict
    return this
  }

  delete(): this {
    this.operation = 'delete'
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

  like(field: string, pattern: string): this {
    this.filters.push({ field, operator: 'like', value: pattern })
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

  match(query: Record<string, unknown>): this {
    for (const [field, value] of Object.entries(query)) {
      this.eq(field, value)
    }
    return this
  }

  or(filterExpression: string): this {
    const clauses = parseOrExpression(filterExpression)
    if (clauses.length > 0) {
      this.orClauses.push({ clauses })
    }
    return this
  }

  order(field: string, options?: { ascending?: boolean }): this {
    this.orderByClauses.push({
      field,
      ascending: options?.ascending !== false,
    })
    return this
  }

  limit(count: number): this {
    this.limitCount = count
    return this
  }

  range(from: number, to: number): this {
    this.rangeStart = from
    this.rangeEnd = to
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

  private matchesAllFilters(item: Record<string, unknown>): boolean {
    for (const f of this.filters) {
      if (!matchesFilter(item, f)) return false
    }
    for (const orGroup of this.orClauses) {
      if (!orGroup.clauses.some((clause) => matchesFilter(item, clause))) {
        return false
      }
    }
    return true
  }

  private applyOrders(rows: Record<string, unknown>[]): Record<string, unknown>[] {
    if (this.orderByClauses.length === 0) return rows
    return [...rows].sort((a, b) => {
      for (const { field, ascending } of this.orderByClauses) {
        const aVal = getNestedValue(a, field)
        const bVal = getNestedValue(b, field)
        if (aVal === bVal) continue
        if (aVal === null || aVal === undefined) return ascending ? 1 : -1
        if (bVal === null || bVal === undefined) return ascending ? -1 : 1
        if ((aVal as number | string) < (bVal as number | string)) {
          return ascending ? -1 : 1
        }
        if ((aVal as number | string) > (bVal as number | string)) {
          return ascending ? 1 : -1
        }
      }
      return 0
    })
  }

  private finalizeRows(
    rows: Record<string, unknown>[],
    totalCount?: number
  ): QueryResult<T> {
    const count = totalCount ?? rows.length
    if (this.headOnly) {
      return { data: null, error: null, ...(this.wantCount ? { count } : {}) }
    }
    if (this.isSingle) {
      if (rows.length === 0) {
        return {
          data: null,
          error: new Error(`No row found in '${this.collectionName}'`),
          ...(this.wantCount ? { count: 0 } : {}),
        }
      }
      return {
        data: rows[0] as unknown as T,
        error: null,
        ...(this.wantCount ? { count } : {}),
      }
    }
    if (this.isMaybeSingle) {
      return {
        data: (rows[0] ?? null) as unknown as T,
        error: null,
        ...(this.wantCount ? { count } : {}),
      }
    }
    return {
      data: rows as unknown as T,
      error: null,
      ...(this.wantCount ? { count } : {}),
    }
  }

  private async fetchMatchingDocs(
    db: firestore.Firestore
  ): Promise<firestore.DocumentSnapshot[]> {
    const colRef = db.collection(this.collectionName)

    // Fast path: direct doc lookup when filtering strictly by id equality
    const idEqFilter = this.filters.find(
      (f) => f.field === 'id' && f.operator === 'eq' && typeof f.value === 'string'
    )
    if (idEqFilter && this.orClauses.length === 0) {
      const snap = await colRef.doc(idEqFilter.value as string).get()
      if (snap.exists) {
        return [snap]
      }
      // Fallback in case doc ID differs from stored `id` field
      const byField = await colRef
        .where('id', '==', idEqFilter.value)
        .limit(1)
        .get()
      return byField.docs
    }

    // Push a single safe equality filter to Firestore to reduce read volume
    // without requiring arbitrary composite indexes.
    const pushableEq = this.filters.find(
      (f) =>
        f.operator === 'eq' &&
        f.field !== 'id' &&
        f.value !== undefined &&
        (typeof f.value === 'string' ||
          typeof f.value === 'number' ||
          typeof f.value === 'boolean' ||
          f.value === null)
    )

    if (pushableEq) {
      const snap = await colRef
        .where(pushableEq.field, '==', pushableEq.value)
        .get()
      return snap.docs
    }

    const snap = await colRef.get()
    return snap.docs
  }

  async execute(): Promise<QueryResult<T>> {
    try {
      const db = getAdminDb()
      const colRef = db.collection(this.collectionName)
      const now = new Date().toISOString()

      if (this.operation === 'select') {
        const docs = await this.fetchMatchingDocs(db)
        let rows = docs
          .map(docToRecord)
          .filter((item) => this.matchesAllFilters(item))
        const totalCount = rows.length

        rows = this.applyOrders(rows)

        if (this.rangeStart !== undefined && this.rangeEnd !== undefined) {
          rows = rows.slice(this.rangeStart, this.rangeEnd + 1)
        } else if (this.limitCount !== undefined) {
          rows = rows.slice(0, this.limitCount)
        }

        return this.finalizeRows(rows, totalCount)
      }

      if (this.operation === 'insert') {
        const batch = db.batch()
        const inserted: Record<string, unknown>[] = []

        for (const raw of this.payload) {
          const docId =
            typeof raw.id === 'string' && raw.id.trim()
              ? raw.id.trim()
              : randomUUID()
          const record: Record<string, unknown> = {
            ...raw,
            id: docId,
            created_at: raw.created_at ?? now,
            updated_at: raw.updated_at ?? now,
          }
          batch.set(colRef.doc(docId), record)
          inserted.push(record)
        }

        await batch.commit()
        return this.finalizeRows(inserted, inserted.length)
      }

      if (this.operation === 'upsert') {
        const batch = db.batch()
        const upserted: Record<string, unknown>[] = []

        for (const raw of this.payload) {
          let docId =
            typeof raw.id === 'string' && raw.id.trim()
              ? raw.id.trim()
              : undefined

          if (!docId && this.upsertOnConflict && this.upsertOnConflict in raw) {
            const conflictVal = raw[this.upsertOnConflict]
            const existing = await colRef
              .where(this.upsertOnConflict, '==', conflictVal)
              .limit(1)
              .get()
            if (!existing.empty) {
              docId = existing.docs[0].id
            }
          }

          if (!docId) {
            docId = randomUUID()
          }

          const record: Record<string, unknown> = {
            ...raw,
            id: docId,
            updated_at: raw.updated_at ?? now,
          }
          batch.set(colRef.doc(docId), record, { merge: true })
          upserted.push(record)
        }

        await batch.commit()
        return this.finalizeRows(upserted, upserted.length)
      }

      if (this.operation === 'update') {
        const patch = this.payload[0] ?? {}
        const docs = await this.fetchMatchingDocs(db)
        const matchingDocs = docs.filter((d) =>
          this.matchesAllFilters(docToRecord(d))
        )

        if (matchingDocs.length === 0) {
          return this.finalizeRows([], 0)
        }

        const batch = db.batch()
        const updated: Record<string, unknown>[] = []
        const stampedPatch = {
          ...patch,
          updated_at: patch.updated_at ?? now,
        }

        for (const d of matchingDocs) {
          batch.set(d.ref, stampedPatch, { merge: true })
          updated.push({
            ...docToRecord(d),
            ...stampedPatch,
          })
        }

        await batch.commit()
        return this.finalizeRows(updated, updated.length)
      }

      if (this.operation === 'delete') {
        const docs = await this.fetchMatchingDocs(db)
        const matchingDocs = docs.filter((d) =>
          this.matchesAllFilters(docToRecord(d))
        )

        if (matchingDocs.length === 0) {
          return this.finalizeRows([], 0)
        }

        const batch = db.batch()
        const deleted: Record<string, unknown>[] = []

        for (const d of matchingDocs) {
          deleted.push(docToRecord(d))
          batch.delete(d.ref)
        }

        await batch.commit()
        return this.finalizeRows(deleted, deleted.length)
      }

      return { data: null, error: new Error(`Unsupported operation: ${this.operation}`) }
    } catch (err) {
      return {
        data: null,
        error: err instanceof Error ? err : new Error(String(err)),
      }
    }
  }

  then<TResult1 = QueryResult<T>, TResult2 = never>(
    onfulfilled?:
      | ((value: QueryResult<T>) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?:
      | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
      | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected)
  }

  catch<TResult = never>(
    onrejected?:
      | ((reason: unknown) => TResult | PromiseLike<TResult>)
      | null
  ): Promise<QueryResult<T> | TResult> {
    return this.execute().catch(onrejected)
  }

  finally(onfinally?: (() => void) | null): Promise<QueryResult<T>> {
    return this.execute().finally(onfinally)
  }
}

async function resolveSessionUser(
  options?: FirestoreAdapterOptions
): Promise<{ user: AdapterAuthUser | null; error: Error | null }> {
  if (!options?.getCookieValue) {
    return { user: null, error: new Error('Not authenticated') }
  }

  let cookieValue: string | undefined
  try {
    cookieValue = await options.getCookieValue(SESSION_COOKIE_NAME)
  } catch {
    return { user: null, error: new Error('Not authenticated') }
  }

  if (!cookieValue) {
    return { user: null, error: new Error('Not authenticated') }
  }

  const decoded = await verifySessionCookie(cookieValue)
  if (!decoded) {
    return { user: null, error: new Error('Invalid or expired session') }
  }

  return {
    user: {
      id: decoded.uid,
      email: decoded.email ?? null,
      role: 'authenticated',
      user_metadata: {
        full_name: typeof decoded.name === 'string' ? decoded.name : undefined,
        name: typeof decoded.name === 'string' ? decoded.name : undefined,
        role: typeof decoded.role === 'string' ? decoded.role : undefined,
        picture:
          typeof decoded.picture === 'string' ? decoded.picture : undefined,
      },
    },
    error: null,
  }
}

/**
 * Atomic 2-of-3 majority VAAD vote transaction in Cloud Firestore.
 */
async function submitVaadVoteTransaction(
  params: Record<string, unknown>,
  options?: FirestoreAdapterOptions
): Promise<QueryResult<Record<string, unknown>>> {
  const kidId = typeof params.p_kid_id === 'string' ? params.p_kid_id.trim() : ''
  const choiceId =
    typeof params.p_choice_id === 'string' ? params.p_choice_id.trim() : ''

  if (!kidId || !choiceId) {
    return {
      data: null,
      error: new Error('p_kid_id and p_choice_id are required'),
    }
  }

  const { user } = await resolveSessionUser(options)
  const voterId =
    user?.id ||
    (typeof params.p_voter_id === 'string' ? params.p_voter_id.trim() : '')

  if (!voterId) {
    return {
      data: null,
      error: new Error('Unauthorized: Authentication required'),
    }
  }

  try {
    const db = getAdminDb()
    const result = await db.runTransaction(async (tx) => {
      // 1. Validate active VAAD membership if members are configured
      const vaadMembersRef = db.collection(COLLECTIONS.vaad_members)
      const allMembersSnap = await tx.get(vaadMembersRef)
      if (!allMembersSnap.empty) {
        const isActiveMember = allMembersSnap.docs.some((doc) => {
          const data = doc.data()
          const matchesUser = doc.id === voterId || data.user_id === voterId
          return matchesUser && data.active !== false
        })
        if (!isActiveMember) {
          throw new Error('User is not an active VAAD voter')
        }
      }

      // 2. Validate voting choice exists and is active
      const choiceRef = db.collection(COLLECTIONS.vaad_choices).doc(choiceId)
      const choiceSnap = await tx.get(choiceRef)
      if (!choiceSnap.exists || choiceSnap.data()?.active === false) {
        throw new Error('Invalid or inactive voting choice')
      }
      const choiceData = choiceSnap.data() ?? {}

      // 3. Enforce one vote per (kid_id, voter_id) atomically
      const voteDocId = `${kidId}_${voterId}`
      const voteRef = db.collection(COLLECTIONS.vaad_votes).doc(voteDocId)
      const existingVoteSnap = await tx.get(voteRef)
      if (existingVoteSnap.exists) {
        throw new Error(
          'Duplicate vote: you have already voted for this camper'
        )
      }

      // Also check legacy random-ID vote docs
      const existingQuery = await tx.get(
        db
          .collection(COLLECTIONS.vaad_votes)
          .where('kid_id', '==', kidId)
          .where('voter_id', '==', voterId)
          .limit(1)
      )
      if (!existingQuery.empty) {
        throw new Error(
          'Duplicate vote: you have already voted for this camper'
        )
      }

      // 4. Read all existing votes for this camper before writing
      const votesForKidSnap = await tx.get(
        db.collection(COLLECTIONS.vaad_votes).where('kid_id', '==', kidId)
      )

      const now = new Date().toISOString()
      tx.set(voteRef, {
        id: voteDocId,
        kid_id: kidId,
        voter_id: voterId,
        choice_id: choiceId,
        choice_label: choiceData.label ?? null,
        choice_action: choiceData.action ?? null,
        created_at: now,
      })

      // 5. Tally votes using canonical 2-of-3 majority rule
      const counts = new Map<string, number>()
      for (const doc of votesForKidSnap.docs) {
        const cid = doc.data().choice_id
        if (typeof cid === 'string') {
          counts.set(cid, (counts.get(cid) ?? 0) + 1)
        }
      }
      const newCount = (counts.get(choiceId) ?? 0) + 1
      counts.set(choiceId, newCount)

      const majorityReached = newCount >= 2
      let decisionStatus: string | null = null

      if (majorityReached) {
        const rawAction = String(
          choiceData.action || choiceData.label || ''
        ).toLowerCase()
        if (rawAction.includes('accept')) decisionStatus = 'accepted'
        else if (rawAction.includes('reject') || rawAction.includes('decline')) {
          decisionStatus = 'rejected'
        } else if (rawAction.includes('wait')) {
          decisionStatus = 'waitlisted'
        } else if (rawAction) {
          decisionStatus = rawAction.replace(/\s+/g, '_')
        }

        // Update camper document in `kids` or `campers` if present
        const kidRef = db.collection(COLLECTIONS.kids).doc(kidId)
        const camperRef = db.collection(COLLECTIONS.campers).doc(kidId)
        const [kidSnap, camperSnap] = await Promise.all([
          tx.get(kidRef),
          tx.get(camperRef),
        ])

        const decisionUpdate = {
          vaad_decision_choice_id: choiceId,
          vaad_decision_label: choiceData.label ?? null,
          vaad_decision_at: now,
          ...(decisionStatus ? { vaad_status: decisionStatus } : {}),
          updated_at: now,
        }

        if (kidSnap.exists) {
          tx.set(kidRef, decisionUpdate, { merge: true })
        }
        if (camperSnap.exists) {
          tx.set(camperRef, decisionUpdate, { merge: true })
        }

        // Append immutable audit record for majority decision
        const auditRef = db.collection(COLLECTIONS.audit_log).doc(randomUUID())
        tx.set(auditRef, {
          id: auditRef.id,
          actor_id: voterId,
          action: 'VAAD_MAJORITY_DECISION',
          entity_type: 'kid',
          entity_id: kidId,
          details: {
            choice_id: choiceId,
            choice_label: choiceData.label ?? null,
            vote_count: newCount,
            decision_status: decisionStatus,
          },
          created_at: now,
        })
      }

      return {
        success: true,
        vote_id: voteDocId,
        choice_id: choiceId,
        vote_count: newCount,
        majority_reached: majorityReached,
        decision_status: decisionStatus,
      }
    })

    return { data: result, error: null }
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err : new Error(String(err)),
    }
  }
}

export function createFirestoreAdapter(options?: FirestoreAdapterOptions) {
  return {
    from: (table: string) => new FirestoreQueryBuilder(table),
    auth: {
      async getUser() {
        const { user, error } = await resolveSessionUser(options)
        return { data: { user }, error }
      },
      async signOut() {
        return { error: null }
      },
    },
    storage: {
      from: (bucket: string) => ({
        async upload(
          filePath: string,
          fileData: Buffer | Uint8Array | string,
          uploadOptions?: {
            contentType?: string
            metadata?: Record<string, string>
          }
        ) {
          try {
            const res = await uploadCamperMedia({
              bucket,
              path: filePath,
              data: fileData,
              contentType: uploadOptions?.contentType,
              metadata: uploadOptions?.metadata,
            })
            return { data: { path: res.path }, error: null }
          } catch (err) {
            return {
              data: null,
              error: err instanceof Error ? err : new Error(String(err)),
            }
          }
        },
        async createSignedUrl(filePath: string, expiresInSeconds = 3600) {
          try {
            const signedUrl = await getSignedMediaUrl(
              filePath,
              expiresInSeconds,
              bucket
            )
            return { data: { signedUrl }, error: null }
          } catch (err) {
            return {
              data: null,
              error: err instanceof Error ? err : new Error(String(err)),
            }
          }
        },
        async download(filePath: string) {
          try {
            const res = await getMediaStream(filePath, bucket)
            return { data: res, error: null }
          } catch (err) {
            return {
              data: null,
              error: err instanceof Error ? err : new Error(String(err)),
            }
          }
        },
        async remove(paths: string[]) {
          try {
            await Promise.all(paths.map((p) => deleteCamperMedia(p, bucket)))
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
    async rpc(funcName: string, params: Record<string, unknown> = {}) {
      if (funcName === 'submit_vaad_vote') {
        return submitVaadVoteTransaction(params, options)
      }
      return {
        data: null,
        error: new Error(`Unsupported RPC function: ${funcName}`),
      }
    },
  }
}
