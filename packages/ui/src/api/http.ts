import type {
  AnswerRequest,
  BranchSessionRequest,
  ClaudeAccount,
  ClaudeLogin,
  CloseWorktreeRequest,
  CreateIdeaRequest,
  CreateNodeRequest,
  CreatePromptTemplateRequest,
  CreateRepoRequest,
  CreateSessionRequest,
  CreateThemeRequest,
  CreateVocabularyTermRequest,
  CreateWorkItemRequest,
  Health,
  Idea,
  InboxItem,
  MoveRequest,
  Node,
  Plugin,
  PluginList,
  PluginPage,
  Polished,
  PolishRequest,
  PromptTemplate,
  Repo,
  SendMessageRequest,
  Session,
  SessionGit,
  SessionView,
  Settings,
  TranscribeRequest,
  Transcript,
  Tree,
  UpdateIdeaRequest,
  UpdateNodeRequest,
  UpdatePromptTemplateRequest,
  UpdateSettingsRequest,
  UpdateThemeRequest,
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
  sessionGit: (sessionId: string) => request<SessionGit>(`/sessions/${sessionId}/git`),
  setView: (sessionId: string, view: SessionView) =>
    request<Session>(`/sessions/${sessionId}/view`, { method: 'POST', body: JSON.stringify({ view }) }),
  createSession: (body: CreateSessionRequest) =>
    request<Session>('/sessions', { method: 'POST', body: JSON.stringify(body) }),
  send: (sessionId: string, body: SendMessageRequest) =>
    request<{ accepted: true }>(`/sessions/${sessionId}/messages`, { method: 'POST', body: JSON.stringify(body) }),
  tree: () => request<Tree>('/tree'),
  createNode: (body: CreateNodeRequest) => request<Node>('/nodes', { method: 'POST', body: JSON.stringify(body) }),
  updateNode: (id: string, body: UpdateNodeRequest) =>
    request<Node>(`/nodes/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  archiveNode: (id: string) => request<Node>(`/nodes/${id}`, { method: 'DELETE' }),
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
  polish: (body: PolishRequest) => request<Polished>('/voice/polish', { method: 'POST', body: JSON.stringify(body) }),
  transcribe: (body: TranscribeRequest) =>
    request<Transcript>('/voice/transcribe', { method: 'POST', body: JSON.stringify(body) }),
  vocabulary: () => request<VocabularyTerm[]>('/vocabulary'),
  addVocabulary: (body: CreateVocabularyTermRequest) =>
    request<VocabularyTerm>('/vocabulary', { method: 'POST', body: JSON.stringify(body) }),
  removeVocabulary: (id: string) => request<{ removed: true }>(`/vocabulary/${id}`, { method: 'DELETE' }),
  settings: () => request<Settings>('/settings'),
  updateSettings: (body: UpdateSettingsRequest) =>
    request<Settings>('/settings', { method: 'PATCH', body: JSON.stringify(body) }),
  plugins: () => request<PluginList>('/plugins'),
  pluginPage: (id: string) => request<PluginPage>(`/plugins/${id}/page`),
  setPluginEnabled: (id: string, enabled: boolean) =>
    request<Plugin>(`/plugins/${id}`, { method: 'PATCH', body: JSON.stringify({ enabled }) }),
  createTheme: (body: CreateThemeRequest) =>
    request<Settings>('/themes', { method: 'POST', body: JSON.stringify(body) }),
  updateTheme: (id: string, body: UpdateThemeRequest) =>
    request<Settings>(`/themes/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(body) }),
  removeTheme: (id: string) => request<Settings>(`/themes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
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
