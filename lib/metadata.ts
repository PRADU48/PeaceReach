import type { Metadata } from "next";
import { siteUrl, toAbsoluteUrl } from "@/lib/site";

type PageMetadataInput = {
  title: string;
  description: string;
  path: string;
  keywords?: string[] | undefined;
  noIndex?: boolean | undefined;
};

export function createPageMetadata({
  title,
  description,
  path,
  keywords,
  noIndex = false
}: PageMetadataInput): Metadata {
  return {
    title,
    description,
    keywords,
    alternates: {
      canonical: path
    },
    openGraph: {
      title,
      description,
      url: path,
      siteName: "PaceReach",
      type: "website",
      images: [
        {
          url: toAbsoluteUrl("/pacereach-seo.svg"),
          width: 1200,
          height: 630,
          alt: "PaceReach"
        }
      ]
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [toAbsoluteUrl("/pacereach-seo.svg")]
    },
    robots: noIndex
      ? {
          index: false,
          follow: false,
          nocache: true,
          googleBot: {
            index: false,
            follow: false,
            "max-snippet": -1,
            "max-image-preview": "large",
            "max-video-preview": -1
          }
        }
      : undefined,
    metadataBase: new URL(siteUrl)
  };
}
