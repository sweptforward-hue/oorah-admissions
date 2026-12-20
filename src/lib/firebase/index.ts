/**
 * Client-safe barrel for Firebase helpers.
 * Server-only modules (`./server`, `./storage`, `./adapter`) MUST be imported directly.
 */

export * from './config'
export * from './collections'
export * from './client'
