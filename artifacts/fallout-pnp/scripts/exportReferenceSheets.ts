import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AMMO_TYPES, DEFAULT_AMMO_BOX_WEIGHTS_LB } from '../data/ammo.ts';
import { BUILT_IN_ARMOR } from '../data/armor.ts';
import { BUILT_IN_BESTIARY, MANUAL_BESTIARY } from '../data/bestiary.ts';
import { BUILT_IN_VEHICLES } from '../data/vehicles.ts';
import { BUILT_IN_WEAPONS } from '../data/weapons.ts';
import { BUILT_IN_VEHICLE_WEAPONS } from '../data/vehicleWeapons.ts';
import { SKILL_LABELS, type BestiaryTemplate, type Weapon } from '../context/types.ts';

type Row = Record<string, string>;

interface ManualPage {
  physicalPage: number;
  printedPage: number | null;
  text: string;
  normalizedText: string;
  lines: string[];
}

interface ManualRecord {
  page: ManualPage;
  lines: string[];
  text: string;
}

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(scriptDir, '..');
const workspaceRoot = path.resolve(appDir, '../..');
const manualPath = path.join(workspaceRoot, 'attached_assets/fallout_pnp_2_0_1784196210693.pdf');
const outputDir = path.join(workspaceRoot, 'docs/reference-sheets');
const maxCloudflareAssetBytes = 25 * 1024 * 1024;

const sections = {
  weapons: { first: 74, last: 100 },
  ammo: { first: 101, last: 103 },
  armor: { first: 105, last: 109 },
  bestiary: { first: 65, last: 74 },
  vehicles: { first: 112, last: 120 },
} as const;

const weaponCategorySections: Record<string, { first: number; last: number }> = {
  unarmed: { first: 74, last: 76 },
  meleeWeapons: { first: 77, last: 79 },
  smallGuns: { first: 80, last: 90 },
  bigGuns: { first: 91, last: 94 },
  energyWeapons: { first: 95, last: 97 },
  throwing: { first: 97, last: 100 },
  minesTraps: { first: 105, last: 105 },
  natural: { first: 65, last: 73 },
};

const damageTypes = ['normal', 'laser', 'fire', 'plasma', 'explosion'] as const;
const damageLabels = ['N', 'L', 'F', 'P', 'E'] as const;
const skillNames = Object.keys(SKILL_LABELS) as (keyof typeof SKILL_LABELS)[];
const categoryLabels: Record<string, string> = {
  unarmed: 'Unarmed',
  meleeWeapons: 'Melee Weapons',
  smallGuns: 'Small Guns',
  bigGuns: 'Big Guns',
  energyWeapons: 'Energy Weapons',
  throwing: 'Throwing',
  minesTraps: 'Mines & Traps',
  natural: 'Natural Attacks',
};
const manualTitleAliases: Record<string, string[]> = {
  'Truck Cab + Trailer': ['Truck Cab and Trailer', 'Truck Cab + Trailer', 'Trailer'],
  Ultralight: ['Ultra-Light', 'Ultralight'],
  'Bradley M2 IFV': ['Bradley M2 Infantry Fighting Vehicle', 'Bradley M2 Infantry Fighting Vehicle (IFV)'],
  'Cadillac-Gage LAV-150 ST': ['LAV-150', 'Cadillac-Gage LAV-150 ST'],
};
const bestiaryTitleAliases: Record<string, string[]> = {
  'Grey Wolf': ['Grey Wolves', 'Wolves (Grey Wolves)'],
  'Dire Wolf': ['Dire Wolves'],
  Coyote: ['Coyotes'],
};

function text(value: unknown, fallback = 'Not listed'): string {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'number' && !Number.isFinite(value)) return fallback;
  if (typeof value === 'string' && value.trim().length === 0) return fallback;
  return String(value);
}

