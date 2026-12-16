import type { ReactNode } from 'react';

/** One prompt template in the editor: its button label, the text it inserts, and actions. */
export function TemplateRow({ label, text, actions }: { label: string; text: string; actions: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-md border border-border px-3 py-2 text-sm" data-testid="template">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium">{label}</span>
        <span className="flex-1" />
        {actions}
      </div>
      <p className="m-0 line-clamp-3 break-words whitespace-pre-wrap text-xs text-muted-foreground">{text}</p>
    </div>
  );
}
