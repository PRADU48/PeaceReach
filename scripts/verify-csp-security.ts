import { readFile } from "node:fs/promises";

function assert(condition: any, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

async function main() {
  console.log("Starting Content Security Policy (CSP) security checks...");

  // 1. Verify middleware.ts
  const middlewareContent = await readFile("middleware.ts", "utf8");
  
  // Verify request header propagation of CSP
  assert(
    middlewareContent.includes('requestHeaders.set("Content-Security-Policy", csp)') ||
    middlewareContent.includes("requestHeaders.set('Content-Security-Policy', csp)"),
    "Middleware must set Content-Security-Policy on the request headers for Next.js internal script nonce propagation."
  );

  // Verify response header propagation of CSP
  assert(
    middlewareContent.includes('response.headers.set("Content-Security-Policy", csp)') ||
    middlewareContent.includes("response.headers.set('Content-Security-Policy', csp)"),
    "Middleware must set Content-Security-Policy on the response headers."
  );

  // Verify production CSP rules (must not weaken script-src with unsafe-inline or unsafe-eval)
  const isProductionMatches = middlewareContent.match(/isProduction\s*=\s*process\.env\.NODE_ENV\s*===\s*(?:"production"|'production')/);
  assert(isProductionMatches !== null, "Middleware must check if it is running in production.");

  // Assert Razorpay and Turnstile domains are included
  assert(middlewareContent.includes("https://checkout.razorpay.com"), "CSP must permit Razorpay checkout script source.");
  assert(middlewareContent.includes("https://challenges.cloudflare.com"), "CSP must permit Cloudflare Turnstile script source.");

  // Check that production script-src doesn't use unsafe-inline or unsafe-eval and uses nonce
  const scriptSrcLines = middlewareContent.split("\n").filter(line => line.includes("script-src 'self'"));
  assert(scriptSrcLines.length >= 2, "Middleware must define script-src directives for production and development.");

  const prodLine = scriptSrcLines.find(line => line.includes("nonce-${nonce}"));
  assert(prodLine !== undefined, "Production CSP script-src must require a nonce.");
  assert(!prodLine.includes("'unsafe-inline'"), "Production script-src MUST NOT permit 'unsafe-inline'.");
  assert(!prodLine.includes("'unsafe-eval'"), "Production script-src MUST NOT permit 'unsafe-eval'.");

  const devLine = scriptSrcLines.find(line => line.includes("'unsafe-inline'"));
  assert(devLine !== undefined, "Development CSP script-src should permit 'unsafe-inline' for Next.js tooling.");

  // 2. Verify layout.tsx JSON-LD script tags use nonce
  const layoutContent = await readFile("app/layout.tsx", "utf8");
  const scriptTagsInLayout = layoutContent.match(/<script[\s\S]*?>/g) || [];
  assert(scriptTagsInLayout.length >= 2, "RootLayout must contain JSON-LD script tags.");
  for (const tag of scriptTagsInLayout) {
    if (tag.includes('type="application/ld+json"')) {
      assert(tag.includes("nonce={nonce}"), "JSON-LD script tag in app/layout.tsx must contain nonce prop.");
    }
  }

  // 3. Verify faq/page.tsx JSON-LD script tag uses nonce
  const faqContent = await readFile("app/faq/page.tsx", "utf8");
  assert(faqContent.includes("nonce={nonce}"), "JSON-LD script tag in app/faq/page.tsx must contain nonce prop.");

  // 4. Verify contact/page.tsx JSON-LD script tag uses nonce
  const contactContent = await readFile("app/contact/page.tsx", "utf8");
  assert(contactContent.includes("nonce={nonce}"), "JSON-LD script tag in app/contact/page.tsx must contain nonce prop.");

  // 5. Verify signup-page-client.tsx Script tag uses nonce
  const signupClientContent = await readFile("components/signup-page-client.tsx", "utf8");
  assert(signupClientContent.includes("nonce={nonce}"), "Turnstile Script tag in components/signup-page-client.tsx must contain nonce prop.");

  // 6. Verify pricing-cards.tsx dynamically created Razorpay script uses nonce
  const pricingCardsContent = await readFile("components/pricing-cards.tsx", "utf8");
  assert(pricingCardsContent.includes("script.nonce = nonce"), "Dynamically loaded Razorpay script element must receive and apply nonce.");

  console.log("All CSP security and nonce propagation checks passed successfully.");
}

void main();
