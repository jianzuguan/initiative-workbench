import { MAX_RECORDING_SECONDS, type Transcript } from '@iw/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/http.ts';
import { Button, EmptyState, Icons, TranscriptChoice, VoiceButton, type VoiceState } from '../design-system/index.ts';
import { type Recording, startRecording } from './recorder.ts';
import { transcriptVersions } from './versions.ts';

/**
 * Record, transcribe, pick a version, then `onUse` puts it in the box. Nothing is ever sent from
 * here: you read the text and send it yourself (confirm-before-send).
 */
export function VoiceInput({ onUse }: { onUse(text: string, transcript: Transcript): void }) {
  const [state, setState] = useState<VoiceState>('idle');
  const [transcript, setTranscript] = useState<Transcript>();
  const [chosen, setChosen] = useState<'tidy' | 'raw'>('tidy');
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
      setTranscript(heard);
      setChosen('tidy');
    } catch (e) {
      if (!unmounted.current) setError((e as Error).message);
    } finally {
      if (!unmounted.current) setState('idle');
    }
  }, []);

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

  const versions = transcript ? transcriptVersions(transcript) : [];
  const text = versions.find((v) => v.key === chosen)?.text ?? '';
  return (
    <>
      <VoiceButton state={state} onClick={() => void toggle()} />
      {error && <EmptyState>{error}</EmptyState>}
      {transcript && (
        <TranscriptChoice
          versions={versions}
          chosen={chosen}
          onChoose={(key) => setChosen(key === 'raw' ? 'raw' : 'tidy')}
          actions={
            <>
              <Button
                size="xs"
                variant="primary"
                disabled={!text}
                onClick={() => {
                  onUse(text, transcript);
                  setTranscript(undefined);
                }}
              >
                <Icons.Check size={12} />
                Use this
              </Button>
              <Button size="xs" variant="ghost" onClick={() => setTranscript(undefined)}>
                <Icons.Close size={12} />
                Discard
              </Button>
            </>
          }
        />
      )}
    </>
  );
}
