import { tokens } from '../tokens.ts';
import { entries } from './entries.tsx';

/** The design system catalogue: every token and component, rendered live. Open /design-system.html. */
export function Catalogue() {
  return (
    <main className="mx-auto max-w-4xl px-6 pt-6 pb-20" data-testid="catalogue">
      <h1 className="text-2xl font-semibold">Design system</h1>
      <p className="mt-1 text-muted-foreground">
        shadcn/ui components, Tailwind 4 and Lucide icons. Feature code builds UI only from these
        (packages/ui/src/design-system).
      </p>

      <h2 className="mt-8 mb-3 text-lg font-semibold">Colours</h2>
      <div className="flex flex-wrap gap-4">
        {Object.entries(tokens.color).map(([name, value]) => (
          <figure key={name} className="m-0 w-28 text-xs">
            <div className="h-12 rounded-md border" style={{ background: value }} />
            <figcaption className="mt-1">
              {name}
              <br />
              <code className="text-muted-foreground">{value}</code>
            </figcaption>
          </figure>
        ))}
      </div>

      <h2 className="mt-8 mb-3 text-lg font-semibold">Radius</h2>
      <div className="flex gap-4">
        {Object.entries(tokens.radius).map(([name, value]) => (
          <div
            key={name}
            className="flex size-16 items-center justify-center border bg-card text-xs"
            style={{ borderRadius: value }}
          >
            {name}
          </div>
        ))}
      </div>

      <h2 className="mt-8 mb-3 text-lg font-semibold">Components</h2>
      {entries.map((entry) => (
        <section key={entry.name} className="border-t py-4" data-testid={`entry-${entry.name}`}>
          <h3 className="font-semibold">{entry.name}</h3>
          <p className="mb-3 text-muted-foreground">{entry.description}</p>
          <div className="rounded-lg border bg-background p-4">{entry.render()}</div>
        </section>
      ))}
    </main>
  );
}
