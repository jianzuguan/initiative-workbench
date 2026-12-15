// Keeps feature UI on the design system: everything under packages/ui/src outside
// design-system/ must build UI from design-system components, not raw elements or styles.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = join(import.meta.dirname, '../packages/ui/src');
const designSystem = join(root, 'design-system');

const rules: { pattern: RegExp; message: string }[] = [
  {
    pattern: /<(button|textarea|input|select|section|header|h[1-6]|p|ul|ol|li|table)[\s>/]/,
    message: 'use a design-system component instead of a raw element',
  },
  { pattern: /\b(className|style)=/, message: 'styling belongs in the design system' },
  { pattern: /#[0-9a-fA-F]{3,8}\b/, message: 'colours come from design-system tokens' },
  {
    pattern: /from '(@radix-ui\/|radix-ui|lucide-react|class-variance-authority|tailwind-merge)/,
    message: 'use the design-system wrapper (or Icons) instead of the library',
  },
];

function* files(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (path === designSystem) continue;
    if (entry.isDirectory()) yield* files(path);
    else yield path;
  }
}

const problems: string[] = [];
for (const file of files(root)) {
  const name = relative(process.cwd(), file);
  if (file.endsWith('.css')) {
    problems.push(`${name}: stylesheets belong in the design system`);
    continue;
  }
  if (!/\.tsx?$/.test(file)) continue;
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      for (const rule of rules) if (rule.pattern.test(line)) problems.push(`${name}:${i + 1}: ${rule.message}`);
    });
}

if (problems.length) {
  console.error(`Design system check failed:\n${problems.map((p) => `  ${p}`).join('\n')}`);
  process.exit(1);
}
console.log('design system check passed');
