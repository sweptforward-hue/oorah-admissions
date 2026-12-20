/**
 * Media storage helpers backed by Firebase Storage & Firestore `camper_media`.
 * Kept at `@/lib/google/drive` for caller compatibility.
 * Zero raw Supabase calls, zero Google Drive binary fallbacks, zero fake URLs.
 */

import crypto from 'crypto'
import { Readable } from 'stream'
import { COLLECTIONS } from '@/lib/firebase/collections'
import { getAdminDb, getAdminStorage } from '@/lib/firebase/server'
import {
  deleteCamperMedia,
  getMediaStream,
  getSignedMediaUrl,
  uploadCamperMedia,
} from '@/lib/firebase/storage'

export type MediaCategory = 'Photos' | 'Voice Notes' | 'Documents' | 'Transcripts' | 'Chat Exports'

export interface GoogleDriveFile {
  id: string
  name: string
  mimeType: string
  size?: string
  webViewLink?: string
  webContentLink?: string
  thumbnailLink?: string
}

export interface FolderHierarchy {
  rootFolderId: string
  kidFolderId: string
  subfolders: {
    Photos: string
    'Voice Notes': string
    Documents: string
    Transcripts: string
    'Chat Exports': string
  }
}

export interface UploadKidMediaAssetParams {
  kidId: string
  kidName: string
  category: MediaCategory
  fileBuffer: Buffer
  filename: string
  mimeType: string
  uploadedBy?: string
  caption?: string
  duration?: number
  documentType?: string
}

export interface DbMediaRecord {
  id: string
  kid_id: string
  category?: MediaCategory
  storage_path?: string
  bucket?: string
  uploaded_by?: string | null
  uploader_id?: string | null
  filename?: string
  name?: string
  title?: string
  caption?: string | null
  duration?: number | null
  duration_seconds?: number | null
  document_type?: string | null
  mime_type?: string | null
  file_type?: string | null
  file_size?: number | null
  drive_file_id: string
  created_at: string
  updated_at?: string
}

const CATEGORY_SLUGS: Record<MediaCategory, string> = {
  Photos: 'photos',
  'Voice Notes': 'voice-notes',
  Documents: 'documents',
  Transcripts: 'transcripts',
  'Chat Exports': 'chat-exports',
}

function isSafeStoragePath(rawPath: string): boolean {
  if (!rawPath || rawPath.includes('\0') || rawPath.includes('\\') || rawPath.startsWith('/')) {
    return false
  }
  const segments = rawPath.split('/')
  return !segments.some((seg) => seg === '' || seg === '.' || seg === '..')
}

function sanitizeSegment(value: string, fallback = 'item'): string {
  const cleaned = value
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/\.{2,}/g, '.')
  return cleaned || fallback
}

function isStorageNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { code?: number | string; message?: string }
  if (e.code === 404 || e.code === '404' || e.code === 'storage/object-not-found') {
    return true
  }
  const msg = typeof e.message === 'string' ? e.message.toLowerCase() : ''
  return msg.includes('no such object') || msg.includes('not found')
}

async function resolveStorageRecord(fileId: string): Promise<{
  docId?: string
  storagePath: string
  filename?: string
  mimeType?: string
  size?: number
  bucket?: string
} | null> {
  if (!fileId || fileId.includes('\0') || fileId.includes('\\')) {
    return null
  }
  if (fileId.split('/').some((seg) => seg === '..' || seg === '.')) {
    return null
  }

  const db = getAdminDb()
  const collection = db.collection(COLLECTIONS.camper_media)

  if (!fileId.includes('/')) {
    const docSnap = await collection.doc(fileId).get()
    if (docSnap.exists) {
      const data = docSnap.data() ?? {}
      const storagePath = String(data.storage_path || data.storagePath || '')
      if (!isSafeStoragePath(storagePath)) return null
      return {
        docId: docSnap.id,
        storagePath,
        filename: typeof data.filename === 'string' ? data.filename : (typeof data.name === 'string' ? data.name : undefined),
        mimeType: typeof data.mime_type === 'string' ? data.mime_type : (typeof data.file_type === 'string' ? data.file_type : undefined),
        size: typeof data.file_size === 'number' ? data.file_size : undefined,
        bucket: typeof data.bucket === 'string' ? data.bucket : undefined,
      }
    }

    const byDriveId = await collection.where('drive_file_id', '==', fileId).limit(1).get()
    if (!byDriveId.empty) {
      const doc = byDriveId.docs[0]
      const data = doc.data()
      const storagePath = String(data.storage_path || data.storagePath || '')
      if (!isSafeStoragePath(storagePath)) return null
      return {
        docId: doc.id,
        storagePath,
        filename: typeof data.filename === 'string' ? data.filename : (typeof data.name === 'string' ? data.name : undefined),
        mimeType: typeof data.mime_type === 'string' ? data.mime_type : (typeof data.file_type === 'string' ? data.file_type : undefined),
        size: typeof data.file_size === 'number' ? data.file_size : undefined,
        bucket: typeof data.bucket === 'string' ? data.bucket : undefined,
      }
    }
  }

  if (isSafeStoragePath(fileId)) {
    const byStoragePath = await collection.where('storage_path', '==', fileId).limit(1).get()
    if (!byStoragePath.empty) {
      const doc = byStoragePath.docs[0]
      const data = doc.data()
      const storagePath = String(data.storage_path || data.storagePath || '')
      if (!isSafeStoragePath(storagePath)) return null
      return {
        docId: doc.id,
        storagePath,
        filename: typeof data.filename === 'string' ? data.filename : (typeof data.name === 'string' ? data.name : undefined),
        mimeType: typeof data.mime_type === 'string' ? data.mime_type : (typeof data.file_type === 'string' ? data.file_type : undefined),
        size: typeof data.file_size === 'number' ? data.file_size : undefined,
        bucket: typeof data.bucket === 'string' ? data.bucket : undefined,
      }
    }

    return {
      storagePath: fileId,
      filename: fileId.split('/').pop(),
    }
  }

  return null
}

