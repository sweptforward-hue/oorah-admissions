/**
 * Canonical Firestore collection names and auth session constants.
 * Kept aligned with `firestore.rules` and shared across client & server modules.
 */

export const SESSION_COOKIE_NAME = '__session' as const

export const COLLECTIONS = {
  users: 'users',
  staff: 'staff',
  client_categories: 'client_categories',
  years: 'years',
  sessions: 'sessions',
  campers: 'campers',
  kids: 'kids',
  camper_years: 'camper_years',
  camper_media: 'camper_media',
  camper_messages: 'camper_messages',
  vaad_members: 'vaad_members',
  vaad_choices: 'vaad_choices',
  vaad_votes: 'vaad_votes',
  statuses: 'statuses',
  status_history: 'status_history',
  audit_log: 'audit_log',
  audit_logs: 'audit_logs',
  notifications: 'notifications',
  exports: 'exports',
  custom_fields: 'custom_fields',
  custom_field_definitions: 'custom_field_definitions',
  custom_field_values: 'custom_field_values',
  ai_conversations: 'ai_conversations',
  ai_messages: 'ai_messages',
} as const

export type CollectionName = (typeof COLLECTIONS)[keyof typeof COLLECTIONS]
