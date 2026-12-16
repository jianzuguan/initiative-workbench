import type { ComponentProps, ReactNode } from 'react';
import { cn } from './cn.ts';
import { ChevronDown, ChevronRight } from './icons.ts';
import { TextInput } from './TextInput.tsx';

/** A keyboard-and-screen-reader-friendly tree. Rows are flat; `depth` sets the indent. */
export function Tree({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="tree" aria-label={label} className="flex flex-col gap-px overflow-auto p-2">
      {children}
    </div>
  );
}

type RowProps = {
  depth: number;
  label: ReactNode;
  icon?: ReactNode;
  /** Undefined for a leaf; otherwise whether its children show. */
  expanded?: boolean;
  onToggle?(): void;
  selected?: boolean;
  onSelect?(): void;
  /** Always visible on the right, e.g. status counts. */
  trailing?: ReactNode;
  /** Shown on hover or focus, e.g. add buttons. */
  actions?: ReactNode;
  muted?: boolean;
};

/** One row of a Tree: chevron, icon, label, then trailing info and hover actions. */
export function TreeRow({
  depth,
  label,
  icon,
  expanded,
  onToggle,
  selected = false,
  onSelect,
  trailing,
  actions,
  muted = false,
}: RowProps) {
  const Chevron = expanded ? ChevronDown : ChevronRight;
  return (
    <div
      role="treeitem"
      aria-level={depth + 1}
      aria-expanded={expanded}
      aria-selected={selected}
      tabIndex={-1}
      className={cn(
        'group flex h-7 items-center gap-1 rounded-md pr-1 text-sm hover:bg-accent/50',
        selected && 'bg-accent hover:bg-accent',
        muted && 'text-muted-foreground',
      )}
      style={{ paddingLeft: `${depth * 14 + 4}px` }}
    >
      {expanded === undefined ? (
        <span className="size-4 flex-none" />
      ) : (
        <button
          type="button"
          aria-label={expanded ? 'Collapse' : 'Expand'}
          onClick={onToggle}
          className="flex size-4 flex-none cursor-pointer items-center justify-center rounded border-0 bg-transparent p-0 text-muted-foreground hover:text-foreground"
        >
          <Chevron size={14} />
        </button>
      )}
      <button
        type="button"
        onClick={onSelect ?? onToggle}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left text-inherit"
      >
        {icon && <span className="flex flex-none text-muted-foreground">{icon}</span>}
        <span className="truncate">{label}</span>
      </button>
      {actions && (
        <span className="hidden flex-none items-center gap-0.5 group-focus-within:flex group-hover:flex">
          {actions}
        </span>
      )}
      {trailing && <span className="flex flex-none items-center gap-1">{trailing}</span>}
    </div>
  );
}

/** A tree row that is a text field, for naming a new node in place. `error` shows under the field. */
export function TreeField({
  depth,
  error,
  ...input
}: { depth: number; error?: string } & ComponentProps<typeof TextInput>) {
  return (
    <div
      role="treeitem"
      aria-level={depth + 1}
      tabIndex={-1}
      className="flex flex-col gap-1 py-0.5 pr-1"
      style={{ paddingLeft: `${depth * 14 + 24}px` }}
    >
      <TextInput aria-invalid={error ? true : undefined} {...input} />
      {error && (
        <span role="alert" className="text-xs text-status-failed">
          {error}
        </span>
      )}
    </div>
  );
}
