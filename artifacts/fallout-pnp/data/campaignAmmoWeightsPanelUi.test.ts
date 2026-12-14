import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { URL } from 'node:url';
import React, { useState } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';
import type { AmmoType, AmmoWeightProfile } from './ammo.ts';

const builtInAmmo: AmmoType = {
  id: 'test-built-in-round',
  name: 'Built-in Test Round',
  value: 1,
  acMod: 0,
  drMod: 0,
  dmgDieCount: 0,
  dmgDie: 0,
  dmgBonus: 0,
  volume: 1,
};
const customAmmo: AmmoType = { ...builtInAmmo, id: 'test-custom-round', name: 'Custom Test Round', isCustom: true };

const stubModules: Record<string, string> = {
  'test:campaign-ammo-localized': `
    const React = globalThis.__campaignAmmoPanelTestReact;
    export const LocalizedText = ({ children, ...props }) => React.createElement('Text', props, children);
    export const LocalizedTextInput = props => React.createElement('TextInput', props);
    export const LocalizedTouchableOpacity = ({ children, ...props }) =>
      React.createElement('TouchableOpacity', props, children);
  `,
  'test:campaign-ammo-colors': `
    export const useColors = () => ({
      primary: '#0f0', mutedForeground: '#888', foreground: '#fff',
      border: '#555', secondary: '#222', card: '#222', radius: 6,
    });
  `,
  'test:campaign-ammo-icons': `
    const React = globalThis.__campaignAmmoPanelTestReact;
    export const Feather = props => React.createElement('Feather', props);
  `,
  'test:campaign-ammo-native': `
    const React = globalThis.__campaignAmmoPanelTestReact;
    const Host = name => ({ children, ...props }) => React.createElement(name, props, children);
    export const Modal = ({ visible, children, ...props }) =>
      React.createElement('Modal', { visible, ...props }, visible ? children : null);
    export const View = Host('View');
  `,
  'test:campaign-ammo-keyboard-scroll': `
    const React = globalThis.__campaignAmmoPanelTestReact;
    export const KeyboardAwareScrollViewCompat = ({ children, ...props }) =>
      React.createElement('ScrollView', props, children);
  `,
};

let componentPromise: Promise<typeof import('../components/CampaignAmmoWeightsPanel.tsx')> | undefined;

async function loadPanel() {
  if (!componentPromise) {
    (globalThis as typeof globalThis & { __campaignAmmoPanelTestReact?: typeof React }).__campaignAmmoPanelTestReact = React;
    const hooks = registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier in stubModules) return { url: specifier, shortCircuit: true };
        if (specifier === 'react-native') return { url: 'test:campaign-ammo-native', shortCircuit: true };
        if (specifier === '@expo/vector-icons') return { url: 'test:campaign-ammo-icons', shortCircuit: true };
        if (specifier === '@/components/LocalizedText') return { url: 'test:campaign-ammo-localized', shortCircuit: true };
        if (specifier === '@/hooks/useColors') return { url: 'test:campaign-ammo-colors', shortCircuit: true };
        if (specifier === '@/components/KeyboardAwareScrollViewCompat') {
          return { url: 'test:campaign-ammo-keyboard-scroll', shortCircuit: true };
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
        if (url in stubModules) return { format: 'module', shortCircuit: true, source: stubModules[url] };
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
      componentPromise = import('../components/CampaignAmmoWeightsPanel.tsx');
      await componentPromise;
    } finally {
      hooks.deregister();
    }
  }
  return componentPromise;
}

