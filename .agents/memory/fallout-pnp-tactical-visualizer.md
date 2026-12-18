---
name: Tactical combat visualizer rules
description: User-confirmed visualizer scope, building alpha, burst shape, and vehicle timing.
---

Obstacle art never implies mechanics. Library items carry editable defaults for movement, sight, cover, and difficult terrain. Premade templates generally block sight, count as cover, and mark difficult terrain without blocking movement; Junk fence is the exception, using a vertical wall that blocks movement by default. Custom or legacy missing flags remain off. New placements copy library defaults; existing map obstacles keep their own settings. Movement and sight blocks are enforced; cover is advisory and uses the existing calculator adjustment.

**Why:** The user requested reusable obstacle rule defaults, then specified that the junk wall preset is vertical and blocks movement by default.

**How to apply:** Never infer rules from artwork. Copy saved library flags into new placements, preserve existing placed obstacles, render authored cells consistently in 2D/3D, and route cover through the calculator instead of adding a second to-hit rule. Vertical walls are one edge segment selected by the nearest tapped edge; they block crossing without occupying either adjacent cell so characters can stand beside them.

Obstacle artwork and optional STL models belong to a campaign-wide library, while each map keeps its own placed obstacle instances and their geometry/rules. Removing a used library item hides it but preserves the asset for existing placements.

**Why:** The user chose campaign-wide storage for both obstacle artwork and STL models so assets can be reused across maps without coupling per-map placement or mechanics.

**How to apply:** Store each artwork/model once in the portable campaign library and reference it from map placements. Keep position, footprint, sight height, elevation, and rule flags on each map; 3D display height is visual-only. Continue accepting legacy inline obstacle images.

For STL-only obstacle items, store a compact captured 3D image as the library-card thumbnail. Keep that snapshot separate from obstacle artwork so preview scenery or grid lines never become the 2D map image.

**Why:** The 3D snapshot is for recognizing the model in the library; it can include preview context that does not belong inside a map obstacle's artwork.

**How to apply:** Prefer authored obstacle artwork for 2D rendering. Use the captured snapshot only for the library thumbnail, and include it in campaign asset-size accounting.

Selecting a placed obstacle opens a floating editor that does not cover the entire map. Keep pan, pinch, orbit, and wheel zoom available during character, vehicle, and obstacle placement and editing. Pending character/vehicle placement captures map taps for location; obstacle placement remains active after each valid placement and exits through Cancel. Occupied hits must not switch selection or open an editor while placement is active.

**Why:** The user wants free camera control and explicit placement-mode cancellation, so map taps cannot accidentally switch to another character or obstacle.

**How to apply:** Enable camera gestures outside explicit movement/GM-token-move modes. Route active placement taps before ordinary entity selection; keep valid obstacle placements active and ignore occupied entity hits until Cancel.

Browser checks for obstacle selection must project cells through the current renderer camera. On narrow screens, choose an affected map cell outside the floating editor instead of assuming a neighboring hex is tappable.

**Why:** Fixed screen coordinates miss placed obstacles after camera changes, and the phone-sized editor can cover every neighboring hex around a selected obstacle.

**How to apply:** Derive 3D taps from the live camera pose; on mobile, test footprint edits using an unobscured map point.

Obstacle width and length scale artwork only; without a manually authored affected-cell list, an obstacle affects only its anchor hex. Resizing must never expand movement, sight, cover, or terrain cells.

**Why:** The user wants obstacles to follow the vehicle rule: displayed size is independent of occupied hexes.

**How to apply:** Default new and legacy obstacles to one affected hex, preserve explicitly edited cells across artwork resizing, and let the footprint editor be the only way to change affected hexes.

The optional 3D board is a second renderer of the same tactical state, available on phones and web. Keep orbit, pan and zoom controls, support transparent image standees plus GLB/STL models, and retain a 2D fallback. Board-only assets must not overwrite character portraits.

**Why:** The user approved 3D on mobile and web with free camera controls, those asset formats, and fallback when needed.

