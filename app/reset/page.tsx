import { notFound } from "next/navigation";
import { ResetSiteClient } from "@/components/reset-site-client";

export default function ResetSitePage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  return <ResetSiteClient />;
}
