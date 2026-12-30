import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  normalizeTopics,
  topicsChanged,
  type AdRefreshReason,
} from './adRefresh.js';
import { api } from './api.js';

export type { AdRefreshReason };

export const CONSENT_VERSION = '2026-12-29';
export const CONSENT_KEY = 'cg_consent_v1';
export const AD_SESSION_KEY = 'cg_ad_session_v1';
export const AD_PAYLOAD_CACHE_KEY = 'cg_ad_payload_v1';

export function clearCachedAdPayload(): void {
  try {
    window.sessionStorage.removeItem(AD_PAYLOAD_CACHE_KEY);
  } catch {
    // sessionStorage may be unavailable in hardened browsers
  }
}

export type ConsentChoice = 'accept_all' | 'reject_non_essential' | 'custom';

export interface LocalConsent {
  version: string;
  choice: ConsentChoice;
  personalization: boolean;
  gpc: boolean;
  updatedAt: number;
}

interface ServerConsent {
  session_id: string;
  consent_version: string;
  choice: ConsentChoice;
  personalization: boolean;
  gpc: boolean;
  created_at: string;
  updated_at: string;
}

interface ServerConsentResponse {
  consent: ServerConsent;
  context_cleared: boolean;
}

export interface PrivacyStateResponse {
  consent: ServerConsent | null;
  topics: string[];
  topics_expires_at: string | null;
  decided: boolean;
  banner_required: boolean;
  gpc_detected: boolean;
  effective_personalization: boolean;
}

export function globalPrivacyControl(): boolean {
  try {
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    return nav.globalPrivacyControl === true;
  } catch {
    return false;
  }
}

let memoryAdSessionId: string | null = null;

