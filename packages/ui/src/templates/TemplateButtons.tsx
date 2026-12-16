import { useQuery } from '@tanstack/react-query';
import { api } from '../api/http.ts';
import { Button, Icons } from '../design-system/index.ts';
import { TemplatesButton } from './TemplatesDialog.tsx';

/**
 * One button per prompt template. A click puts the template's text in the message box, after
 * what is already there; you read it and send it yourself (insert-then-confirm).
 */
export function TemplateButtons({ onInsert }: { onInsert(text: string): void }) {
  const templates = useQuery({ queryKey: ['templates'], queryFn: api.templates });
  return (
    <>
      {templates.data?.map((t) => (
        <Button key={t.id} size="xs" variant="ghost" title={t.text} onClick={() => onInsert(t.text)}>
          <Icons.Template size={12} />
          {t.label}
        </Button>
      ))}
      <TemplatesButton />
    </>
  );
}
