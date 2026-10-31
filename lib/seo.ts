/**
 * SEO Utilities and Structured Data Generators
 * Helps generate schema.org markup and SEO metadata
 */

export const siteUrl = process.env.APP_URL?.startsWith("http")
  ? process.env.APP_URL
  : "https://pacereach.com";

// FAQ Schema for FAQ pages
export const generateFAQSchema = (faqs: Array<{ question: string; answer: string }>) => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: faqs.map(faq => ({
    "@type": "Question",
    name: faq.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: faq.answer
    }
  }))
});

// Pricing Schema
export const generatePricingSchema = (plan: {
  name: string;
  description: string;
  price: number;
  currency: string;
  billingCycle: string;
}) => ({
  "@context": "https://schema.org",
  "@type": "Offer",
  name: plan.name,
  description: plan.description,
  price: plan.price,
  priceCurrency: plan.currency,
  billingDuration: plan.billingCycle,
  availability: "https://schema.org/InStock"
});

// Product Schema for SaaS
export const generateSoftwareProductSchema = (product: {
  name: string;
  description: string;
  image: string;
  url: string;
}) => ({
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: product.name,
  description: product.description,
  image: product.image,
  url: product.url,
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
    availability: "https://schema.org/InStock"
  }
});

// Blog Post Schema
export const generateBlogSchema = (post: {
  title: string;
  description: string;
  image: string;
  datePublished: Date;
  dateModified?: Date;
  author: string;
  url: string;
}) => ({
  "@context": "https://schema.org",
  "@type": "BlogPosting",
  headline: post.title,
  description: post.description,
  image: post.image,
  datePublished: post.datePublished.toISOString(),
  dateModified: post.dateModified?.toISOString() || post.datePublished.toISOString(),
  author: {
    "@type": "Person",
    name: post.author
  },
  url: post.url
});

// Article Schema
export const generateArticleSchema = (article: {
  headline: string;
  description: string;
  image: string;
  datePublished: Date;
  author: string;
  url: string;
}) => ({
  "@context": "https://schema.org",
  "@type": "Article",
  headline: article.headline,
  description: article.description,
  image: article.image,
  datePublished: article.datePublished.toISOString(),
  author: {
    "@type": "Person",
    name: article.author
  },
  url: article.url
});

// Breadcrumb Schema
export const generateBreadcrumbSchema = (
  breadcrumbs: Array<{ name: string; url: string }>
) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: breadcrumbs.map((crumb, index) => ({
    "@type": "ListItem",
    position: index + 1,
    name: crumb.name,
    item: crumb.url
  }))
});

// Contact Schema
export const generateContactSchema = (contact: {
  name: string;
  url: string;
  email: string;
  phone?: string;
  address?: string;
}) => ({
  "@context": "https://schema.org",
  "@type": "ContactPoint",
  contactType: "Customer Service",
  name: contact.name,
  url: contact.url,
  email: contact.email,
  ...(contact.phone && { telephone: contact.phone }),
  ...(contact.address && { address: contact.address }),
  availableLanguage: ["en"]
});

// LocalBusiness Schema
export const generateLocalBusinessSchema = (business: {
  name: string;
  image: string;
  description: string;
  url: string;
  phone?: string;
  address?: string;
  email?: string;
}) => ({
  "@context": "https://schema.org",
  "@type": "LocalBusiness",
  name: business.name,
  image: business.image,
  description: business.description,
  url: business.url,
  ...(business.phone && { telephone: business.phone }),
  ...(business.email && { email: business.email }),
  ...(business.address && { address: business.address })
});

// Generate JSON-LD script tag
export const generateJsonLdScript = (data: unknown): { __html: string } => ({
  __html: JSON.stringify(data)
});
