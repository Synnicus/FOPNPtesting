---
name: NOz tank availability
description: Vehicle profile compatibility and combat eligibility for Nitrous tanks required by NOz Booster.
---

A NOz Booster can be used only when the vehicle explicitly records Nitrous tanks as available. Older profiles with no saved tank setting are treated as unavailable; the GM can confirm tank availability in the vehicle editor. Vehicles without NOz remain unaffected.

**Why:** The manual requires Nitrous tanks, but older saves never recorded whether they were installed. Assuming tanks exist would silently grant a boost whose prerequisite was never confirmed.

**How to apply:** Preserve the tank-availability flag through vehicle copies, campaign saves, and imports. Keep the check in both the combat action and the shared NOz-use function.