**How to apply:** Do not fork combat or movement state for 3D. Keep model files portable with campaign data without app-imposed file-size or triangle-count caps; retain structural validation, texture safeguards, and the 2D board fallback.

The map-level Remove Bases option hides miniature bases under non-vehicle characters in 3D while leaving facing arrows visible on the map. It defaults off for legacy and new maps.

**Why:** The user wants character art to stand directly on the map without losing its directional cue.

**How to apply:** Persist this as a tactical-board visual option; when enabled, place character art and its facing arrow at ground height and omit only the base meshes. Do not affect vehicles or 2D icons.

Set Direction affects only 3D standee art; its 2.5 D camera-facing mode defaults on and flips the artwork according to the actual plane's unmirrored front, which is 180° from the base arrow under the current yaw composition. Keep the base arrow and camera-side calculation in one clockwise compass basis: 0° faces −Z and 90° faces +X. Side mirroring stays centered without changing standee translation, and the preview uses the token's current facing.

**Why:** The user removed the manual Mirror control and wants direction-oriented art to face the camera while showing a mirrored back when viewed from behind. PlaneGeometry's +Z front normal is opposite the base arrow after the standee's existing negative-yaw transform; testing the arrow directly made the 2.5 D mode choose the wrong side and visibly flip the sprite on toggle.

**How to apply:** Persist direction and 2.5 D mode with character board appearance, default 2.5 D on when no value is saved, derive artwork-side selection from the actual rendered plane front (base-arrow heading + 180°), and preview using the current token facing. Mirror around the standee origin. Keep this independent of icon crop and uploaded 3D-model controls.

Animated GIFs used as 3D standee art are a map-level opt-in; off means the existing first-frame-only display.

**Why:** The user wants control over animation without changing the default appearance or 2D icon behavior.

**How to apply:** Animate only 3D standee textures when the map option is on; keep the first-frame path as the default and fallback for unsupported GIFs.

The exact north-up 90° view is a camera reset, not a manual orbit endpoint. The reset should frame the placed battlefield rather than the entire mostly-empty board. Uploaded map backgrounds should remain aligned with the 2D board, while decorative default terrain should not visually lock to the cell grid.

**Why:** The user reported that orbiting to 90° locked the view and that fitting the full 80×60 board made the battle too small to see.

**How to apply:** Keep free orbit short of the straight-down singular angle; reserve exact top-down orientation for the fit/reset control, and keep uploaded map imagery 1:1 with 2D placement.

On first load, center both 2D and 3D cameras on the active initiative combatant when that character has a placed token; otherwise fall back to the first placed combatant. Keep the fit/reset control focused on the placed battlefield, not the whole empty map.

**Why:** The user asked for the visualizer to open centered on the current initiative character rather than an unrelated token or empty board.

**How to apply:** Use initiative state only for initial framing; preserve manual camera movement and the existing tactical-battlefield fit behavior.

When initiative changes, offline and GM views select the active combatant and smoothly center both 2D and 3D cameras. Online players follow only their assigned character when that character's turn becomes active. Respect reduced-motion preferences in 2D; the cinematic camera setting remains specific to 3D attack-shot sequences, not turn focus.

**Why:** Automatic following reduces solo/GM camera management without pulling online players to another character's position.

**How to apply:** Watch active-character changes in both the local visualizer and online-player fallback. Follow every active character offline/as GM, but follow an online player's assigned character only; keep the 3D cinematic toggle scoped to its slow-motion attack sequence.

For hex-grid attacks, show a straight center-to-center sightline and measure shot distance from its geometric length using the hex spacing as the meter scale. Keep stepped cell sampling for obstacle and cover checks only.

**Why:** The user asked for a straight attack line and distance measured by comparing line length with hex width, rather than counting a zigzag cell path.

**How to apply:** Use the unquantized endpoint geometry for the displayed segment and distance; retain quantized cells for checking blockers and cover.

Animated character GIFs move in the selected combat HUD portrait and in 3D standees only when the map animation option is enabled; otherwise standees use the first frame. Preserve GIF alpha while compositing every frame.

**Why:** The user requested opt-in standee animation in map settings while keeping animation out of ordinary character views, and needs transparent regions to stay clear during frame updates.

