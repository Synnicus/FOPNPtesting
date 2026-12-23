import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { URL } from 'node:url';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';
import { MAX_CAMPAIGN_MAP_IMPORT_JSON_LENGTH } from './campaignTools.ts';
import type { CampaignMap } from '../context/types.ts';

type PickerFile = { text: () => Promise<string> };
type FileInput = {
  type: string;
  accept: string;
  files: PickerFile[] | null;
  onchange: (() => void | Promise<void>) | null;
  click: () => void;
};

const globals = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean;
  __campaignMapTestReact?: typeof React;
  __campaignMapPlatform?: { OS: 'web' | 'ios' };
  __campaignMapPickResult?: unknown;
  __campaignMapAlerts?: unknown[][];
  __campaignMapWindow?: { alert: (message: string) => void; confirm: () => boolean };
  __campaignMapDocument?: { createElement: (tag: string) => FileInput };
};

const stubModules: Record<string, string> = {
  'test:campaign-map-native': `
    const React = globalThis.__campaignMapTestReact;
    const Host = name => ({ children, ...props }) => React.createElement(name, props, children);
    export const Platform = {
      get OS() { return globalThis.__campaignMapPlatform?.OS ?? 'ios'; },
    };
    export const Image = Host('Image');
    export const ScrollView = Host('ScrollView');
    export const Share = {};
    export const View = Host('View');
    export const Modal = ({ visible, children, ...props }) =>
      React.createElement('Modal', { visible, ...props }, visible ? children : null);
    export const useWindowDimensions = () => ({ width: 800, height: 900 });
  `,
  'test:campaign-map-localized': `
    const React = globalThis.__campaignMapTestReact;
    const Host = name => ({ children, ...props }) => React.createElement(name, props, children);
    export const LocalizedAlert = {
      alert: (...args) => globalThis.__campaignMapAlerts.push(args),
    };
    export const LocalizedText = Host('Text');
    export const LocalizedTextInput = Host('TextInput');
    export const LocalizedTouchableOpacity = Host('TouchableOpacity');
  `,
  'test:campaign-map-keyboard-scroll': `
    const React = globalThis.__campaignMapTestReact;
    export const KeyboardAwareScrollViewCompat = ({ children, ...props }) =>
      React.createElement('KeyboardAwareScrollView', props, children);
  `,
  'test:campaign-map-colors': `
    export const useColors = () => ({
      primary: '#0f0', primaryForeground: '#000', mutedForeground: '#888',
      foreground: '#fff', background: '#111', border: '#555',
      secondary: '#222', card: '#222', destructive: '#f00', radius: 6,
    });
  `,
  'test:campaign-map-icons': `
    const React = globalThis.__campaignMapTestReact;
    export const Feather = props => React.createElement('Feather', props);
  `,
  'test:campaign-map-tour-target': `
    const React = globalThis.__campaignMapTestReact;
    export const AppTourTarget = ({ children }) => React.createElement('AppTourTarget', null, children);
  `,
  'test:campaign-map-tour-overlay': `export const AppTourGuideLayer = () => null;`,
  'test:campaign-map-tour-context': `export const useAppTour = () => ({ completeAction: () => {} });`,
  'test:campaign-map-multiplayer': `export const useOptionalMultiplayer = () => null;`,
  'test:campaign-map-app-context': `export const useApp = () => ({
    encounterPresets: [], tacticalBoard: { obstacles: [], grid: 'hex', metersPerCell: 1 },
    tacticalMaps: [], obstacleLibrary: { items: [], removedPresetIds: [], removedItemIds: [] },
    updateObstacleLibrary: () => {},
  });`,
  'test:campaign-map-safe-area': `export const useSafeAreaInsets = () => ({ top: 0, bottom: 0, left: 0, right: 0 });`,
  'test:campaign-map-file-system': `
    export class Directory {}
    export class File {
      static async pickFileAsync() {
        const result = globalThis.__campaignMapPickResult;
        if (result instanceof Error) throw result;
        return result;
      }
    }
    export const Paths = { document: {} };
  `,
  'test:campaign-map-sharing': ``,
  'test:campaign-map-localization': `export const translateText = value => value;`,
  'test:campaign-map-editor': `export default () => null;`,
  'test:campaign-map-exporter': `export default () => null;`,
  'test:campaign-map-encounter-presets': `export default () => null;`,
  'test:campaign-map-character-art': `export default () => null;`,
  'test:campaign-map-custom-rules': `export default () => null;`,
  'test:campaign-map-obstacle-library': `export const ObstacleLibraryManager = () => null;`,
  'test:campaign-map-google-import': `export default () => null;`,
  'test:campaign-map-google-viewer': `export default () => null;`,
  'test:campaign-map-google-client': `export async function importFromMid() { throw new Error('unused'); }`,
  'test:campaign-map-google-data': `export function mergeResync() { throw new Error('unused'); }`,
};

