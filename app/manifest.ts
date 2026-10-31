import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PaceReach",
    short_name: "PaceReach",
    description: "PaceReach = bringing outreach to life.",
    start_url: "/",
    display: "standalone",
    background_color: "#111111",
    theme_color: "#4B0F1A",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any"
      }
    ]
  };
}