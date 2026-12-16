/**
 * Keeps web pages in the user's browser from driving the server. The server only listens on
 * loopback, but any site the user visits can still send requests to 127.0.0.1, and the API runs
 * Claude sessions and shells. So:
 * - `Host` must name a loopback address, which stops DNS rebinding (evil.com resolving to 127.0.0.1);
 * - `Origin`, when a browser sends one, must be a loopback page (the app itself, or the Vite dev server);
 * - changes (anything but GET/HEAD) must be `application/json`, which a page can't send
 *   cross-site without a CORS preflight, and this server answers no preflights.
 * Returns why a request is refused, or undefined to let it through. Pure.
 */
export function refuseRequest(request: {
  method: string;
  host: string | undefined;
  origin: string | undefined;
  contentType: string | undefined;
}): string | undefined {
  if (!request.host || !isLoopback(hostnameOf(`http://${request.host}`))) return 'Host must be this machine';
  if (request.origin !== undefined && !isLoopback(hostnameOf(request.origin))) return 'Cross-site request refused';
  const changes = request.method !== 'GET' && request.method !== 'HEAD';
  if (changes && !request.contentType?.toLowerCase().startsWith('application/json')) {
    return 'Changes must be sent as application/json';
  }
  return undefined;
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
