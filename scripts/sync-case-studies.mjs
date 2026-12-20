// Writes knowledge/case-studies.md from the main site's case studies (lespa-portfolio checkout).
// Usage: node scripts/sync-case-studies.mjs ../lespa-portfolio
import { writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
const repo = path.resolve(process.argv[2] || "../lespa-portfolio");
const { caseStudies } = await import(pathToFileURL(path.join(repo, "src/content/caseStudies.js")).href);
const SKIP = new Set(["monilog", "moniilog", "yisi"]); // still in progress: Lespa asked not to mention them
let out = "# Case studies (from https://www.iamlespa.com)\n\nFull write-ups of Lespa's finished projects. Each one has its own page with pictures.\n";
for (const c of caseStudies) {
  if (SKIP.has(c.slug)) continue;
  out += `\n## ${c.name} (${c.category})\n\nPage: https://www.iamlespa.com/work/${c.slug}\n`;
  if (c.liveUrl) out += `Live: ${c.liveUrl}\n`;
  if (c.summary) out += `\n${c.summary}\n`;
  for (const [k, v] of c.meta || []) out += `- ${k}: ${v}\n`;
  for (const s of c.sections || []) out += `\n${s.heading}: ${(s.body || []).join(" ")}\n`;
}
writeFileSync(new URL("../knowledge/case-studies.md", import.meta.url), out);
console.log(`wrote ${out.length} chars`);
