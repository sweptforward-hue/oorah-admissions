import { createFirestoreAdapter } from '@/lib/firebase/adapter';
import { COLLECTIONS } from '@/lib/firebase/collections';

export const GEMINI_MODEL = 'gemini-3.8-flash' as const;

export interface CamperContext {
  id: string;
  application_number: string;
  name: string;
  status: string;
  session?: string;
  year?: number | string;
  grade?: string;
  school?: string;
  notes?: string;
  voting_open?: boolean;
}

export interface StatusContext {
  id: string;
  name: string;
  category?: string;
  color?: string;
  is_terminal?: boolean;
}

export interface SessionContext {
  id: string;
  name: string;
  start_date?: string | null;
  end_date?: string | null;
  active?: boolean;
}

export interface YearContext {
  id: string;
  year: number | string;
  is_active?: boolean;
}

export interface VaadChoiceContext {
  id: string;
  label: string;
  action?: string;
  color?: string;
  active?: boolean;
}

export interface RAGContext {
  query: string;
  campers: CamperContext[];
  statuses: StatusContext[];
  sessions: SessionContext[];
  years: YearContext[];
  vaadChoices: VaadChoiceContext[];
  sources: string[];
  stats: {
    totalCampers: number;
    byStatus: Record<string, number>;
    bySession: Record<string, number>;
  };
}

interface RawKidRecord {
  id: string;
  application_number?: string;
  name?: string;
  first_name?: string;
  last_name?: string;
  grade?: string;
  school?: string;
  session?: string;
  year?: number | string;
  notes?: string;
  voting_open?: boolean;
  status?: string;
  status_id?: string;
  statuses?: { name?: string } | Array<{ name?: string }>;
}

function mapKidToCamperContext(
  k: RawKidRecord,
  statusNameById: Map<string, string>
): CamperContext {
  const joinedStatusName = Array.isArray(k.statuses)
    ? k.statuses[0]?.name
    : k.statuses?.name;
  const resolvedStatus =
    joinedStatusName ||
    k.status ||
    (k.status_id ? statusNameById.get(k.status_id) : undefined) ||
    'Unknown';
  const camperName =
    k.name ||
    [k.first_name, k.last_name].filter(Boolean).join(' ') ||
    (k.application_number ? `Camper #${k.application_number}` : `Camper ${k.id}`);

  return {
    id: k.id,
    application_number: k.application_number || 'N/A',
    name: camperName,
    status: resolvedStatus,
    session: k.session || undefined,
    year: k.year ?? undefined,
    grade: k.grade || undefined,
    school: k.school || undefined,
    notes: k.notes || undefined,
    voting_open: k.voting_open ?? false,
  };
}

