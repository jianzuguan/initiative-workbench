import type { ComponentProps } from 'react';
import { Button as ShadcnButton } from './ui/button.tsx';

type Props = Omit<ComponentProps<typeof ShadcnButton>, 'variant' | 'size' | 'className' | 'asChild'> & {
  /** `primary` for the main action in a group, `danger` for stop/delete, `ghost` for quiet toolbar actions. */
  variant?: 'default' | 'primary' | 'danger' | 'ghost';
  size?: 'sm' | 'xs' | 'icon';
};

const shadcnVariant = { default: 'outline', primary: 'default', danger: 'destructive', ghost: 'ghost' } as const;
const shadcnSize = { sm: 'sm', xs: 'xs', icon: 'icon-sm' } as const;

/** Actions (shadcn/ui Button). Put an icon before the label: `<Button><Icons.Send />Send</Button>`. */
export function Button({ variant = 'default', size = 'sm', type = 'button', ...rest }: Props) {
  return <ShadcnButton type={type} variant={shadcnVariant[variant]} size={shadcnSize[size]} {...rest} />;
}
