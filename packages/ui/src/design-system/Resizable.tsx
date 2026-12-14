import type { ComponentProps } from 'react';
import { Group, Panel, Separator, useDefaultLayout } from 'react-resizable-panels';
import styles from './Resizable.module.css';

/** Resizable layout primitives; sizes persist in localStorage under the group id. */
export function ResizableGroup(props: Omit<ComponentProps<typeof Group>, 'id'> & { id: string }) {
  const layout = useDefaultLayout({ id: props.id, storage: localStorage });
  return <Group {...layout} {...props} className={[styles.group, props.className].join(' ')} />;
}

export const ResizablePanel = Panel;

export function ResizeHandle() {
  return <Separator className={styles.handle} />;
}
