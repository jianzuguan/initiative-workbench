import type { ComponentProps } from 'react';
import { Group, Panel, Separator, useDefaultLayout } from 'react-resizable-panels';
import { cn } from './cn.ts';

/** Resizable layout primitives; sizes persist in localStorage under the group id. */
export function ResizableGroup(props: Omit<ComponentProps<typeof Group>, 'id'> & { id: string }) {
  const layout = useDefaultLayout({ id: props.id, storage: localStorage });
  return <Group {...layout} {...props} className={cn('flex-1', props.className)} />;
}

export const ResizablePanel = Panel;

/** Drag handle between panels: a 1px border line, highlighted on hover. */
export function ResizeHandle() {
  return (
    <Separator className="bg-border transition-colors hover:bg-ring data-[separator=active]:bg-ring min-h-px min-w-px" />
  );
}
