 
import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./styles/landing.css";
import { SiteFooter } from "@/components/site-footer";
import { cn } from "@/lib/utils";
import { ConsentProvider } from "@/components/consent-provider";
import { GlobalClientWidgets } from "@/components/global-client-widgets";
import { ErrorBoundary } from "@/components/error-boundary";
import { LEGAL_OPERATOR_NAME, LEGAL_SUPPORT_EMAIL } from "@/lib/legal";
import { siteUrl } from "@/lib/site";
import { headers } from "next/headers";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  verification: {
    google: "R3dQ6qgJpzqiVBKRfxekBknOf9154-PzQi03T-gAR2k"
  },
  title: {
    default: "PaceReach | Cold Outreach Platform",
    template: "%s | PaceReach"
  },
  description:
    "PaceReach is a cold outreach and email campaign platform with Gmail connection, personalization, safety checks, follow-up automation, and sending controls for freelancers and small teams.",
  applicationName: "PaceReach",
  publisher: "PaceReach",
  authors: [{ name: LEGAL_OPERATOR_NAME }],
  creator: LEGAL_OPERATOR_NAME,
  manifest: "/manifest.webmanifest",
  robots: {
    index: true,
    follow: true,
    nocache: true,
    "max-snippet": -1,
    "max-image-preview": "large",
    "max-video-preview": -1,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1
    }
  },
  formatDetection: {
    telephone: false,
    email: false,
    address: false
  },
  category: "SaaS",
  classification: "Business",
  keywords: [
    "cold outreach",
    "cold email software",
    "outreach platform",
    "email campaign tool",
    "email follow-up automation",
    "Gmail connection",
    "email deliverability",
    "campaign automation",
    "freelancer outreach tool",
    "agency email platform",
    "personalized email campaigns",
    "email marketing automation",
    "bulk email sender",
    "lead outreach software",
    "email scheduling",
    "spam safety checks",
    "B2B outreach tool",
    "sales automation",
    "prospecting software"
  ],
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml", sizes: "any" },
      { url: "/pacereach-symbol.svg", type: "image/svg+xml", sizes: "any" }
    ],
    shortcut: [
      { url: "/icon.svg", type: "image/svg+xml" }
    ],
    apple: [
      { url: "/apple-icon.svg", type: "image/svg+xml", sizes: "180x180" }
    ]
  },
  openGraph: {
    type: "website",
    url: "/",
    title: "PaceReach | Cold Outreach & Email Campaign Platform",
    description:
      "Run personalized cold outreach campaigns with Gmail connection, safety checks, automation, and clear sending controls.",
    siteName: "PaceReach",
    locale: "en_US",
    images: [
      {
        url: "/pacereach-seo.svg",
        width: 1200,
        height: 630,
        alt: "PaceReach cold outreach platform",
        type: "image/svg+xml"
      }
    ]
  },
  twitter: {
    card: "summary_large_image",
    site: "@pacereach",
    creator: "@pacereach",
    title: "PaceReach | Cold Outreach & Email Campaign Platform",
    description:
      "Cold outreach platform for personalized campaigns with Gmail API, safety checks, automation, and clear sending controls.",
    images: [
      {
        url: "/pacereach-seo.svg",
        width: 1200,
        height: 630,
        alt: "PaceReach Platform"
      }
    ]
  },
  other: {
    "mobile-web-app-capable": "yes",
    "apple-mobile-web-app-capable": "yes",
    "apple-mobile-web-app-status-bar-style": "black-translucent",
    "apple-mobile-web-app-title": "PaceReach"
  }
};

export const viewport: Viewport = {
  themeColor: "#4B0F1A",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true
};

export default async function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const jsonLdOrganization = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "PaceReach",
    url: siteUrl,
    logo: `${siteUrl}/pacereach-symbol.svg`,
    description:
      "A cold outreach and email campaign platform for freelancers and small teams.",
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "Customer Support",
      availableLanguage: "en",
      email: LEGAL_SUPPORT_EMAIL
    }
  };
  const jsonLdWebsite = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    url: siteUrl,
    name: "PaceReach",
    description: "Cold outreach and email campaign platform"
  };

  return (
    <html lang="en" suppressHydrationWarning className={cn("font-sans")} data-scroll-behavior="smooth">
      <body>
        <a href="#main-content" className="skip-to-content">Skip to content</a>
        <ConsentProvider>
          <ErrorBoundary>
            <div className="app-root-wrapper">
              {children}
            </div>
          </ErrorBoundary>
          <script
            type="application/ld+json"
            nonce={nonce}
            dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLdOrganization) }}
            suppressHydrationWarning
          />
          <script
            type="application/ld+json"
            nonce={nonce}
            dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLdWebsite) }}
            suppressHydrationWarning
          />
          <SiteFooter />
          <GlobalClientWidgets />
        </ConsentProvider>
      </body>
    </html>
  );
}
