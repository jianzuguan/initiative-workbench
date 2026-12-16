/** Text Claude is typing right now, with a blinking caret. The finished message replaces it. */
export function LiveDraft({ text }: { text: string }) {
  return (
    <div className="whitespace-pre-wrap text-sm" data-testid="live-draft" aria-live="polite">
      {text}
      <span aria-hidden className="ml-0.5 inline-block h-4 w-1.5 translate-y-0.5 animate-pulse bg-foreground/60" />
    </div>
  );
}