let panelPromise: Promise<typeof import('../components/CampaignToolsPanel.tsx')> | undefined;

async function loadPanel() {
  if (!panelPromise) {
    globals.__campaignMapTestReact = React;
    const hooks = registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier in stubModules) return { url: specifier, shortCircuit: true };
        if (specifier === 'react-native') return { url: 'test:campaign-map-native', shortCircuit: true };
        if (specifier === 'react-native-safe-area-context') {
          return { url: 'test:campaign-map-safe-area', shortCircuit: true };
        }
        if (specifier === 'expo-file-system') return { url: 'test:campaign-map-file-system', shortCircuit: true };
        if (specifier === 'expo-sharing') return { url: 'test:campaign-map-sharing', shortCircuit: true };
        if (specifier === '@expo/vector-icons') return { url: 'test:campaign-map-icons', shortCircuit: true };
        if (specifier === './EncounterPresetControls') {
          return { url: 'test:campaign-map-encounter-presets', shortCircuit: true };
        }
        if (specifier === './CharacterArtManager') {
          return { url: 'test:campaign-map-character-art', shortCircuit: true };
        }

        const aliases: Record<string, string> = {
          '@/components/LocalizedText': 'test:campaign-map-localized',
          '@/components/KeyboardAwareScrollViewCompat': 'test:campaign-map-keyboard-scroll',
          '@/hooks/useColors': 'test:campaign-map-colors',
          '@/components/AppTourTarget': 'test:campaign-map-tour-target',
          '@/components/AppTourOverlay': 'test:campaign-map-tour-overlay',
          '@/context/AppTourContext': 'test:campaign-map-tour-context',
          '@/context/AppContext': 'test:campaign-map-app-context',
          '@/context/MultiplayerContext': 'test:campaign-map-multiplayer',
          '@/data/localization': 'test:campaign-map-localization',
          '@/components/CampaignMapEditorModal': 'test:campaign-map-editor',
          '@/components/CampaignMapPngExporter': 'test:campaign-map-exporter',
          '@/components/CustomRulesPanel': 'test:campaign-map-custom-rules',
          '@/components/GoogleMapImportModal': 'test:campaign-map-google-import',
          '@/components/GoogleMapViewerModal': 'test:campaign-map-google-viewer',
          '@/components/tactical/ObstacleLibraryManager': 'test:campaign-map-obstacle-library',
          '@/data/googleMyMapsClient': 'test:campaign-map-google-client',
          '@/data/googleMyMaps': 'test:campaign-map-google-data',
        };
        if (specifier in aliases) return { url: aliases[specifier], shortCircuit: true };
        if (specifier === '@/data/campaignTools') {
          return nextResolve(new URL('../data/campaignTools.ts', import.meta.url).href, context);
        }
        if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
          return nextResolve(`${specifier}.ts`, context);
        }
        return nextResolve(specifier, context);
      },
      load(url, context, nextLoad) {
        if (url in stubModules) {
          return { format: 'module', shortCircuit: true, source: stubModules[url] };
        }
        if (url.startsWith(new URL('../', import.meta.url).href) && /\.tsx?$/.test(url)) {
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
      panelPromise = import('../components/CampaignToolsPanel.tsx');
      await panelPromise;
    } finally {
      hooks.deregister();
    }
  }
  return panelPromise;
}

const originalCampaignMaps: CampaignMap[] = [{
  id: 'saved-map',
  name: 'Saved map',
  description: 'Already in the campaign',
  tintMarkersToTheme: true,
  locations: [],
  party: [],
}];
const originalCampaignMapsSnapshot = structuredClone(originalCampaignMaps);
const validMapJson = JSON.stringify({
  format: 'fallout-pnp-map',
  version: 1,
  map: { id: 'imported-map', name: 'Imported outpost', locations: [], party: [] },
});
const oversizedMapJson = JSON.stringify({
  format: 'fallout-pnp-map',
  version: 1,
  map: {
    id: 'oversized-map',
    name: 'Oversized map',
    imageDataUri: `data:image/png;base64,${'a'.repeat(MAX_CAMPAIGN_MAP_IMPORT_JSON_LENGTH)}`,
    locations: [],
    party: [],
  },
});
const revisedMapJson = JSON.stringify({
  format: 'fallout-pnp-map',
  version: 1,
  map: {
    id: 'saved-map',
    name: 'Revised map',
    description: 'Revised export',
    imageDataUri: 'data:image/png;base64,bmV3',
    imageWidth: 1200,
    imageHeight: 800,
    markerIcons: [{ id: 'custom-marker', name: 'Custom marker', imageDataUri: 'data:image/png;base64,bWFya2Vy' }],
    locations: [{
      id: 'new-location', name: 'New gate', description: '', iconId: 'custom-marker', x: 0.7, y: 0.8,
    }],
    party: [{ characterId: 'character-2', x: 0.5, y: 0.6 }],
  },
});

