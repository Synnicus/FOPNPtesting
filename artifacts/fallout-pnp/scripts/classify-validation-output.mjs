import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const categories = {
  network: {
    title: 'Network or Expo service access failure',
    guidance:
      'The Expo metadata or package service could not be reached. Restore service/network access and rerun validation; this is not an SDK compatibility finding.',
    pattern:
      /ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|network|fetch failed|socket hang up|timed out|registry.*(error|unavailable)|service unavailable|proxy error|HTTP (502|503|504)/i,
  },
  compatibility: {
    title: 'Expo SDK compatibility finding',
    guidance:
      'Expo reported a package version that does not match the installed SDK. Review the reported package versions; this check does not install or upgrade dependencies.',
    pattern:
      /should be updated for best compatibility|expected version|incompatible|unsupported.*version|version.*(mismatch|incompatible)|packages.*not compatible|check that packages match versions required by installed Expo SDK/i,
  },
  other: {
    title: 'Fallout PnP validation failure',
    guidance:
      'Review the validation output above for a type, rules-test, or other check failure.',
  },
};

export function classifyValidationOutput(log) {
  const lines = log.split(/\r?\n/);
  const markerIndex = lines.findIndex((line) => line.includes('check:expo-compat'));
  const expoOutput = markerIndex < 0 ? '' : lines.slice(markerIndex).join('\n');

  if (expoOutput && categories.network.pattern.test(expoOutput)) {
    return { category: categories.network.title, guidance: categories.network.guidance };
  }

  if (expoOutput && categories.compatibility.pattern.test(expoOutput)) {
    return {
      category: categories.compatibility.title,
      guidance: categories.compatibility.guidance,
    };
  }

  return { category: categories.other.title, guidance: categories.other.guidance };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const logPath = process.argv[2];
  if (!logPath) {
    console.error('Usage: node scripts/classify-validation-output.mjs <validation-log>');
    process.exit(2);
  }

  const result = classifyValidationOutput(readFileSync(logPath, 'utf8'));
  console.log(result.category);
  console.log(result.guidance);
}
