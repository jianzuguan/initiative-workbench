import { MAX_RECORDING_SECONDS, type Transcript } from '@iw/shared';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/http.ts';
import { Button, EmptyState, Icons, TranscriptChoice, VoiceButton, type VoiceState } from '../design-system/index.ts';
import { type Recording, startRecording } from './recorder.ts';
import { polishSource, transcriptVersions, type VersionKey } from './versions.ts';

/**
 * Record, transcribe, pick a version, then `onUse` puts it in the box. Nothing is ever sent from
 * here: you read the text and send it yourself (confirm-before-send).
 *
 * By default the microphone and the versions to pick from sit side by side; pass `children` to put
 * them in separate places (the composer puts the microphone in its bar and the versions above it).
 */
export function VoiceInput({
  onUse,
  children = (mic, panel) => (
    <>
      {mic}
      {panel}
    </>
  ),
}: {
  onUse(text: string, transcript: Transcript): void;
  children?: (mic: ReactNode, panel: ReactNode) => ReactNode;
}) {
  const [state, setState] = useState<VoiceState>('idle');
  const [transcript, setTranscript] = useState<Transcript>();
  const [chosen, setChosen] = useState<VersionKey>('tidy');
  // Claude's version, only once you ask for it (it uses a little of your Claude usage).
  const [polished, setPolished] = useState<string>();
  const [polishing, setPolishing] = useState(false);
  // Counts polish requests: a reply is used only if nothing replaced or closed its transcript meanwhile.
  const polishRun = useRef(0);
  const [error, setError] = useState<string>();
  const recording = useRef<Recording | undefined>(undefined);
  // True while the microphone is being opened, so a second click can't open a second one.
  const starting = useRef(false);
  const unmounted = useRef(false);
  useEffect(
    () => () => {
      unmounted.current = true;
      recording.current?.cancel();
    },
    [],
  );

  // Drops Claude's version and ignores a polish still on its way. Refs and setters only, so stable.
  const forgetPolish = useCallback(() => {
    polishRun.current += 1;
    setPolished(undefined);
    setPolishing(false);
  }, []);

  // Uses refs and setters only, so it is stable and the time limit below can call it.
  const stop = useCallback(async () => {
    const current = recording.current;
    recording.current = undefined;
    if (!current) return;
    setState('transcribing');
    try {
      const audio = await current.stop();
      const heard = await api.transcribe({ audio });
      if (unmounted.current) return;
      forgetPolish();
      setTranscript(heard);
      setChosen('tidy');
    } catch (e) {
      if (!unmounted.current) setError((e as Error).message);
    } finally {
      if (!unmounted.current) setState('idle');
    }
  }, [forgetPolish]);

  // A recording stops itself at the limit the server accepts, so a long one is never lost.
  useEffect(() => {
    if (state !== 'recording') return;
    const timer = setTimeout(() => void stop(), MAX_RECORDING_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [state, stop]);

  const toggle = async () => {
    if (starting.current) return;
    setError(undefined);
    if (state === 'idle') {
      starting.current = true;
      try {
        const started = await startRecording();
        if (unmounted.current) return started.cancel();
        recording.current = started;
        forgetPolish();
        setTranscript(undefined);
        setState('recording');
      } catch (e) {
        setError(`Couldn't use the microphone: ${(e as Error).message}`);
      } finally {
        starting.current = false;
      }
      return;
    }
    await stop();
  };

  const polish = async (from: Transcript) => {
    const run = ++polishRun.current;
    const current = () => run === polishRun.current && !unmounted.current;
    setError(undefined);
    setPolishing(true);
    try {
      const { text: better } = await api.polish({ text: polishSource(from) });
      if (!current()) return;
      setPolished(better);
      setChosen('polished');
    } catch (e) {
      if (current()) setError((e as Error).message);
    } finally {
      if (current()) setPolishing(false);
    }
  };
  const close = () => {
    forgetPolish();
    setTranscript(undefined);
  };

  const versions = transcript ? transcriptVersions(transcript, polished) : [];
  const text = versions.find((v) => v.key === chosen)?.text ?? '';
  const panel = (error || transcript) && (
    <>
      {error && <EmptyState>{error}</EmptyState>}
      {transcript && (
        <TranscriptChoice
          versions={versions}
          chosen={chosen}
          onChoose={(key) => setChosen(versions.find((v) => v.key === key)?.key ?? 'tidy')}
          actions={
            <>
              <Button
                size="xs"
                variant="primary"
                disabled={!text}
                onClick={() => {
                  onUse(text, transcript);
                  close();
                }}
              >
                <Icons.Check size={12} />
                Use this
              </Button>
              {polished === undefined && (
                <Button
                  size="xs"
                  disabled={polishing || !polishSource(transcript)}
                  onClick={() => void polish(transcript)}
                >
                  <Icons.Polish size={12} />
                  {polishing ? 'Polishing…' : 'Polish with Claude'}
                </Button>
              )}
              <Button size="xs" variant="ghost" onClick={close}>
                <Icons.Close size={12} />
                Discard
              </Button>
            </>
          }
        />
      )}
    </>
  );
  return children(<VoiceButton state={state} onClick={() => void toggle()} />, panel);
}