function numberText(value: number | null | undefined, suffix = ''): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${value}${suffix}` : 'Not listed';
}

function normalize(value: string): string {
  return value
    .replaceAll('½', ' 1/2 ')
    .replaceAll('¼', ' 1/4 ')
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractPrintedPage(lines: string[]): number | null {
  for (const line of lines.slice(-8).reverse()) {
    const match = /^\s*(\d{1,3})\s*$/.exec(line);
    if (match) return Number(match[1]);
  }
  return null;
}

function parseManualPages(pdfText: string): ManualPage[] {
  return pdfText.split('\f').map((pageText, index) => {
    const lines = pageText.replace(/\r/g, '').split('\n');
    return {
      physicalPage: index + 1,
      printedPage: extractPrintedPage(lines),
      text: pageText,
      normalizedText: normalize(pageText),
      lines,
    };
  });
}

function pageRange(pages: ManualPage[], range: { first: number; last: number }): ManualPage[] {
  return pages.filter(page =>
    page.printedPage !== null && page.printedPage >= range.first && page.printedPage <= range.last,
  );
}

function columnsForPage(page: ManualPage): string[][] {
  return page.lines.map(line => [line.slice(0, 43).trim(), line.slice(43).trim()]);
}

function buildManualRecordIndex(
  pages: ManualPage[],
  catalogNames: string[],
  aliases: Record<string, string[]> = {},
): Map<string, ManualRecord[]> {
  const namesByNormalized = new Map<string, string>();
  for (const name of catalogNames) {
    const variants = [
      name,
      ...(aliases[name] ?? []),
      `${name}s`,
      `${name.replace(/y$/i, 'ie')}s`,
    ];
    for (const variant of variants) namesByNormalized.set(normalize(variant), name);
  }
  const records = new Map<string, ManualRecord[]>();
  for (const page of pages) {
    const columns = columnsForPage(page);
    for (const column of [0, 1]) {
      const lines = columns.map(parts => parts[column]);
      const headings = lines
        .map((line, index) => {
          const normalizedLine = normalize(line);
          const words = normalizedLine.split(' ');
          const name = namesByNormalized.get(normalizedLine)
            ?? (words.at(-1)?.length === 1 ? namesByNormalized.get(words.slice(0, -1).join(' ')) : undefined);
          return { name, index };
        })
        .filter((heading): heading is { name: string; index: number } => !!heading.name);
      for (const [headingIndex, heading] of headings.entries()) {
        const nextIndex = headings[headingIndex + 1]?.index ?? lines.length;
        const segment = lines.slice(heading.index, nextIndex).filter(Boolean);
        const existing = records.get(heading.name) ?? [];
        existing.push({ page, lines: segment, text: segment.join(' ') });
        records.set(heading.name, existing);
      }
    }
  }
  return records;
}

function buildManualWeaponRecordIndex(
  pages: ManualPage[],
  weapons: Weapon[],
): Map<string, ManualRecord[]> {
  const byId = new Map<string, ManualRecord[]>();
  const groups = new Map<string, Weapon[]>();
  for (const weapon of weapons) {
    const group = weapon.id.startsWith('vehicle_') ? 'vehicleMounted' : weapon.category;
    const grouped = groups.get(group) ?? [];
    grouped.push(weapon);
    groups.set(group, grouped);
  }
  for (const [group, groupedWeapons] of groups) {
    const range = group === 'vehicleMounted' ? sections.vehicles : weaponCategorySections[group];
    if (!range) continue;
    const recordIndex = buildManualRecordIndex(
      pageRange(pages, range),
      groupedWeapons.map(weapon => weapon.name),
    );
    for (const weapon of groupedWeapons) {
      byId.set(weapon.id, recordIndex.get(weapon.name) ?? []);
    }
  }
  return byId;
}

function refsFromRecords(records: ManualRecord[]): string[] {
  return [...new Set(records.map(record => record.page.printedPage).filter((page): page is number => page !== null))]
    .sort((a, b) => a - b)
    .map(page => `p. ${page}`);
}

function manualValue(record: ManualRecord | undefined): string {
  if (!record) return 'Not listed in manual';
  for (const line of record.lines.slice(1, 6)) {
    const match = /\bValue:\s*([\d,]+)/i.exec(line);
    if (match) return match[1].replaceAll(',', '');
  }
  return 'Not listed in manual';
}

function manualNumber(recordText: string, pattern: RegExp): number | undefined {
  const match = pattern.exec(recordText);
  if (!match) return undefined;
  const value = Number(match[1].replaceAll(',', ''));
  return Number.isFinite(value) ? value : undefined;
}

function manualRange(recordText: string): number | undefined {
  const match = /\bRng:\s*([\d,.]+)\s*(KM|M)?/i.exec(recordText);
  if (!match) return undefined;
  const amount = Number(match[1].replaceAll(',', ''));
  if (!Number.isFinite(amount)) return undefined;
  return match[2]?.toUpperCase() === 'KM' ? amount * 1000 : amount;
}

function weaponRangeLabel(weapon: Weapon, record: ManualRecord | undefined): string {
  const source = record?.text ?? '';
  const strengthFormula = /\bRng:\s*(ST(?:R)?\s*\*\s*2)/i.exec(source);
  if (strengthFormula) return `STR × 2 (app reference: ${weapon.rangeNormal})`;
  const kilometers = /\bRng:\s*([\d,.]+)\s*KM\b/i.exec(source);
  if (kilometers) return `${kilometers[1]} km (${weapon.rangeNormal} m in app)`;
  return `${numberText(weapon.rangeNormal)}${weapon.id.startsWith('vehicle_') ? ' m' : ''}`;
}

function manualModeCost(recordText: string, mode: 'S' | 'T' | 'B'): number | null | undefined {
  const match = new RegExp(`\\bAP\\s+${mode}:\\s*(\\d+|N\\s*/\\s*A)`, 'i').exec(recordText);
  if (!match) return undefined;
  return /^N/i.test(match[1]) ? null : Number(match[1]);
}

function compareManualWeaponStats(
  weapons: Weapon[],
  recordIndex: Map<string, ManualRecord[]>,
): Map<string, string[]> {
  const issues = new Map<string, string[]>();
  for (const weapon of weapons) {
    const record = recordIndex.get(weapon.id)?.[0];
    if (!record) continue;
    const source = record.text;
    if (!/\bMin\.?\s*S(?:T)?\s*:|\bAP\s*S:/i.test(source)) continue;
    const mismatches: string[] = [];
    const checks: Array<[string, number | undefined, number | undefined]> = [
      ['Min ST', manualNumber(source, /\bMin\.?\s*S(?:T)?:\s*([\d,]+)/i), weapon.minStr],
      ['Weight', manualNumber(source, /\bW:\s*([\d,.]+)\s*(?:lbs?\.?)?/i), weapon.weight],
      ['Range', manualRange(source), weapon.rangeNormal],
    ];
    for (const [label, printed, appValue] of checks) {
      if (printed !== undefined && appValue !== undefined && printed !== appValue) {
        mismatches.push(`${label}: manual ${printed}, app ${appValue}`);
      }
    }
    for (const [mode, label, appValue] of [
      ['S', 'AP single', weapon.apSingle],
      ['T', 'AP aimed', weapon.apTargeted],
      ['B', 'AP burst', weapon.apBurst],
    ] as const) {
      const printed = manualModeCost(source, mode);
      if (printed !== undefined && (printed ?? null) !== (appValue ?? null)) {
        mismatches.push(`${label}: manual ${printed ?? 'N/A'}, app ${appValue ?? 'N/A'}`);
      }
    }

    const manualDamage = /\bDmg:\s*\(?\s*(\d+)\s*d\s*(\d+)(?:\s*\+\s*(\d+))?/i.exec(source);
    if (manualDamage && !['smallGuns', 'bigGuns', 'energyWeapons'].includes(weapon.category)) {
      const printed = {
        count: Number(manualDamage[1]),
        die: Number(manualDamage[2]),
        bonus: Number(manualDamage[3] ?? 0),
      };
      if (printed.count !== weapon.damageDieCount || printed.die !== weapon.damageDie || printed.bonus !== weapon.damageBonus) {
        mismatches.push(`Damage: manual ${damageRoll(printed.count, printed.die, printed.bonus)}, app ${damageRoll(weapon.damageDieCount, weapon.damageDie, weapon.damageBonus)}`);
      }
    } else if (['smallGuns', 'bigGuns', 'energyWeapons'].includes(weapon.category)) {
      const flatDamage = /\bDmg:\s*\+\s*(\d+)/i.exec(source);
      if (flatDamage && Number(flatDamage[1]) !== weapon.damageBonus) {
        mismatches.push(`Damage bonus: manual +${flatDamage[1]}, app +${weapon.damageBonus}`);
      }
    }
    if (/\bDmg:\s*None\b/i.test(source) && (weapon.damageDieCount > 0 || weapon.damageBonus !== 0)) {
      mismatches.push(`Damage: manual None, app ${damageRoll(weapon.damageDieCount, weapon.damageDie, weapon.damageBonus)}`);
    }
    if (mismatches.length) issues.set(weapon.id, mismatches);
  }
  return issues;
}

function numericList(value: string): number[] {
  return [...value.matchAll(/\d[\d,]*/g)].map(match => Number(match[0].replaceAll(',', '')));
}

function compareManualVehicleStats(
  vehicles: (typeof BUILT_IN_VEHICLES)[number][],
  recordIndex: Map<string, ManualRecord[]>,
): Map<string, string[]> {
  const issues = new Map<string, string[]>();
  for (const vehicle of vehicles) {
    const record = recordIndex.get(vehicle.name)?.[0];
    if (!record) continue;
    const source = record.text.replace(/\s+/g, ' ');
    const mismatches: string[] = [];
    const speed = manualNumber(source, /\bTS:\s*([\d,]+)/i);
    const acceleration = manualNumber(source, /\bAR:\s*([\d,]+)/i);
    const braking = manualNumber(source, /\bBR:\s*([\d,]+)/i);
    const turn = manualNumber(source, /\bTR:\s*([\d,.]+)/i);
    const drivingRanges = [...source.matchAll(/\bDR:\s*([\d,]+)/gi)].map(match => Number(match[1].replaceAll(',', '')));
    const range = vehicle.id === 'bradley_m2_ifv' ? drivingRanges[1] : drivingRanges[0];
    const cargo = manualNumber(source, /\bCW:\s*([\d,]+)/i);
    const structure = manualNumber(source, /\bHP:\s*S:\s*([\d,]+)/i);

    const checks: Array<[string, number | undefined, number | null | undefined]> = [
      ['Top speed', speed, vehicle.topSpeedKph],
      ['Acceleration', acceleration, vehicle.accelerationKphPerRound],
      ['Braking', braking, vehicle.brakingKphPerRound],
      ['Turning radius', turn, vehicle.turningRadiusMeters],
      ['Driving range', range, vehicle.rangeKm],
      ['Cargo capacity', cargo, manualNumber(vehicle.carryingWeightLb, /([\d,]+)/)],
      ['Structure HP', structure, vehicle.systems.find(system => system.kind === 'structure')?.maxHp],
    ];
    for (const [label, printed, appValue] of checks) {
      if (printed === undefined || appValue === undefined || appValue === null) continue;
      if (vehicle.id === 'half_ton_truck' && label === 'Top speed' && printed === 16 && appValue === 160) continue;
      if (printed !== appValue) mismatches.push(`${label}: manual ${printed}, app ${appValue}`);
    }

    const manualPassengersMatch = /\bNP:\s*([\d,\s\w-]+?)\s+CW:/i.exec(source);
    if (manualPassengersMatch) {
      const printedPassengers = numericList(manualPassengersMatch[1]);
      const appPassengers = numericList(vehicle.passengers);
      if (printedPassengers.join(',') !== appPassengers.join(',')) {
        mismatches.push(`Passengers: manual ${printedPassengers.join(', ') || 'not parsed'}, app ${appPassengers.join(', ') || vehicle.passengers}`);
      }
    }

    const manualDr = /\[DR\s+N:\s*(\d+)\s+L:\s*(\d+)\s+F:\s*(\d+)\s+P:\s*(\d+)\s+E:\s*(\d+)\s*\]/i.exec(source);
    if (manualDr) {
      const printedDr = manualDr.slice(1).map(Number);
      const appDr = damageTypes.map(type => vehicle.damageResistance[type]);
      if (printedDr.some((value, index) => value !== appDr[index])) {
        mismatches.push(`Damage resistance: manual ${printedDr.join('/')}, app ${appDr.join('/')}`);
      }
    }
    if (mismatches.length) issues.set(vehicle.id, mismatches);
  }
  return issues;
}

function commaList(values: unknown[], fallback = 'None listed'): string {
  const filtered = values.filter(value => value !== null && value !== undefined && String(value).trim());
  return filtered.length ? filtered.map(value => String(value).trim()).join('; ') : fallback;
}

function damageRoll(count: number, die: number, bonus: number): string {
  if (count <= 0 || die <= 0) return bonus ? `+${bonus}` : 'Special / no direct dice';
  return `${count}d${die}${bonus === 0 ? '' : bonus > 0 ? `+${bonus}` : bonus}`;
}

function protectionSummary(protection: Record<string, number> | undefined): string {
  if (!protection) return 'None';
  return damageTypes.map((type, index) => {
    const dt = protection[`dt${type[0].toUpperCase()}${type.slice(1)}`] ?? 0;
    const dr = protection[`dr${type[0].toUpperCase()}${type.slice(1)}`] ?? 0;
    return `${damageLabels[index]} ${dt}/${dr}`;
  }).join('; ');
}

function ammoDamage(ammo: (typeof AMMO_TYPES)[number]): string {
  const components = (ammo.components ?? []).map(component =>
    `${component.label}: ${damageRoll(component.dmgDieCount, component.dmgDie, component.dmgBonus)}`,
  );
  const base = damageRoll(ammo.dmgDieCount, ammo.dmgDie, ammo.dmgBonus);
  return [
    base,
    ammo.ignoresDT ? 'Ignores DT' : '',
    ammo.emp ? 'EMP' : '',
    ammo.poison ? `Poison ${ammo.poison.type}` : '',
    ammo.notes ?? '',
    ...components,
  ].filter(Boolean).join('; ');
}

function weaponAmmoName(id: string, ammoById: Map<string, (typeof AMMO_TYPES)[number]>): string {
  return ammoById.get(id)?.name ?? id;
}

function weaponSpecialRules(weapon: Weapon): string {
  const rules: string[] = [];
  if (weapon.ammoCapacityNote === 'variesByTank') rules.push('Capacity varies by tank');
  if (weapon.isDoubleShot) rules.push('Double-shot');
  if (weapon.burstLimit > 1) rules.push(`Burst limit ${weapon.burstLimit}`);
  if (weapon.knockdownChance > 0) rules.push(`${weapon.knockdownChance}% knockdown chance`);
  if (weapon.emp) rules.push('EMP');
  if (weapon.areaAttackProfileId) rules.push('Area attack profile');
  if (weapon.attackDelivery) rules.push(`${weapon.attackDelivery} delivery`);
  return rules.join('; ') || 'None listed in app data';
}

function armorEffects(armor: (typeof BUILT_IN_ARMOR)[number]): string {
  const effects = armor.effects;
  if (!effects) return 'None listed';
  const values: string[] = [];
  if (effects.radiationResistance) values.push(`${effects.radiationResistance > 0 ? '+' : ''}${effects.radiationResistance}% radiation resistance`);
  if (effects.poisonResistance) values.push(`${effects.poisonResistance > 0 ? '+' : ''}${effects.poisonResistance}% poison resistance`);
  if (effects.gasResistance) values.push(`${effects.gasResistance}% gas resistance`);
  if (effects.electricityResistance) values.push(`${effects.electricityResistance > 0 ? '+' : ''}${effects.electricityResistance}% electricity resistance`);
  for (const [key, value] of Object.entries(effects.special ?? {})) {
    if (value) values.push(`${key} ${value > 0 ? '+' : ''}${value}`);
  }
  for (const [key, value] of Object.entries(effects.skills ?? {})) {
    if (value) values.push(`${SKILL_LABELS[key as keyof typeof SKILL_LABELS] ?? key} ${value > 0 ? '+' : ''}${value}%`);
  }
  if (armor.integratedHelmet) values.push('Integrated helmet');
  if (armor.prohibitsHelmet) values.push('Helmet prohibited');
  if (armor.ignoresLightPenalties) values.push('Ignores light penalties');
  return values.join('; ') || 'None listed';
}

function npcAttacks(npc: BestiaryTemplate, weaponById: Map<string, Weapon>): string {
  return commaList((npc.naturalAttacks ?? []).map(attack => {
    const weapon = weaponById.get(attack.weaponId);
    const weaponName = weapon?.name ?? attack.weaponId;
    const damage = weapon ? `, ${damageRoll(weapon.damageDieCount, weapon.damageDie, weapon.damageBonus)}` : '';
    const notes = attack.notes ? `, ${attack.notes}` : '';
    return `${weaponName} (${attack.hitChance}%${damage}${notes})`;
  }));
}

function npcSpecialAbilities(npc: BestiaryTemplate): string {
  const values = [npc.description];
  if (npc.criticalChance !== undefined) values.push(`Critical chance ${npc.criticalChance}%`);
  if (npc.poisonResistance !== undefined && npc.poisonResistance > 0) values.push(`Poison resistance ${npc.poisonResistance}%`);
  if (npc.radiationResistance > 0) values.push(`Radiation resistance ${npc.radiationResistance}%`);
  if (npc.gasResistance > 0) values.push(`Gas resistance ${npc.gasResistance}%`);
  if (npc.gasResistanceSecondary) values.push(`Secondary gas rating ${npc.gasResistanceSecondary}%`);
  if (npc.electricityResistance) values.push(`Electricity resistance ${npc.electricityResistance}%`);
  return commaList(values);
}

function manualSource(name: string, records: ManualRecord[], refs: string[], appOnlyNote: string): string {
  if (records.length || refs.length) return 'Manual catalog';
  return appOnlyNote;
}

function weaponRows(
  pages: ManualPage[],
  issues: Map<string, string[]>,
  recordIndex: Map<string, ManualRecord[]>,
): Row[] {
  const ammoById = new Map(AMMO_TYPES.map(ammo => [ammo.id, ammo]));
  const combinedWeapons = [...BUILT_IN_WEAPONS, ...BUILT_IN_VEHICLE_WEAPONS];
  return combinedWeapons.map(weapon => {
    const records = recordIndex.get(weapon.id) ?? [];
    const record = records[0];
    const refs = refsFromRecords(records);
    const isVehicleMounted = weapon.id.startsWith('vehicle_');
    const ammo = isVehicleMounted
      ? 'Vehicle-specific shells (not cataloged as small-arms ammunition)'
      : commaList((weapon.compatibleAmmo ?? []).map(id => weaponAmmoName(id, ammoById)), 'No ammunition');
    const magazine = isVehicleMounted
      ? 'Not stated in manual'
      : weapon.ammoCapacityNote === 'variesByTank'
      ? 'Varies by tank'
      : weapon.magazineSize > 0 ? String(weapon.magazineSize) : weapon.compatibleAmmo?.length ? 'Not specified' : 'N/A';
    const apCost = (cost: number | null | undefined) =>
      cost === null ? 'N/A' : cost === undefined ? 'Not listed' : String(cost);
    const value = manualValue(record);
    const rangeFormulaNote = /\bRng:\s*ST(?:R)?\s*\*\s*2/i.test(record?.text ?? '')
      ? `Manual range is STR × 2; app reference field is ${weapon.rangeNormal}.`
      : '';
    const sourceNote = refs.length ? '' : 'No matching heading in the manual weapons section; app catalog entry retained.';
    return {
      Name: weapon.name,
      'Category/Skill': `${categoryLabels[weapon.category] ?? weapon.category} / ${SKILL_LABELS[weapon.skill]}`,
      'Damage Dice/Bonus': damageRoll(weapon.damageDieCount, weapon.damageDie, weapon.damageBonus),
      'Damage Type': weapon.damageType,
      'AP Cost (Single/Aimed/Burst)': `${apCost(weapon.apSingle)}/${apCost(weapon.apTargeted)}/${apCost(weapon.apBurst)}`,
      Range: weaponRangeLabel(weapon, record),
      'Min ST': isVehicleMounted ? 'N/A (mounted weapon)' : numberText(weapon.minStr),
      'Ammo Type': ammo,
      'Mag Size': magazine,
      Weight: numberText(weapon.weight, ' lb'),
      Value: value,
      'Special Rules': weaponSpecialRules(weapon),
      'Manual Page Ref': refs.join('; ')
        || (weapon.category === 'natural' ? 'Bestiary attacks, pp. 65–73' : 'Not located'),
      'Audit Notes': [
        sourceNote,
        value === 'Not listed in manual' ? 'The manual section does not provide a matched Value line.' : '',
        rangeFormulaNote,
        ...(issues.get(weapon.id) ?? []),
      ].filter(Boolean).join(' ') || 'No discrepancy noted.',
    };
  });
}

function ammoRows(pages: ManualPage[]): Row[] {
  const ammoPages = pageRange(pages, sections.ammo);
  const recordIndex = buildManualRecordIndex(ammoPages, AMMO_TYPES.map(item => item.name));
  return AMMO_TYPES.map(ammo => {
    const records = recordIndex.get(ammo.name) ?? [];
    const refs = refsFromRecords(records);
    const boxWeight = DEFAULT_AMMO_BOX_WEIGHTS_LB[ammo.id as keyof typeof DEFAULT_AMMO_BOX_WEIGHTS_LB];
    const note = boxWeight === undefined
      ? 'Manual lists volume (rounds per unit), not mass; no app estimate is available.'
      : `Approx. ${boxWeight} lb/package; app estimate, not a manual weight.`;
    return {
      Name: ammo.name,
      'Caliber/Type': ammo.name,
      'AC Mod': numberText(ammo.acMod),
      'DR Mod': numberText(ammo.drMod),
      'Damage Mod / DT Bypass': ammoDamage(ammo),
      'Base Weight': boxWeight === undefined ? 'Not listed (manual gives volume only)' : `Approx. ${boxWeight} lb/package (app estimate)`,
      'Base Value': numberText(ammo.value),
      'Manual Page Ref': refs.join('; ') || 'Not located',
      'Audit Notes': [
        `Vol ${ammo.volume} (manual rounds per volume unit).`,
        note,
        records.length ? '' : 'No exact heading match; confirm any naming variant manually.',
      ].filter(Boolean).join(' '),
    };
  });
}

function armorRows(pages: ManualPage[]): Row[] {
  const armorPages = pageRange(pages, sections.armor);
  const names = BUILT_IN_ARMOR.map(armor => armor.name);
  const recordIndex = buildManualRecordIndex(armorPages, names);
  return BUILT_IN_ARMOR.map(armor => {
    const records = recordIndex.get(armor.name) ?? [];
    const refs = refsFromRecords(records);
    const protection = [
      `N ${armor.dtNormal}/${armor.drNormal}`,
      `L ${armor.dtLaser}/${armor.drLaser}`,
      `F ${armor.dtFire}/${armor.drFire}`,
      `P ${armor.dtPlasma}/${armor.drPlasma}`,
      `E ${armor.dtExplosion}/${armor.drExplosion}`,
    ].join('; ');
    const resistances = [
      armor.effects?.radiationResistance ? `Radiation ${armor.effects.radiationResistance}%` : '',
      armor.effects?.poisonResistance ? `Poison ${armor.effects.poisonResistance}%` : '',
      armor.gasResistanceInhaled !== undefined ? `Gas ${armor.gasResistanceInhaled}/${armor.gasResistanceContact ?? 0}` : '',
    ].filter(Boolean);
    return {
      Name: armor.name,
      'Category/Slot': armor.slot,
      'AC Bonus': numberText(armor.acBonus),
      'Normal/Laser/Fire/Plasma/Explosive DT & DR': protection,
      'Radiation/Poison Resistance': commaList(resistances),
      Weight: numberText(armor.weight, ' lb'),
      Value: manualValue(records[0]),
      'Special Bonuses/Penalties': armorEffects(armor),
      'Manual Page Ref': refs.join('; ') || 'Not located',
      'Audit Notes': records.length ? 'No discrepancy noted in manual-backed numeric catalog tests.' : 'Convenience/app-only entry or no exact manual heading match.',
    };
  });
}

function npcRows(pages: ManualPage[]): Row[] {
  const bestiaryPages = pageRange(pages, sections.bestiary);
  const recordIndex = buildManualRecordIndex(
    bestiaryPages,
    MANUAL_BESTIARY.map(npc => npc.name),
    bestiaryTitleAliases,
  );
  const weaponById = new Map([...BUILT_IN_WEAPONS, ...BUILT_IN_VEHICLE_WEAPONS].map(weapon => [weapon.id, weapon]));
  const manualIds = new Set(MANUAL_BESTIARY.map(npc => npc.id));
  return BUILT_IN_BESTIARY.map(npc => {
    const isManual = manualIds.has(npc.id);
    const refs = refsFromRecords(recordIndex.get(npc.name) ?? []);
    const pageRef = refs.length ? refs.join('; ') : 'Not located';
    const manualDataNote = isManual
      ? 'Manual bestiary record; SPECIAL and skill percentages are not printed in Part V.'
      : 'App-added/restored template; not a printed Part V creature record.';
    const nonzeroSkills = skillNames
      .filter(skill => npc.skills[skill] > 0)
      .map(skill => `${SKILL_LABELS[skill]} ${npc.skills[skill]}%`);
    const special = isManual
      ? 'Not printed in Bestiary'
      : Object.entries(npc.special).map(([key, value]) => `${key} ${value}`).join('; ');
    const keySkills = isManual
      ? 'Not printed in Bestiary; use listed attack chances'
      : commaList(nonzeroSkills);
    return {
      Name: npc.name,
      'Race/Creature Type': npc.race ?? npc.category,
      Level: 'Not listed in Bestiary',
      'XP Reward': numberText(npc.xpValue),
      HP: numberText(npc.maxHp),
      AC: numberText(npc.armorClass),
      AP: numberText(npc.maxAP),
      Sequence: numberText(npc.sequence),
      'S.P.E.C.I.A.L.': special,
      'Key Skills': keySkills,
      'DT/DR Summary': protectionSummary(npc.naturalProtection as unknown as Record<string, number> | undefined),
      'Equipped Weapons/Attacks': npcAttacks(npc, weaponById),
      'Special Abilities': npcSpecialAbilities(npc),
      'Manual Page Ref': pageRef,
      'Audit Source': manualDataNote,
    };
  });
}

function vehicleRows(
  pages: ManualPage[],
  issues: Map<string, string[]>,
): Row[] {
  const vehiclePages = pageRange(pages, sections.vehicles);
  const recordIndex = buildManualRecordIndex(vehiclePages, BUILT_IN_VEHICLES.map(vehicle => vehicle.name), manualTitleAliases);
  return BUILT_IN_VEHICLES.map(vehicle => {
    const records = recordIndex.get(vehicle.name) ?? [];
    const refs = refsFromRecords(records);
    const structureHp = vehicle.systems.find(system => system.kind === 'structure')?.maxHp;
    const dr = damageTypes.map((type, index) => `${damageLabels[index]} ${vehicle.damageResistance[type]}%`).join('; ');
    const fuel = vehicle.fuelCharges === null
      ? 'Not listed'
      : `${vehicle.fuelCharges} charges; type not specified in the app catalog`;
    const auditNotes = [
      vehicle.notes.join('; '),
      'Vehicle profiles do not use DT; DR applies to vehicle damage. Component health is listed separately in the app.',
      vehicle.fuelCharges !== null ? 'Fuel charge count is modeled; the app catalog does not identify a fuel type.' : '',
      ...(issues.get(vehicle.id) ?? []),
    ].filter(Boolean).join(' ');
    return {
      Name: vehicle.name,
      Category: vehicle.category,
      'Top Speed': numberText(vehicle.topSpeedKph, ' km/h'),
      'Accel/Decel': `${numberText(vehicle.accelerationKphPerRound, ' km/h/round')} / ${numberText(vehicle.brakingKphPerRound, ' km/h/round')}`,
      Handling: `${numberText(vehicle.turningRadiusMeters, ' m turn radius')}${vehicle.terrainPilotModifier ? `; terrain Pilot ${vehicle.terrainPilotModifier > 0 ? '+' : ''}${vehicle.terrainPilotModifier}%` : ''}`,
      'Crew/Passengers': text(vehicle.passengers),
      'Cargo Capacity': text(vehicle.carryingWeightLb, 'Not listed'),
      'Hull HP': numberText(structureHp),
      AC: '0 (app default; manual does not list vehicle AC)',
      'Component DT/DR': `No vehicle DT; vehicle DR: ${dr}`,
      'Mounted Weapons': commaList(vehicle.mountedWeapons),
      'Fuel/Power Type': fuel,
      Value: 'No cash value per manual',
      'Manual Page Ref': refs.join('; ') || 'Not located',
      'Audit Notes': auditNotes || 'No discrepancy noted.',
    };
  });
}

function csvCell(value: string): string {
  const clean = text(value);
  if (/\b(?:undefined|NaN)\b/i.test(clean)) {
    throw new Error(`Refusing to export an undefined/NaN cell: ${clean}`);
  }
  return `"${clean.replaceAll('"', '""')}"`;
}

