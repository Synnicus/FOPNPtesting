export const TRAP_ICON_IDS = [
  'bullhorn_trap',
  'silent_alarm',
  'gas_trap',
  'poison_needle',
  'pit_of_spikes',
  'explosive_trap',
  'claymore_trap',
  't13_antipersonnel_mine',
  't45_se_antivehicle_mine',
  'generic_trap',
] as const;

export type TrapIconId = (typeof TRAP_ICON_IDS)[number];

export interface TrapArtworkOverride {
  /** A built-in silhouette to use when no custom image has been uploaded. */
  iconId: TrapIconId;
  /** Optional campaign-local image that replaces the built-in silhouette. */
  imageDataUri?: string;
  /** Shared default size for deployed 2D icons and 3D standees. */
  scale?: number;
}

const TRAP_ICON_BODIES: Record<TrapIconId, string> = {
  bullhorn_trap: `
    <path fill="currentColor" d="M47 71h162l-35 70H82z"/>
    <path fill="currentColor" d="M104 138h48v49h-48zM76 188h104v20H76z"/>
    <path fill="currentBackground" d="M82 84h92l-9 18H91zM98 116h60l-7 13h-46z"/>
    <path fill="none" stroke="currentColor" stroke-width="12" stroke-linecap="round" d="M69 52c-13 12-13 28 0 40M187 52c13 12 13 28 0 40"/>
    <path fill="currentBackground" d="M125 152h8v28h-8z"/>
  `,
  silent_alarm: `
    <path fill="currentColor" d="M72 83h112v102H72z"/>
    <path fill="currentColor" d="M119 39h18v46h-18zM117 178h22v39h-22z"/>
    <path fill="currentBackground" d="M91 103h74v12H91zM91 128h43v10H91zM91 150h58v10H91z"/>
    <circle cx="154" cy="143" r="11" fill="currentColor"/>
    <circle cx="154" cy="143" r="4" fill="currentBackground"/>
    <path fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round" d="M102 54l-16-20M154 62l20-21"/>
  `,
  gas_trap: `
    <path fill="currentColor" d="M91 74h74l16 30v85H75v-85z"/>
    <path fill="currentColor" d="M111 47h34v31h-34zM66 188h124v20H66z"/>
    <path fill="currentBackground" d="M102 100h52v11h-52zM102 126h52v11h-52zM102 152h52v11h-52z"/>
    <path fill="none" stroke="currentColor" stroke-width="12" stroke-linecap="round" d="M181 83c20-12 31-2 29 13M196 61c16-11 29-7 34 4"/>
    <circle cx="199" cy="117" r="8" fill="currentColor"/>
    <circle cx="219" cy="133" r="6" fill="currentColor"/>
    <path fill="currentBackground" d="M125 53h7v15h-7z"/>
  `,
  poison_needle: `
    <path fill="currentColor" d="M49 112h112v37H49z"/>
    <path fill="currentColor" d="M151 121l74 9-74 10z"/>
    <path fill="currentColor" d="M69 91h27v78H69zM42 174h101v20H42z"/>
    <path fill="currentBackground" d="M65 122h74v10H65zM78 99h8v20h-8z"/>
    <path fill="none" stroke="currentColor" stroke-width="11" stroke-linecap="round" d="M78 78c17-16 41-16 58 0M185 107l18-16"/>
    <path fill="currentBackground" d="M220 121l14 9-14 9z"/>
  `,
  pit_of_spikes: `
    <path fill="currentColor" d="M37 153h182v26H37zM52 184h152v20H52z"/>
    <path fill="currentColor" d="M58 150l18-70 19 70zM95 150l19-96 20 96zM134 150l19-83 20 83zM171 150l16-60 18 60z"/>
    <path fill="currentBackground" d="M68 130h16v13H68zM108 129h13v14h-13zM147 129h13v14h-13zM181 130h12v13h-12z"/>
    <path fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round" d="M34 216h188"/>
  `,
  explosive_trap: `
    <path fill="currentColor" d="M56 115h144v66H56z"/>
    <path fill="currentColor" d="M80 87h95v31H80zM73 181h111v26H73z"/>
    <path fill="currentBackground" d="M78 132h99v12H78zM78 155h58v10H78z"/>
    <path fill="none" stroke="currentColor" stroke-width="11" stroke-linecap="round" d="M173 91c18-15-4-26 13-40s-4-24 9-34"/>
    <path fill="currentColor" d="M201 23l18-7-7 18 17 6-19 7z"/>
    <circle cx="157" cy="159" r="8" fill="currentColor"/>
  `,
  claymore_trap: `
    <path fill="currentColor" d="M59 151a104 104 0 0 1 138 0l-17 40H76z"/>
    <path fill="currentColor" d="M91 188h74v23H91z"/>
    <path fill="currentBackground" d="M91 153a67 67 0 0 1 74 0l-8 17h-58z"/>
    <path fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round" d="M81 114l-23-20M108 94l-9-29M148 92l10-29M177 112l24-18"/>
    <path fill="currentColor" d="M47 77l25 12-18 18zM88 50l24 26-28 2zM152 48l-2 31-23-20zM207 76l-24 15 23 18z"/>
    <path fill="currentBackground" d="M113 166h30v8h-30z"/>
  `,
  t13_antipersonnel_mine: `
    <path fill="currentColor" d="M54 127a74 74 0 1 1 148 0v43H54z"/>
    <path fill="currentColor" d="M43 166h170v27H43zM67 193h122v17H67z"/>
    <circle cx="128" cy="125" r="38" fill="currentBackground"/>
    <circle cx="128" cy="125" r="24" fill="currentColor"/>
    <circle cx="128" cy="125" r="9" fill="currentBackground"/>
    <path fill="currentBackground" d="M79 156h98v9H79zM72 100l17-9 8 11-17 9zM167 91l17 9-8 11-17-9z"/>
  `,
  t45_se_antivehicle_mine: `
    <path fill="currentColor" d="M128 39l78 45v88l-78 45-78-45V84z"/>
    <path fill="currentBackground" d="M128 55l62 36v73l-62 36-62-36V91z"/>
    <path fill="currentColor" d="M128 81l39 23v47l-39 23-39-23v-47z"/>
    <path fill="currentBackground" d="M121 103h14v44h-14zM106 118h44v14h-44z"/>
    <circle cx="76" cy="94" r="8" fill="currentColor"/>
    <circle cx="180" cy="94" r="8" fill="currentColor"/>
    <circle cx="76" cy="166" r="8" fill="currentColor"/>
    <circle cx="180" cy="166" r="8" fill="currentColor"/>
  `,
  generic_trap: `
    <path fill="currentColor" d="M56 150h144l-17 42H73z"/>
    <path fill="currentColor" d="M106 82h44v71h-44zM79 190h98v19H79z"/>
    <path fill="currentBackground" d="M116 95h24v10h-24zM116 116h24v10h-24zM116 137h24v10h-24z"/>
    <path fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round" d="M74 74c17-20 40-20 57 0M151 74c14-15 30-15 44 0"/>
    <circle cx="128" cy="57" r="9" fill="currentColor"/>
  `,
};

