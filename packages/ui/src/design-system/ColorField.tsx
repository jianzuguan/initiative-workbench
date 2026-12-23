import { useId } from 'react';
import { Button } from './Button.tsx';
import { TextInput } from './TextInput.tsx';

type Props = {
  label: string;
  /** A hex colour as typed, or undefined when it is worked out from the others. */
  value: string | undefined;
  /** The colour used while there is no value. */
  automatic: string;
  /** Leave out for a colour that must be set. */
  onClear?(): void;
  onChange(value: string): void;
};

/** One colour: the browser's picker, its hex code to type or paste, and a way back to automatic. */
export function ColorField({ label, value, automatic, onClear, onChange }: Props) {
  const id = useId();
  const typed = value ?? '';
  // The picker only takes #rrggbb.
  const full = /^#[0-9a-f]{3}$/i.test(typed) ? typed.replace(/[0-9a-f]/gi, '$&$&') : typed;
  const picked = /^#[0-9a-f]{6}$/i.test(full) ? full : automatic;
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="w-32 shrink-0 text-sm">
        {label}
      </label>
      <input
        type="color"
        aria-label={`Pick ${label.toLowerCase()}`}
        value={picked}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 w-9 shrink-0 cursor-pointer rounded-md border border-input bg-transparent p-0.5"
      />
      <div className="w-32">
        <TextInput
          id={id}
          value={typed}
          placeholder="Automatic"
          maxLength={7}
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
      {onClear && value !== undefined && (
        <Button size="xs" variant="ghost" aria-label={`Make ${label.toLowerCase()} automatic`} onClick={onClear}>
          Automatic
        </Button>
      )}
    </div>
  );
}
