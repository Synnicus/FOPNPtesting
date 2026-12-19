# Native radiation regression

Use a connected Android device/emulator or iOS simulator with a **launchable native build** of this app installed. Run the app's Metro server if using a development build. These tests cannot run in a browser or in a Node test runner. Android uses application ID `com.pnpcalculator.app`; iOS uses bundle ID `com.pnpcalculator.app`.

From the repository root:

```sh
pnpm --filter @workspace/fallout-pnp run test:native:radiation
```

For iOS, use the same command with a booted iOS simulator. This flow creates one test character in the **current campaign** and does not delete existing characters or clear app data. Use a disposable campaign/device if that matters. A unique `TEST_NAME` ensures it reopens the character it just created even when other characters exist.

The test asserts NO adds the full 100, YES adds 80 at 20% resistance, subtraction bypasses the prompt and clamps at zero, and 90 radiation remains after a cold app restart (including AsyncStorage reload). A failure must fail the native test command; a successful source-level test alone does not count as a native pass.

# Native Hardcore radiation persistence regression

Run the campaign toggle persistence test on an installed native build with:

```sh
pnpm --filter @workspace/fallout-pnp run test:native:hardcore-radiation
```

The flow creates a character with 150 radiation, enables Hardcore radiation penalties, force-stops and relaunches the app, then confirms the campaign setting is still enabled and effective Strength is 4. It disables the rule, restarts again, and confirms the setting remains disabled, radiation remains 150, and effective Strength returns to 5. The rule changes the displayed/effective stat; the saved SPECIAL value must remain 5. The automated Android CI job builds and installs a release APK, clears only that test emulator's app data before the flow, and runs this Maestro test against the emulator's real AsyncStorage.

If either test in that Android CI job fails, the workflow uploads a seven-day, run-and-attempt-specific artifact containing Maestro's screenshots/logs and JUnit reports, plus Android logcat captured before the emulator is shut down. It does not pull or upload emulator app storage; app data is cleared only inside the disposable CI emulator before testing.

# Native Karma history regression

Run the Karma editor flow against an installed, launchable Android or iOS build using:

```sh
pnpm --filter @workspace/fallout-pnp run test:native:karma
```

The flow creates a uniquely named character without clearing campaign data. It checks that invalid and zero changes do not create entries, positive and negative reasons remain in order, a capped change stores only its applied amount, the Karma title follows a level change without changing the character name, and saved entries survive a cold app restart. It also deletes the final negative history entry, verifies the empty log and neutral title, then saves and confirms that state survives another cold restart. This must run on a native device or simulator; rule tests and web preview checks are not equivalent.

# Browser Karma deletion regression

Run the Karma delete confirmation flow in Chromium from the repository root:

```sh
pnpm --filter @workspace/fallout-pnp run test:karma-delete-browser
```

The test creates a new campaign and character, records three Karma entries, and exercises the browser confirmation path. Canceling deletion must leave the history and total unchanged; confirming deletion removes only the selected entry, recalculates the total, and persists the remaining history. This specifically covers web behavior and does not replace native confirmation testing.

# Native character action confirmation regression

Run the character action flow against an installed, launchable Android or iOS build using:

```sh
pnpm --filter @workspace/fallout-pnp run test:native:character-actions
```

The flow adds four uniquely named characters and deletes only its own Beta copy. It verifies canceling and confirming healing, storage/return, copying, reordering, and deletion. It edits Delta's name and Endurance through the character form, closes the form, cancels the discard prompt, confirms the Endurance 6 edit remains available, and saves it. It then raises Endurance to 7, confirms discard, and verifies the saved Endurance remains 6 with Max HP 32. Before and after a cold app restart, it confirms the saved Endurance and derived Max HP, plus the edited name, unrelated Beta character, healed and stored Alpha, surviving Alpha copy, deleted Beta copy, and Gamma-before-Beta order. The canceled Gamma copy, canceled storage return, canceled reorder, and discarded Endurance edit remain unapplied. Backstory opens without an action prompt. Use a disposable campaign because the test characters remain in the campaign after the run. This must run on a native device or simulator; the rule test covers the shared web/native modal wiring but does not replace device interaction testing.