async function renderPanel(platform: 'web' | 'ios') {
  const { default: CampaignToolsPanel } = await loadPanel();
  const previousActEnvironment = globals.IS_REACT_ACT_ENVIRONMENT;
  const previousPlatform = globals.__campaignMapPlatform;
  const previousAlerts = globals.__campaignMapAlerts;
  const previousWindow = globals.__campaignMapWindow;
  const previousDocument = globals.__campaignMapDocument;
  const runtimeGlobals = globalThis as unknown as { window?: unknown; document?: unknown };
  const previousWindowValue = runtimeGlobals.window;
  const previousDocumentValue = runtimeGlobals.document;
  const alerts: unknown[][] = [];
  let input: FileInput | undefined;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  globals.__campaignMapPlatform = { OS: platform };
  globals.__campaignMapAlerts = alerts;
  globals.__campaignMapWindow = {
    alert: message => alerts.push([message]),
    confirm: () => false,
  };
  globals.__campaignMapDocument = {
    createElement: tag => {
      assert.equal(tag, 'input');
      input = { type: '', accept: '', files: null, onchange: null, click: () => {} };
      return input;
    },
  };
  runtimeGlobals.window = globals.__campaignMapWindow;
  runtimeGlobals.document = globals.__campaignMapDocument;

  const changes: Array<{ lootTables: unknown[]; encounterTables: unknown[]; campaignMaps: CampaignMap[] }> = [];
  let renderer: ReactTestRenderer | undefined;
  await act(async () => {
    renderer = create(React.createElement(CampaignToolsPanel, {
      visible: true,
      onClose: () => {},
      lootTables: [],
      encounterTables: [],
      campaignMaps: originalCampaignMaps,
      characters: [],
      onChange: (value: typeof changes[number]) => changes.push(value),
    }));
  });

  return {
    alerts,
    changes,
    get input() {
      return input;
    },
    get renderer() {
      return renderer!;
    },
    async openMapImport() {
      await act(async () => {
        renderer!.root.findByProps({ testID: 'campaign-tools-open-maps' }).props.onPress();
      });
      await act(async () => {
        renderer!.root.findByProps({ testID: 'campaign-map-import' }).props.onPress();
      });
    },
    async press(testID: string) {
      await act(async () => {
        renderer!.root.findByProps({ testID }).props.onPress();
      });
    },
    async unmount() {
      await act(async () => renderer!.unmount());
      globals.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
      globals.__campaignMapPlatform = previousPlatform;
      globals.__campaignMapAlerts = previousAlerts;
      globals.__campaignMapWindow = previousWindow;
      globals.__campaignMapDocument = previousDocument;
      if (previousWindowValue === undefined) delete runtimeGlobals.window;
      else runtimeGlobals.window = previousWindowValue;
      if (previousDocumentValue === undefined) delete runtimeGlobals.document;
      else runtimeGlobals.document = previousDocumentValue;
    },
  };
}

function assertUnchanged(ui: Awaited<ReturnType<typeof renderPanel>>) {
  assert.deepEqual(ui.changes, [], 'failed or cancelled imports do not update campaign state');
  assert.deepEqual(originalCampaignMaps, originalCampaignMapsSnapshot, 'cancelled imports do not mutate saved maps');
}

function assertDuplicateMapConfirmationVisible(ui: Awaited<ReturnType<typeof renderPanel>>) {
  assert.ok(ui.renderer.root.findByProps({ testID: 'campaign-map-import-cancel' }));
  assert.ok(ui.renderer.root.findByProps({ testID: 'campaign-map-import-copy' }));
}

function assertImportError(ui: Awaited<ReturnType<typeof renderPanel>>, expectedMessage: string) {
  const alertText = ui.alerts.flat().join(' ');
  assert.match(alertText, /Map import failed/);
  assert.ok(alertText.includes(expectedMessage), `expected the alert to include "${expectedMessage}"`);
}

