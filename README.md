# GFN

Mobile GeForce NOW client with gamepad support, shipped as a single `index.html`.

- UI (setup, on-screen controls, mobile cursor/touch modes, gamepads): `src/template.html` + `src/stream.js` (from lotsacookie/singularity `Assets/apps/now`)
- Proxy: `src/{health,wisps,proxy}.mjs` (from rtischeduler/DeepAI)
- Catalog: `src/catalog.json` (from lotsacookie/singularity); embedded gzipped, only loaded if the signed-in account list fails
- Sign-in is always required (NVIDIA email sign-in flow from singularity). Rotate screen: Settings or the in-game button, for portrait-locked devices
- No animations or transitions
- Rebuild: `node build.mjs`; unit tests: `node --test test/build.test.mjs`