The same flow creates a uniquely named skill-test character, purchases one Small Guns point at Agility 5, then raises Agility to 6 and saves. It checks that Small Guns is 30% (new base 29 plus the purchased point), and that the `Base 29 +1 pts` detail remains after a cold app restart. The test character remains in the campaign; use a disposable campaign/device. Run this on a native device or simulator because browser previews and source-level tests do not verify native persistence.

# Native imported injury attribution regression

Run against an installed, launchable Android or iOS build using:

```sh
pnpm --filter @workspace/fallout-pnp run test:native:injury-attribution
```

The flow creates a uniquely identified portable character export, imports it through the JSON paste screen, cold-restarts the app, then opens the imported character's Effects tab and checks the attacker-and-weapon cause line. The same imported character includes a source-less legacy injury, for which the cause-line test ID must remain absent after the restart. It deletes only the temporary character afterward. This requires a native device or simulator; source-level formatter checks do not verify native storage persistence.

# Native combatant picker and vehicle damage regression

Run against an installed, launchable Android or iOS build using:

```sh
pnpm --filter @workspace/fallout-pnp run test:native:combatant-cards
```

This flow creates four uniquely named characters, chooses different attacker and defender characters, replaces each role, and clears each role while asserting the opposite card stays unchanged. It also verifies that selecting a previously used attacker does not restore an old defender after both roles are cleared. Then it creates a temporary driver, spawns a Corvega from Equipment, assigns the driver and NOz, verifies a stopped vehicle reaches moving state and loses exactly 5 engine HP when boosted, and confirms both values remain after navigating away and back. It then exercises engine, controls, drive, tire, and tread failures through the vehicle editor while combat remains native. It checks whether Pilot and NOz actions are enabled, shows the relevant system/movement warning, and confirms that stopped vehicles lose the moving-target penalty while a moving vehicle retains −10%. Only the test characters and spawned vehicle are removed. Run against an installed native build; source checks and browser previews do not verify native interaction.

# Native robot Repair HP regression

Run against an installed, launchable Android or iOS build using:

```sh
pnpm --filter @workspace/fallout-pnp run test:native:robot-repair
```

The flow imports a disposable campaign with a Repair-100 mechanic and damaged robots, then uses the native Combat screen and distinct Repair Robot HP section. It verifies that automatic failure leaves HP unchanged, success visibly raises HP, Tight Nuts reports half recovery alongside the updated HP, and a 39/40 robot is capped at 40/40. Campaign import replaces active campaign data; use a disposable campaign/device. A browser preview or source-level test is not a native interaction pass.

# Native Antigrav terrain and vehicle Pilot regression

Run against an installed, launchable Android or iOS build using:

```sh
pnpm --filter @workspace/fallout-pnp run test:native:antigrav-terrain
```

The flow imports a uniquely named disposable campaign fixture, selects the Antigrav vehicle in the native combat screen, opens its Pilot terrain picker, and checks the resulting chances for muddy ground (57%), drenched ground/wet sand (57%), and rockiest ground (27%). Those values include the Pilot's 50 skill and the vehicle's +7 modifier; Antigrav removes the first two terrain penalties but not the rockiest-ground penalty. It then selects the vehicle without Antigrav Plates and confirms muddy ground produces 32%. Campaign import replaces active campaign data, so use a disposable campaign/device. This must run on a native device or simulator; rule tests and browser previews do not verify native interaction.

# Native tread-crash resolution regression

Run against an installed, launchable Android or iOS build using:

```sh
pnpm --filter @workspace/fallout-pnp run test:native:tread-crash
```

The flow imports a disposable active-combat fixture with two shooters, two Corvegas, and assigned crew/passengers. It damages each operational tread through the native Combat calculator. The first vehicle captures its board speed (37 KPH); the second has no usable token speed and requires GM entry (26 KPH). For each crash, it selects occupants, marks a restraint, rolls the results, closes and reopens the sheet, and verifies the dice count, selected occupant results, restraint detail, and rolled data remain available. The manual-speed crash is then dismissed, saved, and checked after a cold app restart; the same speed, crew, restraint, and occupant/frame roll details must still be present. Campaign import replaces active campaign data; use a disposable campaign/device. Run on an installed native device or simulator; a browser preview is not equivalent.

# Native vehicle critical save and reload regression

