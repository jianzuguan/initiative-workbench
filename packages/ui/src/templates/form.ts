/** The longest label and text the server accepts. */
export const LABEL_MAX = 40;
export const TEXT_MAX = 5000;

/** Why the template form can't be saved yet, or undefined when it can. Pure. */
export function templateProblem(label: string, text: string): string | undefined {
  if (!label.trim() || !text.trim()) return 'Give it a label and the text to insert.';
  if (label.trim().length > LABEL_MAX) return `The label is too long: ${LABEL_MAX} characters at most.`;
  if (text.trim().length > TEXT_MAX)
    return `The text is too long: ${TEXT_MAX.toLocaleString('en')} characters at most.`;
  return undefined;
}
