import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const categories = {
  installNetwork: {
    title: 'Package registry or network service outage',
    guidance:
      'The package registry or network service could not be reached during dependency setup. Restore service/network access and rerun the frozen-lockfile install; this is not an app or SDK finding.',
    pattern:
      /ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|network|fetch failed|socket hang up|timed out|registry.*(error|unavailable)|service unavailable|proxy error|HTTP\s+(429|5\d\d)|ERR_PNPM_FETCH_(429|5\d\d)|ERR_PNPM_META_FETCH_FAIL/i,
  },
  installResolution: {
    title: 'Dependency resolution or lockfile failure',
    guidance:
      'Dependency setup failed for a lockfile or package-resolution reason rather than a detected registry/network outage. Review the pnpm output; CI uses the frozen lockfile and does not update dependencies.',
    pattern:
      /ERR_PNPM_OUTDATED_LOCKFILE|ERR_PNPM_NO_MATCHING_VERSION|ERR_PNPM_PEER_DEP_ISSUES|ERR_PNPM_LOCKFILE_CONFIG_MISMATCH|ERR_PNPM_WORKSPACE_PKG_NOT_FOUND|ERR_PNPM_FETCH_404|frozen.?lockfile|lockfile.*(out of date|mismatch|incompatible)|no matching version|unable to resolve|resolution.*failed/i,
  },
  installOther: {
    title: 'Dependency installation failure',
    guidance:
      'Dependency setup failed, but the output did not match a known registry/network outage or lockfile/package-resolution issue. Review the pnpm output; CI uses the frozen lockfile and does not update dependencies.',
  },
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

export function classifyDependencyInstallOutput(log) {
  if (categories.installResolution.pattern.test(log)) {
    return {
      category: categories.installResolution.title,
      guidance: categories.installResolution.guidance,
      retryable: false,
    };
  }

  if (categories.installNetwork.pattern.test(log)) {
    return {
      category: categories.installNetwork.title,
      guidance: categories.installNetwork.guidance,
      retryable: true,
    };
  }

  return {
    category: categories.installOther.title,
    guidance: categories.installOther.guidance,
    retryable: false,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const logPath = process.argv[2];
  if (!logPath) {
    console.error(
      'Usage: node scripts/classify-validation-output.mjs [--install] <validation-log>',
    );
    process.exit(2);
  }

  const installMode = process.argv[2] === '--install';
  const inputPath = installMode ? process.argv[3] : logPath;
  if (!inputPath) {
    console.error(
      'Usage: node scripts/classify-validation-output.mjs [--install] <validation-log>',
    );
    process.exit(2);
  }

  const log = readFileSync(inputPath, 'utf8');
  const result = installMode
    ? classifyDependencyInstallOutput(log)
    : classifyValidationOutput(log);
  console.log(result.category);
  console.log(result.guidance);
  if (installMode) {
    console.log(result.retryable ? 'retryable' : 'not-retryable');
  }
}
