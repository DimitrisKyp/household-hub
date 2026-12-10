// /robots.txt: only the sign-in, sign-up, privacy and terms pages are public; everything else needs an account.
import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: ["/sign-in", "/sign-up", "/privacy", "/terms"], disallow: "/" },
    sitemap: new URL("/sitemap.xml", SITE_URL).toString(),
  };
}
