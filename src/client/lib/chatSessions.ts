export interface SessionStub {
  id: string;
  updatedAt: number;
}

export function sessionIndex(sessions: readonly SessionStub[]): Record<string, number> {
  const index: Record<string, number> = {};
  for (const session of sessions) index[session.id] = session.updatedAt;
  return index;
}

export function sessionsDiffer(a: readonly SessionStub[], b: readonly SessionStub[]): boolean {
  if (a.length !== b.length) return true;
  return a.some((session, index) => {
    const other = b[index];
    return !other || other.id !== session.id || other.updatedAt !== session.updatedAt;
  });
}

export interface MergeResult<T extends SessionStub> {
  merged: T[];
  changed: boolean;
}

/**
 * Merge this tab's chat sessions with what another tab persisted to localStorage.
 * `known` is the id -> updatedAt snapshot both sides last agreed on, which lets us tell
 * "created in the other tab" apart from "deleted in this tab" (and vice versa) so concurrent
 * tabs neither lose each other's conversations nor resurrect deleted ones.
 */
export function mergeChatSessions<T extends SessionStub>(
  local: T[],
  remote: T[],
  known: Record<string, number>,
): MergeResult<T> {
  const localById = new Map(local.map((session) => [session.id, session]));
  const remoteById = new Map(remote.map((session) => [session.id, session]));
  const ids = new Set<string>([...localById.keys(), ...remoteById.keys()]);
  const merged: T[] = [];
  for (const id of ids) {
    const mine = localById.get(id);
    const theirs = remoteById.get(id);
    const wasKnown = Object.prototype.hasOwnProperty.call(known, id);
    if (mine && theirs) {
      merged.push(theirs.updatedAt > mine.updatedAt ? theirs : mine);
    } else if (mine) {
      if (wasKnown && !theirs) continue;
      merged.push(mine);
    } else if (theirs) {
      if (wasKnown && !mine) continue;
      merged.push(theirs);
    }
  }
  merged.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
  return { merged, changed: sessionsDiffer(local, merged) };
}
