import type { ComponentProps } from 'react';
import { Textarea } from './ui/textarea.tsx';

/** Multi-line input (shadcn/ui Textarea). Fills the row it sits in. */
export function TextArea(props: Omit<ComponentProps<'textarea'>, 'className'>) {
  return (
    <Textarea className="field-sizing-fixed h-full min-h-0 flex-1 resize-none self-stretch overflow-auto" {...props} />
  );
}
