import { createFirestoreAdapter } from '../firebase/adapter'

let browserClient: ReturnType<typeof createFirestoreAdapter> | null = null

export function createBrowserClient() {
  if (!browserClient) {
    browserClient = createFirestoreAdapter()
  }
  return browserClient
}

export const supabase = createBrowserClient()
export default supabase
