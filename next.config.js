/** The site is static files (2026-11-28: it left Vercel for Cloudflare
 *  Pages - see DEPLOYMENT.md). Every page is built into out/; the few
 *  server routes are Cloudflare Pages Functions (functions/api). Old-address
 *  redirects and response headers are in public/_redirects and
 *  public/_headers, which Cloudflare reads.
 *
 *  Search engines stay out until the owner says the site is ready
 *  (2026-10-28: "not until it's clean" - December): public/_headers says
 *  noindex on every response. To let them in, remove that rule, put the
 *  Sitemap line back in public/robots.txt, and submit /sitemap.xml in
 *  Google Search Console. */

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: "export",
};

module.exports = nextConfig;
