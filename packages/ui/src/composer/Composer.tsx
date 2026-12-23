import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api/http.ts';
import { PromptBox } from '../design-system/index.ts';
import { TemplateButtons } from '../templates/TemplateButtons.tsx';
import { VoiceInput } from '../voice/VoiceInput.tsx';
import { appendText } from '../voice/versions.ts';
import { SessionPlaceRow } from './SessionPlaceRow.tsx';

/** `focusRequest`: each change after mount moves the keyboard into the box, e.g. for a chat just started. */
export function Composer({ sessionId, focusRequest = 0 }: { sessionId: string | undefined; focusRequest?: number }) {
  const [text, setText] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  // The value at mount is old news (e.g. coming back from a terminal), so only a change after it focuses.
  const focusSeen = useRef(focusRequest);
  useEffect(() => {
    if (focusRequest === focusSeen.current) return;
    focusSeen.current = focusRequest;
    box.current?.focus();
  }, [focusRequest]);
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: api.sessions });
  const status = sessions.data?.find((s) => s.id === sessionId)?.status;
  const turnRunning = status === 'working' || status === 'needs_input';
  const send = useMutation({
    mutationFn: (value: string) => api.send(sessionId ?? '', { text: value }),
    onSuccess: () => setText(''),
  });
  const stop = useMutation({ mutationFn: () => api.interrupt(sessionId ?? '') });
  const submit = () => {
    if (sessionId && text.trim()) send.mutate(text.trim());
  };
  // One round button, as in Orca: Stop while a turn runs and the box is empty, otherwise Send.
  const stops = turnRunning && !text.trim();

  return (
    <VoiceInput onUse={(spoken) => setText((current) => appendText(current, spoken))}>
      {(mic, transcript) => (
        <PromptBox
          testId="panel-composer"
          above={sessionId && transcript}
          below={sessionId && <SessionPlaceRow sessionId={sessionId} />}
          start={
            sessionId && (
              <TemplateButtons
                onInsert={(template) => {
                  setText((current) => appendText(current, template));
                  box.current?.focus();
                }}
              />
            )
          }
          end={
            <>
              {sessionId && mic}
              {stops ? (
                <PromptBox.Action action="stop" onClick={() => stop.mutate()} disabled={stop.isPending} />
              ) : (
                <PromptBox.Action
                  action="send"
                  onClick={submit}
                  busy={send.isPending}
                  disabled={!sessionId || !text.trim() || send.isPending}
                />
              )}
            </>
          }
        >
          <PromptBox.Input
            ref={box}
            aria-label="Message"
            placeholder={sessionId ? 'Message (Ctrl+Enter to send)' : 'Select a session first'}
            disabled={!sessionId}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
            }}
          />
        </PromptBox>
      )}
    </VoiceInput>
  );
}
