/**
 * The server token, when the server needs one (it listens beyond this machine). Kept in this
 * browser's localStorage, which is per server address, so each server has its own.
 */
const KEY = 'iw.serverToken';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The API answered 401: the token is missing, wrong or changed. */
export class SignInNeeded extends Error {
  constructor() {
    super('Sign in with the server token');
  }
}

// A browser that blocks site data throws on any use of localStorage; the app must still work
// against a server without a token there.

export function savedToken(store?: Store): string | undefined {
  try {
    return (store ?? localStorage).getItem(KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

/** False when this browser won't store it. */
export function saveToken(token: string, store?: Store): boolean {
  try {
    (store ?? localStorage).setItem(KEY, token);
    return true;
  } catch {
    return false;
  }
}

export function forgetToken(store?: Store): void {
  try {
    (store ?? localStorage).removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
}

export function authHeaders(token: string | undefined): Record<string, string> {
  return token ? { authorization: `Bearer ${token}` } : {};
}

/** Browsers can't set headers on a WebSocket, so the token rides in a subprotocol; the server answers `iw`. */
export function socketProtocols(token: string | undefined): string[] {
  return token ? ['iw', `iw-token.${token}`] : [];
}

/** Why pasted text can't be a server token (the server's own rule), or undefined. */
export function tokenProblem(text: string): string | undefined {
  if (!text.trim()) return 'Paste the token first';
  if (!/^[A-Za-z0-9_-]{32,}$/.test(text.trim())) return 'A server token is at least 32 letters, digits, "-" or "_"';
  return undefined;
}
