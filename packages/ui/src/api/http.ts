import type {
  AnswerRequest,
  BranchSessionRequest,
  ClaudeAccount,
  ClaudeLogin,
  CloseWorktreeRequest,
  CreateDirectionRequest,
  CreateFeatureRequest,
  CreateGroupRequest,
  CreateIdeaRequest,
  CreateInitiativeRequest,
  CreatePromptTemplateRequest,
  CreateRepoRequest,
  CreateSessionRequest,
  CreateVocabularyTermRequest,
  CreateWorkItemRequest,
  Direction,
  Feature,
  Group,
  Health,
  Idea,
  InboxItem,
  Initiative,
  MoveRequest,
  Polished,
  PolishRequest,
  PromptTemplate,
  Repo,
  SendMessageRequest,
  Session,
  TranscribeRequest,
  Transcript,
  Tree,
  UpdateDirectionRequest,
  UpdateFeatureRequest,
  UpdateGroupRequest,
  UpdateIdeaRequest,
  UpdateInitiativeRequest,
  UpdatePromptTemplateRequest,
  VocabularyTerm,
  WorkItem,
  Worktree,
  WorktreeClosePreview,
} from '@iw/shared';
import { authHeaders, SignInNeeded, savedToken } from './token.ts';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...authHeaders(savedToken()), ...init?.headers },
  });
  if (response.status === 401) throw new SignInNeeded();
  if (!response.ok) {
    // Our own errors are short sentences ("Unknown or archived initiative"); validation errors are long JSON.
    const body = (await response.json().catch(() => undefined)) as { error?: unknown } | undefined;
    const reason = typeof body?.error === 'string' && body.error.length <= 120 ? body.error : `${response.status}`;
    throw new Error(`${init?.method ?? 'GET'} ${path} failed: ${reason}`);
  }
  return response.json() as Promise<T>;
}

