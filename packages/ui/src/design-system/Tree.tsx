import { type ComponentProps, type DragEvent, type ReactNode, useState } from 'react';
import { cn } from './cn.ts';
import { ChevronDown, ChevronRight } from './icons.ts';
import { TextInput } from './TextInput.tsx';
import { Tooltip } from './Tooltip.tsx';

/** A keyboard-and-screen-reader-friendly tree. Rows are flat; `depth` sets the indent. */
export function Tree({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="tree" aria-label={label} className="flex flex-col gap-px overflow-auto p-2">
      {children}
    </div>
  );
}

export type DropPosition = 'before' | 'after' | 'inside';

/** Drag and drop for a row. The row works out the position from the pointer and draws the drop marker. */
export type RowDrag = {
  /** Leave out for a row that takes drops but can't be dragged itself. */
  onStart?(): void;
  onEnd(): void;
  /** Whether the node being dragged may land here, at this position. */
  accepts(position: DropPosition): boolean;
  onDrop(position: DropPosition): void;
};

/** Top quarter: before; bottom quarter: after; the middle: inside, when nesting here is allowed (else halves). */
function positionAt(event: DragEvent<HTMLElement>, canNest: boolean): DropPosition {
  const box = event.currentTarget.getBoundingClientRect();
  const y = (event.clientY - box.top) / (box.height || 1);
  if (canNest && y > 0.25 && y < 0.75) return 'inside';
  return y < 0.5 ? 'before' : 'after';
}

const marker: Record<DropPosition, string> = {
  before: 'shadow-[inset_0_2px_0_0_var(--primary)]',
  after: 'shadow-[inset_0_-2px_0_0_var(--primary)]',
  inside: 'bg-primary/15 hover:bg-primary/15',
};

type RowProps = {
  depth: number;
  label: ReactNode;
  icon?: ReactNode;
  /** What the icon stands for ("Node", "Branch"…), shown when the pointer rests on it. */
  iconHint?: string;
  /** Undefined for a leaf; otherwise whether its children show. */
  expanded?: boolean;
  onToggle?(): void;
  selected?: boolean;
  onSelect?(): void;
  /** Always visible on the right, e.g. status counts. */
  trailing?: ReactNode;
  /** Shown on hover or focus, and while a menu among them is open, e.g. add buttons. */
  actions?: ReactNode;
  muted?: boolean;
  drag?: RowDrag;
};

/** One row of a Tree: chevron, icon, label, then trailing info and hover actions. */
export function TreeRow({
  depth,
  label,
  icon,
  iconHint,
  expanded,
  onToggle,
  selected = false,
  onSelect,
  trailing,
  actions,
  muted = false,
  drag,
}: RowProps) {
  const Chevron = expanded ? ChevronDown : ChevronRight;
  const [over, setOver] = useState<DropPosition>();
  const dragProps = drag && {
    draggable: !!drag.onStart,
    onDragStart: (e: DragEvent<HTMLElement>) => {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', '');
      drag.onStart?.();
    },
    onDragEnd: () => drag.onEnd(),
    onDragOver: (e: DragEvent<HTMLElement>) => {
      const position = positionAt(e, expanded !== undefined && drag.accepts('inside'));
      if (!drag.accepts(position)) {
        setOver(undefined);
        return;
      }
      e.preventDefault();
      setOver(position);
    },
    onDragLeave: () => setOver(undefined),
    onDrop: (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      setOver(undefined);
      const position = positionAt(e, expanded !== undefined && drag.accepts('inside'));
      if (drag.accepts(position)) drag.onDrop(position);
    },
  };
  return (
    <div
      role="treeitem"
      aria-level={depth + 1}
      aria-expanded={expanded}
      aria-selected={selected}
      tabIndex={-1}
      data-drop={over}
      className={cn(
        'group flex h-7 items-center gap-1 rounded-md pr-1 text-sm hover:bg-accent/50',
        selected && 'bg-accent hover:bg-accent',
        muted && 'text-muted-foreground',
        over && marker[over],
      )}
      style={{ paddingLeft: `${depth * 14 + 4}px` }}
      {...dragProps}
    >
      {expanded === undefined ? (
        <span className="size-4 flex-none" />
      ) : (
        <Tooltip hint={expanded ? 'Collapse' : 'Expand'}>
          <button
            type="button"
            aria-label={expanded ? 'Collapse' : 'Expand'}
            onClick={onToggle}
            className="flex size-4 flex-none cursor-pointer items-center justify-center rounded border-0 bg-transparent p-0 text-muted-foreground hover:text-foreground"
          >
            <Chevron size={14} />
          </button>
        </Tooltip>
      )}
      <button
        type="button"
        onClick={onSelect ?? onToggle}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left text-inherit"
      >
        {icon &&
          (iconHint ? (
            <Tooltip hint={iconHint}>
              <span className="flex flex-none text-muted-foreground" data-testid="tree-row-icon">
                {icon}
              </span>
            </Tooltip>
          ) : (
            <span className="flex flex-none text-muted-foreground" data-testid="tree-row-icon">
              {icon}
            </span>
          ))}
        <span className="truncate">{label}</span>
      </button>
      {actions && (
        // Also shown while a menu opened from them is open: the menu hangs from its button, so hiding the button when
        // the pointer moves into the menu would send the menu to the window's top left corner.
        <span className="hidden flex-none items-center gap-0.5 group-focus-within:flex group-hover:flex has-[[aria-haspopup=menu][aria-expanded=true]]:flex">
          {actions}
        </span>
      )}
      {trailing && <span className="flex flex-none items-center gap-1">{trailing}</span>}
    </div>
  );
}

/** A tree row that is a text field, for naming a new node in place. `before` goes left of it; `error` under it. */
export function TreeField({
  depth,
  error,
  before,
  ...input
}: { depth: number; error?: string; before?: ReactNode } & ComponentProps<typeof TextInput>) {
  return (
    <div
      role="treeitem"
      aria-level={depth + 1}
      tabIndex={-1}
      className="flex flex-col gap-1 py-0.5 pr-1"
      style={{ paddingLeft: `${depth * 14 + 24}px` }}
    >
      <span className="flex items-center gap-1">
        {before}
        <TextInput aria-invalid={error ? true : undefined} {...input} />
      </span>
      {error && (
        <span role="alert" className="text-xs text-status-failed">
          {error}
        </span>
      )}
    </div>
  );
}
