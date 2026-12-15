import type { ReactNode } from 'react';
import { cn } from './cn.ts';

export type MessageKind = 'user' | 'assistant' | 'tool' | 'notice';

const kinds: Record<MessageKind, string> = {
  user: 'max-w-[80%] self-end rounded-xl bg-secondary px-4 py-2.5',
  assistant: '',
  tool: 'font-mono text-xs text-muted-foreground',
  notice: 'text-status-attention',
};

/** One line of a conversation transcript. */
export function Message({ kind, children }: { kind: MessageKind; children: ReactNode }) {
  return <div className={cn('whitespace-pre-wrap text-sm', kinds[kind])}>{children}</div>;
}

export function Transcript({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-3 overflow-auto p-4">{children}</div>;
}
