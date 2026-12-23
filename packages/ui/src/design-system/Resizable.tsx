import type { ComponentProps } from 'react';
import { Group, Panel, Separator, useDefaultLayout } from 'react-resizable-panels';
import { cn } from './cn.ts';

/** A frame takes the pointer for its own page, which would end a drag that crosses it: let it through meanwhile. */
const DRAG_OVER_FRAMES = 'has-[[data-separator=active]]:[&_iframe]:pointer-events-none';

/**
 * Resizable layout primitives; sizes persist in localStorage under the group id. A group whose panels
 * come and go names the ones it shows now in `panelIds`, and keeps sizes for each set.
 */
export function ResizableGroup({
  panelIds,
  ...props
}: Omit<ComponentProps<typeof Group>, 'id'> & { id: string; panelIds?: string[] }) {
  const layout = useDefaultLayout({ id: props.id, panelIds, storage: localStorage });
  return <Group {...layout} {...props} className={cn(DRAG_OVER_FRAMES, 'flex-1', props.className)} />;
}

export const ResizablePanel = Panel;

/** Drag handle between panels: a 1px border line, highlighted on hover. */
export function ResizeHandle() {
  return (
    <Separator className="bg-border transition-colors hover:bg-ring data-[separator=active]:bg-ring min-h-px min-w-px" />
  );
}
