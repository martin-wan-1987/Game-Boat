# City first-person and dam elevator QA

Candidate commit `a3a3f61`, with city collision support from `ca92791`.

## Verified

- `node --check src/city-elevator.js src/city-harbor.js src/input.js src/main.js src/ui.js`
- `node tools/city-operations-check.mjs`
- Chromium headless city smoke on the local entry. C toggles first-person, WASD moves over `landscape.walkHeight`, E starts the elevator, cabin progress is continuous, the camera remains aligned to the cabin floor at the wall crest, and E exits the cabin. Browser page errors were empty.

## Scope and limits

The default city entry remains the overview camera so existing city operations and orbit/pinch flows keep their entry state. The first-person and elevator controls are available from the HUD with keyboard and touch buttons. Physical iOS and Android devices, official simulators, the full mobile viewport matrix, and visual screenshot review remain unverified in this focused check.
