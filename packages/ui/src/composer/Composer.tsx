import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api } from '../api/http.ts';
import { Button, Icons, Panel, TextArea } from '../design-system/index.ts';
import { TemplateButtons } from '../templates/TemplateButtons.tsx';
import { VoiceInput } from '../voice/VoiceInput.tsx';
import { appendText } from '../voice/versions.ts';

export function Composer({ sessionId }: { sessionId: string | undefined }) {
  const [text, setText] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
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

  return (
    <Panel
      testId="panel-composer"
      row
      toolbar={
        sessionId && (
          <TemplateButtons
            onInsert={(template) => {
              setText((current) => appendText(current, template));
              box.current?.focus();
            }}
          />
        )
      }
    >
      <TextArea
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
      {sessionId && <VoiceInput onUse={(spoken) => setText((current) => appendText(current, spoken))} />}
      {turnRunning && (
        <Button variant="danger" onClick={() => stop.mutate()} disabled={stop.isPending}>
          <Icons.Stop size={14} />
          Stop
        </Button>
      )}
      <Button variant="primary" onClick={submit} disabled={!sessionId || !text.trim() || send.isPending}>
        <Icons.Send size={14} />
        Send
      </Button>
    </Panel>
  );
}
