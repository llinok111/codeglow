import type { Db } from '../db.js';
import { withTransaction } from '../db.js';
import { ApiError } from '../http/errors.js';
import type { AdContextRow, ConsentChoice, ConsentRow } from '../types.js';
import { parseJsonArray, toIso } from '../utils.js';
import { extractTopics } from './topics.js';

export const CONSENT_VERSION = '2026-12-29';
export const CONTEXT_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_CONTEXT_MESSAGES = 3;
export const MAX_CONTEXT_MESSAGE_CHARS = 500;
export const MAX_CONTEXT_TOTAL_CHARS = MAX_CONTEXT_MESSAGES * MAX_CONTEXT_MESSAGE_CHARS;
export const CONSENT_CHOICES: ConsentChoice[] = ['accept_all', 'reject_non_essential', 'custom'];

export const SESSION_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

export interface ConsentView {
  session_id: string;
  consent_version: string;
  choice: ConsentChoice;
  personalization: boolean;
  gpc: boolean;
  created_at: string;
  updated_at: string;
}

export interface ContextResult {
  stored: boolean;
  suppressed: boolean;
  topics: string[];
  expires_at: string | null;
}

export interface PrivacyState {
  consent: ConsentView | null;
  topics: string[];
  topics_expires_at: string | null;
}

export function validateSessionId(value: unknown, field = 'session_id'): string {
  const sessionId = typeof value === 'string' ? value.trim() : '';
  if (!SESSION_ID_PATTERN.test(sessionId)) {
    throw new ApiError(
      400,
      'INVALID_SESSION_ID',
      `${field} is missing or invalid (1–128 characters: letters, digits, . _ : -)`,
      { [field]: 'Use 1–128 characters: letters, digits, dot, underscore, colon, or hyphen' },
    );
  }
  return sessionId;
}

function asRecord(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return {};
  return body as Record<string, unknown>;
}

export function getConsent(db: Db, sessionId: string): ConsentRow | null {
  const row = db.prepare('SELECT * FROM consents WHERE session_id = ?').get(sessionId) as unknown as
    | ConsentRow
    | undefined;
  return row ?? null;
}

/**
 * Returns the consent row only when it matches the current consent version. A consent recorded
 * under an older version is stale: the visitor must be asked again before paid or personalized
 * ads may run (the raw row is kept until the next decision overwrites it).
 */
export function getCurrentConsent(db: Db, sessionId: string): ConsentRow | null {
  const row = getConsent(db, sessionId);
  if (!row || row.consent_version !== CONSENT_VERSION) return null;
  return row;
}

export function toConsentView(row: ConsentRow): ConsentView {
  return {
    session_id: row.session_id,
    consent_version: row.consent_version,
    choice: row.choice,
    personalization: row.personalization === 1,
    gpc: row.gpc === 1,
    created_at: toIso(row.created_at),
    updated_at: toIso(row.updated_at),
  };
}

function clearContext(db: Db, sessionId: string): boolean {
  const result = db.prepare('DELETE FROM ad_context WHERE session_id = ?').run(sessionId);
  return Number(result.changes ?? 0) > 0;
}

