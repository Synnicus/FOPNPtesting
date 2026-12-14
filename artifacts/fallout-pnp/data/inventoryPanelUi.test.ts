import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { URL } from 'node:url';
import React, { useState } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';
import type { Armor, CampaignRuleTag, Character, Weapon } from '../context/types.ts';
import type { AmmoWeightProfile } from './ammo.ts';

const ammo = {
  id: 'shared-test-round',
  name: 'Shared Test Round',
  value: 1,
  acMod: 0,
  drMod: 0,
  dmgDieCount: 0,
  dmgDie: 0,
  dmgBonus: 0,
  volume: 1,
};
const secondAmmo = { ...ammo, id: 'second-shared-test-round', name: 'Second Shared Test Round' };
const characters = [
  {
    id: 'first-character',
    inventoryItems: [
      { category: 'ammo', itemId: ammo.id, quantity: 20 },
      { category: 'ammo', itemId: secondAmmo.id, quantity: 10 },
    ],
  },
  {
    id: 'second-character',
    inventoryItems: [
      { category: 'ammo', itemId: ammo.id, quantity: 40 },
      { category: 'ammo', itemId: secondAmmo.id, quantity: 30 },
    ],
  },
] as Character[];

const stubModules: Record<string, string> = {
  'test:inventory-panel-localized': `
    const React = globalThis.__inventoryPanelTestReact;
    export const LocalizedText = ({ children, ...props }) => React.createElement('Text', props, children);
    export const LocalizedTextInput = props => React.createElement('TextInput', props);
    export const LocalizedTouchableOpacity = ({ children, ...props }) =>
      React.createElement('TouchableOpacity', props, children);
  `,
  'test:inventory-panel-colors': `
    export const useColors = () => ({
      primary: '#0f0', primaryForeground: '#000', mutedForeground: '#888',
      foreground: '#fff', background: '#111', border: '#555',
      secondary: '#222', card: '#222', destructive: '#f00', radius: 6,
    });
  `,
  'test:inventory-panel-icons': `
    const React = globalThis.__inventoryPanelTestReact;
    export const Feather = props => React.createElement('Feather', props);
  `,
  'test:inventory-panel-native': `
    const React = globalThis.__inventoryPanelTestReact;
    const Host = name => ({ children, ...props }) => React.createElement(name, props, children);
    export const Modal = ({ visible, children, ...props }) =>
      React.createElement('Modal', { visible, ...props }, visible ? children : null);
    export const ScrollView = Host('ScrollView');
    export const View = Host('View');
  `,
  'test:inventory-panel-keyboard-scroll': `
    const React = globalThis.__inventoryPanelTestReact;
    export const KeyboardAwareScrollViewCompat = ({ children, ...props }) =>
      React.createElement('ScrollView', props, children);
  `,
};

let componentPromise: Promise<typeof import('../components/CharacterInventoryPanel.tsx')> | undefined;
let campaignAmmoWeightsPanelPromise: Promise<typeof import('../components/CampaignAmmoWeightsPanel.tsx')> | undefined;

async function loadInventoryPanel() {
  if (!componentPromise) {
    (globalThis as typeof globalThis & { __inventoryPanelTestReact?: typeof React }).__inventoryPanelTestReact = React;
    const hooks = registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier in stubModules) return { url: specifier, shortCircuit: true };
        if (specifier === 'react-native') return { url: 'test:inventory-panel-native', shortCircuit: true };
        if (specifier === '@expo/vector-icons') return { url: 'test:inventory-panel-icons', shortCircuit: true };
        if (specifier === '@/components/LocalizedText') return { url: 'test:inventory-panel-localized', shortCircuit: true };
        if (specifier === '@/hooks/useColors') return { url: 'test:inventory-panel-colors', shortCircuit: true };
        if (specifier === '@/components/KeyboardAwareScrollViewCompat') {
          return { url: 'test:inventory-panel-keyboard-scroll', shortCircuit: true };
        }
        if (specifier.startsWith('@/')) {
          return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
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
      componentPromise = import('../components/CharacterInventoryPanel.tsx');
      await componentPromise;
      campaignAmmoWeightsPanelPromise = import('../components/CampaignAmmoWeightsPanel.tsx');
      await campaignAmmoWeightsPanelPromise;
    } finally {
      hooks.deregister();
    }
  }
  return componentPromise;
}

