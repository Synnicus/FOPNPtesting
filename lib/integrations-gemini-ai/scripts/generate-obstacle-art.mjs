import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { batchProcess } from "../src/batch/utils.ts";
import { generateImage } from "../src/image/client.ts";

const here = dirname(fileURLToPath(import.meta.url));
const outputDir = resolve(here, "../../../artifacts/fallout-pnp/assets/images");
await mkdir(outputDir, { recursive: true });

const obstacles = [
  {
    file: "obstacle-rock-boulder.png",
    name: "single large cracked desert boulder",
    prompt: "Single large cracked desert boulder, dusty tan and rust-red stone, directly top-down 2D tabletop RPG obstacle sprite, hand-painted post-apocalyptic wasteland art, isolated centered cutout, clear readable silhouette, transparent background, no cast shadow, no grid, no labels, no text.",
  },
  {
    file: "obstacle-rock-formation.png",
    name: "larger desert rock formation",
    prompt: "Cluster of rugged desert rocks forming a low irregular rock formation, dusty tan and rust-red stone, directly top-down 2D tabletop RPG obstacle sprite, hand-painted post-apocalyptic wasteland art, isolated centered cutout, clear readable silhouette, transparent background, no cast shadow, no grid, no labels, no text.",
  },
  {
    file: "obstacle-junk-pile.png",
    name: "rusted junk pile",
    prompt: "Compact pile of rusty scrap metal, bent pipes, a tire and broken machine parts, muted rust, charcoal and faded cream colors, directly top-down 2D tabletop RPG obstacle sprite, hand-painted post-apocalyptic wasteland art, isolated centered cutout, clear readable silhouette, transparent background, no cast shadow, no grid, no labels, no text.",
  },
  {
    file: "obstacle-junk-fence.png",
    name: "improvised junk fence",
    prompt: "Short section of improvised junk fence made from rusty corrugated metal, uneven timber posts and wire, directly top-down 2D tabletop RPG obstacle sprite, hand-painted post-apocalyptic wasteland art, isolated centered cutout, clear readable silhouette, transparent background, no cast shadow, no grid, no labels, no text.",
  },
];

const results = await batchProcess(obstacles, async ({ file, prompt }) => {
  const { b64_json, mimeType } = await generateImage(prompt);
  if (!mimeType.toLowerCase().includes("png")) {
    throw new Error(`Gemini returned ${mimeType} for ${file}; a PNG is required.`);
  }
  await writeFile(resolve(outputDir, file), Buffer.from(b64_json, "base64"));
  return file;
}, { concurrency: 1, retries: 5 });

console.info(`Generated ${results.length} Gemini obstacle sprites in ${outputDir}`);