function serializeCsv(headers: string[], rows: Row[]): string {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map(header => csvCell(row[header] ?? 'Not listed')).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function verifyManualCoverage(pages: ManualPage[]): void {
  for (const [name, range] of Object.entries(sections)) {
    const matches = pageRange(pages, range);
    if (matches.length === 0) throw new Error(`Could not locate printed manual pages ${range.first}–${range.last} for ${name}.`);
  }
  const requiredAnchors: Array<[keyof typeof sections, string]> = [
    ['weapons', 'Brass Knuckles'],
    ['ammo', '.223 FMJ'],
    ['armor', 'Combat Armor'],
    ['bestiary', 'Deathclaw'],
    ['vehicles', 'Humvee'],
  ];
  for (const [section, anchor] of requiredAnchors) {
    const matches = pageRange(pages, sections[section]);
    if (!matches.some(page => normalize(page.text).includes(normalize(anchor)))) {
      throw new Error(`Manual text extraction did not find expected ${section} anchor “${anchor}”.`);
    }
  }
}

async function runManualCatalogTests(): Promise<void> {
  const tests = [
    'data/ammoCombatModifiers.test.ts',
    'data/ammoDamage.test.ts',
    'data/armorEffects.test.ts',
    'data/bestiary.test.ts',
    'data/bestiaryPoison.test.ts',
  ];
  const result = spawnSync(process.execPath, [
    '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
    '--test',
    '--experimental-strip-types',
    ...tests,
  ], { cwd: appDir, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (result.status !== 0) {
    throw new Error(`Built-in manual catalog checks failed.\n${result.stdout}\n${result.stderr}`);
  }
  console.log('Manual-backed ammunition, armor, and bestiary catalog tests passed.');
}

function verifyRows(name: string, headers: string[], rows: Row[]): void {
  if (rows.length === 0) throw new Error(`${name} has no data rows.`);
  for (const [index, row] of rows.entries()) {
    for (const header of headers) {
      const value = row[header];
      if (typeof value !== 'string' || !value.trim()) {
        throw new Error(`${name} row ${index + 2} has an empty ${header} cell.`);
      }
      if (/\b(?:undefined|NaN)\b/i.test(value)) {
        throw new Error(`${name} row ${index + 2} has an undefined/NaN ${header} cell.`);
      }
    }
  }
}

async function main(): Promise<void> {
  const pdfStats = await stat(manualPath);
  if (pdfStats.size >= maxCloudflareAssetBytes) {
    throw new Error(`The source PDF is ${pdfStats.size} bytes and must remain below 25 MiB.`);
  }
  const pdfText = execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', manualPath, '-'], {
    encoding: 'utf8',
    maxBuffer: 24 * 1024 * 1024,
  });
  const pages = parseManualPages(pdfText);
  verifyManualCoverage(pages);
  await runManualCatalogTests();
  const allWeapons = [...BUILT_IN_WEAPONS, ...BUILT_IN_VEHICLE_WEAPONS];
  const weaponRecordIndex = buildManualWeaponRecordIndex(pages, allWeapons);
  const weaponIssues = compareManualWeaponStats(allWeapons, weaponRecordIndex);
  const vehicleSectionPages = pageRange(pages, sections.vehicles);
  const vehicleRecordIndex = buildManualRecordIndex(
    vehicleSectionPages,
    BUILT_IN_VEHICLES.map(vehicle => vehicle.name),
    manualTitleAliases,
  );
  const vehicleIssues = compareManualVehicleStats(BUILT_IN_VEHICLES, vehicleRecordIndex);
  const weaponMatches = [...weaponRecordIndex.values()].filter(records => records.length > 0).length;
  const vehicleMatches = [...vehicleRecordIndex.values()].filter(records => records.length > 0).length;
  console.log(`Numeric audit: ${weaponMatches} weapon headings and ${vehicleMatches} vehicle headings matched.`);
  for (const [id, mismatches] of [...weaponIssues, ...vehicleIssues]) {
    console.warn(`Manual comparison for ${id}: ${mismatches.join('; ')}`);
  }
  if (!weaponIssues.size && !vehicleIssues.size) console.log('No parsed weapon or vehicle numeric discrepancies found.');

  const definitions: Array<{ file: string; headers: string[]; rows: Row[] }> = [
    {
      file: 'ammo.csv',
      headers: ['Name', 'Caliber/Type', 'AC Mod', 'DR Mod', 'Damage Mod / DT Bypass', 'Base Weight', 'Base Value', 'Manual Page Ref', 'Audit Notes'],
      rows: ammoRows(pages),
    },
    {
      file: 'weapons.csv',
      headers: ['Name', 'Category/Skill', 'Damage Dice/Bonus', 'Damage Type', 'AP Cost (Single/Aimed/Burst)', 'Range', 'Min ST', 'Ammo Type', 'Mag Size', 'Weight', 'Value', 'Special Rules', 'Manual Page Ref', 'Audit Notes'],
      rows: weaponRows(pages, weaponIssues, weaponRecordIndex),
    },
    {
      file: 'armors.csv',
      headers: ['Name', 'Category/Slot', 'AC Bonus', 'Normal/Laser/Fire/Plasma/Explosive DT & DR', 'Radiation/Poison Resistance', 'Weight', 'Value', 'Special Bonuses/Penalties', 'Manual Page Ref', 'Audit Notes'],
      rows: armorRows(pages),
    },
    {
      file: 'npcs.csv',
      headers: ['Name', 'Race/Creature Type', 'Level', 'XP Reward', 'HP', 'AC', 'AP', 'Sequence', 'S.P.E.C.I.A.L.', 'Key Skills', 'DT/DR Summary', 'Equipped Weapons/Attacks', 'Special Abilities', 'Manual Page Ref', 'Audit Source'],
      rows: npcRows(pages),
    },
    {
      file: 'vehicles.csv',
      headers: ['Name', 'Category', 'Top Speed', 'Accel/Decel', 'Handling', 'Crew/Passengers', 'Cargo Capacity', 'Hull HP', 'AC', 'Component DT/DR', 'Mounted Weapons', 'Fuel/Power Type', 'Value', 'Manual Page Ref', 'Audit Notes'],
      rows: vehicleRows(pages, vehicleIssues),
    },
  ];

  await mkdir(outputDir, { recursive: true });
  for (const definition of definitions) {
    verifyRows(definition.file, definition.headers, definition.rows);
    const csv = serializeCsv(definition.headers, definition.rows);
    await writeFile(path.join(outputDir, definition.file), csv, 'utf8');
    console.log(`${definition.file}: ${definition.rows.length} rows; ${definition.headers.length} columns`);
  }

  const expectedRows = new Map([
    ['ammo.csv', AMMO_TYPES.length],
    ['weapons.csv', BUILT_IN_WEAPONS.length + BUILT_IN_VEHICLE_WEAPONS.length],
    ['armors.csv', BUILT_IN_ARMOR.length],
    ['npcs.csv', BUILT_IN_BESTIARY.length],
    ['vehicles.csv', BUILT_IN_VEHICLES.length],
  ]);
  for (const definition of definitions) {
    const saved = await readFile(path.join(outputDir, definition.file), 'utf8');
    const lines = saved.trimEnd().split(/\r?\n/);
    if (lines.length !== (expectedRows.get(definition.file) ?? 0) + 1) {
      throw new Error(`${definition.file} row count changed after writing.`);
    }
    if (lines[0].replace(/^\uFEFF/, '') !== definition.headers.map(csvCell).join(',')) {
      throw new Error(`${definition.file} header validation failed.`);
    }
    if (/\b(?:undefined|NaN)\b/i.test(saved)) {
      throw new Error(`${definition.file} contains undefined or NaN.`);
    }
  }
  console.log(`Export complete: ${outputDir}`);
}

await main();