**How to apply:** Keep the original GIF for the combat HUD portrait and enabled 3D standees; render the first frame for other views and when the map option is off. Initialize and clear transparent GIF canvas regions as alpha zero, independent of palette background-index values.

The 3D board must use the same staggered-row hex coordinates and board bounds as the 2D renderer. Clip map imagery to those playable bounds, and translate pan gestures onto the flat board plane using the camera angle and perspective.

**Why:** Different hex row coordinates widened the 3D map independently of its grid, and direct screen-axis offsets lost alignment at tilted camera angles.

**How to apply:** Share board dimensions between renderers; keep terrain scaling inside the board surface rather than enlarging the playable grid.

Embedded WebP GLB textures are supported in the shared 3D loader. KTX2/Basis textures remain omitted and must be identified by format until a compatible transcoder is available for Expo GL.

**Why:** Three.js KTX2 transcoding needs a bundled Basis WASM decoder and worker setup that the current Expo GL loader does not provide; stripping such textures without a notice makes models appear silently untextured.

**How to apply:** Preserve WebP extension metadata and native image handling. Keep KTX2/Basis omissions explicit until decoding works on both web and Expo.

Obstacle height and elevation are explicit meters, independent of obstacle artwork. Sight checks use a 1.5 m eye point from each token's authored elevation; legacy sight blockers with no saved height remain full blockers until edited.

**Why:** The user requested looking over low cover and resolving raised targets without deriving tactical rules from art.

**How to apply:** Preserve optional height/elevation values in campaign data, render authored vertical obstacle volumes and token elevation in 3D, and keep 2D artwork decorative.

Obstacle library settings preview each item in 3D and store default artwork dimensions and affected-cell offsets. Support height matches visual height by default; a custom-support option enables a separate value. New obstacle defaults are 0.625 m, half the former 1.25 m spawn height. Changing a placed obstacle's visual height also updates support height.

**Why:** The user requested per-library spawn defaults and 3D previews, halved both height defaults, and clarified that separate support height must be opt-in while visual changes keep automatic matching.

**How to apply:** Copy library dimensions, affected cells, and both heights into new placements. Keep support matched unless the custom-support option is enabled; changing visual height on a placed obstacle also updates support. Preserve explicitly authored map values and migrate only legacy defaults.

Vehicle paths can be declared on the driver's character turn or the vehicle's own turn, with no driving AP cost. Every vehicle gets a separate initiative entry after all characters; vehicle entries follow their assigned driver's initiative, with unassigned vehicles last. Ending a vehicle turn resolves only that vehicle's checked path. A moving vehicle without a path or a pending Pilot check blocks turn advancement. Vehicle entries have 0 AP and do not tick character statuses or temporary AC.

**Why:** The user selected separate vehicle initiative entries at the end of the tracker, ordered by driver initiative, superseding the earlier round-end movement choice.

**How to apply:** Keep character AP/status timing unchanged. Do not advance the round while any vehicle entry remains unacted, and preserve this ordering when syncing or loading active combat state.

Driving terrain is saved per map and its Pilot modifier applies to every vehicle on that map. New and legacy maps default to Bad road / open field (+0) unless the GM changes it.

**Why:** The user wants one map setting to update the terrain modifier for every vehicle, replacing independent terrain choices in each driving panel while preserving the existing default.

**How to apply:** Read the selected map's terrain for every vehicle driving plan. Keep this separate from the walking AP difficult-terrain multiplier.

Burst fire uses a continuous stray-fire cone that begins just behind the intended target and opens to three cell-widths at maximum weapon range. Resolve missed rounds sequentially against the next living character in the cone, with the normal hit and damage flow and no extra AP or ammunition.

**Why:** The user explicitly replaced the fixed-width corridor preview with a continuous cone blooming from behind the intended target.

**How to apply:** Keep the cone geometry identical in 2D and 3D and use the same geometry to find follow-up targets; preserve normal per-target combat resolution and the existing manual rule that only missed rounds move on.

