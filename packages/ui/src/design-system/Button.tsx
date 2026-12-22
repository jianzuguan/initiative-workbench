import type { ComponentProps } from 'react';
import { Tooltip } from './Tooltip.tsx';
import { Button as ShadcnButton } from './ui/button.tsx';

type Props = Omit<ComponentProps<typeof ShadcnButton>, 'variant' | 'size' | 'className' | 'asChild'> & {
  /** `primary` for the main action in a group, `danger` for stop/delete, `ghost` for quiet toolbar actions. */
  variant?: 'default' | 'primary' | 'danger' | 'ghost';
  size?: 'sm' | 'xs' | 'icon';
};

const shadcnVariant = { default: 'outline', primary: 'default', danger: 'destructive', ghost: 'ghost' } as const;
const shadcnSize = { sm: 'sm', xs: 'xs', icon: 'icon-sm' } as const;

/**
 * Actions (shadcn/ui Button). Put an icon before the label: `<Button><Icons.Send />Send</Button>`. An icon-only
 * button takes an `aria-label`, and shows it as a hover hint; give a `title` too for a longer hint than the label.
 */
export function Button({ variant = 'default', size = 'sm', type = 'button', title, ...rest }: Props) {
  const button = <ShadcnButton type={type} variant={shadcnVariant[variant]} size={shadcnSize[size]} {...rest} />;
  const hint = title ?? rest['aria-label'];
  return hint ? <Tooltip hint={hint}>{button}</Tooltip> : button;
}
