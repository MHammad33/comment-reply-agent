import { z } from "zod";
import { LABELS } from "@/models/constants";

// What every provider must return. Sent to the model as a strict JSON schema
// and validated again in our code, whatever the provider promises.
export const triageSchema = z.object({
  label: z.enum(LABELS),
  reason: z.string().min(1).max(300),
  reply: z.string().min(1).max(1000).nullable(),
});

export type Triage = z.infer<typeof triageSchema>;

export const LINK_PLACEHOLDER = "{{link}}";