async function loadCampaignAmmoWeightsPanel() {
  await loadInventoryPanel();
  return campaignAmmoWeightsPanelPromise!;
}

test('editing one shared ammunition profile leaves other round types unchanged', async () => {
  const { CharacterInventoryPanel } = await loadInventoryPanel();
  const globals = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previousActEnvironment = globals.IS_REACT_ACT_ENVIRONMENT;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  let renderer: ReactTestRenderer | undefined;
  let updateProfile: ((ammoId: string, profile: AmmoWeightProfile) => void) | undefined;

  function SharedInventoryPanels() {
    const [profiles, setProfiles] = useState<Record<string, AmmoWeightProfile>>({
      [ammo.id]: { mode: 'box', weightPerBox: 10, roundsPerBox: 20 },
      [secondAmmo.id]: { mode: 'box', weightPerBox: 12, roundsPerBox: 24 },
    });
    updateProfile = (ammoId, profile) => setProfiles(previous => ({ ...previous, [ammoId]: profile }));
    return React.createElement(
      'View',
      null,
      ...characters.map(character => React.createElement(CharacterInventoryPanel, {
        key: character.id,
        character,
        setCharacter: () => {},
        carryCapacity: 1000,
        weapons: [],
        armor: [],
        campaignRuleTags: [],
        ammo: [ammo, secondAmmo],
        customConsumables: [],
        customTools: [],
        ammoWeightProfiles: profiles,
      })),
    );
  }

  const totals = () => renderer!.root.findAllByProps({ testID: 'inventory-total-weight' })
    .map(node => Array.isArray(node.props.children) ? node.props.children.join('') : String(node.props.children))
    .filter((value, index, values) => values.indexOf(value) === index);
  const ammoWeightLines = () => renderer!.root.findAll(node =>
    typeof node.props.children === 'string' && node.props.children.includes('lb per round ·'),
  ).map(node => node.props.children as string);
  try {
    await act(async () => {
      renderer = create(React.createElement(SharedInventoryPanels));
    });
    assert.deepEqual(totals(), ['15 lb / 1000 lb', '35 lb / 1000 lb']);
    assert.ok(ammoWeightLines().includes('0.5 lb per round · 10 lb total'));
    assert.ok(ammoWeightLines().includes('0.5 lb per round · 5 lb total'));

    await act(async () => updateProfile?.(ammo.id, { mode: 'box', weightPerBox: 14, roundsPerBox: 20 }));
    assert.deepEqual(totals(), ['19 lb / 1000 lb', '43 lb / 1000 lb'],
      'changing the first profile updates its stacks in both characters');
    assert.ok(ammoWeightLines().includes('0.5 lb per round · 5 lb total'),
      'the second profile keeps its original weight after the first profile changes');

    await act(async () => updateProfile?.(secondAmmo.id, { mode: 'round', weightPerRound: 0.4 }));
    assert.deepEqual(totals(), ['18 lb / 1000 lb', '40 lb / 1000 lb'],
      'changing the second profile updates only its stacks in both characters');
    assert.ok(ammoWeightLines().includes('0.7 lb per round · 14 lb total'),
      'the first profile keeps its edited weight after the second profile changes');
    assert.equal(renderer!.root.findAllByProps({ testID: `ammo-weight-mode-${ammo.id}-round` }).length, 0,
      'character inventory no longer owns the campaign ammo profile controls');
    assert.ok(renderer!.root.findAllByProps({ testID: `inventory-add-ammo-box-${ammo.id}` }).length > 0,
      'characters can still add a full box using the campaign profile');
  } finally {
    if (renderer) await act(async () => renderer!.unmount());
    globals.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  }
});

