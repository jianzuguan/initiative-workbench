/**
 * Other workbench servers you use (a desktop, a laptop), kept in this browser so the top bar can
 * jump between them. Each server serves its own UI and keeps its own sign-in, so switching is
 * just opening that server's address.
 */
export type Server = { name: string; url: string };

const KEY = 'iw.servers';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** The saved list; anything unreadable counts as empty. */
export function loadServers(store?: Store): Server[] {
  try {
    const parsed: unknown = JSON.parse((store ?? localStorage).getItem(KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isServer) : [];
  } catch {
    return [];
  }
}

/** False when this browser won't store it (site data blocked). */
export function saveServers(servers: Server[], store?: Store): boolean {
  try {
    (store ?? localStorage).setItem(KEY, JSON.stringify(servers));
    return true;
  } catch {
    return false;
  }
}

function isServer(value: unknown): value is Server {
  const v = value as Server | null;
  return typeof v?.name === 'string' && typeof v.url === 'string';
}

/** A typed address as a server origin (`http://laptop:4317`), or why it can't be one. */
export function serverOrigin(text: string): { origin: string } | { problem: string } {
  const trimmed = text.trim();
  if (!trimmed) return { problem: 'Type the server address' };
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`);
  } catch {
    return { problem: 'That is not an address' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { problem: 'Use an http:// or https:// address' };
  return { origin: url.origin };
}

/**
 * Adds a server, or renames it if its address is already saved. Returns the new list, or why not.
 * `current` is this page's own origin, which is always listed and isn't saved.
 */
export function addServer(
  servers: Server[],
  name: string,
  address: string,
  current: string,
): { servers: Server[] } | { problem: string } {
  const parsed = serverOrigin(address);
  if ('problem' in parsed) return parsed;
  if (parsed.origin === current) return { problem: 'That is this server' };
  const label = name.trim() || new URL(parsed.origin).host;
  const others = servers.filter((s) => s.url !== parsed.origin);
  return { servers: [...others, { name: label, url: parsed.origin }] };
}

export function removeServer(servers: Server[], url: string): Server[] {
  return servers.filter((s) => s.url !== url);
}
