import type { NextConfig } from "next";

// Only the project's own image host. Any `*.r2.dev` bucket belongs to anyone,
// so the exact host comes from R2_PUBLIC_BASE_URL at build time.
const imageBase = process.env.R2_PUBLIC_BASE_URL;

const config: NextConfig = {
  images: {
    remotePatterns: imageBase
      ? [{ protocol: "https", hostname: new URL(imageBase).hostname }]
      : []
  },
  // #351: the section-quiz route was renamed from /mastery-check. Permanently
  // redirect the old path (preserving the course + lesson params) so existing
  // bookmarks / links keep working.
  async redirects() {
    return [
      {
        source:
          "/operations-academy/:courseSlug/:lessonSlug/mastery-check",
        destination:
          "/operations-academy/:courseSlug/:lessonSlug/section-quiz",
        permanent: true
      }
    ];
  }
};

export default config;