Run against an installed, launchable Android or iOS build using:

```sh
pnpm --filter @workspace/fallout-pnp run test:native:vehicle-critical-reload
```

The flow imports a disposable campaign with a Corvega, shooter, and moving vehicle token, selects the vehicle's Controls system in combat, manually confirms a critical, and applies Instant Death. It verifies that the Pilot check, steering, and speed changes are blocked immediately while straight movement at the current speed remains available and Engine stays operational. It then saves the campaign to the Campaign Library, switches to an alternate campaign, reloads the saved campaign, and checks all system HP again after a cold app restart. Importing either fixture replaces the active campaign; the saved regression campaign remains in the local library. Use a disposable campaign/device. This must run on native; a browser preview or source-level check is not evidence of native persistence.

# Native aimed vehicle critical save and reload regression

Run against an installed, launchable Android or iOS build using:

```sh
pnpm --filter @workspace/fallout-pnp run test:native:vehicle-critical-nonfatal-reload
```

The flow imports a disposable campaign with a guaranteed-critical test perk, selects the Corvega's Engine, manually confirms a physical hit, and applies the aimed critical effect through the dedicated aimed-shot handler. It verifies the handler reports that character-only effects are skipped, no blindness/cripple injury or knockout condition appears, and every system remains at full HP. Those values are checked again after saving to the Campaign Library, switching campaigns, reloading, and cold-restarting the app. Campaign import replaces active campaign data; use a disposable campaign/device. Run on native; browser previews and source-level checks do not verify native persistence.

# Native manual catalog navigation regression

Run against an installed, launchable Android or iOS build using:

```sh
pnpm --filter @workspace/fallout-pnp run test:native:manual-catalog
```

The flow adds a uniquely named character to the current campaign without clearing existing data. It opens the Mines & Traps Equipment category and a named Deathclaw Bestiary search from the Campaign manual reference, then returns to Campaign after each route and confirms the character remains present. Use a disposable campaign/device if you do not want to retain the test character. This check must run on a native device or simulator; source-level tests and browser previews are not equivalent.

# Native equipment and perk tag search regression

Run against an installed, launchable Android or iOS build using:

```sh
pnpm --filter @workspace/fallout-pnp run test:native:tag-search
```

The flow searches weapon tags in the custom weapon-mod editor and armor tags in the custom perk editor. It saves a uniquely named custom weapon mod with multiple tags, reopens it and verifies the selections, changes the tag set, saves again, and confirms the updated selections after reopening. It also saves a custom perk with multiple weapon and armor conditions, reopens it to confirm the selections, removes one weapon condition, then saves and reopens again to verify the change persisted. The flow checks that changing and clearing tag searches preserves selections and that the custom-tag action opens its input and submit control. The temporary mod, perk, and character are removed at the end; no campaign data is cleared. Run this on a native device or simulator because browser previews do not exercise native text input or taps.

# Native campaign options persistence regression

Run against an installed, launchable Android or iOS build using:

```sh
pnpm --filter @workspace/fallout-pnp run test:native:campaign-options
```

This test imports an older campaign fixture, changes the theme, System Sounds, and Radio independently, force-stops and relaunches the app, and checks all three choices. It then imports the older campaign again and verifies the Western theme and audio compatibility defaults. Finally, it imports a portable campaign with an embedded character portrait and non-default theme, System Sounds, Combat Sounds, and combat-volume choices; it checks the portrait restoration message and all four preferences immediately and after another cold restart. **Import replaces the active campaign**, so use a disposable campaign/device. The test must run on native; browser preview and source-level tests do not verify disk storage or app lifecycle behavior.

The same flow backgrounds and returns to the app while the selected radio station is playing. The expected policy is: backgrounding pauses playback and returning resumes the current radio session; transient calls or other audio interruptions resume only when the operating system restores audio focus (on iOS, when the interruption ends with `shouldResume`; on Android, when audio focus is regained). An alert that does not take audio focus does not force a pause. The test checks that the radio is playing again and that the selected station and 75% volume are unchanged after returning. Run `pnpm --filter @workspace/fallout-pnp run test:native:campaign-options` on both an installed iOS simulator/device and Android emulator/device. This Maestro background/return check does not synthesize a phone call; for a real interruption check, start playback, receive/end a call or another audio-focus interruption, return to the app, and confirm the OS-permitted resume behavior and unchanged station/volume on each platform.