test('campaign ammo edits update every carried total without changing reserve rounds', async () => {
  const [{ default: CampaignAmmoWeightsPanel }, { CharacterInventoryPanel }] = await Promise.all([
    loadCampaignAmmoWeightsPanel(),
    loadInventoryPanel(),
  ]);
  const globals = globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT?: boolean;
    __inventoryPanelTestReact?: typeof React;
  };
  const previousActEnvironment = globals.IS_REACT_ACT_ENVIRONMENT;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  let renderer: ReactTestRenderer | undefined;
  let visibleCharacters = characters;

  function CampaignInventoryHarness() {
    const [profiles, setProfiles] = useState<Record<string, AmmoWeightProfile>>({
      [ammo.id]: { mode: 'box', weightPerBox: 10, roundsPerBox: 20 },
      [secondAmmo.id]: { mode: 'box', weightPerBox: 12, roundsPerBox: 24 },
    });
    const [currentCharacters, setCharacters] = useState<Character[]>(characters);
    visibleCharacters = currentCharacters;
    const updateCharacter: React.Dispatch<React.SetStateAction<Character>> = update =>
      setCharacters(previous => previous.map(character => {
        const updated = typeof update === 'function' ? update(character) : update;
        return updated.id === character.id ? updated : character;
      }));

    return React.createElement(
      'View',
      null,
      React.createElement(CampaignAmmoWeightsPanel, {
        visible: true,
        onClose: () => {},
        ammo: [ammo, secondAmmo],
        ammoWeightProfiles: profiles,
        setAmmoWeightProfile: (ammoId: string, profile: AmmoWeightProfile) => {
          setProfiles(previous => ({ ...previous, [ammoId]: profile }));
        },
      }),
      ...currentCharacters.map(character => React.createElement(CharacterInventoryPanel, {
        key: character.id,
        character,
        setCharacter: updateCharacter,
        carryCapacity: 1000,
        weapons: [],
        armor: [],
        campaignRuleTags: [],
        ammo: [ammo, secondAmmo],
        customConsumables: [],
        customTools: [],
        ammoWeightProfiles: profiles,
      })),
    );
  }

  const totals = () => renderer!.root.findAllByProps({ testID: 'inventory-total-weight' })
    .map(node => Array.isArray(node.props.children) ? node.props.children.join('') : String(node.props.children))
    .filter((value, index, values) => values.indexOf(value) === index);
  const reserveQuantities = () => visibleCharacters.map(character => ({
    ammo: character.inventoryItems?.find(item => item.category === 'ammo' && item.itemId === ammo.id)?.quantity,
    secondAmmo: character.inventoryItems?.find(item => item.category === 'ammo' && item.itemId === secondAmmo.id)?.quantity,
  }));

  try {
    await act(async () => {
      renderer = create(React.createElement(CampaignInventoryHarness));
    });
    assert.deepEqual(totals(), ['15 lb / 1000 lb', '35 lb / 1000 lb']);
    assert.deepEqual(reserveQuantities(), [
      { ammo: 20, secondAmmo: 10 },
      { ammo: 40, secondAmmo: 30 },
    ]);

    await act(async () => {
      renderer!.root.findByProps({ testID: `campaign-ammo-weight-mode-${ammo.id}-round` }).props.onPress();
    });
    await act(async () => {
      renderer!.root.findByProps({ testID: `campaign-ammo-weight-round-${ammo.id}` }).props.onChangeText('0.25');
    });
    assert.deepEqual(totals(), ['10 lb / 1000 lb', '25 lb / 1000 lb'],
      'editing per-round weight updates both characters’ totals');

    await act(async () => {
      renderer!.root.findByProps({ testID: `campaign-ammo-weight-mode-${ammo.id}-box` }).props.onPress();
    });
    await act(async () => {
      renderer!.root.findByProps({ testID: `campaign-ammo-weight-box-${ammo.id}` }).props.onChangeText('18');
    });
    assert.deepEqual(totals(), ['23 lb / 1000 lb', '51 lb / 1000 lb'],
      'editing box weight updates both characters’ totals');

    await act(async () => {
      renderer!.root.findByProps({ testID: `campaign-ammo-rounds-box-${ammo.id}` }).props.onChangeText('30');
    });
    assert.deepEqual(totals(), ['17 lb / 1000 lb', '39 lb / 1000 lb'],
      'editing rounds per box updates both characters’ totals');
    assert.deepEqual(reserveQuantities(), [
      { ammo: 20, secondAmmo: 10 },
      { ammo: 40, secondAmmo: 30 },
    ], 'campaign profile edits leave every reserve quantity unchanged');
  } finally {
    if (renderer) await act(async () => renderer!.unmount());
    globals.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  }
});