Vehicle crew assignments include separate Pilot and Gunner roles plus passenger slots derived from the printed passenger capacity. Sum separately listed seating groups and use the maximum endpoint for printed ranges. Keep each character assigned to at most one vehicle seat.

**Why:** The user chose a Crew menu that exposes Pilot, Gunner, and passenger seats using the vehicle profiles' printed capacity.

**How to apply:** Preserve these assignments with each vehicle and campaign map. Treat every assigned occupant as boarded for board visibility and vehicle blast/crash occupant handling.

When placing an assigned vehicle crew member as an independent board token, identify their vehicle and seat and require confirmation. Keep the seat assignment if either confirmation or placement is canceled; release it only when the board placement is confirmed.

**Why:** The user wants a clear warning with Proceed/Cancel before removing an occupant from their vehicle, without losing the assignment if the placement itself is canceled.

**How to apply:** Stage the character normally after warning. On final placement confirmation, clear the crew seat and place the character at the selected board cell in the same board update.

The 3D board rebuild effect disposes and reloads scene textures, so transient aim, burst-target, and attack-animation overlays must update in place instead of rebuilding terrain and standees. Other array-valued scene props must keep stable references during transient UI updates such as facing-dial movement.

**Why:** Rebuilding the full 3D scene during target changes or burst attacks briefly removes terrain, standee textures, and any active shot meshes. The player's local effects can work even while a GM-side update clears the remote effects.

**How to apply:** Keep transient aim and burst overlays in separately synced groups; do not put their props in the full-scene rebuild effect. After any full-scene rebuild, reattach the current shot-animation props. Pass received multiplayer FX explicitly into the combat visualizer. Memoize other overlay arrays and reuse module-level empty arrays. Keep transient facing previews on their in-place rotation path. Retry transient 2D/3D asset loads, refresh board assets on app resume, and rebuild textures after WebGL context restoration.

Remote combat FX timestamps use the sender's clock, so rebase event and motion start times when each peer receives the event. Carry player attack visuals on the host-acknowledged combat result as well as the transient FX channel; authorize mounted-weapon vehicle visuals through the assigned gunner.

**Why:** A dedicated transient event can be dropped or rejected before the associated combat result arrives, and mounted-weapon visuals are keyed to a vehicle even though the player's AP owner is the gunner.

**How to apply:** Normalize timestamps before storing or relaying received events; deduplicate redundant FX/result paths by event ID. Retry player FX delivery briefly until the host echoes the event, acknowledging duplicate retries directly. Confirm actor ownership against the assigned character or that character's gunner seat. Keep shot and melee effects in-place in 3D.

The combat visualizer should retain the Fallout 2 CRPG feel. Modern game UI influences may improve clarity, pacing, and feedback, but should not replace its classic visual character.

**Why:** The user wants the familiar Fallout 2 feel while allowing modern influences for how the visualizer looks and feels.

**How to apply:** Keep the Fallout-inspired palette, compact control-panel character, and persistent combat HUD; use modern patterns for clearer initiative states, subtle motion, and responsive feedback rather than switching to a generic futuristic HUD.

Facing uses compass bearings: 0° is north and positive angles rotate clockwise. Convert compass headings to screen-space vectors before calculating a vehicle path: north is negative Y, east is positive X. The direction dial's indicator icon starts at northeast, so compensate its baseline to keep the needle aligned with the numeric bearing. Keep the dial's layout width fixed and derive touch movement from the gesture's starting point so labels or preview updates cannot shift it under the finger. Characters turn toward selected attack targets and their movement destination; vehicles use their resolved driving-path heading. Keep board-facing separate from local vehicle art/model orientation: token settings change board heading, while artwork alignment and 3D model rotation stay fixed to define the vehicle's front. Show facing arrows in both combat board views and model previews; rotate 3D bases/models, not standee artwork.

**Why:** The user requested a facing dial with automatic turning, vehicle orientation during driving, arrows on 2D and 3D combat boards, upright standee artwork, and a persistent vehicle-front alignment separate from board direction. They also reported the mobile dial shifting while dragging and pointing northeast when its readout showed north, and a straight driving preview extending from the vehicle's right side instead of its front.

