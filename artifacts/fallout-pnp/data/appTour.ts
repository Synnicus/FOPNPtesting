export type AppTourRoute =
  | '/'
  | '/(tabs)'
  | '/(tabs)/characters'
  | '/(tabs)/bestiary'
  | '/(tabs)/equipment'
  | '/(tabs)/campaign'
  | '/(tabs)/multiplayer';

export type AppTourLayer =
  | 'root'
  | 'main-menu-modal'
  | 'campaign-library-modal'
  | 'campaign-options-modal'
  | 'about-modal'
  | 'language-picker-modal'
  | 'character-editor-modal'
  | 'bestiary-spawn-modal'
  | 'combat-visualizer-modal'
  | 'campaign-tool-chest-modal';

export function advanceAppTourStep(stepIndex: number, stepCount: number) {
  if (stepCount <= 0) return { stepIndex: 0, finished: true };
  const currentIndex = Math.max(0, Math.min(stepCount - 1, Math.trunc(stepIndex)));
  if (currentIndex >= stepCount - 1) return { stepIndex: currentIndex, finished: true };
  return { stepIndex: currentIndex + 1, finished: false };
}

export interface AppTourStep {
  body: string;
  target?: string;
  targets?: string[];
  fallbackTarget?: string;
  route?: AppTourRoute;
  waitForAction?: string;
  layer?: AppTourLayer;
}

export interface AppTourTopic {
  id: string;
  title: string;
  routes: { label: string; path: AppTourRoute }[];
  steps: AppTourStep[];
  requiresCombatants?: number;
}

export function prepareAppTourNextStep(
  stepIndex: number,
  stepCount: number,
  step: AppTourStep | undefined,
  targetId: string | undefined,
  activateTarget: (id: string) => boolean,
) {
  const declaredTargets = [
    ...(step?.target ? [step.target] : []),
    ...(step?.targets ?? []),
    ...(step?.fallbackTarget ? [step.fallbackTarget] : []),
  ];
  const isRouteNavigationTarget = !!step?.route && !!targetId?.startsWith('navigation.');
  const actionInvoked = !!targetId
    && (declaredTargets.includes(targetId) || isRouteNavigationTarget)
    && activateTarget(targetId);
  const waitsForAction = actionInvoked && !!step?.waitForAction;
  return {
    actionInvoked,
    waitsForAction,
    transition: waitsForAction ? null : advanceAppTourStep(stepIndex, stepCount),
  };
}

