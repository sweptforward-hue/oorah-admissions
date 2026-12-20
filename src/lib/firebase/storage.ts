/**
 * Server-only Firebase Admin Storage helpers.
 * Uses real Firebase Cloud Storage buckets only — zero Google Drive fallbacks, zero fake URLs.
 */

import type { Readable } from 'stream'
import { getFirebaseStorageBucket } from './config'
import { getAdminStorage } from './server'

function assertServer(): void {
  if (typeof window !== 'undefined') {
    throw new Error(
      '[firebase/storage] Admin Storage helpers must never be used in the browser.'
    )
  }
}

function resolveBucketName(bucket?: string): string {
  return (
    bucket?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim() ||
    process.env.FIREBASE_STORAGE_BUCKET?.trim() ||
    getFirebaseStorageBucket()
  )
}

function getBucket(bucket?: string) {
  assertServer()
  const name = resolveBucketName(bucket)
  return getAdminStorage().bucket(name)
}

export interface UploadCamperMediaInput {
  path: string
  data: Buffer | Uint8Array | string
  contentType?: string
  metadata?: Record<string, string>
  bucket?: string
}

export interface UploadCamperMediaResult {
  path: string
  bucket: string
  contentType?: string
  size: number
}

export async function uploadCamperMedia(
  input: UploadCamperMediaInput
): Promise<UploadCamperMediaResult> {
  const bucketName = resolveBucketName(input.bucket)
  const bucket = getBucket(bucketName)
  const file = bucket.file(input.path)
  const buffer =
    typeof input.data === 'string'
      ? Buffer.from(input.data)
      : Buffer.isBuffer(input.data)
        ? input.data
        : Buffer.from(input.data)

  await file.save(buffer, {
    resumable: false,
    contentType: input.contentType,
    metadata: input.metadata ? { metadata: input.metadata } : undefined,
  })

  return {
    path: input.path,
    bucket: bucketName,
    contentType: input.contentType,
    size: buffer.byteLength,
  }
}

export async function getSignedMediaUrl(
  path: string,
  expiresInSeconds = 3600,
  bucket?: string
): Promise<string> {
  const targetBucket = getBucket(bucket)
  const file = targetBucket.file(path)
  const [url] = await file.getSignedUrl({
    version: 'v4',
    action: 'read',
    expires: Date.now() + expiresInSeconds * 1000,
  })
  return url
}

export interface MediaStreamResult {
  stream: Readable
  contentType?: string
  size?: number
  metadata?: Record<string, unknown>
}

export async function getMediaStream(
  path: string,
  bucket?: string
): Promise<MediaStreamResult> {
  const targetBucket = getBucket(bucket)
  const file = targetBucket.file(path)
  const [metadata] = await file.getMetadata()
  const rawSize = metadata.size
  const parsedSize =
    typeof rawSize === 'number'
      ? rawSize
      : typeof rawSize === 'string'
        ? Number(rawSize)
        : undefined

  return {
    stream: file.createReadStream(),
    contentType: metadata.contentType,
    size: Number.isFinite(parsedSize) ? parsedSize : undefined,
    metadata: metadata as Record<string, unknown>,
  }
}

export async function deleteCamperMedia(
  path: string,
  bucket?: string
): Promise<void> {
  const targetBucket = getBucket(bucket)
  const file = targetBucket.file(path)
  await file.delete({ ignoreNotFound: true })
}
