import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { dirname } from 'node:path';
import test from 'node:test';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';
import { fileURLToPath, URL } from 'node:url';
import type { AppLocale } from './localization.ts';

const localizationSource = readFileSync(new URL('./localization.ts', import.meta.url), 'utf8');
const localizationFilePath = fileURLToPath(new URL('./localization.ts', import.meta.url));
const nodeModule = createRequire(import.meta.url)('node:module') as any;
const localizationRuntime = new nodeModule.Module(localizationFilePath);
localizationRuntime.filename = localizationFilePath;
localizationRuntime.paths = nodeModule.Module._nodeModulePaths(dirname(localizationFilePath));
localizationRuntime._compile(ts.transpileModule(localizationSource, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    esModuleInterop: true,
  },
  fileName: localizationFilePath,
}).outputText, localizationFilePath);
const { APP_LANGUAGES, translateText } = localizationRuntime.exports as {
  APP_LANGUAGES: Array<{ locale: AppLocale }>;
  translateText: (value: string, locale: AppLocale) => string;
};

const markerStubModules: Record<string, string> = {
  'test:healed-marker-native': `
    const React = globalThis.__healedMarkerTestReact;
    export const Text = ({ children, ...props }) => React.createElement('Text', props, children);
  `,
  'test:healed-marker-localization': `
    export const translateText = (value, locale) =>
      globalThis.__healedMarkerTranslateText(value, locale);
  `,
};

let markerComponentPromise: Promise<typeof import('../components/HealedInjuryMarker.tsx')> | undefined;

async function loadMarkerComponent() {
  if (!markerComponentPromise) {
    const globals = globalThis as typeof globalThis & {
      __healedMarkerTestReact?: typeof React;
      __healedMarkerTranslateText?: typeof translateText;
    };
    globals.__healedMarkerTestReact = React;
    globals.__healedMarkerTranslateText = translateText;
    const hooks = registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier in markerStubModules) return { url: specifier, shortCircuit: true };
        if (specifier === 'react-native') return { url: 'test:healed-marker-native', shortCircuit: true };
        if (specifier === '@/data/localization') return { url: 'test:healed-marker-localization', shortCircuit: true };
        if (specifier === '@/context/types') {
          return nextResolve(new URL('../context/types.ts', import.meta.url).href, context);
        }
        return nextResolve(specifier, context);
      },
      load(url, context, nextLoad) {
        if (url in markerStubModules) {
          return { format: 'module', shortCircuit: true, source: markerStubModules[url] };
        }
        if (url === new URL('../components/HealedInjuryMarker.tsx', import.meta.url).href) {
          return {
            format: 'module',
            shortCircuit: true,
            source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
              compilerOptions: {
                target: ts.ScriptTarget.ES2022,
                module: ts.ModuleKind.ESNext,
                jsx: ts.JsxEmit.React,
              },
            }).outputText,
          };
        }
        return nextLoad(url, context);
      },
    });
    try {
      markerComponentPromise = import('../components/HealedInjuryMarker.tsx');
      await markerComponentPromise;
    } finally {
      hooks.deregister();
    }
  }
  return markerComponentPromise;
}

test('character editor renders the healed injury marker in every supported non-English locale', async () => {
  const { default: HealedInjuryMarker } = await loadMarkerComponent();
  const globals = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previousActEnvironment = globals.IS_REACT_ACT_ENVIRONMENT;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  let renderer: ReactTestRenderer | undefined;

  try {
    for (const { locale } of APP_LANGUAGES.filter(language => language.locale !== 'en')) {
      await act(async () => {
        renderer = create(React.createElement(HealedInjuryMarker, {
          injury: { isActive: false },
          locale,
          colors: { success: '#00aa55' },
        }));
      });

      const marker = renderer!.root.findByProps({ testID: 'character-healed-injury-marker' });
      const visibleLabel = marker
        .findAll(node => String(node.type) === 'Text')
        .flatMap(node => node.children.filter((child): child is string => typeof child === 'string'))
        .join('');
      const expectedLabel = translateText('Healed', locale);
      assert.equal(visibleLabel, expectedLabel, `${locale} renders its selected healed-injury translation`);
      assert.notEqual(visibleLabel, 'Healed', `${locale} does not render the English fallback`);

      await act(async () => renderer!.unmount());
      renderer = undefined;
    }
  } finally {
    if (renderer) await act(async () => renderer!.unmount());
    globals.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  }
});

test('character injury history uses the locale-aware healed marker for inactive injuries', () => {
  const characterSource = readFileSync(new URL('../app/(tabs)/characters.tsx', import.meta.url), 'utf8');
  assert.match(characterSource, /import HealedInjuryMarker from '@\/components\/HealedInjuryMarker'/);
  assert.match(characterSource, /const \{ locale \} = useLocalization\(\)/);
  assert.match(characterSource, /<HealedInjuryMarker injury=\{inj\} locale=\{locale\} colors=\{colors\} \/>/);
  assert.match(characterSource, /char\.injuries\.filter\(inj => !inj\.isActive\)\.map\(renderInjuryCard\)/);
});