/**
 * Retrieves metadata for a stored media file from Firestore `camper_media`.
 */
export async function getDriveFileMetadata(fileId: string): Promise<GoogleDriveFile | null> {
  try {
    const resolved = await resolveStorageRecord(fileId)
    if (!resolved) return null

    const signedUrl = await getSignedMediaUrl(resolved.storagePath, 3600, resolved.bucket)
    const id = resolved.docId || resolved.storagePath
    const mimeType = resolved.mimeType || 'application/octet-stream'

    return {
      id,
      name: resolved.filename || resolved.storagePath.split('/').pop() || id,
      mimeType,
      size: typeof resolved.size === 'number' ? String(resolved.size) : undefined,
      webViewLink: signedUrl,
      webContentLink: signedUrl,
      thumbnailLink: mimeType.startsWith('image/') ? signedUrl : undefined,
    }
  } catch (err) {
    if (isStorageNotFoundError(err)) return null
    console.error('[storage] Error fetching media metadata:', err)
    return null
  }
}

/**
 * Streams media bytes from Firebase Storage using Firestore metadata resolution.
 */
export async function fetchDriveFileMedia(
  fileId: string,
  _range?: string | null
): Promise<{
  status: number
  headers: Headers
  body: ReadableStream<Uint8Array> | null
} | null> {
  try {
    const resolved = await resolveStorageRecord(fileId)
    if (!resolved) return null

    const result = await getMediaStream(resolved.storagePath, resolved.bucket)
    const headers = new Headers()
    headers.set('Content-Type', resolved.mimeType || result.contentType || 'application/octet-stream')
    if (typeof result.size === 'number' && Number.isFinite(result.size)) {
      headers.set('Content-Length', String(result.size))
    }

    return {
      status: 200,
      headers,
      body: Readable.toWeb(result.stream) as ReadableStream<Uint8Array>,
    }
  } catch (err) {
    if (isStorageNotFoundError(err)) return null
    console.error('[storage] Error streaming media from Firebase Storage:', err)
    return null
  }
}

/**
 * Verifies connectivity to Firebase Storage.
 */
export async function verifyDriveConnection(): Promise<{ success: boolean; message: string }> {
  try {
    const bucket = getAdminStorage().bucket()
    const [exists] = await bucket.exists()
    if (!exists) {
      return {
        success: false,
        message: `Firebase Storage bucket "${bucket.name}" does not exist or is inaccessible.`,
      }
    }
    return {
      success: true,
      message: `Firebase Storage connection verified successfully (bucket: ${bucket.name}).`,
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err)
    return { success: false, message: `Firebase Storage connection error: ${message}` }
  }
}

/**
 * Returns deterministic virtual folder prefixes for a camper in Firebase Storage.
 */
export async function ensureKidFolderHierarchy(
  kidId: string,
  _kidName: string
): Promise<FolderHierarchy> {
  const safeKidId = sanitizeSegment(kidId, 'unknown')
  const rootFolderId = 'campers'
  const kidFolderId = `${rootFolderId}/${safeKidId}`

  return {
    rootFolderId,
    kidFolderId,
    subfolders: {
      Photos: `${kidFolderId}/photos`,
      'Voice Notes': `${kidFolderId}/voice-notes`,
      Documents: `${kidFolderId}/documents`,
      Transcripts: `${kidFolderId}/transcripts`,
      'Chat Exports': `${kidFolderId}/chat-exports`,
    },
  }
}

/**
 * Uploads a file buffer directly to Firebase Storage and returns a signed read URL.
 * Throws on failure (no fake IDs or Drive fallbacks).
 */
