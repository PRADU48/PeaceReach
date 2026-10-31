import { isPrivilegedDevEmail } from "@/lib/dev-access";

export function canViewAllGuides(email?: string | null) {
  return isPrivilegedDevEmail(email);
}
