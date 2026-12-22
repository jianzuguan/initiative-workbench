import { Ellipsis } from 'lucide-react';
import { DropdownMenu as Radix } from 'radix-ui';
import type { ReactNode } from 'react';
import { Tooltip } from './Tooltip.tsx';

export type MenuItem = { label: string; icon?: ReactNode; onSelect(): void; disabled?: boolean };

/**
 * A "more actions" button that opens a list of actions (Radix DropdownMenu): keeps rare actions out of a crowded row.
 * Arrow keys move, Enter picks, Escape closes.
 */
export function Menu({ label, items }: { label: string; items: MenuItem[] }) {
  return (
    <Radix.Root modal={false}>
      <Tooltip hint={label}>
        <Radix.Trigger
          aria-label={label}
          className="flex size-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-muted-foreground hover:bg-accent hover:text-foreground data-[state=open]:bg-accent"
        >
          <Ellipsis size={14} />
        </Radix.Trigger>
      </Tooltip>
      <Radix.Portal>
        <Radix.Content
          align="end"
          sideOffset={4}
          className="z-50 min-w-44 rounded-md border border-border bg-popover p-1 text-sm text-popover-foreground shadow-lg"
        >
          {items.map((item) => (
            <Radix.Item
              key={item.label}
              disabled={item.disabled}
              onSelect={item.onSelect}
              className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-accent"
            >
              {item.icon && <span className="flex text-muted-foreground">{item.icon}</span>}
              {item.label}
            </Radix.Item>
          ))}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
