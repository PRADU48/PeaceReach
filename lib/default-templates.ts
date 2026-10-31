import { ensureDefaultTemplates as ensureDefaultTemplatesWithFallback } from "@/lib/local-store";
import { OUTFLO_PLAYBOOKS } from "@/lib/outreach-playbooks";

export const DEFAULT_TEMPLATES = OUTFLO_PLAYBOOKS.map((playbook) => ({
  name: playbook.name,
  subject: playbook.subject,
  message: playbook.message
}));

export async function ensureDefaultTemplates(userId: string) {
  await ensureDefaultTemplatesWithFallback(userId);
}