The flow also creates a uniquely named character, raises Agility to 6, and confirms Small Guns is 29%. It saves a portable campaign bundle to the Campaign Library, changes Agility to 7, then loads that saved campaign and reopens the character. The imported character must return to Agility 6 and Small Guns 29%, proving the edited SPECIAL score and dependent derived skill survive campaign export/import. A separate uniquely named character raises Endurance from 5 to 6 and checks Max HP rises from 30 to 32. It saves another portable campaign, changes the live character to Endurance 7 and Max HP 34, then loads the saved campaign and verifies Endurance 6 and Max HP 32 together. The saved campaign entries and test characters remain on the device; use a disposable campaign/device. Run the same command on an installed native build because a browser preview does not verify native campaign storage or import interactions.

# Native imported custom-ammo selector regression

Run against an installed, launchable Android or iOS build using:

```sh
pnpm --filter @workspace/fallout-pnp run test:native:custom-ammo-selector
```

The flow imports a disposable portable campaign with a custom bow, a compatible custom round already loaded, and built-in Arrow ammo. It checks the custom round is listed as loaded, leaves and reopens Combat, then switches to Arrow and back to prove the imported round remains selectable. Campaign import replaces active data; use a disposable campaign/device. This requires Maestro on a native device or simulator; browser previews and source-level tests do not verify native interaction or storage.

# Native custom perk grant restart regression

Run against an installed, launchable Android or iOS build using:

```sh
pnpm --filter @workspace/fallout-pnp run test:native:custom-perk-grants
```

This flow imports a disposable campaign fixture, buys two ranks of a custom perk with per-rank Small Guns and rank-one-only Strength grants, then makes separate skill and SPECIAL edits. After a cold restart it checks both ranks and the combined values, refunds only rank two, and confirms rank one's grants and unrelated edits remain. A second cold restart verifies the partial refund and edits are still saved. Campaign import replaces active campaign data, so use a disposable campaign/device. Source-level tests do not replace running this flow on a native device or simulator.

# Native tactical combat view regression

Run against an installed, launchable Android or iOS build using:

```sh
pnpm --filter @workspace/fallout-pnp run test:native:tactical-combat
```

The flow imports a generated, uniquely named disposable campaign fixture containing three test combatants, a Corvega with assigned pilot and gunner, embedded PNG/GIF board art, and a loaded burst weapon. It uses the existing calculator's initiative tracker, opens the tactical board, switches to and from the calculator, pans over empty board space, and cold-restarts to confirm the roster and board remain available. Campaign import replaces active campaign data; use a disposable campaign/device. This native flow cannot be considered passed from a browser preview or source-level test.

# Native status cleanup and campaign library regression

Run against an installed, launchable Android or iOS build using:

```sh
pnpm --filter @workspace/fallout-pnp run test:native:campaign-cleanup
```

The flow imports and saves an alternate campaign, imports a target campaign with active temporary effects and two injuries, saves that target with a description, corrects one injury cause and clears the other, then clears effects and heals injuries through the native Characters screen before overwriting the library entry. After the overwrite, it force-stops and relaunches the app, confirms the saved campaign name and description remain unchanged in the library, loads the alternate campaign, then reloads the cleaned target campaign. The corrected cause must remain, the cleared cause must remain absent, temporary states must be gone, both injuries must remain as healed history, and the target character's HP and radiation must be unchanged. This replaces the active campaign during the run and leaves both uniquely named campaigns in the local library; use a disposable campaign/device. The Android emulator CI job runs this flow against its cleared test emulator. A source-level or browser check is not a native pass.

# Browser model preview and combat-board regression

Run the browser regression from the repository root using:

```sh
pnpm --filter @workspace/fallout-pnp run test:character-base-browser
```

The flow opens the development-only `character-base-test` route. It verifies an embedded WebP image in the GLB binary buffer, then confirms its texture is visibly rendered on the board and in the model-manager preview rather than replaced by the 2D fallback. It also opens GLB, STL, and invalid-model previews. Repeated scale, position, and rotation adjustments must update rendered bounds without losing the model; changing STL color must update its rendered material; invalid GLB and STL files must keep the 2D standee fallback. It does not import or modify a campaign. These checks are web-only and do not require native device testing.

