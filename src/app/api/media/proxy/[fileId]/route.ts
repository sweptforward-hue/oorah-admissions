import { Readable } from 'stream'
import { NextRequest, NextResponse } from 'next/server'
import { getFirebaseStorageBucket } from '@/lib/firebase/config'
import { getAdminDb, verifySessionCookie } from '@/lib/firebase/server'
import { COLLECTIONS, SESSION_COOKIE_NAME } from '@/lib/firebase/collections'
import { getMediaStream } from '@/lib/firebase/storage'

export const dynamic = 'force-dynamic'

const MASTER_ADMIN_EMAIL = 'azrielcohenca@gmail.com'
const ALLOWED_ROLES = new Set(['admin', 'staff', 'vaad'])

function isSafeStoragePath(rawPath: string): boolean {
  if (!rawPath || rawPath.includes('\0') || rawPath.includes('\\')) {
    return false
  }
  if (rawPath.startsWith('/')) {
    return false
  }
  const segments = rawPath.split('/')
  if (segments.some((seg) => seg === '' || seg === '.' || seg === '..')) {
    return false
  }
  return true
}

function sanitizeHeaderFilename(name: string): string {
  return name.replace(/[\r\n"]/g, '_')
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

interface ResolvedMedia {
  storagePath: string
  filename?: string
  mimeType?: string
  size?: number
  bucket?: string
}

async function resolveMediaByFileId(fileId: string): Promise<ResolvedMedia | null> {
  const db = getAdminDb()
  const collection = db.collection(COLLECTIONS.camper_media)

  // 1. Direct Firestore document lookup by ID (only when safe single segment)
  if (!fileId.includes('/')) {
    const docSnap = await collection.doc(fileId).get()
    if (docSnap.exists) {
      const data = docSnap.data() ?? {}
      const storagePath = String(data.storage_path || data.storagePath || '')
      if (isSafeStoragePath(storagePath)) {
        return {
          storagePath,
          filename: typeof data.filename === 'string' ? data.filename : (typeof data.name === 'string' ? data.name : undefined),
          mimeType: typeof data.mime_type === 'string' ? data.mime_type : (typeof data.file_type === 'string' ? data.file_type : undefined),
          size: typeof data.file_size === 'number' ? data.file_size : undefined,
          bucket: typeof data.bucket === 'string' ? data.bucket : undefined,
        }
      }
      return null
    }

    // 2. Lookup by legacy drive_file_id field
    const byDriveId = await collection.where('drive_file_id', '==', fileId).limit(1).get()
    if (!byDriveId.empty) {
      const data = byDriveId.docs[0].data()
      const storagePath = String(data.storage_path || data.storagePath || '')
      if (isSafeStoragePath(storagePath)) {
        return {
          storagePath,
          filename: typeof data.filename === 'string' ? data.filename : (typeof data.name === 'string' ? data.name : undefined),
          mimeType: typeof data.mime_type === 'string' ? data.mime_type : (typeof data.file_type === 'string' ? data.file_type : undefined),
          size: typeof data.file_size === 'number' ? data.file_size : undefined,
          bucket: typeof data.bucket === 'string' ? data.bucket : undefined,
        }
      }
      return null
    }
  }

    // 3. Fallback lookup by exact storage_path in camper_media
    if (isSafeStoragePath(fileId)) {
      const byStoragePath = await collection.where('storage_path', '==', fileId).limit(1).get()
      if (!byStoragePath.empty) {
        const data = byStoragePath.docs[0].data()
        const storagePath = String(data.storage_path || data.storagePath || '')
        if (isSafeStoragePath(storagePath)) {
          return {
            storagePath,
            filename: typeof data.filename === 'string' ? data.filename : (typeof data.name === 'string' ? data.name : undefined),
            mimeType: typeof data.mime_type === 'string' ? data.mime_type : (typeof data.file_type === 'string' ? data.file_type : undefined),
            size: typeof data.file_size === 'number' ? data.file_size : undefined,
            bucket: typeof data.bucket === 'string' ? data.bucket : undefined,
          }
        }
        return null
      }
    }

  return null
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ fileId: string }> }
) {
  try {
    // 1. Require authenticated Firebase session cookie
    const sessionCookie = request.cookies.get(SESSION_COOKIE_NAME)?.value
    const decoded = await verifySessionCookie(sessionCookie)
    if (!decoded) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // 2. Verify active authorized user in Firestore (RBAC: admin, staff, vaad, or verified master admin)
    const email = (decoded.email || '').trim().toLowerCase()
    const isMasterAdmin =
      decoded.email_verified === true && email === MASTER_ADMIN_EMAIL
    const userSnap = await getAdminDb().collection(COLLECTIONS.users).doc(decoded.uid).get()
    if (!isMasterAdmin) {
      if (!userSnap.exists) {
        return NextResponse.json({ error: 'Forbidden: User account not found' }, { status: 403 })
      }
      const userData = userSnap.data() || {}
      if (userData.active === false) {
        return NextResponse.json({ error: 'Forbidden: User account is inactive' }, { status: 403 })
      }
      const role = typeof userData.role === 'string' ? userData.role.trim().toLowerCase() : ''
      if (!ALLOWED_ROLES.has(role)) {
        return NextResponse.json({ error: 'Forbidden: Insufficient role' }, { status: 403 })
      }
    } else if (userSnap.exists && userSnap.data()?.active === false) {
      return NextResponse.json({ error: 'Forbidden: User account is inactive' }, { status: 403 })
    }

    // 3. Validate and safely decode fileId
    const { fileId: rawFileId } = await context.params
    if (!rawFileId) {
      return NextResponse.json({ error: 'File ID required' }, { status: 400 })
    }

    let fileId: string
    try {
      fileId = decodeURIComponent(rawFileId)
    } catch {
      return NextResponse.json({ error: 'Invalid file ID encoding' }, { status: 400 })
    }

    if (
      !fileId ||
      fileId.includes('\0') ||
      fileId.includes('\\') ||
      fileId.split('/').some((seg) => seg === '..' || seg === '.')
    ) {
      return NextResponse.json({ error: 'Invalid file path' }, { status: 400 })
    }

    // 4. Resolve against Firestore camper_media (or safe storage_path)
    const resolved = await resolveMediaByFileId(fileId)
    if (!resolved || !isSafeStoragePath(resolved.storagePath)) {
      return NextResponse.json({ error: 'File not found' }, { status: 404 })
    }

    // 5. Stream bytes from configured Firebase Storage bucket only (no arbitrary bucket override)
    const configuredBucket = getFirebaseStorageBucket()
    const targetBucket =
      resolved.bucket && resolved.bucket === configuredBucket
        ? resolved.bucket
        : undefined
    let media: Awaited<ReturnType<typeof getMediaStream>>
    try {
      media = await getMediaStream(resolved.storagePath, targetBucket)
    } catch (err) {
      if (isStorageNotFoundError(err)) {
        return NextResponse.json({ error: 'File not found' }, { status: 404 })
      }
      throw err
    }

    const responseHeaders = new Headers()
    const contentType = resolved.mimeType || media.contentType || 'application/octet-stream'
    responseHeaders.set('Content-Type', contentType)

    if (resolved.filename) {
      const safeName = sanitizeHeaderFilename(resolved.filename)
      responseHeaders.set('Content-Disposition', `inline; filename="${encodeURIComponent(safeName)}"`)
    }

    const size = media.size ?? resolved.size
    if (typeof size === 'number' && Number.isFinite(size)) {
      responseHeaders.set('Content-Length', String(size))
    }

    responseHeaders.set('Cache-Control', 'private, no-store, max-age=0')
    responseHeaders.set('X-Content-Type-Options', 'nosniff')

    const webStream = Readable.toWeb(media.stream) as ReadableStream<Uint8Array>
    return new NextResponse(webStream, {
      status: 200,
      headers: responseHeaders,
    })
  } catch (err) {
    console.error('[media/proxy] Error serving media:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
