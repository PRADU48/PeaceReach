type RecipientData = {
  name?: string | null | undefined;
  company?: string | null | undefined;
};

// Personalization: Template variable substitution

export function personalizeContent(content: string, recipient: RecipientData) {
  return content
    .replaceAll(/{{\s*name\s*}}/gi, recipient.name?.trim() || "there")
    .replaceAll(/{{\s*company\s*}}/gi, recipient.company?.trim() || "your company");
}