export const APP_TOUR_TOPICS: AppTourTopic[] = [
  {
    id: 'start-here',
    title: 'START HERE: CAMPAIGN & TABS',
    routes: [],
    steps: [
      {
        body: 'Continue returns to the active campaign and opens its Combat tab.',
        route: '/',
        target: 'main.continue',
        waitForAction: 'campaign-ready',
      },
      {
        body: 'New Campaign starts a blank campaign. Confirming it replaces the currently loaded campaign.',
        route: '/',
        target: 'main.newCampaign',
        waitForAction: 'new-campaign-opened',
      },
      {
        body: 'Enter a campaign name, or keep My Campaign. Then confirm to start the new campaign.',
        target: 'main.newCampaign.name',
        layer: 'main-menu-modal',
        fallbackTarget: 'main.newCampaign',
      },
      {
        body: 'Confirm only when you are ready to replace the current campaign. After it opens, the tour will guide you through every tab.',
        target: 'main.newCampaign.confirm',
        layer: 'main-menu-modal',
        fallbackTarget: 'main.newCampaign',
        waitForAction: 'campaign-ready',
      },
      {
        body: 'Load Campaign opens your saved campaign library. Choose a saved campaign there to load it.',
        route: '/',
        target: 'main.loadCampaign',
        waitForAction: 'campaign-library-opened',
      },
      {
        body: 'Choose a saved campaign to load it. If the library is empty, return and start a new campaign.',
        targets: ['campaign-library.load', 'campaign-library.empty', 'campaign-library.close'],
        layer: 'campaign-library-modal',
        fallbackTarget: 'main.loadCampaign',
        waitForAction: 'campaign-library-closed',
      },
      {
        body: 'Options contains app settings and optional gameplay rules.',
        route: '/',
        target: 'main.options',
        waitForAction: 'main-options-opened',
      },
      {
        body: 'Campaign Options contains optional gameplay and sound settings. Change the interface language from the flag selector on the main menu.',
        target: 'campaign-options.close',
        layer: 'campaign-options-modal',
        waitForAction: 'main-options-closed',
      },
      {
        body: 'About This App has credits and a way to start this tutorial. Use the flag to change the interface language.',
        route: '/',
        target: 'main.about',
        waitForAction: 'main-about-opened',
      },
      {
        body: 'About This App has credits and a way to start this tutorial. Use the flag to change the interface language.',
        target: 'about.close',
        layer: 'about-modal',
        waitForAction: 'main-about-closed',
      },
      {
        body: 'The flag selector changes the interface language. Campaign data and device settings stay separate.',
        route: '/',
        target: 'main.language',
        waitForAction: 'main-language-opened',
      },
      {
        body: 'The flag selector changes the interface language. Campaign data and device settings stay separate.',
        target: 'main.language.close',
        layer: 'language-picker-modal',
        waitForAction: 'main-language-closed',
      },
      {
        body: 'Choose Continue, Load Campaign, or New Campaign. After a campaign opens, the tour will guide you through every tab.',
        route: '/',
        targets: ['main.continue', 'main.loadCampaign', 'main.newCampaign'],
        waitForAction: 'campaign-ready',
      },
      {
        body: 'Combat is where you choose attackers, defenders, weapon modes, and resolve attacks. The initiative tracker manages turns and action points.',
        route: '/(tabs)',
        target: 'navigation.combat',
      },
      {
        body: 'The Characters tab holds player characters, NPCs, and vehicles. Open a character to edit its stats, inventory, conditions, and reputation.',
        route: '/(tabs)/characters',
        target: 'navigation.characters',
      },
      {
        body: 'The Bestiary is the catalog for built-in and custom NPCs. Search, inspect an entry, then spawn it into the campaign.',
        route: '/(tabs)/bestiary',
        target: 'navigation.bestiary',
      },
      {
        body: 'Equipment organizes weapons, armor, ammunition, consumables, traps, tools, and vehicles, including campaign-made assets.',
        route: '/(tabs)/equipment',
        target: 'navigation.equipment',
      },
      {
        body: 'Campaign contains saving and export tools, campaign assets, configurable loot and encounter tables, maps, rules, and options.',
        route: '/(tabs)/campaign',
        target: 'navigation.campaign',
      },
      {
        body: 'The Multiplayer tab lets you host or join sessions, auto-pair through a Discord Activity, assign characters, and set player permissions.',
        route: '/(tabs)/multiplayer',
        target: 'navigation.multiplayer',
      },
    ],
  },
  {
    id: 'first-combat',
    title: 'Character Creation & Combat',
    routes: [
      { label: 'OPEN CHARACTERS', path: '/(tabs)/characters' },
      { label: 'OPEN BESTIARY', path: '/(tabs)/bestiary' },
      { label: 'OPEN COMBAT', path: '/(tabs)' },
    ],
    steps: [
      { body: 'Open Characters. Choose New Character to build a player character, or pick a premade character to get started quickly.', route: '/(tabs)/characters', target: 'navigation.characters' },
      { body: 'Choose New Character to open the editor, or use Premade for a ready-to-play character.', target: 'characters.newCharacter', waitForAction: 'character-form-opened' },
      { body: 'In the creator, set the character concept and race, then work through traits, SPECIAL, skills, equipment, and perks. Save to add the character to this campaign.', target: 'character-editor.name', layer: 'character-editor-modal', fallbackTarget: 'characters.newCharacter' },
      { body: 'Save the character to add it to this campaign before moving on.', target: 'character-editor.save', layer: 'character-editor-modal', waitForAction: 'character-saved' },
      { body: 'Open Bestiary, search or browse for an opponent, inspect its entry, then press Spawn. The NPC appears in the campaign character list.', route: '/(tabs)/bestiary', target: 'navigation.bestiary' },
      { body: 'The Bestiary is the catalog for built-in and custom NPCs. Search, inspect an entry, then spawn it into the campaign.', waitForAction: 'bestiary-detail-opened' },
      { body: 'Add a portrait to a creature before it is spawned. Spawn the entry to bring its configured stats and image into the active campaign.', target: 'bestiary.spawn', layer: 'bestiary-spawn-modal', waitForAction: 'npc-spawned', fallbackTarget: 'navigation.bestiary' },
      { body: 'Open Combat and choose the player character as attacker and the spawned NPC as defender. Use the Round Tracker for initiative; review weapon, target, movement, and situational modifiers.', route: '/(tabs)', target: 'navigation.combat' },
      { body: 'Press Roll for Attack to resolve the roll. Review the hit and damage breakdown before applying the result. The Round Tracker manages action points and turns.' },
    ],
  },
  {
    id: 'combat',
    title: 'Combat & Visualizer',
    requiresCombatants: 2,
    routes: [{ label: 'OPEN COMBAT', path: '/(tabs)' }],
    steps: [
      { body: 'Open Combat and choose an attacker and defender from the campaign roster. Vehicles can take their own turns after characters.', route: '/(tabs)', target: 'navigation.combat' },
      { body: 'Select a weapon and a legal attack mode. Targeted shots can aim at a vehicle system; review AP, range, modifiers, armor, and weapon tags before rolling.' },
      { body: 'The combat visualizer adds a tactical grid for placing combatants, targeting defenders, moving along a path, and using combat actions without leaving the visualizer.', target: 'combat.openVisualizer', waitForAction: 'combat-visualizer-opened' },
      { body: 'The Place Combatant tool opens a roster for putting characters and vehicles on the map. Confirm a placement before using the grid; the placement control prevents accidental panning.', target: 'combat-visualizer.place-combatant', layer: 'combat-visualizer-modal', fallbackTarget: 'combat.openVisualizer', waitForAction: 'visualizer-place-opened' },
      { body: 'The bottom character controls follow the selected attacker. Target, attack, move, actions, and end turn are available there; placement, movement trails, and turn changes are real campaign state.', layer: 'combat-visualizer-modal' },
      { body: 'Press Roll for Attack to resolve the roll. Confirm a hit, critical success, or critical failure, review the damage breakdown, then apply the result to the defender.', layer: 'combat-visualizer-modal' },
      { body: 'Use the initiative tracker to start or advance rounds. End the active character’s turn from the combat controls; vehicles move in their ordered turns at round end.', layer: 'combat-visualizer-modal' },
    ],
  },
  {
    id: 'characters',
    title: 'Characters',
    routes: [{ label: 'OPEN CHARACTERS', path: '/(tabs)/characters' }],
    steps: [
      { body: 'The Characters tab is the campaign roster for player characters, NPCs, and spawned vehicles. Select a character card to inspect or edit it.', route: '/(tabs)/characters', target: 'navigation.characters' },
      { body: 'Choose New Character to open the live character editor. You can also use Premade to add a ready-to-play character.', target: 'characters.newCharacter', waitForAction: 'character-form-opened' },
      { body: 'In the creator, set the character concept and race, then work through traits, SPECIAL, skills, equipment, inventory, and perks. Save to add the character to this campaign.', target: 'character-editor.name', layer: 'character-editor-modal', fallbackTarget: 'characters.newCharacter' },
      { body: 'Save the character to keep the new character in this campaign.', target: 'character-editor.save', layer: 'character-editor-modal', waitForAction: 'character-saved' },
      { body: 'Character panels track health, radiation, injuries, conditions, equipment wear, and active effects. Use the available actions to heal or record recovery.' },
      { body: 'The Inventory tab totals item weight against carry capacity and organizes gear by category. Automatic Inventory Tracking can consume used supplies and optionally track ammunition.' },
      { body: 'Karma and faction reputation are separate trackers. Add described fame or infamy changes; shared thresholds produce dynamic titles, with an optional custom title for a role or rank.' },
    ],
  },
  {
    id: 'bestiary',
    title: 'Bestiary',
    routes: [{ label: 'OPEN BESTIARY', path: '/(tabs)/bestiary' }],
    steps: [
      { body: 'Search matches across all Bestiary entries, even when they are in another category. Category filters can narrow the results.', route: '/(tabs)/bestiary', target: 'navigation.bestiary' },
      { body: 'Select an entry to inspect its expanded stats and attacks. Create custom NPCs here; built-in entries can be edited and restored from Campaign Options.', waitForAction: 'bestiary-detail-opened' },
      { body: 'Add a portrait to a creature before it is spawned. Spawn the entry to bring its configured stats and image into the active campaign.', target: 'bestiary.spawn', layer: 'bestiary-spawn-modal', waitForAction: 'npc-spawned' },
    ],
  },
  {
    id: 'equipment',
    title: 'Equipment',
    routes: [{ label: 'OPEN EQUIPMENT', path: '/(tabs)/equipment' }],
    steps: [
      { body: 'Equipment contains weapons, armor, ammunition, and vehicles. Browse the categories or choose the custom-only filter to focus on campaign-made assets.', route: '/(tabs)/equipment', target: 'navigation.equipment' },
      { body: 'Create a custom weapon with its stats and multiple weapon tags. Built-in and campaign-specific tags let perks and mods recognize equipment types.', target: 'equipment.tab.weapons' },
      { body: 'Use the weapon editor’s Mods area to attach or create mods. A mod can adjust range, damage types, or other weapon values, or provide a description-only tactical effect.' },
      { body: 'Create custom perks in the character editor’s Perks tab. Automatic perk effects can require weapon or armor tags, an action mode, or a status; roleplay-only perks can remain descriptive.' },
      { body: 'Customize armor protection and ammunition damage properties in their equipment sections. Spawned gear also tracks condition during play.', target: 'equipment.tab.armor' },
      { body: 'Ammo profiles define round damage and can include optional, configurable blast zones. Spawned ammunition is available to characters and weapon profiles.', target: 'equipment.tab.ammo' },
      { body: 'Consumables are tracked in character inventories and can be consumed during play.', target: 'equipment.tab.consumables' },
      { body: 'Traps and mines can be customized with trigger rules, attacks, and blast zones.', target: 'equipment.tab.traps' },
      { body: 'Tools can grant a carried skill bonus or automatic success on selected skill checks, with finite or infinite uses tracked in inventory.', target: 'equipment.tab.tools' },
      { body: 'Vehicle entries support custom stats, parts, weapons, and portraits. Spawn a vehicle from Equipment to use it as a persistent combatant.', target: 'equipment.tab.vehicles' },
      { body: 'Vehicle profiles can also set a hex footprint and combat icons. Vehicles take separate initiative turns after characters.' },
    ],
  },
  {
    id: 'campaign',
    title: 'Campaign',
    routes: [{ label: 'OPEN CAMPAIGN', path: '/(tabs)/campaign' }],
    steps: [
      { body: 'Campaign contains saving and export tools, campaign assets, configurable loot and encounter tables, maps, rules, and options.', route: '/(tabs)/campaign', target: 'navigation.campaign' },
      { body: 'Load Campaign and Save Campaign open the campaign library, where named campaign snapshots can be saved, loaded, renamed, imported, exported, or deleted.', target: 'campaign.save', waitForAction: 'campaign-library-opened' },
      { body: 'Choose a saved campaign to load it, or close the library to return. You can also save the current campaign or upload a JSON file here.', targets: ['campaign-library.load', 'campaign-library.empty', 'campaign-library.close'], layer: 'campaign-library-modal', fallbackTarget: 'campaign.save', waitForAction: 'campaign-library-closed' },
      { body: 'Campaign Tools manage configurable loot and encounter tables, plus map records with an uploaded image, notes, party markers, and JSON export.', target: 'campaign.toolChest', waitForAction: 'campaign-tool-chest-opened' },
      { body: 'Loot tables can roll multiple items with configurable chances, draw counts, and quantities. Open Loot Tables to see its controls.', target: 'campaign-tools.loot', layer: 'campaign-tool-chest-modal', fallbackTarget: 'campaign.toolChest', waitForAction: 'campaign-tools-loot-opened' },
      { body: 'Review or edit loot tables here. Use Back when you are ready to view the other tool categories.', target: 'campaign-tools.back', layer: 'campaign-tool-chest-modal', fallbackTarget: 'campaign.toolChest', waitForAction: 'campaign-tools-back' },
      { body: 'Open Encounter Tables to review and roll an encounter result.', target: 'campaign-tools.encounters', layer: 'campaign-tool-chest-modal', fallbackTarget: 'campaign.toolChest', waitForAction: 'campaign-tools-encounters-opened' },
      { body: 'Encounter tables give each listed result an equal chance. Use Back to return to the tool chest categories.', target: 'campaign-tools.back', layer: 'campaign-tool-chest-modal', fallbackTarget: 'campaign.toolChest', waitForAction: 'campaign-tools-back' },
      { body: 'Open Encounters to save or load battlefield presets and import or export an encounter JSON file.', target: 'campaign-tools.encounter-presets', layer: 'campaign-tool-chest-modal', fallbackTarget: 'campaign.toolChest', waitForAction: 'campaign-tools-encounterPresets-opened' },
      { body: 'Load or save encounter presets here. Use Back to return to the Campaign Tool Chest.', target: 'campaign-tools.back', layer: 'campaign-tool-chest-modal', fallbackTarget: 'campaign.toolChest', waitForAction: 'campaign-tools-back' },
      { body: 'Open Maps to see saved campaign maps.', target: 'campaign-tools.maps', layer: 'campaign-tool-chest-modal', fallbackTarget: 'campaign.toolChest', waitForAction: 'campaign-tools-maps-opened' },
      { body: 'Maps can hold a saved background, custom or built-in markers, named locations, and descriptions. Use Back to return to the categories.', target: 'campaign-tools.back', layer: 'campaign-tool-chest-modal', fallbackTarget: 'campaign.toolChest', waitForAction: 'campaign-tools-back' },
      { body: 'Close the tool chest to return to Campaign. Your table and map data are saved with the campaign.', target: 'campaign-tools.close', layer: 'campaign-tool-chest-modal', fallbackTarget: 'campaign.toolChest', waitForAction: 'campaign-tools-closed' },
      { body: 'Campaign Options contains optional gameplay and sound settings. Change the interface language from the flag selector on the main menu.', target: 'campaign.options', waitForAction: 'campaign-options-opened' },
      { body: 'Campaign Options hold optional gameplay rules and app settings. Review each rule’s explanation before enabling it for your table.', target: 'campaign-options.close', layer: 'campaign-options-modal', waitForAction: 'campaign-options-closed' },
    ],
  },
  {
    id: 'rules-options',
    title: 'Quick Rules & Options',
    routes: [{ label: 'OPEN CAMPAIGN', path: '/(tabs)/campaign' }],
    steps: [
      { body: 'The Campaign tab includes a Quick Rules reference based on the Fallout PnP 2.0 manual. Search filters out entries without your terms and highlights matching words.', route: '/(tabs)/campaign', target: 'navigation.campaign' },
      { body: 'Open a rule entry to read its details. Use the reference as a quick lookup while resolving a calculation or making a Game Master ruling.', target: 'campaign.quickRules' },
      { body: 'Campaign Options hold optional gameplay rules and app settings. Review each rule’s explanation before enabling it for your table.', target: 'campaign.options', waitForAction: 'campaign-options-opened' },
      { body: 'Vault Radio is optional music with its own volume and track controls. System Sounds control interface effects such as button sounds.', target: 'campaign-options.audio', layer: 'campaign-options-modal' },
    ],
  },
  {
    id: 'multiplayer',
    title: 'Multiplayer & Discord Sessions',
    routes: [{ label: 'OPEN MULTIPLAYER', path: '/(tabs)/multiplayer' }],
    steps: [
      {
        body: 'The Multiplayer tab lets you host or join sessions, auto-pair through a Discord Activity, assign characters, and set player permissions.',
        route: '/(tabs)/multiplayer',
        target: 'navigation.multiplayer',
      },
      {
        body: 'Host a peer-to-peer room with a passphrase, or join using the GM’s passphrase. In a Discord Activity, players can connect automatically through the shared voice channel.',
        route: '/(tabs)/multiplayer',
        target: 'multiplayer.session-setup',
      },
      {
        body: 'The GM assigns a character to each connected player from the party roster. “Restrict Players to Assigned Character & Turn” limits each player to that character and its active turn.',
        route: '/(tabs)/multiplayer',
        targets: ['multiplayer.host-controls', 'multiplayer.party-roster'],
      },
      {
        body: 'Combat Visualizer actions, token movement, and Fog of War are shared live. Vault Radio follows the GM’s playback state.',
        route: '/(tabs)/multiplayer',
        targets: ['multiplayer.live-snapshot', 'multiplayer.combat-visualizer'],
      },
      {
        body: 'Custom artwork (Style Override) and optional local Fallout 3 / New Vegas game files are loaded separately on each player’s device.',
        route: '/(tabs)/multiplayer',
      },
    ],
  },
];

