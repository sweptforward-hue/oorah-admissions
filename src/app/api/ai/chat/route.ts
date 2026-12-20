import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { COLLECTIONS, SESSION_COOKIE_NAME } from '@/lib/firebase/collections';
import { getAdminDb, verifySessionCookie } from '@/lib/firebase/server';
import {
  GEMINI_MODEL,
  retrieveRAGContext,
  buildGroundedSystemPrompt,
} from '@/lib/ai/rag';

export const dynamic = 'force-dynamic';

const MASTER_ADMIN_EMAIL = 'azrielcohenca@gmail.com';
const ALLOWED_ROLES = new Set(['admin', 'staff', 'vaad']);

export async function POST(req: NextRequest) {
  try {
    // 1. Enforce authentication via Firebase __session cookie
    const sessionCookie = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    const decodedToken = await verifySessionCookie(sessionCookie);

    if (!decodedToken) {
      return NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401 }
      );
    }

    // 2. Enforce active authorized user check in Firestore (RBAC: admin, staff, vaad, or verified master admin)
    const email = (decodedToken.email || '').trim().toLowerCase();
    const isMasterAdmin =
      decodedToken.email_verified === true && email === MASTER_ADMIN_EMAIL;
    const userDoc = await getAdminDb()
      .collection(COLLECTIONS.users)
      .doc(decodedToken.uid)
      .get();

    if (!isMasterAdmin) {
      if (!userDoc.exists) {
        return NextResponse.json(
          { error: 'Account is inactive or not authorized.' },
          { status: 403 }
        );
      }
      const userData = userDoc.data() || {};
      const role =
        typeof userData.role === 'string'
          ? userData.role.trim().toLowerCase()
          : '';
      if (userData.active === false || !ALLOWED_ROLES.has(role)) {
        return NextResponse.json(
          { error: 'Forbidden: Insufficient role.' },
          { status: 403 }
        );
      }
    } else if (userDoc.exists && userDoc.data()?.active === false) {
      return NextResponse.json(
        { error: 'Account is inactive or not authorized.' },
        { status: 403 }
      );
    }

    // 3. Require GEMINI_API_KEY (zero fake/mock AI responses)
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return NextResponse.json(
        { error: 'AI service is unavailable: GEMINI_API_KEY is not configured.' },
        { status: 503 }
      );
    }

    // 4. Validate request payload
    let body: { message?: unknown } | null = null;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON request body.' },
        { status: 400 }
      );
    }

    const message = body?.message;
    if (!message || typeof message !== 'string' || !message.trim()) {
      return NextResponse.json(
        { error: 'A valid message string is required.' },
        { status: 400 }
      );
    }

    const trimmedMessage = message.trim();

    // 5. Retrieve real RAG context from Firestore
    const context = await retrieveRAGContext(trimmedMessage);

    // 6. Build grounded system prompt for Gemini 3.8 Flash
    const systemPrompt = buildGroundedSystemPrompt(context);

    // 7. Query Gemini 3.8 Flash
    try {
      const ai = new GoogleGenAI({ apiKey });
      const geminiResponse = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: trimmedMessage,
        config: {
          systemInstruction: systemPrompt,
        },
      });

      const reply = geminiResponse.text?.trim();
      if (!reply) {
        return NextResponse.json(
          { error: 'Gemini returned an empty response.' },
          { status: 502 }
        );
      }

      return NextResponse.json({
        response: reply,
        model: GEMINI_MODEL,
        sources: context.sources,
      });
    } catch (geminiError: unknown) {
      const message =
        geminiError instanceof Error ? geminiError.message : 'Unknown Gemini API error';
      console.error('[api/ai/chat] Gemini API call failed:', message);
      return NextResponse.json(
        { error: 'Failed to generate AI response from Gemini.' },
        { status: 502 }
      );
    }
  } catch (err: unknown) {
    console.error('[api/ai/chat] Route error:', err);
    return NextResponse.json(
      { error: 'An internal error occurred while processing the chat request.' },
      { status: 500 }
    );
  }
}
