import type { Transcript } from '@iw/shared';
import { useEffect, useRef, useState } from 'react';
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
  useEffect(() => () => recording.current?.cancel(), []);

  const toggle = async () => {
    setError(undefined);
    if (state === 'idle') {
      try {
        recording.current = await startRecording();
        setTranscript(undefined);
        setState('recording');
      } catch (e) {
        setError(`Couldn't use the microphone: ${(e as Error).message}`);
      }
      return;
    }
    const current = recording.current;
    recording.current = undefined;
    if (!current) return;
    setState('transcribing');
    try {
      const audio = await current.stop();
      setTranscript(await api.transcribe({ audio }));
      setChosen('tidy');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setState('idle');
    }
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
