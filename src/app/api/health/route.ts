import { NextResponse } from 'next/server';
import { COLLECTIONS } from '@/lib/firebase/collections';
import {
  DEFAULT_FIREBASE_PROJECT_ID,
  getFirebaseProjectId,
  getFirebaseStorageBucket,
  isFirebaseClientConfigured,
} from '@/lib/firebase/config';
import { getAdminApp, getAdminDb } from '@/lib/firebase/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const startTime = Date.now();
  const projectId = getFirebaseProjectId();
  const storageBucket = getFirebaseStorageBucket();
  const clientConfigured = isFirebaseClientConfigured();

  let adminInitialized = false;
  let firestoreStatus = 'unavailable';
  let firestoreLatencyMs: number | null = null;

  try {
    const app = getAdminApp();
    adminInitialized = Boolean(app?.name);

    const dbStart = Date.now();
    await getAdminDb().collection(COLLECTIONS.years).limit(1).get();
    firestoreLatencyMs = Date.now() - dbStart;
    firestoreStatus = 'healthy';
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Connection failed';
    firestoreStatus = `error: ${message.slice(0, 120)}`;
  }

  const healthy =
    adminInitialized &&
    firestoreStatus === 'healthy' &&
    projectId === DEFAULT_FIREBASE_PROJECT_ID;
  const responseTimeMs = Date.now() - startTime;

  return NextResponse.json(
    {
      status: healthy ? 'ok' : 'degraded',
      service: 'oorah-admissions',
      version: '0.1.0',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      checks: {
        firebase: {
          projectId,
          expectedProjectId: DEFAULT_FIREBASE_PROJECT_ID,
          projectMatchesExpected: projectId === DEFAULT_FIREBASE_PROJECT_ID,
          clientConfigured,
          adminInitialized,
          storageBucket,
        },
        firestore: {
          status: firestoreStatus,
          latencyMs: firestoreLatencyMs,
        },
        ai: {
          model: 'gemini-3.8-flash',
          configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
        },
        server: {
          status: 'healthy',
          responseTimeMs,
        },
      },
    },
    {
      status: healthy ? 200 : 503,
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    }
  );
}
