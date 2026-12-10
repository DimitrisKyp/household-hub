// /sitemap.xml: the public pages.
import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["/sign-in", "/sign-up", "/privacy", "/terms"].map(path => ({
    url: new URL(path, SITE_URL).toString(),
    changeFrequency: "yearly",
    priority: path === "/sign-up" ? 1 : path === "/sign-in" ? 0.8 : 0.3,
  }));
}