# Browser combat status popup regression

Run from the repository root with:

```sh
pnpm --filter @workspace/fallout-pnp run test:status-panels-browser
```

The flow uses the seeded browser combat-panel fixture to open and close character and vehicle Status popups. It taps empty map space to deselect each combatant, switches between character and vehicle selections while each popup is open, and confirms no vehicle-selection prompt remains after a popup closes.

# Browser combat action picker layering regression

Run the browser regression from the repository root using:

```sh
pnpm --filter @workspace/fallout-pnp run test:combat-popup-layer-browser
```

The flow seeds a disposable browser character, selects it through the real combat calculator, and opens the combat board. It opens Take Chems and Equip/Switch, switches to the ammo choices, and checks each picker remains visible and receives pointer hits above the map. It also opens Use Skill and the Lay Mine picker and placement dialog, confirms each overlays the map and can be dismissed, then closes the visualizer with each dialog open and checks the dialogs are unmounted. This is a web-only interaction check.

# Browser aimed-critical limb regression

Run from the repository root using:

```sh
pnpm --filter @workspace/fallout-pnp run test:aimed-critical-browser
```

The development-only browser fixture seeds an attacker and a defender holding a pistol and knife. Chromium selects left and right arms and legs in the real combat calculator, rolls an aimed critical, and applies each injury. It repeats all four selections through the visualizer's body-target diagram and embedded attack calculator. The browser checks each injury affects only the selected side and that both held weapons remain equipped after arm injuries. The test uses an isolated browser profile and does not alter a saved campaign.

# Browser character-sheet critical summary regression

Run the web-only character-sheet regression with:

```sh
pnpm --filter @workspace/fallout-pnp run test:character-critical-browser
```

Chromium opens a development-only character fixture and checks that the SPECIAL sheet keeps base critical chance separate from custom bonuses, summarizes rank-scaled chance and damage plus Luck and automatic-critical triggers, and labels weapon/mode restrictions. It raises an owned perk rank and changes the character from above to below a health trigger to verify the visible summaries update. The test uses an isolated browser profile and does not modify a saved campaign.

# Browser combat HUD landscape sizing regression

Run from the repository root with:

```sh
pnpm --filter @workspace/fallout-pnp run test:combat-hud-landscape-browser
```

The browser flow loads the selected-combatant HUD at narrow 568×320 and wide 844×390 landscape sizes. It checks the log, selected name, portrait, Status, weapon and Reload controls, shot modes, and right-side actions remain inside the viewport, do not overlap adjacent groups, avoid page-level scrolling, and receive pointer hits.

It also uses an intentionally long custom weapon name and three-digit AP costs to verify labels stay inside their fixed-size buttons. At both viewport sizes it checks Reload enabled, disabled, and unavailable states, including that the right-side action group remains visible.

# Browser tactical-map performance regression

Run the browser regression from the repository root using:

```sh
pnpm --filter @workspace/fallout-pnp run test:scene-performance-browser
```

The flow loads six distinct 5,000-triangle miniatures on one 3D map, then changes selection and moves a token. It checks that selection updates do not rebuild the scene, movement reuses unchanged model instances, and the browser does not freeze for a second. This is a web-only performance check.

# Browser animated-standee texture regression

Run from the repository root using:

```sh
pnpm --filter @workspace/fallout-pnp run test:animated-standee-browser
```

The development-only `animated-standee-test` route renders six standees using three shared two-frame GIF artworks in Chromium WebGL. Pixel checks verify all six frames animate, disabling animation keeps the first frame, and replacement artwork still renders. The browser also checks that shared artwork creates only three decoded animations and textures, frame timing remains responsive, and five consecutive map changes neither duplicate cached artwork nor retain excess JavaScript heap. This is a web-only check.

# Browser vehicle-wrap artwork regression

Run the browser regression from the repository root using:

```sh
pnpm --filter @workspace/fallout-pnp run test:vehicle-artwork-browser
```