export async function retrieveRAGContext(query: string): Promise<RAGContext> {
  const sources: string[] = [];
  let campers: CamperContext[] = [];
  let statuses: StatusContext[] = [];
  let sessions: SessionContext[] = [];
  let years: YearContext[] = [];
  let vaadChoices: VaadChoiceContext[] = [];

  const db = createFirestoreAdapter();

  // Fetch statuses
  const { data: dbStatuses, error: stErr } = await db
    .from(COLLECTIONS.statuses)
    .select('id, name, category, color, is_terminal')
    .order('sort_order', { ascending: true });
  if (stErr) {
    console.warn('[ai/rag] Failed to load statuses from Firestore:', stErr.message);
  } else if (Array.isArray(dbStatuses) && dbStatuses.length > 0) {
    statuses = dbStatuses as StatusContext[];
    sources.push(`Firestore: ${COLLECTIONS.statuses}`);
  }

  const statusNameById = new Map<string, string>();
  for (const s of statuses) {
    if (s.id && s.name) {
      statusNameById.set(s.id, s.name);
    }
  }

  // Fetch sessions
  const { data: dbSessions, error: sessErr } = await db
    .from(COLLECTIONS.sessions)
    .select('id, name, start_date, end_date, active')
    .order('name', { ascending: true });
  if (sessErr) {
    console.warn('[ai/rag] Failed to load sessions from Firestore:', sessErr.message);
  } else if (Array.isArray(dbSessions) && dbSessions.length > 0) {
    sessions = dbSessions as SessionContext[];
    sources.push(`Firestore: ${COLLECTIONS.sessions}`);
  }

  // Fetch years
  const { data: dbYears, error: yrErr } = await db
    .from(COLLECTIONS.years)
    .select('id, year, is_active')
    .order('year', { ascending: false });
  if (yrErr) {
    console.warn('[ai/rag] Failed to load years from Firestore:', yrErr.message);
  } else if (Array.isArray(dbYears) && dbYears.length > 0) {
    years = dbYears as YearContext[];
    sources.push(`Firestore: ${COLLECTIONS.years}`);
  }

  // Fetch VAAD choices
  const { data: dbVaadChoices, error: vcErr } = await db
    .from(COLLECTIONS.vaad_choices)
    .select('id, label, action, color, active')
    .order('sort_order', { ascending: true });
  if (vcErr) {
    console.warn('[ai/rag] Failed to load vaad_choices from Firestore:', vcErr.message);
  } else if (Array.isArray(dbVaadChoices) && dbVaadChoices.length > 0) {
    vaadChoices = dbVaadChoices as VaadChoiceContext[];
    sources.push(`Firestore: ${COLLECTIONS.vaad_choices}`);
  }

  // Fetch recent kids/campers
  const { data: dbKids, error: kidsErr } = await db
    .from(COLLECTIONS.kids)
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);

  if (kidsErr) {
    console.warn('[ai/rag] Failed to load kids from Firestore:', kidsErr.message);
  } else if (Array.isArray(dbKids) && dbKids.length > 0) {
    campers = (dbKids as RawKidRecord[]).map((k) =>
      mapKidToCamperContext(k, statusNameById)
    );
    sources.push(`Firestore: ${COLLECTIONS.kids}`);
  }

  // Targeted search if user provided a specific search term
  const trimmedQuery = query.trim();
  const lowerQuery = trimmedQuery.toLowerCase();
  if (
    trimmedQuery.length >= 2 &&
    !lowerQuery.includes('criteria') &&
    !lowerQuery.includes('stats')
  ) {
    const cleanSearch = trimmedQuery
      .replace(/[%_,]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2)
      .slice(0, 3)
      .join(' ');

    if (cleanSearch) {
      const { data: searchKids, error: searchErr } = await db
        .from(COLLECTIONS.kids)
        .select('*')
        .or(
          `name.ilike.%${cleanSearch}%,application_number.ilike.%${cleanSearch}%,first_name.ilike.%${cleanSearch}%,last_name.ilike.%${cleanSearch}%,school.ilike.%${cleanSearch}%`
        )
        .limit(10);

      if (searchErr) {
        console.warn('[ai/rag] Search query on Firestore failed:', searchErr.message);
      } else if (Array.isArray(searchKids) && searchKids.length > 0) {
        const matched = (searchKids as RawKidRecord[]).map((k) =>
          mapKidToCamperContext(k, statusNameById)
        );
        const existingIds = new Set(campers.map((c) => c.id));
        const uniqueMatched = matched.filter((m) => !existingIds.has(m.id));
        if (uniqueMatched.length > 0) {
          campers = [...uniqueMatched, ...campers];
          sources.push(`Firestore: ${COLLECTIONS.kids} (search)`);
        }
      }
    }
  }

  // Compute aggregate statistics from real retrieved records
  const byStatus: Record<string, number> = {};
  const bySession: Record<string, number> = {};

  campers.forEach((c) => {
    byStatus[c.status] = (byStatus[c.status] || 0) + 1;
    if (c.session) {
      bySession[c.session] = (bySession[c.session] || 0) + 1;
    }
  });

  return {
    query,
    campers,
    statuses,
    sessions,
    years,
    vaadChoices,
    sources,
    stats: {
      totalCampers: campers.length,
      byStatus,
      bySession,
    },
  };
}

