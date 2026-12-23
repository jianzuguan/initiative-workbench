import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { useEffect, useRef } from 'react';

/** Where a terminal's output comes from: `subscribe` gets a sink and returns an unsubscribe. */
export type TerminalSource = {
  subscribe(sink: { write(data: string): void; reset(): void }): () => void;
};

type Props = {
  source: TerminalSource;
  /** Keystrokes typed into the screen. */
  onInput(data: string): void;
  /** The screen's size in characters, after it first fits and whenever it changes. */
  onResize(cols: number, rows: number): void;
  label: string;
};

/** A terminal screen (xterm.js) that fills its parent, in the theme's colours. */
export function TerminalScreen({ source, onInput, onResize, label }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onInput, onResize });
  handlers.current = { onInput, onResize };

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const css = getComputedStyle(element);
    const color = (name: string) => css.getPropertyValue(name).trim() || undefined;
    const theme = () => ({
      background: color('--background'),
      foreground: color('--foreground'),
      cursor: color('--foreground'),
      cursorAccent: color('--background'),
      selectionBackground: css.colorScheme === 'dark' ? '#ffffff4d' : '#0000002e',
    });
    const terminal = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      theme: theme(),
      // Programs pick their colours for a dark screen; this keeps yellow or white text readable on a light one.
      minimumContrastRatio: 4.5,
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(element);
    terminal.textarea?.setAttribute('aria-label', label);
    const fitNow = () => {
      if (!element.clientWidth || !element.clientHeight) return;
      fit.fit();
    };
    terminal.onResize(({ cols, rows }) => handlers.current.onResize(cols, rows));
    const typing = terminal.onData((data) => handlers.current.onInput(data));
    fitNow();
    handlers.current.onResize(terminal.cols, terminal.rows);
    const observer = new ResizeObserver(fitNow);
    observer.observe(element);
    // The theme is a class and inline colours on <html>; the screen is a canvas-like widget that must be told.
    const themeObserver = new MutationObserver(() => {
      terminal.options.theme = theme();
    });
    themeObserver.observe(document.documentElement, { attributeFilter: ['class', 'style'] });
    const unsubscribe = source.subscribe({ write: (data) => terminal.write(data), reset: () => terminal.reset() });
    terminal.focus();
    return () => {
      unsubscribe();
      observer.disconnect();
      themeObserver.disconnect();
      typing.dispose();
      terminal.dispose();
    };
  }, [source, label]);

  return <div ref={host} className="h-full w-full overflow-hidden bg-background p-2" data-testid="terminal-screen" />;
}