export const APP_ABOUT_COPY = {
  descriptions: [
    'Atomic Tabletop VTT is an unofficial tabletop companion compatible with Fallout PnP 2.0. Build characters, run encounters, and manage campaigns.',
    'The app automates core implemented rules for character calculations, attacks, damage, armor condition, injuries, radiation, initiative, and vehicle combat. The Game Master keeps control of narrative rulings and house rules.',
    'Create campaign-specific weapons, armor, ammo, mods, perks, tags, NPCs, vehicles, loot and encounter tables, and maps.',
  ],
  disclaimer: 'Atomic Tabletop VTT is an unofficial fan-made virtual tabletop compatible with Fallout PnP 2.0. Not affiliated with or endorsed by Bethesda Softworks or ZeniMax Media.',
  credits: [
    'Fallout PnP 2.0 rules: Jason Mical.',
    'Original Fallout game design: Tim Cain, Leonard Boyarsky, Jason D. Anderson, Christopher Taylor, Jason Taylor, and Scott Campbell.',
    'Game studios: Interplay Productions (Fallout); Black Isle Studios / Interplay (Fallout 2); Bethesda Game Studios (Fallout 3, Fallout 4, Fallout 76); Obsidian Entertainment (Fallout: New Vegas).',
    'Fallout and its characters are the property of their respective rights holders. This independent fan-made app is not affiliated with or endorsed by Bethesda Softworks.',
  ],
};