export async function uploadFileToDrive({
  fileBuffer,
  filename,
  mimeType,
  parentId,
}: {
  fileBuffer: Buffer
  filename: string
  mimeType: string
  parentId?: string
}): Promise<GoogleDriveFile> {
  const safeFilename = sanitizeSegment(filename, 'file')
  const folder = parentId && isSafeStoragePath(parentId) ? parentId : 'exports'
  const uniquePrefix = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}`
  const storagePath = `${folder}/${uniquePrefix}_${safeFilename}`

  const uploaded = await uploadCamperMedia({
    path: storagePath,
    data: fileBuffer,
    contentType: mimeType,
    metadata: {
      originalFilename: filename,
    },
  })

  const signedUrl = await getSignedMediaUrl(uploaded.path, 3600, uploaded.bucket)

  return {
    id: uploaded.path,
    name: filename,
    mimeType,
    size: String(uploaded.size),
    webViewLink: signedUrl,
    webContentLink: signedUrl,
    thumbnailLink: mimeType.startsWith('image/') ? signedUrl : undefined,
  }
}

/**
 * Deletes a file from Firebase Storage and removes its Firestore `camper_media` metadata doc if present.
 */
export async function deleteDriveFile(fileId: string): Promise<boolean> {
  try {
    const resolved = await resolveStorageRecord(fileId)
    if (!resolved) return false

    await deleteCamperMedia(resolved.storagePath, resolved.bucket)

    if (resolved.docId) {
      await getAdminDb().collection(COLLECTIONS.camper_media).doc(resolved.docId).delete()
    }

    return true
  } catch (err) {
    console.error('[storage] Error deleting media:', err)
    return false
  }
}

/**
 * Uploads a camper media asset to Firebase Storage and records metadata + audit log in Firestore.
 */
export async function uploadKidMediaAsset(params: UploadKidMediaAssetParams): Promise<{
  success: true
  data: {
    driveFile: GoogleDriveFile
    dbRecord: DbMediaRecord
  }
}> {
  const {
    kidId,
    category,
    fileBuffer,
    filename,
    mimeType,
    uploadedBy,
    caption,
    duration,
    documentType,
  } = params

  const safeKidId = sanitizeSegment(kidId, 'unknown')
  const safeFilename = sanitizeSegment(filename, 'file')
  const categorySlug = CATEGORY_SLUGS[category] || 'documents'
  const uniquePrefix = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}`
  const storagePath = `campers/${safeKidId}/${categorySlug}/${uniquePrefix}_${safeFilename}`

  const uploaded = await uploadCamperMedia({
    path: storagePath,
    data: fileBuffer,
    contentType: mimeType,
    metadata: {
      kidId,
      category,
      originalFilename: filename,
      ...(uploadedBy ? { uploadedBy } : {}),
    },
  })

  const signedUrl = await getSignedMediaUrl(uploaded.path, 3600, uploaded.bucket)
  const db = getAdminDb()
  const docRef = db.collection(COLLECTIONS.camper_media).doc()
  const nowIso = new Date().toISOString()

  const dbRecord: DbMediaRecord = {
    id: docRef.id,
    kid_id: kidId,
    category,
    storage_path: uploaded.path,
    bucket: uploaded.bucket,
    filename,
    name: filename,
    title: category === 'Voice Notes' ? filename : undefined,
    caption: category === 'Photos' ? caption || filename : category === 'Voice Notes' ? filename : null,
    duration: category === 'Voice Notes' ? duration || 0 : null,
    duration_seconds: category === 'Voice Notes' ? duration || 0 : null,
    document_type:
      category === 'Transcripts'
        ? 'Transcript'
        : category === 'Documents'
          ? documentType || 'General'
          : null,
    mime_type: mimeType,
    file_type: mimeType,
    file_size: uploaded.size,
    drive_file_id: docRef.id,
    uploaded_by: uploadedBy || null,
    uploader_id: uploadedBy || null,
    created_at: nowIso,
    updated_at: nowIso,
  }

  // Strip undefined properties before writing to Firestore
  const firestorePayload = Object.fromEntries(
    Object.entries(dbRecord).filter(([, value]) => value !== undefined)
  )
  await docRef.set(firestorePayload)

  await db.collection(COLLECTIONS.audit_log).add({
    actor_id: uploadedBy || null,
    action: `UPLOAD_${category.toUpperCase().replace(/\s+/g, '_')}`,
    entity_type: 'kid',
    entity_id: kidId,
    details: {
      filename,
      media_id: docRef.id,
      storage_path: uploaded.path,
      category,
      size_bytes: uploaded.size,
    },
    created_at: nowIso,
  })

  const driveFile: GoogleDriveFile = {
    id: docRef.id,
    name: filename,
    mimeType,
    size: String(uploaded.size),
    webViewLink: signedUrl,
    webContentLink: signedUrl,
    thumbnailLink: mimeType.startsWith('image/') ? signedUrl : undefined,
  }

  return {
    success: true,
    data: {
      driveFile,
      dbRecord,
    },
  }
}
