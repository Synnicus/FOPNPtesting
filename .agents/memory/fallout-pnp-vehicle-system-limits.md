---
name: Vehicle system limitations
description: Manual-derived behavior for disabled vehicle systems, crashes, wreckage escape, and sea-vehicle capsizing.
---

Apply the manual's per-system consequences when a vehicle system becomes inoperative: engine failure halts the vehicle, controls prevent steering/speed control, drive failure prevents acceleration but permits coasting, tread failure stops the vehicle, and tire failure requires an immediate Pilot check and reduces top speed to 25%. Structural failure remains descriptive.

A failed immediate tire Pilot check must open the crash resolver. Use the vehicle token's captured speed when available; if it is unknown, leave it unset for GM entry rather than substituting top speed. Preselect the assigned crew, while allowing the GM to adjust the occupants.

**Why:** The immediate roll is to avoid a crash, and resolving it without the crash sheet would leave the failure outcome incomplete. Vehicle profiles do not store exact speed, occupants, or restraint state.

**How to apply:** When the failed tire check occurs outside the tactical map, preserve `speedKph` as unknown so the crash resolver requests a speed. Continue using the selected occupant and restraint choices for the actual resolution.

For ground crashes, use the recorded positive tactical-board speed; never substitute top speed. The actual occupants and vehicle frame each take one d10 per full 10 KPH. A restrained occupant's limb-break chance is half speed, rounded up; a d100 result of 5 or less is a head wound and triggers a second, unrestrained limb roll. A head wound caps HP at 10 and knocks the character out for 15 minus Endurance rounds. Uninjured survivors spend one full round escaping wreckage; a broken-limb survivor spends three, unless an uninjured ally spends a full turn helping.

During an active character's wreckage-escape turn, keep that initiative character in the lower HUD even if board focus differs. Disable and gray out their action controls while leaving End Turn available; show the escape countdown in the floating prompt bar above the HUD.

**Why:** A focus mismatch can make End Turn unavailable even though the character must spend their turn escaping. Enabling End Turn globally would risk advancing the wrong character's initiative.

**How to apply:** Use `activeEntryId` as the initiative source of truth for HUD and turn progression; keep `isActive` synchronized when changing entries, prioritize the active escaping character in the HUD, and preserve the countdown above the control row.

Keep captured tactical-board speed separate from any speed later entered by the GM when board speed was unknown. A missing captured speed is not zero and must not be replaced with the GM's resolution input.

Sea vehicles use a separate crash result: no standard impact damage or broken-limb rolls. A failed Pilot check capsizes the vehicle, throws its crew into the water, and sinks unsecured firearms, loose supplies, and heavy metallic armor. Mark occupants as swimming; tactical movement costs triple AP. Keep free-hand and flotation-capacity restrictions as GM adjudication rather than guessing from incomplete inventory weights.

**Why:** Vehicle profiles track only moving/stopped state, and crew/inventory records do not reliably establish actual occupants, restraints, secured gear, or complete flotation weight. Use recorded speed and explicit GM choices instead of inventing those values.

**How to apply:** Preserve the normal vehicle initiative: queue the route on the pilot's turn, resolve its Pilot check and crash on the vehicle's turn, then apply escape time only across a conscious character's own full turn. A capsized vehicle skips route and collision resolution when its turn ends, but still advances initiative. Keep disabled-system effects and the sea exception distinct from ground crash handling. Preserve captured movement facts separately from later GM-entered resolution values.

**Why:** A capsized boat cannot maneuver, but its existing vehicle initiative entry still needs to end normally after the crew and vehicle are updated.

For a failed queued Pilot check, the vehicle completes the full route and crashes at its destination. Nudging is the exception: both drivers roll immediately with −5% per 10 KPH, and each failed driver crashes at the collision point. Running down a pedestrian calls for an immediate Agility roll unless the GM marks the target completely blindsided. A failed dodge uses crash damage (1d10 per full 10 KPH), then normal torso DT/DR; knock the target prone, with standing up costing 4 AP. The optional broken-limb chance equals vehicle speed. Driver attacks apply −25% to weapon To-Hit and −20% to the end-of-round Pilot check. Ground crash exits default to automatic, with campaign options to prompt or never force exit.

**Why:** These rules make queued movement resolve at the route endpoint while preserving immediate collision checks and explicit GM control for pedestrian blindsides and crash egress.

**How to apply:** Keep normal route failures, nudges, run-downs, and sea capsizes on separate resolution paths. Record resolved collisions on the route so they do not reopen; preserve armor mitigation and the 4-AP stand-up action when applying run-over effects.
