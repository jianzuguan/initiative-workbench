import { z } from 'zod';
import { SessionStatus } from './events.ts';
import { InboxItemType } from './inbox.ts';

/** Where a plugin's panel shows: `main` opens from a button in the top bar, `side` stays in a column on the right. */
export const PluginPlace = z.enum(['main', 'side']);
export type PluginPlace = z.infer<typeof PluginPlace>;

/** `plugin.json` in a plugin's folder. */
export const PluginManifest = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(300).default(''),
  place: PluginPlace,
});
export type PluginManifest = z.infer<typeof PluginManifest>;

/** A plugin's id is its folder's name. */
export const PluginId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);

/** A folder in the plugins folder. With a `problem` it can't run, and the problem says what to fix. */
export const Plugin = PluginManifest.extend({
  id: z.string(),
  /** Off until you switch it on in Settings. */
  enabled: z.boolean(),
  problem: z.string().nullable(),
});
export type Plugin = z.infer<typeof Plugin>;

/** `GET /api/plugins`: every plugin found, and the folder they are read from. */
export const PluginList = z.object({ folder: z.string(), plugins: z.array(Plugin) });
export type PluginList = z.infer<typeof PluginList>;

export const UpdatePluginRequest = z.object({ enabled: z.boolean() });
export type UpdatePluginRequest = z.infer<typeof UpdatePluginRequest>;

/** `GET /api/plugins/:id/page`. JSON, so the plugin's HTML is never a page on the server's own origin. */
export const PluginPage = z.object({ html: z.string() });
export type PluginPage = z.infer<typeof PluginPage>;

/**
 * What plugins see (docs/plugins.md). Kept apart from the app's own `Tree` and `InboxItem`, so
 * those can change without breaking plugins people have written.
 */
export const PluginNode = z.object({
  id: z.string(),
  parentId: z.string().nullable(),
  /** What it holds; `node` when it holds neither yet. */
  kind: z.enum(['node', 'chat', 'terminal']),
  title: z.string(),
  /** null for a node holding nothing, which has no status of its own. */
  status: SessionStatus.nullable(),
});
export type PluginNode = z.infer<typeof PluginNode>;

export const PluginInboxItem = z.object({
  id: z.string(),
  /** The node whose chat it is about; pass it to `workbench.open`. */
  nodeId: z.string(),
  type: InboxItemType,
  summary: z.string(),
  createdAt: z.string(),
});
export type PluginInboxItem = z.infer<typeof PluginInboxItem>;

/** A message from a plugin's panel to the app: everything a plugin can ask for. */
export const PluginRequest = z.discriminatedUnion('method', [
  z.object({ requestId: z.number(), method: z.literal('nodes') }),
  z.object({ requestId: z.number(), method: z.literal('inbox') }),
  z.object({ requestId: z.number(), method: z.literal('open'), nodeId: z.string() }),
]);
export type PluginRequest = z.infer<typeof PluginRequest>;
