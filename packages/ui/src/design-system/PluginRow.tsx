import { Switch } from 'radix-ui';
import { Tag } from './Tag.tsx';

type Props = {
  name: string;
  description: string;
  /** Where its panel shows. */
  place: 'main' | 'side';
  enabled: boolean;
  onEnabledChange(enabled: boolean): void;
  disabled?: boolean;
  /** Why it can't run, shown under the name. */
  problem?: string;
};

/** One plugin in Settings: what it is, where it shows, and a switch to turn it on. */
export function PluginRow({ name, description, place, enabled, onEnabledChange, disabled, problem }: Props) {
  return (
    <div className="flex items-center gap-3 rounded-md border px-3 py-2 text-sm" data-testid="plugin">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-2 font-medium">
          <span className="truncate">{name}</span>
          {!problem && <Tag>{place === 'main' ? 'Main panel' : 'Side panel'}</Tag>}
        </span>
        {description && <span className="text-xs text-muted-foreground">{description}</span>}
        {problem && <span className="text-xs text-destructive">{problem}</span>}
      </div>
      <Switch.Root
        aria-label={name}
        checked={enabled}
        disabled={disabled}
        onCheckedChange={onEnabledChange}
        className="inline-flex h-5 w-9 flex-none cursor-pointer items-center rounded-full border border-transparent bg-input p-0.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary"
      >
        <Switch.Thumb className="block size-3.5 rounded-full bg-foreground transition-transform data-[state=checked]:translate-x-4 data-[state=checked]:bg-primary-foreground" />
      </Switch.Root>
    </div>
  );
}
