import type { ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Card } from './ui/card.tsx';

const markdown = [
  'gap-0 px-4 py-3 text-sm leading-relaxed',
  '[&>:first-child]:mt-0 [&>:last-child]:mb-0 [&_p]:my-2 [&_ul]:my-2 [&_ul]:pl-5 [&_ul]:list-disc',
  '[&_code]:rounded [&_code]:bg-muted [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-xs',
  '[&_pre]:overflow-auto [&_pre]:rounded-md [&_pre]:bg-background [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0',
  '[&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5',
  '[&_h1]:mt-3 [&_h1]:mb-2 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:mt-3 [&_h2]:mb-2 [&_h2]:text-base [&_h2]:font-semibold',
  '[&_h3]:mt-3 [&_h3]:mb-1 [&_h3]:font-semibold [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground',
  '[&_a]:text-status-working [&_a]:underline [&_table]:border-collapse [&_td]:border [&_th]:border [&_td]:px-2 [&_th]:px-2',
].join(' ');

/**
 * The answer to a turn: a shadcn/ui Card with the Markdown (GFM) rendered inside. `actions` (such as
 * "Fork from here") sit in a row under the answer, outside the card.
 */
export function FinalAnswer({ markdown: text, actions }: { markdown: string; actions?: ReactNode }) {
  const card = (
    <Card className={markdown} data-testid="final-answer">
      <Markdown remarkPlugins={[remarkGfm]}>{text}</Markdown>
    </Card>
  );
  if (!actions) return card;
  return (
    <div className="flex flex-col gap-1">
      {card}
      <div className="flex justify-end gap-1">{actions}</div>
    </div>
  );
}
