/**
 * Performance Optimization Utilities
 * Helpers for Core Web Vitals, image optimization, and loading strategies
 */

// Image Optimization Constants
export const IMAGE_SIZES = {
  thumbnail: 100,
  small: 300,
  medium: 600,
  large: 1200,
  xlarge: 1920
};

// Next.js Image Configuration
export const imageOptimizationConfig = {
  quality: 80, // Default quality (0-100)
  formats: ['image/avif', 'image/webp', 'image/jpeg'],
  deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
  imageSizes: [16, 32, 48, 64, 96, 128, 256, 384, 512],
  minimumCacheTTL: 60 * 60 * 24 * 365, // 1 year
  unoptimized: process.env.NODE_ENV === 'development'
};

// Performance Budget Thresholds (in ms)
export const PERFORMANCE_BUDGETS = {
  fcp: 1800, // First Contentful Paint
  lcp: 2500, // Largest Contentful Paint
  cls: 0.1, // Cumulative Layout Shift
  fid: 100, // First Input Delay (Legacy)
  inp: 200, // Interaction to Next Paint
  ttfb: 600 // Time to First Byte
};

// Font Loading Strategy
export const fontOptimizationConfig = {
  display: 'swap', // Ensures text is visible while font loads
  preload: true,
  fallback: ['system-ui', '-apple-system', 'sans-serif']
};

// CSS-in-JS Performance Tips
export const performanceTips = {
  // 1. Use Next.js Image component with optimization
  // 2. Lazy load images and off-screen content
  // 3. Use dynamic imports for heavy components
  // 4. Minimize JavaScript bundle
  // 5. Use CSS modules for scoped styling
  // 6. Implement code splitting
  // 7. Enable gzip compression
  // 8. Use CDN for static assets
  // 9. Implement service workers for caching
  // 10. Monitor Core Web Vitals
};

// Preload Hints for Critical Resources
export const preloadHints = {
  fonts: [
    'https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap'
  ],
  images: [
    '/icon.svg',
    '/pacereach-seo.svg'
  ]
};

// Cache Control Headers
export const cacheHeaders = {
  staticAssets: 'public, max-age=31536000, immutable', // 1 year
  htmlPages: 'public, max-age=3600, s-maxage=86400', // 1 hour browser, 1 day CDN
  apiEndpoints: 'private, max-age=0, must-revalidate',
  dynamicContent: 'public, max-age=60, s-maxage=3600'
};

// Security Headers
export const securityHeaders = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'X-XSS-Protection': '1; mode=block',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' https://fonts.gstatic.com"
};

// Accessibility & SEO Best Practices
export const a11ySeoBestPractices = {
  // 1. Use semantic HTML (h1, h2, main, nav, article)
  // 2. Add alt text to all images
  // 3. Use ARIA labels for interactive elements
  // 4. Ensure sufficient color contrast (WCAG AA minimum 4.5:1)
  // 5. Use proper heading hierarchy
  // 6. Add skip links for navigation
  // 7. Test with keyboard navigation
  // 8. Use focus indicators
  // 9. Implement proper form labels
  // 10. Include captions for videos
  // 11. Test with screen readers
  // 12. Use descriptive link text
};

// Lazy Loading Configuration
export const lazyLoadConfig = {
  images: {
    loading: 'lazy' as const,
    fetchPriority: 'low' as const
  },
  components: {
    strategy: 'dynamic' as const
  }
};

// Web Vitals Monitoring
export const webVitalsConfig = {
  enabled: true,
  reportUrl: '/api/web-vitals',
  metrics: ['CLS', 'FID', 'FCP', 'LCP', 'TTFB']
};

// Analytics Configuration
export const analyticsConfig = {
  enabled: false,
  provider: 'none'
};

import { getSiteUrl } from "@/lib/site";

// Sitemap Configuration
export const sitemapConfig = {
  baseUrl: getSiteUrl(),
  changeFreq: 'weekly' as const,
  priority: 0.7,
  includePages: true,
  includeBlog: false
};
