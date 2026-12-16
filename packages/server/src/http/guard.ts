import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Keeps web pages in the user's browser from driving the server. The API runs Claude sessions and
 * shells, and any site the user visits can send requests to 127.0.0.1. So:
 * - `Host` must name a loopback address, which stops DNS rebinding (evil.com resolving to 127.0.0.1);
 * - `Origin`, when a browser sends one, must be a loopback page (the app itself, or the Vite dev server);
 * - changes (anything but GET/HEAD) must be `application/json`, which a page can't send
 *   cross-site without a CORS preflight, and this server answers no preflights.
 * With a server token (`remote`), other machines may reach the server by any name, so the Host rule
 * goes; the token stops rebinding instead. A browser's `Origin` must then be the page's own server.
 * Returns why a request is refused, or undefined to let it through. Pure.
 */
export function refuseRequest(
  request: {
    method: string;
    host: string | undefined;
    origin: string | undefined;
    contentType: string | undefined;
  },
  remote = false,
): string | undefined {
  const host = request.host ? hostnameOf(`http://${request.host}`) : undefined;
  if (!host || (!remote && !isLoopback(host))) return 'Host must be this machine';
  if (request.origin !== undefined && !allowedOrigin(request.origin, request.host ?? '')) {
    return 'Cross-site request refused';
  }
  const changes = request.method !== 'GET' && request.method !== 'HEAD';
  if (changes && !request.contentType?.toLowerCase().startsWith('application/json')) {
    return 'Changes must be sent as application/json';
  }
  return undefined;
}

/**
 * A loopback page may talk to a loopback server (the Vite dev server runs on another port);
 * any other page only to its own server. (Without a token the Host rule has already
 * refused every server that isn't loopback.) `host` has already parsed as a URL host.
 */
function allowedOrigin(origin: string, host: string): boolean {
  if (isLoopback(hostnameOf(origin)) && isLoopback(hostnameOf(`http://${host}`))) return true;
  return hostOf(origin) === hostOf(`http://${host}`);
}

/** WebSocket subprotocol prefix that carries the token, since browsers can't set headers on a WebSocket. */
export const TOKEN_PROTOCOL_PREFIX = 'iw-token.';

/**
 * The token a request presents: `Authorization: Bearer <token>`, or for a WebSocket a
 * `Sec-WebSocket-Protocol` entry `iw-token.<token>`.
 */
export function presentedToken(authorization: string | undefined, protocols: string | undefined): string | undefined {
  const bearer = /^Bearer\s+(\S+)$/i.exec(authorization?.trim() ?? '');
  if (bearer) return bearer[1];
  for (const protocol of protocols?.split(',') ?? []) {
    const value = protocol.trim();
    if (value.startsWith(TOKEN_PROTOCOL_PREFIX)) return value.slice(TOKEN_PROTOCOL_PREFIX.length);
  }
  return undefined;
}

/** Compares in constant time; hashing first keeps the length of the real token from leaking. */
export function tokenMatches(expected: string, presented: string | undefined): boolean {
  if (presented === undefined) return false;
  return timingSafeEqual(digest(expected), digest(presented));
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

function isLoopback(hostname: string | undefined): boolean {
  return hostname !== undefined && LOOPBACK.has(hostname);
}

function hostnameOf(url: string): string | undefined {
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
}

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).host;
  } catch {
    return undefined;
  }
}
