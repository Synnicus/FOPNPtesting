import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const assetsDirectory = fileURLToPath(new URL('../assets/trap-icons/', import.meta.url));
mkdirSync(assetsDirectory, { recursive: true });

const globalObject = globalThis;
const originalRequire = globalObject.require;
globalObject.require = assetPath => assetPath;
const { TRAP_ICON_IDS, trapIconSvgMarkup } = await import('../data/trapArtwork.ts');
if (originalRequire === undefined) delete globalObject.require;
else globalObject.require = originalRequire;

for (const iconId of TRAP_ICON_IDS) {
  const output = path.join(assetsDirectory, `${iconId}.png`);
  execFileSync('magick', [
    '-background', 'none',
    'svg:-',
    '-resize', '512x512',
    '-strip',
    `PNG32:${output}`,
  ], {
    input: trapIconSvgMarkup(iconId, '#ffffff', '#111111'),
    stdio: ['pipe', 'ignore', 'inherit'],
  });
  console.log(`Generated ${path.basename(output)}`);
}
