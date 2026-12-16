import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/http.ts';
import { Button, Icons, Panel, TextArea } from '../design-system/index.ts';

export function Composer({ sessionId }: { sessionId: string | undefined }) {
  const [text, setText] = useState('');
  const send = useMutation({
    mutationFn: (value: string) => api.send(sessionId ?? '', { text: value }),
    onSuccess: () => setText(''),
  });
  const submit = () => {
    if (sessionId && text.trim()) send.mutate(text.trim());
  };

  return (
    <Panel testId="panel-composer" row>
      <TextArea
        aria-label="Message"
        placeholder={sessionId ? 'Message (Ctrl+Enter to send)' : 'Select a session first'}
        disabled={!sessionId}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
        }}
      />
      <Button variant="primary" onClick={submit} disabled={!sessionId || !text.trim() || send.isPending}>
        <Icons.Send size={14} />
        Send
      </Button>
    </Panel>
  );
}