test('weapon and armor inventory rows and picker choices display retained tag labels', async () => {
  const { CharacterInventoryPanel } = await loadInventoryPanel();
  const globals = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previousActEnvironment = globals.IS_REACT_ACT_ENVIRONMENT;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  let renderer: ReactTestRenderer | undefined;
  const weapon = {
    id: 'tagged-weapon',
    name: 'Tagged Weapon',
    weight: 4,
    tags: ['missing-weapon-tag'],
    tagLabels: { 'missing-weapon-tag': 'Pulse Weapon' },
  } as unknown as Weapon;
  const armorItem = {
    id: 'tagged-armor',
    name: 'Tagged Armor',
    slot: 'body',
    weight: 5,
    tags: ['retired-armor-tag'],
    tagLabels: { 'retired-armor-tag': 'Ceramic Armor' },
  } as unknown as Armor;
  const campaignRuleTags = [
    { id: 'retired-armor-tag', label: 'Retired Campaign Armor', appliesTo: 'armor', retired: true },
  ] satisfies CampaignRuleTag[];
  const character = {
    id: 'tagged-character',
    inventoryWeaponIds: [weapon.id],
    inventoryItems: [{ category: 'armor', itemId: armorItem.id, quantity: 1 }],
  } as Character;

  const texts = () => {
    const flatten = (value: unknown): string => Array.isArray(value)
      ? value.map(flatten).join('')
      : typeof value === 'string' || typeof value === 'number' ? String(value) : '';
    return renderer!.root.findAll(node => node.props.children !== undefined)
      .map(node => flatten(node.props.children));
  };

  try {
    await act(async () => {
      renderer = create(React.createElement(CharacterInventoryPanel, {
        character,
        setCharacter: () => {},
        carryCapacity: 1000,
        weapons: [weapon],
        armor: [armorItem],
        campaignRuleTags,
        ammo: [],
        customConsumables: [],
        customTools: [],
        ammoWeightProfiles: {},
      }));
    });
    assert.ok(texts().some(text => text.includes('Pulse Weapon · RETIRED')),
      'carried weapons show a retained missing-tag label');
    assert.ok(texts().some(text => text.includes('Retired Campaign Armor · RETIRED')),
      `carried armor shows a retained retired-tag label; rendered text: ${JSON.stringify(texts())}`);

    await act(async () => {
      renderer!.root.findByProps({ testID: 'inventory-add-weapon' }).props.onPress();
    });
    assert.ok(texts().some(text => text === 'TAGS: Pulse Weapon · RETIRED'),
      'weapon picker options show retained tag labels');

    await act(async () => {
      renderer!.root.findByProps({ testID: 'inventory-add-armor' }).props.onPress();
    });
    assert.ok(texts().some(text => text === 'TAGS: Retired Campaign Armor · RETIRED'),
      'armor picker options show retained tag labels');
  } finally {
    if (renderer) await act(async () => renderer!.unmount());
    globals.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  }
});