**How to apply:** Keep readout precision stable, offset the indicator's built-in northeast orientation so zero degrees points north, and prevent the gesture from moving its parent layout. Derive bearings from shared board coordinates for both square and hex grids. Apply token facing as board heading; compose it with a vehicle's local artwork or model orientation without mutating either setting. Rotate the miniature base and 3D model as a unit, leave billboard standee textures unrotated, and render a board-direction arrow in both visualizer modes.

Browser geometry checks of the full-screen combat modal must wait for its slide-in animation to settle. During the transition, the WebGL canvas can already be ready while its DOM bounds are still translated.

**Why:** An immediate measurement after WebGL initialization reported an intermediate viewport position and falsely looked like panel-induced movement.

**How to apply:** Sample viewport and canvas bounds across consecutive frames before comparing the closed and open panel states. Before projecting a test tap into 3D, repeat the stability check after each panel or mode transition; WebGL can be ready before its input bounds finish resizing.

Generated vehicle models from 2D artwork keep the image texture on top, while their extrusion sides default to the dominant visible artwork color. A character-owned artwork color can override that sample; it is separate from custom STL model tint.

**Why:** The user wants generated vehicle shapes to match their source artwork without losing its texture, while still allowing a custom side color.

**How to apply:** Sample alpha-visible artwork pixels for the default side color, preserve the original image on the top surface, and apply the override only to image-generated extrusions rather than custom GLB/STL materials.

3D character standees use transparent cutout variants for built-in white-background art. Never color-key white from user-supplied character portraits or board artwork; custom images must provide their own transparency. Draw both theme-primary outline layers from the source image's alpha.

**Why:** The user reported white pixels being erased from custom portraits and creating holes, and specified that automatic background removal is only for pre-generated standees.

**How to apply:** Enable white-background removal only for the built-in race-standee fallback. Preserve every custom image pixel and its authored alpha; use that same alpha mask for both outline layers.

Uploaded board artwork remains the 3D character standee source. The source selector, icon zoom, and crop offsets affect only the 2D round icon; board artwork fits fully inside the circle, while the character portrait keeps its cover crop. Standee zoom, width/height, and XYZ placement are independent of the round icon and never move the base. When a custom 3D model is present, show its model-transform controls instead of the image-standee fit controls.

**Why:** The user wants board artwork fully visible in the round icon and clarified that selecting a portrait or moving the icon crop must leave the uploaded 3D standee unchanged. They also want separate bounds and position controls for the 3D standee, including vertical floating/submerging.

**How to apply:** Keep board artwork and portrait data separate; use contain/meet for board artwork in the round preview and 2D renderer, and keep source selection, `iconZoom`, and crop offsets confined to the 2D icon. Use standee zoom and independent width/height factors for the image standee, and reuse the existing XYZ transform controls only when no custom model is uploaded; keep the base centered and fixed.

The aimed-shot picker uses the target's selected 2D board art when available, including transparent custom standees, and applies the same theme tint and body-region overlay as the default race standee. Otherwise use the race-tag-resolved standee; vehicle targets keep their vehicle-specific diagram art.

**Why:** The user wants custom transparent 2D standees to appear in the targeting menu with the same matching body-region treatment as default standees.

**How to apply:** Resolve the selected target's board-art source using the same source preference as the 2D board, preserve image alpha through tinting and overlays, fall back to race-tag art, and leave vehicle archetypes on their dedicated vehicle illustration.

Health and AP billboards must depth-test against standee alpha so their bars cannot draw across opaque artwork. Keep depth writing disabled for the bars.

**Why:** The user wants health and action-point bars hidden wherever they overlap standee artwork.

**How to apply:** Keep standees writing depth only for alpha-visible pixels; use depth testing for status indicators and avoid writing their depth.

Transparent pixels in building wall textures are visual-only; they do not create movement openings or change sight rules.

**Why:** The user chose visual-only behavior for transparent wall cutouts.

**How to apply:** Preserve alpha when rendering building textures, but never infer movement or sight mechanics from transparent pixels.
