import type { ComponentProps } from 'react';
import { Textarea } from './ui/textarea.tsx';

const sizes = {
  fill: 'field-sizing-fixed h-full min-h-0 flex-1 resize-none self-stretch overflow-auto',
  compact: 'min-h-14 w-full resize-y text-xs',
};

/** Multi-line input (shadcn/ui Textarea). `fill` (the default) fills the row it sits in; `compact` sits in a card. */
export function TextArea({
  size = 'fill',
  ...props
}: Omit<ComponentProps<'textarea'>, 'className'> & { size?: keyof typeof sizes }) {
  return <Textarea className={sizes[size]} {...props} />;
}