function makeAdSessionId(): string {
  return typeof crypto.randomUUID === 'function'
    ? `ad-${crypto.randomUUID()}`
    : `ad-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function getAdSessionId(): string {
  let stored: string | null = null;
  let storageReadable = true;
  try {
    stored = window.sessionStorage.getItem(AD_SESSION_KEY);
  } catch {
    storageReadable = false;
  }
  if (stored && /^[A-Za-z0-9._:-]{1,128}$/.test(stored)) {
    memoryAdSessionId = stored;
    return stored;
  }
  // Keep one stable id per tab even when sessionStorage is blocked or read-only; otherwise
  // consent, ad serves, topic uploads, and data deletion would each use a different session.
  if (!memoryAdSessionId) memoryAdSessionId = makeAdSessionId();
  if (storageReadable) {
    try {
      window.sessionStorage.setItem(AD_SESSION_KEY, memoryAdSessionId);
    } catch {
      // sessionStorage may be unavailable in hardened browsers
    }
  }
  return memoryAdSessionId;
}

function loadLocalConsent(): LocalConsent | null {
  try {
    const raw = window.localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalConsent>;
    if (
      parsed &&
      parsed.version === CONSENT_VERSION &&
      typeof parsed.personalization === 'boolean' &&
      (parsed.choice === 'accept_all' || parsed.choice === 'reject_non_essential' || parsed.choice === 'custom')
    ) {
      return {
        version: parsed.version,
        choice: parsed.choice,
        personalization: parsed.personalization,
        gpc: parsed.gpc === true,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
      };
    }
  } catch {
    // ignore corrupted storage
  }
  return null;
}

function persistLocalConsent(consent: LocalConsent | null): void {
  try {
    if (consent) window.localStorage.setItem(CONSENT_KEY, JSON.stringify(consent));
    else window.localStorage.removeItem(CONSENT_KEY);
  } catch {
    // ignore storage errors
  }
}

export async function fetchPrivacyState(sessionId: string): Promise<PrivacyStateResponse> {
  const gpc = globalPrivacyControl() ? '&gpc=1' : '';
  return api<PrivacyStateResponse>(`/api/privacy/consent?session_id=${encodeURIComponent(sessionId)}${gpc}`);
}

export async function postConsent(
  sessionId: string,
  personalization: boolean,
  choice: ConsentChoice,
  gpc: boolean,
): Promise<ServerConsentResponse> {
  return api<ServerConsentResponse>('/api/privacy/consent', {
    method: 'POST',
    body: {
      session_id: sessionId,
      personalization,
      choice,
      gpc,
      consent_version: CONSENT_VERSION,
    },
  });
}

export async function deletePrivacyData(
  sessionId: string,
): Promise<{ session_id: string; deleted: { consent: boolean; context: boolean } }> {
  return api('/api/privacy/data', {
    method: 'DELETE',
    body: { session_id: sessionId },
  });
}

export interface ContextResult {
  stored: boolean;
  suppressed: boolean;
  topics: string[];
  expires_at: string | null;
}

export async function sendAdContext(sessionId: string, messages: string[]): Promise<ContextResult | null> {
  const cleaned = messages
    .slice(-3)
    .map((message) => message.replace(/\s+/g, ' ').trim().slice(0, 500))
    .filter((message) => message.length > 0);
  if (cleaned.length === 0) return null;
  const gpc = globalPrivacyControl() ? '?gpc=1' : '';
  return api<ContextResult>(`/api/ads/context${gpc}`, {
    method: 'POST',
    body: { session_id: sessionId, messages: cleaned },
  });
}

interface PrivacyContextValue {
  consent: LocalConsent | null;
  gpc: boolean;
  effectivePersonalization: boolean;
  adRefreshKey: number;
  adRefreshReason: AdRefreshReason;
  privacyReady: boolean;
  saveConsent: (choice: ConsentChoice, personalization: boolean) => Promise<boolean>;
  deleteData: () => Promise<{ consent: boolean; context: boolean }>;
  syncContext: (messages: string[]) => Promise<void>;
  bumpAdRefresh: (reason?: 'consent' | 'topics') => void;
}

const PrivacyContext = createContext<PrivacyContextValue>({
  consent: null,
  gpc: false,
  effectivePersonalization: false,
  adRefreshKey: 0,
  adRefreshReason: 'init',
  privacyReady: true,
  saveConsent: async () => false,
  deleteData: async () => ({ consent: false, context: false }),
  syncContext: async () => {},
  bumpAdRefresh: () => {},
});

export function PrivacyProvider({ children }: { children: ReactNode }) {
  const [consent, setConsent] = useState<LocalConsent | null>(() => loadLocalConsent());
  const [gpc, setGpc] = useState<boolean>(() => globalPrivacyControl());
  const [refresh, setRefresh] = useState<{ key: number; reason: AdRefreshReason }>({ key: 0, reason: 'init' });
  const [privacyReady, setPrivacyReady] = useState<boolean>(() => loadLocalConsent() === null);
  const consentRef = useRef<LocalConsent | null>(consent);
  consentRef.current = consent;
  const knownTopicsRef = useRef<string[] | null>(null);
  const hydrationRef = useRef<{ promise: Promise<void>; resolve: () => void } | null>(null);
  if (hydrationRef.current === null) {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    hydrationRef.current = { promise, resolve };
  }
  const pendingConsentRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    const currentGpc = globalPrivacyControl();
    setGpc(currentGpc);
    const existing = consentRef.current;
    const sessionId = getAdSessionId();
    if (!existing) {
      knownTopicsRef.current = [];
      hydrationRef.current?.resolve();
      return;
    }
    let active = true;
    // Keep the server record in sync with the locally remembered choice and hydrate the
    // topic baseline so an unchanged profile never triggers a redundant ad refresh.
    void (async () => {
      try {
        const res = await postConsent(
          sessionId,
          currentGpc ? false : existing.personalization,
          existing.choice,
          currentGpc,
        );
        const next: LocalConsent = {
          version: res.consent.consent_version,
          choice: res.consent.choice,
          personalization: res.consent.personalization,
          gpc: res.consent.gpc,
          updatedAt: Date.parse(res.consent.updated_at) || Date.now(),
        };
        consentRef.current = next;
        if (active) {
          setConsent(next);
          persistLocalConsent(next);
        }
        try {
          const state = await fetchPrivacyState(sessionId);
          knownTopicsRef.current = normalizeTopics(state.topics);
        } catch {
          knownTopicsRef.current = [];
        }
      } catch {
        knownTopicsRef.current = [];
      } finally {
        if (active) setPrivacyReady(true);
        hydrationRef.current?.resolve();
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const bumpAdRefresh = useCallback((reason: 'consent' | 'topics' = 'consent') => {
    setRefresh((value) => ({ key: value.key + 1, reason }));
  }, []);

  // Keep open tabs consistent: when another tab saves or deletes the consent choice, mirror it
  // onto this tab's server session and refresh the ad slot.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== CONSENT_KEY) return;
      const next = loadLocalConsent();
      const current = consentRef.current;
      if (!next) {
        if (!current) return;
        consentRef.current = null;
        setConsent(null);
        knownTopicsRef.current = [];
        clearCachedAdPayload();
        bumpAdRefresh('consent');
        return;
      }
      if (
        current &&
        current.version === next.version &&
        current.choice === next.choice &&
        current.personalization === next.personalization &&
        current.gpc === next.gpc
      ) {
        return;
      }
      const sessionId = getAdSessionId();
      const currentGpc = globalPrivacyControl() || next.gpc;
      void (async () => {
        try {
          const res = await postConsent(
            sessionId,
            currentGpc ? false : next.personalization,
            next.choice,
            currentGpc,
          );
          const synced: LocalConsent = {
            version: res.consent.consent_version,
            choice: res.consent.choice,
            personalization: res.consent.personalization,
            gpc: res.consent.gpc,
            updatedAt: Date.parse(res.consent.updated_at) || Date.now(),
          };
          consentRef.current = synced;
          setConsent(synced);
          persistLocalConsent(synced);
        } catch {
          consentRef.current = next;
          setConsent(next);
        }
        knownTopicsRef.current = [];
        clearCachedAdPayload();
        bumpAdRefresh('consent');
      })();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [bumpAdRefresh]);

  const saveConsent = useCallback(
    async (choice: ConsentChoice, personalization: boolean): Promise<boolean> => {
      const currentGpc = globalPrivacyControl();
      setGpc(currentGpc);
      const effective = currentGpc ? false : personalization;
      const previous = consentRef.current;
      const wasPersonalized = previous?.personalization === true;
      const optimistic: LocalConsent = {
        version: CONSENT_VERSION,
        choice,
        personalization: effective,
        gpc: currentGpc,
        updatedAt: Date.now(),
      };
      consentRef.current = optimistic;
      setConsent(optimistic);
      persistLocalConsent(optimistic);

      const request = (async () => {
        try {
          const res = await postConsent(getAdSessionId(), personalization, choice, currentGpc);
          const synced: LocalConsent = {
            version: res.consent.consent_version,
            choice: res.consent.choice,
            personalization: res.consent.personalization,
            gpc: res.consent.gpc,
            updatedAt: Date.parse(res.consent.updated_at) || Date.now(),
          };
          consentRef.current = synced;
          setConsent(synced);
          persistLocalConsent(synced);
          if (!effective || !wasPersonalized) knownTopicsRef.current = [];
          clearCachedAdPayload();
          // A consent decision is the only event that refreshes the ad slot here: one bump,
          // after the server has stored the choice, so the serve request sees the new state.
          bumpAdRefresh('consent');
          return true;
        } catch {
          // The server never stored the choice: roll the optimistic state back so the banner
          // stays visible, settings stay truthful, and a retry starts from the real state.
          consentRef.current = previous;
          setConsent(previous);
          persistLocalConsent(previous);
          return false;
        }
      })();
      pendingConsentRef.current = request.then(
        () => undefined,
        () => undefined,
      );
      return request;
    },
    [bumpAdRefresh],
  );

  const deleteData = useCallback(async (): Promise<{ consent: boolean; context: boolean }> => {
    const sessionId = getAdSessionId();
    const res = await deletePrivacyData(sessionId);
    consentRef.current = null;
    setConsent(null);
    persistLocalConsent(null);
    knownTopicsRef.current = [];
    clearCachedAdPayload();
    bumpAdRefresh('consent');
    return res.deleted;
  }, [bumpAdRefresh]);

  const syncContext = useCallback(
    async (messages: string[]): Promise<void> => {
      const current = consentRef.current;
      if (!current || !current.personalization || globalPrivacyControl()) return;
      try {
        await hydrationRef.current?.promise;
        await pendingConsentRef.current;
        const result = await sendAdContext(getAdSessionId(), messages);
        if (!result) return;
        const nextTopics = normalizeTopics(result.topics);
        const previous = knownTopicsRef.current;
        const changed = topicsChanged(previous, nextTopics);
        knownTopicsRef.current = nextTopics;
        if (changed) bumpAdRefresh('topics');
      } catch {
        // Context extraction is best-effort; chat must never be interrupted.
      }
    },
    [bumpAdRefresh],
  );

  const value = useMemo<PrivacyContextValue>(
    () => ({
      consent,
      gpc: gpc || consent?.gpc === true,
      effectivePersonalization: !(gpc || consent?.gpc === true) && consent?.personalization === true,
      adRefreshKey: refresh.key,
      adRefreshReason: refresh.reason,
      privacyReady,
      saveConsent,
      deleteData,
      syncContext,
      bumpAdRefresh,
    }),
    [consent, gpc, refresh.key, refresh.reason, privacyReady, saveConsent, deleteData, syncContext, bumpAdRefresh],
  );

  return <PrivacyContext.Provider value={value}>{children}</PrivacyContext.Provider>;
}

export function usePrivacy(): PrivacyContextValue {
  return useContext(PrivacyContext);
}