for (const platform of ['web', 'ios'] as const) {
  test(`updating a matching map on ${platform} replaces all imported map data`, async () => {
    const ui = await renderPanel(platform);
    try {
      if (platform === 'web') {
        await ui.openMapImport();
        ui.input!.files = [{ text: async () => revisedMapJson }];
        await act(async () => ui.input!.onchange?.());
      } else {
        globals.__campaignMapPickResult = { text: async () => revisedMapJson };
        await ui.openMapImport();
        await new Promise(resolve => setImmediate(resolve));
      }

      assertDuplicateMapConfirmationVisible(ui);
      assert.equal(ui.changes.length, 0, 'showing the update choice does not change the campaign');
      await ui.press('campaign-map-import-update');
      assert.equal(ui.changes.length, 1);
      assert.deepEqual(ui.changes[0].campaignMaps, [{
        id: 'saved-map',
        name: 'Revised map',
        description: 'Revised export',
        tintMarkersToTheme: false,
        imageDataUri: 'data:image/png;base64,bmV3',
        imageWidth: 1200,
        imageHeight: 800,
        markerIcons: [{ id: 'custom-marker', name: 'Custom marker', imageDataUri: 'data:image/png;base64,bWFya2Vy' }],
        locations: [{
          id: 'new-location', name: 'New gate', description: '', iconId: 'custom-marker', x: 0.7, y: 0.8,
        }],
        party: [{ characterId: 'character-2', x: 0.5, y: 0.6 }],
      }]);
      assert.equal(ui.changes[0].lootTables.length, 0);
      assert.equal(ui.changes[0].encounterTables.length, 0);
    } finally {
      globals.__campaignMapPickResult = undefined;
      await ui.unmount();
    }
  });

  test(`canceling the matching map update on ${platform} leaves the campaign unchanged`, async () => {
    const ui = await renderPanel(platform);
    try {
      if (platform === 'web') {
        await ui.openMapImport();
        ui.input!.files = [{ text: async () => revisedMapJson }];
        await act(async () => ui.input!.onchange?.());
      } else {
        globals.__campaignMapPickResult = { text: async () => revisedMapJson };
        await ui.openMapImport();
        await new Promise(resolve => setImmediate(resolve));
      }

      assertDuplicateMapConfirmationVisible(ui);
      await ui.press('campaign-map-import-cancel');
      assertUnchanged(ui);
    } finally {
      globals.__campaignMapPickResult = undefined;
      await ui.unmount();
    }
  });
}

for (const platform of ['web', 'ios'] as const) {
  test(`adding a copy on ${platform} appends one map with a distinct ID`, async () => {
    const ui = await renderPanel(platform);
    try {
      if (platform === 'web') {
        await ui.openMapImport();
        ui.input!.files = [{ text: async () => revisedMapJson }];
        await act(async () => ui.input!.onchange?.());
      } else {
        globals.__campaignMapPickResult = { text: async () => revisedMapJson };
        await ui.openMapImport();
        await new Promise(resolve => setImmediate(resolve));
      }

      assertDuplicateMapConfirmationVisible(ui);
      await ui.press('campaign-map-import-copy');
      assert.equal(ui.changes.length, 0, 'opening the naming prompt does not change the campaign');

      const nameInput = ui.renderer.root.findByProps({ testID: 'campaign-map-import-copy-name' });
      await act(async () => nameInput.props.onChangeText('Distinct revision'));
      await ui.press('campaign-map-import-copy-confirm');

      assert.equal(ui.changes.length, 1);
      assert.equal(ui.changes[0].campaignMaps.length, originalCampaignMaps.length + 1);
      assert.deepEqual(ui.changes[0].campaignMaps[0], originalCampaignMapsSnapshot[0]);
      assert.notEqual(ui.changes[0].campaignMaps[1].id, 'saved-map');
      assert.notEqual(ui.changes[0].campaignMaps[1].id, 'imported-map');
      assert.deepEqual(ui.changes[0].campaignMaps[1], {
        id: ui.changes[0].campaignMaps[1].id,
        name: 'Distinct revision',
        description: 'Revised export',
        tintMarkersToTheme: false,
        imageDataUri: 'data:image/png;base64,bmV3',
        imageWidth: 1200,
        imageHeight: 800,
        markerIcons: [{ id: 'custom-marker', name: 'Custom marker', imageDataUri: 'data:image/png;base64,bWFya2Vy' }],
        locations: [{
          id: 'new-location', name: 'New gate', description: '', iconId: 'custom-marker', x: 0.7, y: 0.8,
        }],
        party: [{ characterId: 'character-2', x: 0.5, y: 0.6 }],
      });
    } finally {
      globals.__campaignMapPickResult = undefined;
      await ui.unmount();
    }
  });
}

