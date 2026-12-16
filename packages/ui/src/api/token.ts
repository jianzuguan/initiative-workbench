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

export function savedToken(store: Store = localStorage): string | undefined {
  return store.getItem(KEY) ?? undefined;
}

export function saveToken(token: string, store: Store = localStorage): void {
  store.setItem(KEY, token);
}

export function forgetToken(store: Store = localStorage): void {
  store.removeItem(KEY);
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