The development-only `vehicle-artwork-test` route renders three browser-encoded transparent WebP vehicle skins in the live 3D board. Pixel checks verify the sampled-color backing in enclosed transparent windows, aligned top-down artwork and extrusion walls, narrow roof details and pinstripes, and disconnected vehicle details. The test also opens the real artwork editor with transparent, opaque, and intentionally invalid WebP files and checks the corresponding transparency, rectangular-block, and decode-failure messages. It then spawns the built-in Corvega on a deterministic fixture board, checks its bundled top image and visible pixels in 2D, and verifies matching bundled-art pixels in the 3D combat scene. It uses generated test state and does not alter campaign data; this is a web-only check.

# Browser Equipment vehicle catalog artwork regression

Run the browser regression from the repository root using:

```sh
pnpm --filter @workspace/fallout-pnp run test:equipment-vehicle-art-browser
```

The development-only Equipment fixture opens the real Equipment screen, selects Vehicles, and seeds an isolated campaign portrait override for the Corvega. Chromium confirms that the photo appears in the catalog row and details editor instead of bundled art, removes it through the real editor control, and verifies that bundled art returns. It also checks bundled art in the list and details card for Corvega and Canyonero, confirms a custom vehicle photo replaces the category fallback, and checks category silhouettes for a built-in profile without bundled art and a custom vehicle without a photo. The fixture uses an isolated browser profile and does not modify the built-in catalog or a user's campaign; this is a web-only check.

To run only the built-in vehicle check:

```sh
pnpm --filter @workspace/fallout-pnp run test:vehicle-built-in-art-browser
```

# Browser 3D vehicle crew badge selection regression

Run the browser regression from the repository root using:

```sh
pnpm --filter @workspace/fallout-pnp run test:vehicle-crew-badges-browser
```

The development-only `vehicle-crew-badges-test` route renders a 3D vehicle with an assigned pilot, gunner, and passenger. Chromium waits for all three portrait textures to load, clicks the camera-facing badges in the WebGL scene, and verifies each hit selects its matching crew member rather than the vehicle.

# Browser hit/miss projectile regression

With the Fallout PnP Expo workflow running, run:

```sh
COMBAT_SHOT_TRACERS_TEST_BASE_URL=https://$REPLIT_EXPO_DEV_DOMAIN pnpm --filter @workspace/fallout-pnp run test:shot-tracers-browser
```

The browser flow opens the dedicated `combat-shot-tracers-test` route, selects its seeded attacker, and exercises the combat visualizer attack popup and both tactical-board renderers. It checks ballistic, laser, and plasma hits and misses against character and vehicle defenders, vehicle-shaped red flashes, miss overshoots, and faded-effect cleanup in 2D and 3D. The 3D path requires Chromium WebGL; the 2D path also asserts the rendered SVG tracer and defender flash.

# Browser multiplayer attack sync regression

With the Fallout PnP Expo workflow running, run:

```sh
COMBAT_MULTIPLAYER_SYNC_TEST_BASE_URL=https://$REPLIT_EXPO_DEV_DOMAIN pnpm --filter @workspace/fallout-pnp run test:multiplayer-combat-sync-browser
```

This test opens separate GM and player Chromium profiles, connects them through the real multiplayer session and board-sync transports, assigns the player character, then sends hit and miss attacks in both directions. It verifies that both peers receive matching events and render single shots plus mixed-result bursts in 2D and 3D, with each shot retaining its own result, timing, and hit or miss feedback. It then disconnects and rejoins the player to the same session, confirms old events do not replay, and checks fresh player and GM attacks render on both peers. To run just the single-shot and burst assertions without the later reconnect check, set `COMBAT_MULTIPLAYER_SYNC_BURSTS_ONLY=1`. The test requires an available Trystero relay and Chromium WebGL for 3D.

# Browser weapon-burst audio tail regression

With the Fallout PnP Expo workflow running, run:

```sh
COMBAT_BURST_AUDIO_TEST_BASE_URL=https://$REPLIT_EXPO_DEV_DOMAIN pnpm --filter @workspace/fallout-pnp run test:burst-audio-browser
```

The browser flow opens the development-only `combat-burst-audio-test` route and plays four shots from the built-in 6.4-second rocket-launcher cue through Expo's browser audio players and the production burst scheduler. It confirms the first three shots use separate players and the fourth only reuses the first player after the original cue has reached its tail. This is a web playback check and does not require native-device testing.

