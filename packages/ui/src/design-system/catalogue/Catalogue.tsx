import { tokens } from '../tokens.ts';
import styles from './Catalogue.module.css';
import { entries } from './entries.tsx';

/** The design system catalogue: every token and component, rendered live. Open /design-system.html. */
export function Catalogue() {
  return (
    <main className={styles.page} data-testid="catalogue">
      <h1>Design system</h1>
      <p className={styles.muted}>
        Every component and token the app uses. Feature code builds UI only from these (packages/ui/src/design-system).
      </p>

      <h2>Colours</h2>
      <div className={styles.swatches}>
        {Object.entries(tokens.color).map(([name, value]) => (
          <figure key={name} className={styles.swatch}>
            <div className={styles.chip} style={{ background: value }} />
            <figcaption>
              {name}
              <br />
              <code>{value}</code>
            </figcaption>
          </figure>
        ))}
      </div>

      <h2>Spacing, radius and type</h2>
      <table className={styles.table}>
        <tbody>
          {(['space', 'radius', 'font'] as const).flatMap((group) =>
            Object.entries(tokens[group]).map(([name, value]) => (
              <tr key={`${group}.${name}`}>
                <td>
                  <code>
                    {group}.{name}
                  </code>
                </td>
                <td>
                  <code>{value}</code>
                </td>
              </tr>
            )),
          )}
        </tbody>
      </table>

      <h2>Components</h2>
      {entries.map((entry) => (
        <section key={entry.name} className={styles.entry} data-testid={`entry-${entry.name}`}>
          <h3>{entry.name}</h3>
          <p className={styles.muted}>{entry.description}</p>
          <div className={styles.demo}>{entry.render()}</div>
        </section>
      ))}
    </main>
  );
}
