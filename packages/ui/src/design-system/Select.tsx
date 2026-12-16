import type { ComponentProps } from 'react';

type Props = Omit<ComponentProps<'select'>, 'className' | 'style'> & {
  options: { value: string; label: string }[];
};

/** A compact native dropdown, styled like TextInput. */
export function Select({ options, ...rest }: Props) {
  return (
    <select
      className="h-7 min-w-0 rounded-md border border-input bg-input/30 px-2 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
      {...rest}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
