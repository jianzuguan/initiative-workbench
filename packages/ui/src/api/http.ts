import type {
  CreateFeatureRequest,
  CreateGroupRequest,
  CreateInitiativeRequest,
  CreateSessionRequest,
  Feature,
  Group,
  Health,
  Initiative,
  MoveRequest,
  SendMessageRequest,
  Session,
  Tree,
} from '@iw/shared';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...init?.headers },
  });
  if (!response.ok) throw new Error(`${init?.method ?? 'GET'} ${path} failed: ${response.status}`);
  return response.json() as Promise<T>;
}

export const api = {
  health: () => request<Health>('/health'),
  sessions: () => request<Session[]>('/sessions'),
  createSession: (body: CreateSessionRequest) =>
    request<Session>('/sessions', { method: 'POST', body: JSON.stringify(body) }),
  send: (sessionId: string, body: SendMessageRequest) =>
    request<{ accepted: true }>(`/sessions/${sessionId}/messages`, { method: 'POST', body: JSON.stringify(body) }),
  tree: () => request<Tree>('/tree'),
  createInitiative: (body: CreateInitiativeRequest) =>
    request<Initiative>('/initiatives', { method: 'POST', body: JSON.stringify(body) }),
  createGroup: (body: CreateGroupRequest) => request<Group>('/groups', { method: 'POST', body: JSON.stringify(body) }),
  createFeature: (body: CreateFeatureRequest) =>
    request<Feature>('/features', { method: 'POST', body: JSON.stringify(body) }),
  move: (body: MoveRequest) => request<{ moved: true }>('/move', { method: 'POST', body: JSON.stringify(body) }),
  interrupt: (sessionId: string) =>
    request<{ interrupted: true }>(`/sessions/${sessionId}/interrupt`, { method: 'POST', body: '{}' }),
};
