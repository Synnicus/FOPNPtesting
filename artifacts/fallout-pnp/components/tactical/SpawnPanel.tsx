import React, { useState } from 'react';
import { View } from 'react-native';
import { LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedTouchableOpacity as Touch } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import type { Character, RaceType, VehicleProfile } from '@/context/types';
import { boardPlacementBlocker, makeBoardToken, type BoardCell, type TacticalBoard } from '@/data/tacticalBoard';
import { spawnVehicleCharacter, vehicleBoardFootprint } from '@/data/vehicles';
import { PLAYABLE_RACES } from '@/data/races';
import { createVehiclePilotCharacter } from '@/data/vehiclePilots';
import { Btn, Label, Note, NumInput, Row, Section } from './ui';
import { tr } from './i18n';
import { assignCrewExclusive } from './crew';

const newId = (p: string) => `${p}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const pilotRaceOptions = PLAYABLE_RACES.filter(race => race.id !== 'customRace');

export default function SpawnPanel(props: {
  board: TacticalBoard; characters: readonly Character[]; vehicles: readonly VehicleProfile[]; spawnCell: BoardCell;
  addCharacter: (c: Character) => void; updateCharacter: (c: Character) => void;
  update: (fn: (b: TacticalBoard) => TacticalBoard) => void; onSelect: (id: string) => void;
}) {
  const c = useColors();
  const [pending, setPending] = useState<Character | null>(null);
  const [q, setQ] = useState('');
  const [pilotName, setPilotName] = useState('');
  const [pilotRace, setPilotRace] = useState<Exclude<RaceType, 'customRace'>>('human');
  const [pilotSkill, setPilotSkill] = useState(50);
  const [newPilotOpen, setNewPilotOpen] = useState(false);
  const [raceDropdownOpen, setRaceDropdownOpen] = useState(false);
  const [pilotError, setPilotError] = useState('');
  const [spawnErr, setSpawnErr] = useState('');
  const onBoard = new Set(props.board.tokens.map(t => t.characterId));
  const addToken = (id: string, vehicle: boolean, profile?: VehicleProfile) => {
    const footprint = profile ? vehicleBoardFootprint(profile) : undefined;
    const token = makeBoardToken(id, props.spawnCell, vehicle, footprint);
    const blocker = boardPlacementBlocker(token, props.board);
    if (blocker) {
      setSpawnErr(`Placement is blocked by ${blocker.name}.`);
      return false;
    }
    props.update(b => ({ ...b, tokens: [...b.tokens, token] }));
    setSpawnErr('');
    props.onSelect(id);
    return true;
  };
  const spawn = (v: VehicleProfile) => {
    const ch = spawnVehicleCharacter(v, newId('veh'));
    if (!addToken(ch.id, true, v)) return;
    props.addCharacter(ch);
    setPending(ch);
    setPilotName(`${v.name} Pilot`);
    setPilotRace('human');
    setPilotSkill(50);
    setNewPilotOpen(false);
    setRaceDropdownOpen(false);
    setPilotError('');
  };
  const crewPilot = (pilotId?: string) => {
    if (pending && pilotId) {
      assignCrewExclusive({ characters: [...props.characters.filter(x => x.id !== pending.id), pending], vehicleId: pending.id, role: 'pilotCharacterId', crewId: pilotId, updateCharacter: props.updateCharacter, updateBoard: props.update });
    }
    setPending(null);
    setNewPilotOpen(false);
    setRaceDropdownOpen(false);
    setPilotError('');
  };
  const createPilot = () => {
    if (!pending) return;
    try {
      const pilot = createVehiclePilotCharacter({
        id: newId('pilot'),
        name: pilotName,
        race: pilotRace,
        drivingSkill: pilotSkill,
      });
      props.addCharacter(pilot);
      assignCrewExclusive({
        characters: [...props.characters.filter(character => character.id !== pending.id), pending],
        vehicleId: pending.id,
        role: 'pilotCharacterId',
        crewId: pilot.id,
        updateCharacter: props.updateCharacter,
        updateBoard: props.update,
      });
      setPending(null);
      setNewPilotOpen(false);
      setRaceDropdownOpen(false);
      setPilotError('');
    } catch (error) {
      setPilotError(error instanceof Error ? error.message : 'Could not create pilot.');
    }
  };
  const availableVehicleCharacters = props.characters.filter(
    (character): character is Character & { vehicle: VehicleProfile } =>
      !!character.vehicle && !character.inStorage && !onBoard.has(character.id),
  );
  const vehs = props.vehicles.filter(v => v.name.toLowerCase().includes(q.toLowerCase()));
  const crewCandidates = props.characters.filter(x => !x.vehicle && !x.inStorage && !x.combatDevice);
  const selectedPilotRace = pilotRaceOptions.find(race => race.id === pilotRace) ?? pilotRaceOptions[0];
  return (
    <View style={{ gap: 8 }}>
      {pending ? (
        <View testID="vehicle-pilot-assignment-popup">
          <Section title={tr('PILOT FOR {0}', pending.name.toUpperCase())}>
            {newPilotOpen ? (
              <>
                <Note>Set up a new pilot for this vehicle, or go back to choose an existing character.</Note>
                <TextInput
                  value={pilotName}
                  onChangeText={setPilotName}
                  placeholder="Pilot name"
                  accessibilityLabel="Pilot name"
                  style={{ color: c.text, borderWidth: 1, borderColor: c.border, borderRadius: 7, padding: 8, backgroundColor: c.background }}
                />
                <View style={{ gap: 5 }}>
                  <Label>RACE</Label>
                  <Btn
                    compact
                    icon={raceDropdownOpen ? 'chevron-up' : 'chevron-down'}
                    label={selectedPilotRace?.name ?? 'Human'}
                    a11y="Pilot race"
                    onPress={() => setRaceDropdownOpen(open => !open)}
                  />
                  {raceDropdownOpen ? (
                    <View testID="vehicle-pilot-race-dropdown" style={{ gap: 4, padding: 6, borderWidth: 1, borderColor: c.border, borderRadius: 7, backgroundColor: c.background }}>
                      {pilotRaceOptions.map(race => (
                        <Touch
                          key={race.id}
                          accessibilityRole="button"
                          accessibilityState={{ selected: race.id === pilotRace }}
                          onPress={() => {
                            setPilotRace(race.id as Exclude<RaceType, 'customRace'>);
                            setRaceDropdownOpen(false);
                          }}
                          style={{
                            minHeight: 34,
                            justifyContent: 'center',
                            paddingHorizontal: 10,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: race.id === pilotRace ? c.primary : c.border,
                            backgroundColor: race.id === pilotRace ? c.primary + '22' : c.card,
                          }}
                        >
                          <Text style={{ color: c.text, fontSize: 12, fontWeight: '700' }}>{race.name}</Text>
                        </Touch>
                      ))}
                    </View>
                  ) : null}
                </View>
                <NumInput label="DRIVING SKILL 1-200" value={pilotSkill} onChange={setPilotSkill} width={120} />
                {pilotError ? <Note tone="error">{pilotError}</Note> : null}
                <Row>
                  <Btn icon="user-plus" active label="CREATE & ASSIGN" onPress={createPilot} />
                  <Btn icon="arrow-left" label="BACK" onPress={() => {
                    setNewPilotOpen(false);
                    setRaceDropdownOpen(false);
                    setPilotError('');
                  }} />
                </Row>
              </>
            ) : (
              <>
                <Note>Choose an existing character as pilot, create a new one, or leave the vehicle unassigned for GM placement.</Note>
                <Row>
                  <Btn icon="user-x" label="UNASSIGNED / GM PLACEMENT" onPress={() => crewPilot(undefined)} />
                  <Btn icon="user-plus" label="CREATE NEW PILOT" onPress={() => {
                    setNewPilotOpen(true);
                    setPilotError('');
                  }} />
                  {crewCandidates.map(pilot => <Btn key={pilot.id} compact portrait={pilot} label={pilot.name} onPress={() => crewPilot(pilot.id)} />)}
                </Row>
                {!crewCandidates.length ? <Note>No existing characters are available as pilots.</Note> : null}
              </>
            )}
          </Section>
        </View>
      ) : (
        <>
          <Section title={tr('PLACE VEHICLES')}>
            <Note>{tr('Tap a vehicle below to add it at the map center. Drag it to a starting hex; drag empty map space to pan.')}</Note>
            {availableVehicleCharacters.length ? (
              <Row>
                {availableVehicleCharacters.map(vehicle => (
                  <Btn key={vehicle.id} compact portrait={vehicle} portraitVehicle icon="car" label={vehicle.name}
                    onPress={() => addToken(vehicle.id, true, vehicle.vehicle)} />
                ))}
              </Row>
            ) : <Note>{tr('No existing vehicles are available to place.')}</Note>}
            {spawnErr ? <Note tone="error">{spawnErr}</Note> : null}
          </Section>
          <Section title="VEHICLE LIBRARY">
            <TextInput value={q} onChangeText={setQ} placeholder="Search vehicles" accessibilityLabel="Search vehicles"
              style={{ color: c.text, borderWidth: 1, borderColor: c.border, borderRadius: 7, padding: 8, backgroundColor: c.background }} />
            <Row>{vehs.map(v => <Btn key={v.id} compact portraitImageUri={v.portrait} portraitVehicle icon="truck" label={v.name} onPress={() => spawn(v)} />)}</Row>
            {!vehs.length ? <Text style={{ color: c.mutedForeground }}>No vehicles match.</Text> : null}
          </Section>
        </>
      )}
    </View>
  );
}
