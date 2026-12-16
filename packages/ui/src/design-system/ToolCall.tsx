import { ToolCall as ToolIcon } from './icons.ts';

type Props = { name: string; input: string; result?: string; isError?: boolean };

/** A tool call inside the working-out: name and compact input, with its result underneath. */
export function ToolCall({ name, input, result, isError = false }: Props) {
  return (
    <div className="min-w-0 font-mono text-xs wrap-anywhere text-muted-foreground">
      <div className="flex items-center gap-1.5">
        <ToolIcon aria-hidden className="size-3 flex-none" />
        <span className="font-semibold text-foreground">{name}</span> <span className="min-w-0">{input}</span>
      </div>
      {result === undefined ? (
        <div className="pl-4.5 italic">running…</div>
      ) : (
        <div className={isError ? 'pl-4.5 text-destructive' : 'pl-4.5'}>→ {result}</div>
      )}
    </div>
  );
}