Run `pnpm --filter @workspace/fallout-pnp run test:combat-weapon-sound-browser` to exercise a real single-shot attack in a fresh Chromium profile. The browser selects the seeded attacker and defender, confirms and rolls the attack with the built-in 10mm pistol, then verifies that the expected heavy-pistol MP3 is loaded and playing in an active Expo browser audio player. This is web-only coverage.

# Browser double-shot low-ammo warning regression

Run `pnpm --filter @workspace/fallout-pnp run test:combat-double-shot-ammo-browser` from the repository root. The flow opens the real combat calculator with a built-in double-shot shotgun, selects the fixture attacker and defender, and checks that the selector states its two-round requirement. It verifies the warning and attack-confirmation gate with zero and one loaded round, uses the real reload control to clear the warning at two rounds, and spends one round through a single attack to confirm the warning returns without reopening combat. This is web-only coverage.

# Browser tutorial navigation and dialog regression

Run from the repository root using:

```sh
pnpm --filter @workspace/fallout-pnp run test:app-tour-browser
```

The fresh-browser flow starts the guided tutorial, drags the tip without activating its highlighted control, continues into the campaign, and visits Combat, Characters, Bestiary, Equipment, and Campaign through visible browser clicks. It also opens and closes the Campaign Library and Tool Chest, skips tutorial steps with Next, and follows the next-topic transition. This is web-only and does not require native-device testing.

# Browser campaign-review and activation regression

Run from the repository root using:

```sh
pnpm --filter @workspace/fallout-pnp run test:campaign-review-cancel-browser
```

The fresh-browser flow saves a campaign with a distinct description, renames the saved entry through the Campaign Library, then closes and reopens the library to verify both the new name and original description remain visible and persisted. It also cancels the review summary for both a direct campaign import and a saved Campaign Library load, confirming the active campaign remains unchanged. Finally, it confirms portable and legacy imports and checks that the active campaign's name and record counts match the selected fixture and its review summary; a renamed library entry's name is shown during review and becomes the active campaign name. This is web-only and does not require native-device testing.

# Browser vehicle target campaign-switch regression

Run from the repository root using:

```sh
pnpm --filter @workspace/fallout-pnp run test:vehicle-target-campaign-switch-browser
```

The fresh-browser flow selects Engine on a vehicle, loads another campaign that reuses the vehicle and character IDs, then selects that vehicle again. The new selection must start at Structure rather than retaining Engine. It also opens the system picker before storing and restoring the vehicle; reselecting it must leave the picker closed. This is web-only and does not require native-device testing.

# Browser vehicle-copy NOz availability regression

Run from the repository root using:

```sh
pnpm --filter @workspace/fallout-pnp run test:vehicle-copy-noz-browser
```

The browser flow copies two NOz-equipped vehicles, one with tanks available and one unavailable. It checks the copied form and catalog details, edits each copy, then changes each source vehicle's tank setting and confirms the copy retains its original status. This is web-only and does not require native-device testing.

# Native individual vehicle portrait import regression

Run against an installed, launchable Android or iOS build using:

```sh
pnpm --filter @workspace/fallout-pnp run test:native:portable-vehicle-import
```

The flow imports an individual custom vehicle JSON bundle generated by the same portable vehicle export helper used by the campaign screen. It verifies the portrait restoration result, imports a second bundle with the same ID, chooses **Keep Existing**, then force-stops and relaunches the app. The original vehicle name and its photo preview must still be present. The custom vehicle remains in the campaign; use a disposable campaign/device if needed. Run this on native because browser previews and source-level checks do not verify local portrait-file persistence after a cold restart.

# Browser weapon sound profile editing regression

Run the browser-driven Equipment sound editor flow from the repository root:

```sh
pnpm --filter @workspace/fallout-pnp run test:equipment-weapon-sound-browser
```

The flow seeds a custom weapon assigned to a campaign sound profile, renames that profile, and replaces its audio through the real file picker UI. It verifies short and long clip durations save and remain visible after reopening the profile, unreadable metadata and non-audio selections do not alter the saved sound, and replacements exceeding the campaign's 20 MB audio total are rejected. Chromium uses a temporary profile and suppresses persistence of the large seeded fixture so the run does not alter campaign data.