test('campaign ammunition manager edits built-in and custom profiles without inventory quantities', async () => {
  const { default: CampaignAmmoWeightsPanel } = await loadPanel();
  const globals = globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT?: boolean;
    __campaignAmmoPanelTestReact?: typeof React;
  };
  const previousActEnvironment = globals.IS_REACT_ACT_ENVIRONMENT;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  let renderer: ReactTestRenderer | undefined;
  let profileWrites = 0;

  function ManagerHarness() {
    const [profiles, setProfiles] = useState<Record<string, AmmoWeightProfile>>({});
    return React.createElement(CampaignAmmoWeightsPanel, {
      visible: true,
      onClose: () => {},
      ammo: [builtInAmmo, customAmmo],
      ammoWeightProfiles: profiles,
      setAmmoWeightProfile: (ammoId: string, profile: AmmoWeightProfile) => {
        profileWrites += 1;
        setProfiles(previous => ({ ...previous, [ammoId]: profile }));
      },
    });
  }

  try {
    await act(async () => {
      renderer = create(React.createElement(ManagerHarness));
    });
    assert.ok(renderer!.root.findByProps({ testID: `campaign-ammo-weight-profile-${builtInAmmo.id}` }));
    assert.ok(renderer!.root.findByProps({ testID: `campaign-ammo-weight-profile-${customAmmo.id}` }));

    const search = renderer!.root.findByProps({ testID: 'campaign-ammo-weights-search' });
    await act(async () => search.props.onChangeText('cUsToM tEsT'));
    assert.ok(renderer!.root.findByProps({ testID: `campaign-ammo-weight-profile-${customAmmo.id}` }),
      'search matches names without case sensitivity');
    assert.equal(renderer!.root.findAllByProps({ testID: `campaign-ammo-weight-profile-${builtInAmmo.id}` }).length, 0,
      'search hides names that do not match');
    assert.equal(profileWrites, 0, 'filtering does not write or modify saved profiles');

    const clearSearch = renderer!.root.findByProps({ testID: 'campaign-ammo-weights-search-clear' });
    await act(async () => clearSearch.props.onPress());
    assert.ok(renderer!.root.findByProps({ testID: `campaign-ammo-weight-profile-${builtInAmmo.id}` }),
      'clearing search restores built-in profiles');
    assert.ok(renderer!.root.findByProps({ testID: `campaign-ammo-weight-profile-${customAmmo.id}` }),
      'clearing search restores custom profiles');
    assert.equal(profileWrites, 0, 'clearing search does not write saved profiles');

    await act(async () => search.props.onChangeText('no matching ammunition'));
    assert.ok(renderer!.root.findAllByProps({ testID: 'campaign-ammo-weights-empty' }).length > 0,
      'an unmatched search shows an empty state');
    await act(async () => renderer!.root.findByProps({ testID: 'campaign-ammo-weights-search-clear' }).props.onPress());

    const boxWeight = renderer!.root.findByProps({ testID: `campaign-ammo-weight-box-${customAmmo.id}` });
    await act(async () => boxWeight.props.onChangeText('12'));
    const roundsPerBox = renderer!.root.findByProps({ testID: `campaign-ammo-rounds-box-${customAmmo.id}` });
    await act(async () => roundsPerBox.props.onChangeText('24'));
    const roundMode = renderer!.root.findByProps({ testID: `campaign-ammo-weight-mode-${customAmmo.id}-round` });
    await act(async () => roundMode.props.onPress());
    const roundWeight = renderer!.root.findByProps({ testID: `campaign-ammo-weight-round-${customAmmo.id}` });
    await act(async () => roundWeight.props.onChangeText('0.25'));

    assert.equal(
      renderer!.root.findByProps({ testID: `campaign-ammo-weight-round-${customAmmo.id}` }).props.value,
      '0.25',
      'the selected custom ammo profile accepts per-round weight',
    );
    assert.equal(renderer!.root.findAllByProps({ testID: `inventory-add-ammo` }).length, 0,
      'the campaign manager does not expose inventory quantity controls');
  } finally {
    if (renderer) await act(async () => renderer!.unmount());
    globals.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  }
});

test('campaign screen connects its manager to the full campaign ammo catalog and saved profiles', () => {
  const campaignSource = readFileSync(new URL('../app/(tabs)/campaign.tsx', import.meta.url), 'utf8');
  assert.match(campaignSource, /testID="campaign-ammo-weights-open"/);
  assert.match(campaignSource, /ammo=\{allAmmo\}/);
  assert.match(campaignSource, /ammoWeightProfiles=\{ammoWeightProfiles\}/);
  assert.match(campaignSource, /setAmmoWeightProfile=\{setAmmoWeightProfile\}/);
});
