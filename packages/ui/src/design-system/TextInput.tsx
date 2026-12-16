import type { ComponentProps } from 'react';
import { Input } from './ui/input.tsx';

type Props = Omit<ComponentProps<typeof Input>, 'className' | 'style'>;

/** A one-line text field (shadcn/ui Input), for names and short values. */
export function TextInput(props: Props) {
  return <Input className="h-7 text-sm" {...props} />;
}
