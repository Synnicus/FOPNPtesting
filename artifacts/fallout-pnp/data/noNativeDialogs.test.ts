import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { URL, fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const sourceDirs = ['app', 'components', 'context'];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) ? [full] : [];
  });
}

// Discord's Activity iframe blocks browser dialogs and react-native-web's Alert does nothing,
// so every confirmation and alert must use the in-app dialog service.
test('UI source never calls browser dialogs or the react-native Alert', () => {
  const offenders: string[] = [];
  for (const dir of sourceDirs) {
    for (const file of sourceFiles(path.join(root, dir))) {
      const text = readFileSync(file, 'utf8');
      const code = text.replace(/\/\/.*$/gm, '');
      const rules: [string, RegExp][] = [
        ['window/globalThis dialog', /\b(?:window|globalThis)\.(?:confirm|alert|prompt)\s*\(/],
        ['bare browser dialog', /(?<![.\w$])(?:confirm|alert|prompt)\s*\((?!\s*\))(?=['"`])/],
        ['react-native Alert import', /import\s*\{[^}]*\bAlert\b[^}]*\}\s*from\s*'react-native'/],
      ];
      for (const [label, pattern] of rules) {
        if (pattern.test(code)) offenders.push(`${path.relative(root, file)}: ${label}`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});
