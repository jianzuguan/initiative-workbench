import { z } from 'zod';

/** A prompt template: a button in the composer that inserts `text` into the message box. */
export const PromptTemplate = z.object({
  id: z.string(),
  label: z.string(),
  text: z.string(),
  position: z.number().int(),
});
export type PromptTemplate = z.infer<typeof PromptTemplate>;

const Label = z.string().trim().min(1).max(40);
const Text = z.string().trim().min(1).max(5000);

export const CreatePromptTemplateRequest = z.object({ label: Label, text: Text });
export type CreatePromptTemplateRequest = z.infer<typeof CreatePromptTemplateRequest>;

export const UpdatePromptTemplateRequest = z.object({ label: Label.optional(), text: Text.optional() });
export type UpdatePromptTemplateRequest = z.infer<typeof UpdatePromptTemplateRequest>;
