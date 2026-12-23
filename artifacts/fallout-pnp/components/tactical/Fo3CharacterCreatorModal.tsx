import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Feather } from '@expo/vector-icons';
import { Modal, Platform, ScrollView, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import type { Character, Fo3Appearance } from '@/context/types';
import { createTacticalBoard, type BoardToken, type TacticalBoard } from '@/data/tacticalBoard';
import { getFo3Library, subscribeFo3Library } from '@/data/fo3/library';
import { fo3RaceRecordForKey, searchRecords, type Fo3Record, type Fo3RecordType } from '@/data/fo3/esm';
import { FO3_RACE_KEYS, listIdleAnimations, raceKeyForPreset, resolveFo3Subject } from '@/data/fo3/mapping';
import { getCharacterRaceTagIds } from '@/data/races';
import {
  formatFo3NifDiagnostic,
  getFo3CharacterNifDiagnostic,
  subscribeFo3NifDiagnostics,
} from '@/data/fo3/diagnostics';
import { useColors } from '@/hooks/useColors';
import Board3DCanvas from './Board3DCanvas';
import { setFo3PreviewSpin } from './fo3Standee';
import { Btn, Note, Row, Section } from './ui';
import StyleOverrideSwitch from './StyleOverrideSwitch';

const SKIN_TONES = ['#f1c9a5', '#d9a577', '#b57b50', '#8a5a3a', '#5f3d27', '#9aa58a', '#7d8f6a', '#c3b59a'];
const HAIR_COLORS = [0x1a1410, 0x3a2615, 0x6a4423, 0xa8742f, 0xd9b36b, 0xb23a1f, 0x8a8a8a, 0xf0f0f0];

function SearchPicker({ label, type, value, onPick, filter, disabled, testID, remoteSearch }: {
  label: string;
  type: Fo3RecordType;
  value: number | undefined;
  onPick: (record: Fo3Record | null) => void;
  filter?: (record: Fo3Record) => boolean;
  disabled?: boolean;
  testID: string;
  remoteSearch?: (type: Fo3RecordType, query: string) => Promise<Fo3Record[]>;
}) {
  const colors = useColors();
  const library = useSyncExternalStore(subscribeFo3Library, getFo3Library, getFo3Library);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [remoteResults, setRemoteResults] = useState<Fo3Record[]>([]);
  const selected = value !== undefined
    ? library.index?.byFormId.get(value) ?? remoteResults.find(record => record.formId === value)
    : undefined;
  const results = useMemo(() => {
    if (!open) return [];
    if (!library.index) return filter ? remoteResults.filter(filter).slice(0, 40) : remoteResults.slice(0, 40);
    const found = searchRecords(library.index, type, query, 400);
    return (filter ? found.filter(filter) : found).slice(0, 40);
  }, [library.index, type, query, open, filter, remoteResults]);
  useEffect(() => {
    if (!open || library.index || !remoteSearch) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      remoteSearch(type, query).then(records => {
        if (!cancelled) setRemoteResults(records);
      }).catch(() => {
        if (!cancelled) setRemoteResults([]);
      });
    }, 180);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [library.index, open, query, remoteSearch, type]);
  return (
    <View style={{ gap: 4, opacity: disabled ? 0.45 : 1 }}>
      <Text style={{ color: colors.mutedForeground, fontSize: 9, fontWeight: '800', letterSpacing: 0.6 }}>{label}</Text>
      <TouchableOpacity
        testID={testID}
        disabled={disabled}
        accessibilityRole="button"
        onPress={() => setOpen(current => !current)}
        style={{
          flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 9,
          borderRadius: 7, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card,
        }}
      >
        <Text numberOfLines={1} style={{ color: colors.text, fontSize: 11, flex: 1 }}>
          {selected ? selected.name || selected.editorId : value !== undefined ? `Form ${value.toString(16).toUpperCase()}` : 'None'}
        </Text>
        <Feather name={open ? 'chevron-up' : 'chevron-down'} size={14} color={colors.text} />
      </TouchableOpacity>
      {open ? (
        <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.card, maxHeight: 220 }}>
          <TextInput
            testID={`${testID}-search`}
            value={query}
            onChangeText={setQuery}
            placeholder="Search…"
            placeholderTextColor={colors.mutedForeground}
            style={{ padding: 8, color: colors.text, fontSize: 11, borderBottomWidth: 1, borderBottomColor: colors.border }}
          />
          <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled">
            <TouchableOpacity onPress={() => { onPick(null); setOpen(false); }} style={{ padding: 8 }}>
              <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>None</Text>
            </TouchableOpacity>
            {results.map(record => (
              <TouchableOpacity
                key={`${record.type}-${record.formId}`}
                onPress={() => { onPick(record); setOpen(false); setQuery(''); }}
                style={{ padding: 8 }}
              >
                <Text numberOfLines={1} style={{ color: colors.text, fontSize: 11 }}>{record.name || record.editorId}</Text>
              </TouchableOpacity>
            ))}
            {results.length === 0 ? <Text style={{ color: colors.mutedForeground, fontSize: 10, padding: 8 }}>No matches.</Text> : null}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

function ChoiceRow({ label, options, value, onPick, testID }: {
  label: string;
  options: { key: string; label: string; swatch?: string }[];
  value: string | undefined;
  onPick: (key: string) => void;
  testID: string;
}) {
  const colors = useColors();
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: colors.mutedForeground, fontSize: 9, fontWeight: '800', letterSpacing: 0.6 }}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {options.map(option => {
          const active = option.key === value;
          return (
            <TouchableOpacity
              key={option.key}
              testID={`${testID}-${option.key}`}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => onPick(option.key)}
              style={{
                paddingHorizontal: 10, paddingVertical: 7, borderRadius: 7, borderWidth: active ? 2 : 1,
                borderColor: active ? colors.primary : colors.border, backgroundColor: option.swatch ?? colors.card,
                minWidth: option.swatch ? 30 : undefined,
              }}
            >
              {option.swatch ? null : <Text style={{ color: colors.text, fontSize: 10 }}>{option.label}</Text>}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

export default function Fo3CharacterCreatorModal({ board, character, token, onClose, onSave, onStyleOverrideChange, remoteSearch }: {
  board: TacticalBoard;
  character: Character;
  token: BoardToken;
  onClose: () => void;
  onSave: (appearance: Fo3Appearance | undefined) => void;
  onStyleOverrideChange?: (enabled: boolean) => void;
  remoteSearch?: (type: Fo3RecordType, query: string) => Promise<Fo3Record[]>;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const landscape = width > height * 1.1;
  const library = useSyncExternalStore(subscribeFo3Library, getFo3Library, getFo3Library);
  const [draft, setDraft] = useState<Fo3Appearance>(character.fo3Appearance ?? {});
  const [diagnosticCopyMessage, setDiagnosticCopyMessage] = useState('');
  const nifDiagnostic = useSyncExternalStore(
    subscribeFo3NifDiagnostics,
    () => getFo3CharacterNifDiagnostic(character.id),
    () => undefined,
  );
  const center = useRef({ q: 10, r: 10 });

  useEffect(() => {
    setFo3PreviewSpin(true);
    return () => setFo3PreviewSpin(false);
  }, []);

  const subject = resolveFo3Subject(draft.raceKey ?? character.race, getCharacterRaceTagIds(character));
  const humanoid = subject?.humanoid ?? false;
  const idles = useMemo(() => (subject ? listIdleAnimations(subject) : []), [subject, library.status]);

  const update = (patch: Partial<Fo3Appearance>) => {
    setDraft(prev => {
      const next = { ...prev, ...patch };
      // Form IDs resolve gender-correct local paths during assembly. Discard old
      // path snapshots so a gender or gear change cannot leave stale meshes behind.
      delete next.extraModels;
      return next;
    });
  };

  const applyPreset = (record: Fo3Record | null) => {
    if (!record) { setDraft({}); return; }
    if (!library.index && remoteSearch) {
      setDraft({
        presetFormId: record.formId,
        raceKey: raceKeyForPreset(record.nifz?.[0] ?? record.model, undefined),
        raceFormId: record.race,
        modelGender: draft.modelGender ?? 'male',
        hairFormId: record.hair,
        hairColor: record.hairColor,
      });
      return;
    }
    const raceRecord = record.race !== undefined ? library.index?.byFormId.get(record.race) : undefined;
    const raceKey = raceKeyForPreset(record.nifz?.[0] ?? record.model, raceRecord?.editorId);
    const items = (record.items ?? []).map(id => library.index?.byFormId.get(id)).filter((item): item is Fo3Record => !!item);
    const armor = items.find(item => item.type === 'ARMO' && ((item.bipedFlags ?? 0) & 0x4));
    const hat = items.find(item => item.type === 'ARMO' && ((item.bipedFlags ?? 0) & 0x3));
    const weapon = items.find(item => item.type === 'WEAP');
    setDraft({
      presetFormId: record.formId,
      raceKey,
      raceFormId: raceRecord?.formId,
      modelGender: draft.modelGender ?? 'male',
      hairFormId: record.hair,
      hairColor: record.hairColor,
      armorFormId: armor?.formId,
      headgearFormId: hat?.formId,
      weaponFormId: weapon?.formId,
    });
  };

  const previewCharacter = useMemo<Character>(() => ({ ...character, fo3Appearance: draft }), [character, draft]);
  const previewToken = useMemo<BoardToken>(() => ({ ...token, q: 10, r: 10, imageDataUri: undefined }), [token]);
  const previewBoard = useMemo<TacticalBoard>(() => ({
    ...createTacticalBoard(),
    grid: board.grid, metersPerCell: board.metersPerCell, columns: 20, rows: 20,
    removeBases: board.removeBases, tokens: [previewToken], obstacles: [],
  }), [board.grid, board.metersPerCell, board.removeBases, previewToken]);
  const noObstacles = useMemo(() => ({ items: [] } as never), []);
  const copyNifDiagnostic = async () => {
    if (!nifDiagnostic) return;
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        setDiagnosticCopyMessage('Clipboard access is unavailable in this browser.');
        return;
      }
      await navigator.clipboard.writeText(formatFo3NifDiagnostic(nifDiagnostic));
      setDiagnosticCopyMessage('NIF diagnostic copied.');
    } catch {
      setDiagnosticCopyMessage('Could not copy the NIF diagnostic. Check clipboard permissions.');
    }
  };

  const hasFiles = library.status === 'ready';
  const hasCatalog = hasFiles || !!remoteSearch;
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={{
        flex: 1, paddingTop: Platform.OS === 'web' ? 67 : insets.top, paddingBottom: Platform.OS === 'web' ? 34 : insets.bottom,
        backgroundColor: colors.background,
      }}>
        <View testID="fo3-creator" style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', padding: 12, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '900', letterSpacing: 1 }}>3D CHARACTER CREATOR</Text>
              <Text numberOfLines={1} style={{ color: colors.text, fontSize: 10, marginTop: 3 }}>{character.name}</Text>
            </View>
            <TouchableOpacity testID="fo3-creator-close" accessibilityRole="button" accessibilityLabel="Close creator" onPress={onClose} style={{ padding: 5 }}>
              <Feather name="x" size={20} color={colors.text} />
            </TouchableOpacity>
          </View>
          <View style={{ flex: 1, flexDirection: landscape ? 'row' : 'column', minHeight: 0 }}>
            <View style={{
              flex: landscape ? 1.05 : undefined, height: landscape ? '100%' : Math.min(280, Math.max(190, height * 0.32)),
              borderRightWidth: landscape ? 1 : 0, borderBottomWidth: landscape ? 0 : 1, borderColor: colors.border, backgroundColor: colors.card,
            }}>
              <Board3DCanvas
                board={previewBoard}
                characters={[previewCharacter]}
                obstacleLibrary={noObstacles}
                selectedId={null} attackerId={null} defenderId={null} activeId={null}
                centerRef={center as never}
                panMode={false}
                cameraControlsEnabled
                initialCameraDistance={5}
                dragEnabled={false}
                previewOnlyFacingIndicator
                onTap={() => undefined}
                onDrop={() => undefined}
                onFallback={() => undefined}
              />
            </View>
            <ScrollView style={{ flex: landscape ? 0.95 : 1, minHeight: 0 }} contentContainerStyle={{ padding: 10, gap: 10 }} keyboardShouldPersistTaps="handled">
              {!hasFiles ? (
                <Note tone="warn">{remoteSearch
                  ? 'Your device does not have local game files. You can select appearance records from the GM’s metadata catalog; only devices with local files can render their 3D meshes.'
                  : 'Game files are not loaded. Choose your Fallout 3 / New Vegas Data folder in Campaign Settings → Advanced / Experimental. Until then the 2D standee is used.'}</Note>
              ) : null}
              <StyleOverrideSwitch
                value={character.boardAppearance?.styleOverride === true}
                onValueChange={enabled => onStyleOverrideChange?.(enabled)}
              />
              <Section title="PRESET">
                <SearchPicker label="NPC / CREATURE PRESET" type="NPC_" value={draft.presetFormId} onPick={applyPreset} disabled={!hasCatalog} testID="fo3-preset-npc" remoteSearch={remoteSearch} />
                <SearchPicker label="CREATURE PRESET" type="CREA" value={draft.presetFormId} onPick={applyPreset} disabled={!hasCatalog} testID="fo3-preset-crea" remoteSearch={remoteSearch} />
              </Section>
              <Section title="BODY">
                <ChoiceRow
                  label="RACE / SKIN"
                  testID="fo3-race"
                  value={draft.raceKey ?? character.race}
                  options={FO3_RACE_KEYS.map(key => ({ key, label: key }))}
                  onPick={key => update({ raceKey: key, raceFormId: fo3RaceRecordForKey(library.index, key)?.formId })}
                />
                <ChoiceRow
                  label="BODY MODEL"
                  testID="fo3-model-gender"
                  value={draft.modelGender ?? 'male'}
                  options={[{ key: 'male', label: 'Male' }, { key: 'female', label: 'Female' }]}
                  onPick={modelGender => update({ modelGender: modelGender as 'male' | 'female' })}
                />
                <ChoiceRow
                  label="SKIN TONE"
                  testID="fo3-skin"
                  value={draft.skinTone}
                  options={SKIN_TONES.map(tone => ({ key: tone, label: tone, swatch: tone }))}
                  onPick={tone => update({ skinTone: tone })}
                />
              </Section>
              <Section title="APPEARANCE">
                <SearchPicker label="HAIR" type="HAIR" value={draft.hairFormId} disabled={!hasCatalog || !humanoid} testID="fo3-hair" remoteSearch={remoteSearch}
                  onPick={record => update({ hairFormId: record?.formId })} />
                <SearchPicker label="HEAD PART" type="HDPT" value={draft.headPartFormIds?.[0]} disabled={!hasCatalog || !humanoid} testID="fo3-headpart" remoteSearch={remoteSearch}
                  onPick={record => update({ headPartFormIds: record ? [record.formId] : undefined })} />
                <ChoiceRow
                  label="HAIR COLOUR"
                  testID="fo3-haircolor"
                  value={draft.hairColor === undefined ? undefined : String(draft.hairColor)}
                  options={HAIR_COLORS.map(color => ({ key: String(color), label: String(color), swatch: `#${color.toString(16).padStart(6, '0')}` }))}
                  onPick={color => update({ hairColor: Number(color) })}
                />
              </Section>
              <Section title="GEAR">
                <SearchPicker label="ARMOR" type="ARMO" value={draft.armorFormId} disabled={!hasCatalog || !humanoid} testID="fo3-armor" remoteSearch={remoteSearch}
                  filter={record => ((record.bipedFlags ?? 0) & 0x4) !== 0}
                  onPick={record => update({ armorFormId: record?.formId })} />
                <SearchPicker label="HEADGEAR" type="ARMO" value={draft.headgearFormId} disabled={!hasCatalog || !humanoid} testID="fo3-headgear" remoteSearch={remoteSearch}
                  filter={record => ((record.bipedFlags ?? 0) & 0x3) !== 0}
                  onPick={record => update({ headgearFormId: record?.formId })} />
                <SearchPicker label="WEAPON" type="WEAP" value={draft.weaponFormId} disabled={!hasCatalog || !humanoid} testID="fo3-weapon" remoteSearch={remoteSearch}
                  onPick={record => update({ weaponFormId: record?.formId })} />
              </Section>
              <Section title="IDLE">
                {hasFiles ? (
                  <ChoiceRow
                    label="NON-AIMING IDLE"
                    testID="fo3-idle"
                    value={draft.idle ?? ''}
                    options={[{ key: '', label: 'Default' }, ...idles.slice(0, 60).map(path => ({ key: path, label: path.split('\\').pop() ?? path }))]}
                    onPick={path => update({ idle: path || undefined })}
                  />
                ) : remoteSearch ? (
                  <View style={{ gap: 4 }}>
                    <Text style={{ color: colors.mutedForeground, fontSize: 9, fontWeight: '800', letterSpacing: 0.6 }}>NON-AIMING IDLE PATH</Text>
                    <TextInput
                      testID="fo3-idle-path"
                      value={draft.idle ?? ''}
                      onChangeText={path => update({ idle: path || undefined })}
                      placeholder="meshes\\characters\\_male\\..."
                      placeholderTextColor={colors.mutedForeground}
                      style={{ color: colors.text, padding: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 7, fontSize: 10 }}
                    />
                  </View>
                ) : (
                  <ChoiceRow
                    label="NON-AIMING IDLE"
                    testID="fo3-idle"
                    value={draft.idle ?? ''}
                    options={[{ key: '', label: 'Default' }]}
                    onPick={path => update({ idle: path || undefined })}
                  />
                )}
              </Section>
              <Section title="NIF LOAD DIAGNOSTICS">
                <Text style={{ color: colors.mutedForeground, fontSize: 9, lineHeight: 13 }}>
                  {nifDiagnostic
                    ? `${nifDiagnostic.assets.length} resolved or attempted NIF assets · captured ${new Date(nifDiagnostic.generatedAt).toLocaleString()}`
                    : 'No NIF load report for this character yet. Open this creator after local assets load to capture a report.'}
                </Text>
                {nifDiagnostic ? (
                  <ScrollView nestedScrollEnabled style={{ maxHeight: 220, borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.background }}>
                    <Text selectable style={{ color: colors.text, fontSize: 9, lineHeight: 13, padding: 8, fontFamily: 'monospace' }}>
                      {formatFo3NifDiagnostic(nifDiagnostic)}
                    </Text>
                  </ScrollView>
                ) : null}
                <TouchableOpacity
                  testID="fo3-copy-nif-diagnostic"
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !nifDiagnostic }}
                  disabled={!nifDiagnostic}
                  onPress={() => { void copyNifDiagnostic(); }}
                  style={{
                    alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 8, borderRadius: 7,
                    borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.card, opacity: nifDiagnostic ? 1 : 0.5,
                  }}
                >
                  <Text style={{ color: colors.primary, fontSize: 10, fontWeight: '800' }}>COPY NIF DIAGNOSTIC</Text>
                </TouchableOpacity>
                {diagnosticCopyMessage ? <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>{diagnosticCopyMessage}</Text> : null}
              </Section>
              <Row>
                <Btn label="Save" testID="fo3-creator-save" onPress={() => { onSave(Object.keys(draft).length ? draft : undefined); onClose(); }} />
                <Btn label="Reset to 2D standee" testID="fo3-creator-reset" onPress={() => { onSave(undefined); onClose(); }} />
              </Row>
            </ScrollView>
          </View>
        </View>
      </View>
    </Modal>
  );
}
