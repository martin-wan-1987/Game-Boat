# City first-person and dam elevator QA

Candidate commit `1be1e96`, with city collision support from `ca92791`.

## Verified

- `node --check src/city-elevator.js src/city-harbor.js src/input.js src/main.js src/ui.js`
- `node tools/city-operations-check.mjs`
- Chromium headless city smoke on the local entry. C toggles first-person, WASD moves over `landscape.walkHeight`, E starts the elevator, cabin progress is continuous, the camera remains aligned to the cabin floor at the wall crest, and E exits the cabin. Browser page errors were empty.
- Public GitHub Pages entry was fetched at `?play=1&mode=city&v=1be1e96`; the deployed HTML exposes the first-person and elevator controls. The public Noah's Ark entry passed `tools/boot-check.mjs` with no console or page errors.

## Scope and limits

The default city entry remains the overview camera so existing city operations and orbit/pinch flows keep their entry state. The first-person and elevator controls are available from the HUD with keyboard and touch buttons. Physical iOS and Android devices, official simulators, the full mobile viewport matrix, and visual screenshot review remain unverified in this focused check.
