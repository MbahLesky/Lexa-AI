import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

// Portfolio pictures Lexa may show. Copied (as JPEG, which every chat app accepts) from the
// public case studies on iamlespa.com. Projects still in progress are left out on purpose.
const here = path.dirname(fileURLToPath(import.meta.url));
export const IMAGES = JSON.parse(readFileSync(path.join(here, "knowledge", "images.json"), "utf8"));
const BY_ID = new Map(IMAGES.map((img) => [img.id, img]));

export const MAX_IMAGES = 3;

// The list of pictures, for the system prompt.
export function imageCatalog() {
  return IMAGES.map((img) => `${img.id} (${img.project}): ${img.alt}`).join("\n");
}

// Lexa marks pictures in a reply as [img:diwa-06]. Pull them out of the text and turn them
// into absolute URLs. Unknown IDs are dropped, and at most MAX_IMAGES are kept.
export function extractImages(reply, baseUrl) {
  const images = [];
  const text = String(reply || "")
    .replace(/\[img:\s*([a-z0-9-]+)\s*\]/gi, (_m, id) => {
      const img = BY_ID.get(id.toLowerCase());
      if (img && images.length < MAX_IMAGES && !images.some((i) => i.id === img.id)) {
        images.push({ id: img.id, url: `${baseUrl}${img.src}`, alt: img.alt, page: img.page, project: img.project });
      }
      return "";
    })
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text, images };
}
