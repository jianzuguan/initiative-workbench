import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Card } from './ui/card.tsx';

const markdown = [
  'gap-0 px-4 py-3 text-sm leading-relaxed',
  '[&>:first-child]:mt-0 [&>:last-child]:mb-0 [&_p]:my-2 [&_ul]:my-2 [&_ul]:pl-5 [&_ul]:list-disc',
  '[&_code]:rounded [&_code]:bg-muted [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-xs',
  '[&_pre]:overflow-auto [&_pre]:rounded-md [&_pre]:bg-background [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0',
  '[&_a]:text-status-working [&_a]:underline [&_table]:border-collapse [&_td]:border [&_th]:border [&_td]:px-2 [&_th]:px-2',
].join(' ');

/** The answer to a turn: a shadcn/ui Card with the Markdown (GFM) rendered inside. */
export function FinalAnswer({ markdown: text }: { markdown: string }) {
  return (
    <Card className={markdown} data-testid="final-answer">
      <Markdown remarkPlugins={[remarkGfm]}>{text}</Markdown>
    </Card>
  );
}
