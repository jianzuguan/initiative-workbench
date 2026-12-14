import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/http.ts';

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
    <section className="panel composer" data-testid="panel-composer">
      <textarea
        aria-label="Message"
        placeholder={sessionId ? 'Message (Ctrl+Enter to send)' : 'Select a session first'}
        disabled={!sessionId}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
        }}
      />
      <button type="button" onClick={submit} disabled={!sessionId || !text.trim() || send.isPending}>
        Send
      </button>
    </section>
  );
}
