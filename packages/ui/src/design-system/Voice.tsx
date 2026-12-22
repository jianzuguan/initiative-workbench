import { LoaderCircle, Mic, Square } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from './cn.ts';
import { Tooltip } from './Tooltip.tsx';
import { Button } from './ui/button.tsx';

export type VoiceState = 'idle' | 'recording' | 'transcribing';

const labels: Record<VoiceState, string> = {
  idle: 'Record voice',
  recording: 'Stop recording',
  transcribing: 'Transcribing…',
};

/** The microphone button: start, stop (pulsing while it records), then busy while it transcribes. */
export function VoiceButton({ state, onClick }: { state: VoiceState; onClick(): void }) {
  return (
    <Tooltip hint={labels[state]}>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={labels[state]}
        aria-pressed={state === 'recording'}
        disabled={state === 'transcribing'}
        onClick={onClick}
        className={cn(state === 'recording' && 'animate-pulse text-status-failed')}
      >
        {state === 'recording' ? (
          <Square size={14} />
        ) : state === 'transcribing' ? (
          <LoaderCircle size={14} className="animate-spin" />
        ) : (
          <Mic size={14} />
        )}
      </Button>
    </Tooltip>
  );
}

/**
 * The versions of what you said, side by side: pick one (it is outlined), then use it. Using it
 * only puts the text in the box; you still read it and send it yourself.
 */
export function TranscriptChoice({
  versions,
  chosen,
  onChoose,
  actions,
}: {
  versions: { key: string; label: string; text: string }[];
  chosen: string;
  onChoose(key: string): void;
  /** Use, discard… */
  actions: ReactNode;
}) {
  return (
    <div
      className="flex max-w-md min-w-0 flex-col gap-2 rounded-md border border-border bg-background p-2"
      data-testid="transcript"
    >
      <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0" aria-label="Which version">
        {versions.map((v) => (
          <button
            key={v.key}
            type="button"
            aria-pressed={v.key === chosen}
            onClick={() => onChoose(v.key)}
            className={cn(
              'flex cursor-pointer flex-col gap-0.5 rounded-md border bg-transparent px-2 py-1.5 text-left text-sm text-foreground',
              v.key === chosen ? 'border-ring ring-1 ring-ring/60' : 'border-border hover:bg-accent/40',
            )}
          >
            <span className="text-[11px] font-medium text-muted-foreground">{v.label}</span>
            <span className="break-words whitespace-pre-wrap">{v.text || '(nothing heard)'}</span>
          </button>
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-1.5">{actions}</div>
    </div>
  );
}
