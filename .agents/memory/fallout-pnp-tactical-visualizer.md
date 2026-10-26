---
name: Tactical combat visualizer rules
description: User-confirmed visualizer scope, burst shape and vehicle timing.
---

Obstacle art never implies mechanics. Every obstacle remains visual-only unless the GM explicitly enables its occupied geometry and separate movement, sight, or cover flags. Movement and sight blocks are enforced; cover is advisory and uses the existing calculator adjustment.

**Why:** The user confirmed opt-in authored geometry, enforced movement/sight blockers, and manual GM adjustment for marked cover.

**How to apply:** Never infer collision from image pixels. Preserve missing flags as false for old campaigns, render authored cells consistently in 2D/3D, and route cover through the calculator instead of adding a second to-hit rule.

Obstacle artwork belongs to a campaign-wide library, while each map keeps its own placed obstacle instances and their geometry/rules. Removing a premade library item hides it for that campaign but does not erase placed instances.

**Why:** The user chose campaign-wide obstacle artwork so uploaded images can be reused on every map without coupling per-map placement or mechanics.

**How to apply:** Serialize the library with the portable campaign state; keep position, footprint, height, elevation, and rule flags on each map's obstacle instances.

The optional 3D board is a second renderer of the same tactical state, available on phones and web. Keep orbit, pan and zoom controls, support transparent image standees plus GLB/STL models, and retain a 2D fallback. Board-only assets must not overwrite character portraits.

**Why:** The user approved 3D on mobile and web with free camera controls, those asset formats, and fallback when needed.

**How to apply:** Do not fork combat or movement state for 3D. Keep model uploads bounded and portable with campaign data, and leave the 2D board available.

The exact north-up 90° view is a camera reset, not a manual orbit endpoint. The reset should frame the placed battlefield rather than the entire mostly-empty board. Uploaded map backgrounds should remain aligned with the 2D board, while decorative default terrain should not visually lock to the cell grid.

**Why:** The user reported that orbiting to 90° locked the view and that fitting the full 80×60 board made the battle too small to see.

**How to apply:** Keep free orbit short of the straight-down singular angle; reserve exact top-down orientation for the fit/reset control, and keep uploaded map imagery 1:1 with 2D placement.

The 3D board must use the same staggered-row hex coordinates and board bounds as the 2D renderer. Clip map imagery to those playable bounds, and translate pan gestures onto the flat board plane using the camera angle and perspective.

**Why:** Different hex row coordinates widened the 3D map independently of its grid, and direct screen-axis offsets lost alignment at tilted camera angles.

**How to apply:** Share board dimensions between renderers; keep terrain scaling inside the board surface rather than enlarging the playable grid.

Obstacle height and elevation are explicit meters, independent of obstacle artwork. Sight checks use a 1.5 m eye point from each token's authored elevation; legacy sight blockers with no saved height remain full blockers until edited.

**Why:** The user requested looking over low cover and resolving raised targets without deriving tactical rules from art.

**How to apply:** Preserve optional height/elevation values in campaign data, render authored vertical obstacle volumes and token elevation in 3D, and keep 2D artwork decorative.

Vehicle paths can be declared on the driver's character turn or the vehicle's own turn, with no driving AP cost. Every vehicle gets a separate initiative entry after all characters; vehicle entries follow their assigned driver's initiative, with unassigned vehicles last. Ending a vehicle turn resolves only that vehicle's checked path. A moving vehicle without a path or a pending Pilot check blocks turn advancement. Vehicle entries have 0 AP and do not tick character statuses or temporary AC.

**Why:** The user selected separate vehicle initiative entries at the end of the tracker, ordered by driver initiative, superseding the earlier round-end movement choice.

**How to apply:** Keep character AP/status timing unchanged. Do not advance the round while any vehicle entry remains unacted, and preserve this ordering when syncing or loading active combat state.

Burst fire uses the manual drawing's first single hex followed by a fixed three-hex-wide corridor, not an ever-widening cone. Target the nearest combatant first and reroll only missed rounds against subsequent targets without charging ammunition or AP again.

**Why:** The user explicitly chose the diagram interpretation where the text and drawing could be read differently.

**How to apply:** Preserve the original burst direction and attack session while resolving downstream misses.

Vehicle crew assignments include separate Pilot and Gunner roles plus passenger slots derived from the printed passenger capacity. Sum separately listed seating groups and use the maximum endpoint for printed ranges. Keep each character assigned to at most one vehicle seat.

**Why:** The user chose a Crew menu that exposes Pilot, Gunner, and passenger seats using the vehicle profiles' printed capacity.

**How to apply:** Preserve these assignments with each vehicle and campaign map. Treat every assigned occupant as boarded for board visibility and vehicle blast/crash occupant handling.

The combat visualizer should retain the Fallout 2 CRPG feel. Modern game UI influences may improve clarity, pacing, and feedback, but should not replace its classic visual character.

**Why:** The user wants the familiar Fallout 2 feel while allowing modern influences for how the visualizer looks and feels.

**How to apply:** Keep the Fallout-inspired palette, compact control-panel character, and persistent combat HUD; use modern patterns for clearer initiative states, subtle motion, and responsive feedback rather than switching to a generic futuristic HUD.

Browser geometry checks of the full-screen combat modal must wait for its slide-in animation to settle. During the transition, the WebGL canvas can already be ready while its DOM bounds are still translated.

**Why:** An immediate measurement after WebGL initialization reported an intermediate viewport position and falsely looked like panel-induced movement.

**How to apply:** Sample viewport and canvas bounds across consecutive frames before comparing the closed and open panel states.