export function saveConsent(
  db: Db,
  body: unknown,
  now: number,
  gpcSignal = false,
): { consent: ConsentView; context_cleared: boolean } {
  const input = asRecord(body);
  const sessionId = validateSessionId(input.session_id);
  const fields: Record<string, string> = {};

  if (typeof input.personalization !== 'boolean') {
    fields.personalization = 'personalization must be a boolean';
  }
  if (input.gpc !== undefined && typeof input.gpc !== 'boolean') {
    fields.gpc = 'gpc must be a boolean';
  }
  let choice: ConsentChoice = 'custom';
  if (input.choice !== undefined) {
    if (typeof input.choice !== 'string' || !CONSENT_CHOICES.includes(input.choice as ConsentChoice)) {
      fields.choice = 'choice must be accept_all, reject_non_essential, or custom';
    } else {
      choice = input.choice as ConsentChoice;
    }
  }
  let consentVersion = CONSENT_VERSION;
  if (input.consent_version !== undefined) {
    if (
      typeof input.consent_version !== 'string' ||
      !/^[A-Za-z0-9._-]{1,32}$/.test(input.consent_version.trim())
    ) {
      fields.consent_version = 'consent_version must be 1–32 characters (letters, digits, . _ -)';
    } else {
      consentVersion = input.consent_version.trim();
    }
  }
  if (Object.keys(fields).length > 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid consent payload', fields);
  }

  const gpc = input.gpc === true || gpcSignal;
  // Global Privacy Control (Sec-GPC header or navigator.globalPrivacyControl) is a binding opt-out.
  const personalization = gpc ? false : input.personalization === true;
  let contextCleared = false;

  withTransaction(db, () => {
    const existing = getConsent(db, sessionId);
    if (existing) {
      db.prepare(`
        UPDATE consents
        SET consent_version = ?, choice = ?, personalization = ?, gpc = ?, updated_at = ?
        WHERE session_id = ?
      `).run(consentVersion, choice, personalization ? 1 : 0, gpc ? 1 : 0, now, sessionId);
    } else {
      db.prepare(`
        INSERT INTO consents (session_id, consent_version, choice, personalization, gpc, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(sessionId, consentVersion, choice, personalization ? 1 : 0, gpc ? 1 : 0, now, now);
    }
    if (!personalization) {
      contextCleared = clearContext(db, sessionId);
    }
  });

  const row = getConsent(db, sessionId)!;
  return { consent: toConsentView(row), context_cleared: contextCleared };
}

export function deletePrivacyData(
  db: Db,
  sessionId: string,
): { session_id: string; deleted: { consent: boolean; context: boolean } } {
  return withTransaction(db, () => {
    const consentChanges = Number(
      db.prepare('DELETE FROM consents WHERE session_id = ?').run(sessionId).changes ?? 0,
    );
    const contextChanges = Number(
      db.prepare('DELETE FROM ad_context WHERE session_id = ?').run(sessionId).changes ?? 0,
    );
    return {
      session_id: sessionId,
      deleted: { consent: consentChanges > 0, context: contextChanges > 0 },
    };
  });
}

function sanitizeContextMessages(rawMessages: unknown): string[] {
  if (!Array.isArray(rawMessages) || rawMessages.length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'messages must be a non-empty array of strings', {
      messages: 'Provide 1–3 recent user messages',
    });
  }
  if (rawMessages.length > MAX_CONTEXT_MESSAGES) {
    throw new ApiError(400, 'VALIDATION_ERROR', `At most ${MAX_CONTEXT_MESSAGES} messages may be sent`, {
      messages: `Send at most ${MAX_CONTEXT_MESSAGES} messages`,
    });
  }
  const cleaned: string[] = [];
  for (const item of rawMessages) {
    if (typeof item !== 'string') {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Each message must be a string', {
        messages: 'Each message must be a string',
      });
    }
    const text = item.replace(/\s+/g, ' ').trim().slice(0, MAX_CONTEXT_MESSAGE_CHARS);
    if (text.length > 0) cleaned.push(text);
  }
  if (cleaned.length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'messages must contain at least one non-empty string', {
      messages: 'Messages cannot be empty',
    });
  }
  return cleaned;
}

/**
 * Extract developer topics from up to 3 recent user messages and store ONLY the topic keys.
 * Raw message text is never persisted or logged.
 */
export function storeAdContext(
  db: Db,
  body: unknown,
  now: number,
  gpcSignal = false,
): ContextResult {
  const input = asRecord(body);
  const sessionId = validateSessionId(input.session_id);
  const messages = sanitizeContextMessages(input.messages);

  const consent = getCurrentConsent(db, sessionId);
  if (gpcSignal || !consent || consent.personalization !== 1 || consent.gpc === 1) {
    throw new ApiError(
      403,
      'CONSENT_REQUIRED',
      'Personalized ads consent is required before chat topics can be used',
    );
  }

  // A sensitive-topic hit suppresses extraction for the rest of the context TTL window.
  // The row stores an empty allowlist (no topics, no matched words).
  cleanupExpiredContexts(db, now);
  const existing = db.prepare('SELECT * FROM ad_context WHERE session_id = ?').get(sessionId) as unknown as
    | AdContextRow
    | undefined;
  if (existing && parseJsonArray(existing.topics_json, []).length === 0) {
    return { stored: false, suppressed: true, topics: [], expires_at: null };
  }

  const extraction = extractTopics(messages);
  const expiresAt = now + CONTEXT_TTL_MS;
  if (extraction.sensitive) {
    db.prepare(`
      INSERT INTO ad_context (session_id, topics_json, expires_at, updated_at)
      VALUES (?, '[]', ?, ?)
      ON CONFLICT(session_id) DO UPDATE SET
        topics_json = '[]',
        expires_at = excluded.expires_at,
        updated_at = excluded.updated_at
    `).run(sessionId, expiresAt, now);
    return { stored: false, suppressed: true, topics: [], expires_at: null };
  }
  if (extraction.topics.length === 0) {
    clearContext(db, sessionId);
    return { stored: false, suppressed: false, topics: [], expires_at: null };
  }

  db.prepare(`
    INSERT INTO ad_context (session_id, topics_json, expires_at, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(session_id) DO UPDATE SET
      topics_json = excluded.topics_json,
      expires_at = excluded.expires_at,
      updated_at = excluded.updated_at
  `).run(sessionId, JSON.stringify(extraction.topics), expiresAt, now);

  return {
    stored: true,
    suppressed: false,
    topics: extraction.topics,
    expires_at: toIso(expiresAt),
  };
}

export function cleanupExpiredContexts(db: Db, now: number): void {
  db.prepare('DELETE FROM ad_context WHERE expires_at <= ?').run(now);
}

export function getActiveContext(
  db: Db,
  sessionId: string,
  now: number,
): { topics: string[]; expires_at: number } | null {
  cleanupExpiredContexts(db, now);
  const row = db.prepare('SELECT * FROM ad_context WHERE session_id = ?').get(sessionId) as unknown as
    | AdContextRow
    | undefined;
  if (!row || row.expires_at <= now) return null;
  const topics = parseJsonArray(row.topics_json, []);
  if (topics.length === 0) return null;
  return { topics, expires_at: row.expires_at };
}

export function getActiveTopicsForSession(db: Db, sessionId: string, now: number): string[] {
  const consent = getCurrentConsent(db, sessionId);
  if (!consent || consent.personalization !== 1 || consent.gpc === 1) return [];
  const context = getActiveContext(db, sessionId, now);
  return context?.topics ?? [];
}

export function getPrivacyState(db: Db, sessionId: string, now: number): PrivacyState {
  const row = getCurrentConsent(db, sessionId);
  const consent = row ? toConsentView(row) : null;
  const activeTopics = getActiveTopicsForSession(db, sessionId, now);
  const context = activeTopics.length > 0 ? getActiveContext(db, sessionId, now) : null;
  return {
    consent,
    topics: activeTopics,
    topics_expires_at: context ? toIso(context.expires_at) : null,
  };
}