export const api = {
  health: () => request<Health>('/health'),
  account: () => request<ClaudeAccount>('/account'),
  signIn: () => request<ClaudeLogin>('/account/login', { method: 'POST', body: '{}' }),
  signInCode: (code: string) =>
    request<{ sent: true }>('/account/login/code', { method: 'POST', body: JSON.stringify({ code }) }),
  cancelSignIn: () => request<ClaudeLogin>('/account/login/cancel', { method: 'POST', body: '{}' }),
  sessions: () => request<Session[]>('/sessions'),
  createSession: (body: CreateSessionRequest) =>
    request<Session>('/sessions', { method: 'POST', body: JSON.stringify(body) }),
  send: (sessionId: string, body: SendMessageRequest) =>
    request<{ accepted: true }>(`/sessions/${sessionId}/messages`, { method: 'POST', body: JSON.stringify(body) }),
  tree: () => request<Tree>('/tree'),
  createInitiative: (body: CreateInitiativeRequest) =>
    request<Initiative>('/initiatives', { method: 'POST', body: JSON.stringify(body) }),
  updateInitiative: (id: string, body: UpdateInitiativeRequest) =>
    request<Initiative>(`/initiatives/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  createGroup: (body: CreateGroupRequest) => request<Group>('/groups', { method: 'POST', body: JSON.stringify(body) }),
  updateGroup: (id: string, body: UpdateGroupRequest) =>
    request<Group>(`/groups/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  createDirection: (body: CreateDirectionRequest) =>
    request<Direction>('/directions', { method: 'POST', body: JSON.stringify(body) }),
  updateDirection: (id: string, body: UpdateDirectionRequest) =>
    request<Direction>(`/directions/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  archiveDirection: (id: string) => request<Direction>(`/directions/${id}`, { method: 'DELETE' }),
  createFeature: (body: CreateFeatureRequest) =>
    request<Feature>('/features', { method: 'POST', body: JSON.stringify(body) }),
  updateFeature: (id: string, body: UpdateFeatureRequest) =>
    request<Feature>(`/features/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  repos: () => request<Repo[]>('/repos'),
  createRepo: (body: Omit<CreateRepoRequest, 'defaultBranch'> & { defaultBranch?: string }) =>
    request<Repo>('/repos', { method: 'POST', body: JSON.stringify(body) }),
  createWorktree: (workItemId: string) =>
    request<Worktree>(`/work-items/${workItemId}/worktree`, { method: 'POST', body: '{}' }),
  closePreview: (worktreeId: string) => request<WorktreeClosePreview>(`/worktrees/${worktreeId}/close`),
  closeWorktree: (worktreeId: string, body: CloseWorktreeRequest) =>
    request<{ worktree: Worktree; deletedFolder: boolean; archived: Session[] }>(`/worktrees/${worktreeId}/close`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createWorkItem: (body: CreateWorkItemRequest) =>
    request<WorkItem>('/work-items', { method: 'POST', body: JSON.stringify(body) }),
  refreshWorkItem: (id: string) => request<WorkItem>(`/work-items/${id}/refresh`, { method: 'POST', body: '{}' }),
  deleteWorkItem: (id: string) => request<{ deleted: true }>(`/work-items/${id}`, { method: 'DELETE' }),
  move: (body: MoveRequest) => request<{ moved: true }>('/move', { method: 'POST', body: JSON.stringify(body) }),
  branchSession: (sessionId: string, body: BranchSessionRequest) =>
    request<Session>(`/sessions/${sessionId}/branch`, { method: 'POST', body: JSON.stringify(body) }),
  keepSession: (sessionId: string) => request<Session>(`/sessions/${sessionId}/keep`, { method: 'POST', body: '{}' }),
  archiveSession: (sessionId: string) =>
    request<Session[]>(`/sessions/${sessionId}/archive`, { method: 'POST', body: '{}' }),
  polish: (body: PolishRequest) => request<Polished>('/voice/polish', { method: 'POST', body: JSON.stringify(body) }),
  transcribe: (body: TranscribeRequest) =>
    request<Transcript>('/voice/transcribe', { method: 'POST', body: JSON.stringify(body) }),
  vocabulary: () => request<VocabularyTerm[]>('/vocabulary'),
  addVocabulary: (body: CreateVocabularyTermRequest) =>
    request<VocabularyTerm>('/vocabulary', { method: 'POST', body: JSON.stringify(body) }),
  removeVocabulary: (id: string) => request<{ removed: true }>(`/vocabulary/${id}`, { method: 'DELETE' }),
  templates: () => request<PromptTemplate[]>('/templates'),
  createTemplate: (body: CreatePromptTemplateRequest) =>
    request<PromptTemplate>('/templates', { method: 'POST', body: JSON.stringify(body) }),
  updateTemplate: (id: string, body: UpdatePromptTemplateRequest) =>
    request<PromptTemplate>(`/templates/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  removeTemplate: (id: string) => request<{ removed: true }>(`/templates/${id}`, { method: 'DELETE' }),
  ideas: () => request<Idea[]>('/ideas'),
  createIdea: (body: CreateIdeaRequest) => request<Idea>('/ideas', { method: 'POST', body: JSON.stringify(body) }),
  updateIdea: (id: string, body: UpdateIdeaRequest) =>
    request<Idea>(`/ideas/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  inbox: () => request<InboxItem[]>('/inbox'),
  answer: (itemId: string, body: AnswerRequest) =>
    request<{ answered: true }>(`/inbox/${itemId}/answer`, { method: 'POST', body: JSON.stringify(body) }),
  snooze: (itemId: string, minutes: number) =>
    request<{ snoozedUntil: string }>(`/inbox/${itemId}/snooze`, { method: 'POST', body: JSON.stringify({ minutes }) }),
  research: (itemId: string) => request<InboxItem>(`/inbox/${itemId}/research`, { method: 'POST', body: '{}' }),
  done: (itemId: string) => request<{ done: true }>(`/inbox/${itemId}/done`, { method: 'POST', body: '{}' }),
  interrupt: (sessionId: string) =>
    request<{ interrupted: true }>(`/sessions/${sessionId}/interrupt`, { method: 'POST', body: '{}' }),
};