/**
 * Builds a grounded system prompt for Gemini gemini-3.8-flash
 */
export function buildGroundedSystemPrompt(context: RAGContext): string {
  const statusList =
    context.statuses.length > 0
      ? context.statuses
          .map(
            (s) =>
              `- ${s.name} (${s.category || 'admissions'}${s.is_terminal ? ', terminal' : ''})`
          )
          .join('\n')
      : 'No status definitions found in Firestore.';

  const sessionList =
    context.sessions.length > 0
      ? context.sessions
          .map(
            (s) =>
              `- ${s.name}: ${s.start_date || 'TBD'} to ${s.end_date || 'TBD'} (${s.active ? 'Active' : 'Inactive'})`
          )
          .join('\n')
      : 'No session records found in Firestore.';

  const yearList =
    context.years.length > 0
      ? context.years
          .map((y) => `- Year ${y.year} (${y.is_active ? 'Active Season' : 'Archived'})`)
          .join('\n')
      : 'No year records found in Firestore.';

  const vaadChoiceList =
    context.vaadChoices.length > 0
      ? context.vaadChoices
          .map((v) => `- ${v.label} (Action: ${v.action || 'vote'})`)
          .join('\n')
      : 'No VAAD choice definitions found in Firestore.';

  const camperSummaries =
    context.campers.length > 0
      ? context.campers
          .map(
            (c) =>
              `- [App #${c.application_number}] ${c.name} | Status: ${c.status} | Session: ${c.session || 'N/A'} | Grade: ${c.grade || 'N/A'} | School: ${c.school || 'N/A'} | Voting: ${c.voting_open ? 'OPEN' : 'CLOSED'} | Notes: ${c.notes || 'None'}`
          )
          .join('\n')
      : 'No campers currently registered or found in Firestore.';

  const statusBreakdown =
    Object.keys(context.stats.byStatus).length > 0
      ? Object.entries(context.stats.byStatus)
          .map(([st, cnt]) => `  * ${st}: ${cnt}`)
          .join('\n')
      : '  * No applications registered yet.';

  const sessionBreakdown =
    Object.keys(context.stats.bySession).length > 0
      ? Object.entries(context.stats.bySession)
          .map(([sess, cnt]) => `  * ${sess}: ${cnt}`)
          .join('\n')
      : '  * No applications assigned to sessions yet.';

  return `You are the Oorah Admissions AI Assistant, an expert, courteous, and authoritative admissions intelligence assistant for the Oorah Admissions Portal.
Your purpose is to assist admissions directors, committee members, and staff with camper applications, roster status, VAAD committee reviews, and session logistics.

### STRICT GROUNDING RULES:
1. Base your answers SOLELY on the Grounded Firestore Context provided below.
2. When referencing campers, always cite their full name, Application Number (e.g. App #1042), current Status, and Session.
3. For VAAD committee queries, state the voting status, options available, and consensus requirements.
4. Format your output clearly using Markdown: headers, bullet lists, and bold highlights.
5. If the user's question cannot be answered from the provided records, clearly state what information is missing instead of inventing data.

### GROUNDED FIRESTORE CONTEXT:

[Active Seasons & Years]
${yearList}

[Camp Sessions]
${sessionList}

[Admissions Status Pipeline]
${statusList}

[VAAD Committee Choices & Rules]
${vaadChoiceList}
- Rule: Campers in "VAAD Review" require committee member voting before status change to Accepted or Rejected.
- Rule: Voting can only take place when "voting_open" is true on the camper profile.

[Camper Database Overview]
Total Campers: ${context.stats.totalCampers}
Status Breakdown:
${statusBreakdown}
Session Breakdown:
${sessionBreakdown}

[Camper Records]
${camperSummaries}
`;
}