test('canceling the map-copy name prompt does not add a map', async () => {
  const ui = await renderPanel('web');
  try {
    await ui.openMapImport();
    ui.input!.files = [{ text: async () => revisedMapJson }];
    await act(async () => ui.input!.onchange?.());
    await ui.press('campaign-map-import-copy');
    await ui.press('campaign-map-import-copy-cancel');

    assertUnchanged(ui);
  } finally {
    await ui.unmount();
  }
});
for (const platform of ['web', 'ios'] as const) {
  test(`selecting a valid map file on ${platform} adds exactly one map`, async () => {
    const ui = await renderPanel(platform);
    try {
      if (platform === 'web') {
        await ui.openMapImport();
        assert.equal(ui.input?.type, 'file');
        assert.equal(ui.input?.accept, '.json,application/json');
        ui.input!.files = [{ text: async () => validMapJson }];
        await act(async () => ui.input!.onchange?.());
      } else {
        globals.__campaignMapPickResult = { text: async () => validMapJson };
        await ui.openMapImport();
        await new Promise(resolve => setImmediate(resolve));
      }

      assert.equal(ui.changes.length, 1);
      assert.deepEqual(ui.changes[0].campaignMaps.map(map => map.id), ['saved-map', 'imported-map']);
      assert.equal(ui.changes[0].campaignMaps[1].name, 'Imported outpost');
      assert.equal(ui.alerts.length, 0);
    } finally {
      globals.__campaignMapPickResult = undefined;
      await ui.unmount();
    }
  });
}

test('cancelling the browser picker or native picker leaves the campaign unchanged', async () => {
  const web = await renderPanel('web');
  try {
    await web.openMapImport();
    assertUnchanged(web);
    assert.equal(web.alerts.length, 0);
  } finally {
    await web.unmount();
  }

  const native = await renderPanel('ios');
  try {
    globals.__campaignMapPickResult = new Error('User canceled file selection');
    await native.openMapImport();
    await new Promise(resolve => setImmediate(resolve));
    assertUnchanged(native);
    assert.equal(native.alerts.length, 0);
  } finally {
    globals.__campaignMapPickResult = undefined;
    await native.unmount();
  }
});

for (const platform of ['web', 'ios'] as const) {
  test(`an oversized selected map file on ${platform} leaves the campaign unchanged and reports the size limit`, async () => {
    const ui = await renderPanel(platform);
    try {
      if (platform === 'web') {
        await ui.openMapImport();
        ui.input!.files = [{ text: async () => oversizedMapJson }];
        await act(async () => ui.input!.onchange?.());
      } else {
        globals.__campaignMapPickResult = { text: async () => oversizedMapJson };
        await ui.openMapImport();
        await new Promise(resolve => setImmediate(resolve));
      }

      assertUnchanged(ui);
      assertImportError(ui, 'This map file is too large to import.');
    } finally {
      globals.__campaignMapPickResult = undefined;
      await ui.unmount();
    }
  });

  test(`an unreadable selected map file on ${platform} leaves the campaign unchanged and reports an error`, async () => {
    const ui = await renderPanel(platform);
    try {
      if (platform === 'web') {
        await ui.openMapImport();
        ui.input!.files = [{ text: async () => { throw new Error('read failed'); } }];
        await act(async () => ui.input!.onchange?.());
      } else {
        globals.__campaignMapPickResult = { text: async () => { throw new Error('read failed'); } };
        await ui.openMapImport();
        await new Promise(resolve => setImmediate(resolve));
      }
      assertUnchanged(ui);
      assertImportError(ui, 'The selected file could not be opened.');
    } finally {
      globals.__campaignMapPickResult = undefined;
      await ui.unmount();
    }
  });

  for (const fileCase of [
    { name: 'malformed JSON', json: '{', message: 'This file is not valid JSON.' },
    {
      name: 'an unsupported format version',
      json: JSON.stringify({ format: 'fallout-pnp-map', version: 2, map: {} }),
      message: 'This map file uses an unsupported format version.',
    },
  ]) {
    test(`${fileCase.name} selected on ${platform} leaves the campaign unchanged and reports an error`, async () => {
      const ui = await renderPanel(platform);
      try {
        if (platform === 'web') {
          await ui.openMapImport();
          ui.input!.files = [{ text: async () => fileCase.json }];
          await act(async () => ui.input!.onchange?.());
        } else {
          globals.__campaignMapPickResult = { text: async () => fileCase.json };
          await ui.openMapImport();
          await new Promise(resolve => setImmediate(resolve));
        }
        assertUnchanged(ui);
        assertImportError(ui, fileCase.message);
      } finally {
        globals.__campaignMapPickResult = undefined;
        await ui.unmount();
      }
    });
  }
}