export const TRAP_ICON_ASSETS: Record<TrapIconId, number> = {
  bullhorn_trap: require('../assets/trap-icons/bullhorn_trap.png'),
  silent_alarm: require('../assets/trap-icons/silent_alarm.png'),
  gas_trap: require('../assets/trap-icons/gas_trap.png'),
  poison_needle: require('../assets/trap-icons/poison_needle.png'),
  pit_of_spikes: require('../assets/trap-icons/pit_of_spikes.png'),
  explosive_trap: require('../assets/trap-icons/explosive_trap.png'),
  claymore_trap: require('../assets/trap-icons/claymore_trap.png'),
  t13_antipersonnel_mine: require('../assets/trap-icons/t13_antipersonnel_mine.png'),
  t45_se_antivehicle_mine: require('../assets/trap-icons/t45_se_antivehicle_mine.png'),
  generic_trap: require('../assets/trap-icons/generic_trap.png'),
};

export const BUILT_IN_TRAP_ICON_BY_WEAPON_ID: Record<string, TrapIconId> = {
  bullhorn_trap: 'bullhorn_trap',
  silent_alarm: 'silent_alarm',
  gas_trap: 'gas_trap',
  poison_needle: 'poison_needle',
  pit_of_spikes: 'pit_of_spikes',
  explosive_trap: 'explosive_trap',
  claymore_trap: 'claymore_trap',
  t13_antipersonnel_mine: 't13_antipersonnel_mine',
  t45_se_antivehicle_mine: 't45_se_antivehicle_mine',
};

export function isTrapIconId(value: unknown): value is TrapIconId {
  return typeof value === 'string' && (TRAP_ICON_IDS as readonly string[]).includes(value);
}

export function defaultTrapIconId(weaponId: string): TrapIconId {
  return BUILT_IN_TRAP_ICON_BY_WEAPON_ID[weaponId] ?? 'generic_trap';
}

export function trapIconAsset(iconId: string): number {
  return TRAP_ICON_ASSETS[isTrapIconId(iconId) ? iconId : 'generic_trap'];
}

export function trapIconSvgMarkup(
  iconId: string,
  fillColor = '#ffffff',
  detailColor = '#111111',
): string {
  const selectedIcon = isTrapIconId(iconId) ? iconId : 'generic_trap';
  const safeColor = (value: string, fallback: string) =>
    /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  const fill = safeColor(fillColor, '#ffffff');
  const detail = safeColor(detailColor, '#111111');
  const body = TRAP_ICON_BODIES[selectedIcon]
    .replaceAll('currentColor', fill)
    .replaceAll('currentBackground', detail);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">${body}</svg>`;
}

export function trapIconSvgDataUri(iconId: string, fillColor: string, detailColor: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(trapIconSvgMarkup(iconId, fillColor, detailColor))}`;
}
