import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db/open.ts';
import { settings } from '../db/schema.ts';

const ENABLED_PLUGINS = 'enabledPlugins';
const Ids = z.array(z.string());

/** The ids of the plugins you switched on. */
export function getEnabledPlugins(db: Db): string[] {
  const row = db.select().from(settings).where(eq(settings.key, ENABLED_PLUGINS)).get();
  return row ? Ids.parse(JSON.parse(row.valueJson)) : [];
}

export function setPluginEnabled(db: Db, id: string, enabled: boolean): void {
  const others = getEnabledPlugins(db).filter((other) => other !== id);
  const valueJson = JSON.stringify(enabled ? [...others, id] : others);
  db.insert(settings)
    .values({ key: ENABLED_PLUGINS, valueJson })
    .onConflictDoUpdate({ target: settings.key, set: { valueJson } })
    .run();
}
