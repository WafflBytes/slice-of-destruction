# Slice of Destruction: architecture

A browser game (Three.js r188 WebGL2, Jolt physics WASM, TypeScript, Vite, no other runtime deps). You drive a pizza
delivery car through a suburb where every house, fence, tree and lamp post is built from real parts and can be destroyed.
The shortest route to a customer is often through somebody's living room.

**Look:** late-afternoon golden hour in a believable American/Italian-flavoured suburb. Realistic proportions and materials,
warm low sun, long shadows, lived-in interiors. Not toy-like, not neon, not low-poly-flat. Target machine: desktop GPU at 60+ fps.

## Conventions
- Metres, kg, seconds. Y up. Ground is y = 0 (road surface y = 0, sidewalks/lawns/lots y = 0.0 too: the ground is physically flat; curbs are visual only).
- Yaw rotates about +Y: world = (x + cos*lx + sin*lz, z - sin*lx + cos*lz). A thing's front is local +Z. Cars drive towards local +Z.
- World generation is deterministic: use `Rng` from `src/core/math.ts`, never `Math.random()` (fine for transient particles).
- TypeScript strict; `npx tsc --noEmit` must pass. Import with `.ts` extensions. No new npm dependencies.
- No external assets or network requests: textures, models and sounds are generated in code.

## Core
- `src/core/materials.ts`: `Mat` (how it breaks) and `Tex` (how a face looks) enums with `TEX_SCALE`.
- `src/core/blueprint.ts`: `BlueprintBuilder`, the one way to make destructible things. `src/lab/sample.ts` is worked example usage.
- `src/core/structRender.ts`, `solver.ts`, `physics.ts`, `iface.ts`, `src/world/layout.ts`.

### How destruction works (what builders must respect)
Every piece is one convex solid. `build()` finds touching pieces (gap < 4.5 cm) and bonds them. Same group = nailed together;
different group (`loose()`) = merely resting on top. A load solver finds a path from every piece down to the ground through bonds.
Pieces with no path fall, so **`builder.floating` must be empty after build()**. When the car breaks studs, what they carried collapses.
So build like a carpenter: roof on trusses, trusses on top plates, plates on studs, studs on the slab, drywall and siding on the studs.
Call `anchorBelow(y)` last with the slab height so everything standing on the slab is grounded.
Break pieces up: walls in shards of 0.5-0.8 m, beams in 2-3 parts. Avoid pieces that interpenetrate by more than ~2 cm (they pop apart when freed)
and coplanar overlapping faces (z-fighting). Mark everything that cannot be seen from outside with `interior: true`.
Texture tint slots: slot 0 is white; slots 1..15 come from the instance palette.

## Dev tools
- `npm run dev` serves the game on http://localhost:5173. There is no hot reload: refresh the page after a change.
- Put a viewer for a module in `src/lab/<name>.ts` exporting `default (q: URLSearchParams) => void`, and open it as `lab.html?m=<name>`.
  `src/lab/stage.ts` gives a lit stage with `place(blueprint, palette, x, z, yaw)`, URL params cam=, tgt=, fov=, explode=, hide=.
- `node tools/shot.mjs "lab.html?m=sample&cam=5,3,7&tgt=0,1,0" shots/sample.png` takes a screenshot and prints console errors.
  The header of `tools/shot.mjs` lists its options. Set `CHROME` if it cannot find your browser.

## Where things are
| Path | What it does |
| --- | --- |
| `src/core/destruct.ts` | Runs the destruction: breaking pieces, collapses, rubble, explosions |
| `src/world/houses.ts`, `furniture.ts`, `house/` | House types and what is in them |
| `src/world/props.ts`, `prop/` | Trees, fences, lamps, the pizzeria, the gas station |
| `src/world/layout.ts`, `ground.ts`, `textures.ts`, `texgen/` | Street plan, ground surface, generated textures |
| `src/car/` | Car physics, car models with dents and loose panels, people |
| `src/car/chassis.ts`, `tank.ts`, `tankModel.ts` | What the game needs from anything you drive; the tank's two separately driven tracks; its model and moving links |
| `src/game/gunner.ts` | Rampage: aiming, turret, shells |
| `src/game/game.ts` | Main loop, rules, camera |
| `src/game/town.ts`, `slabs.ts`, `residents.ts`, `cars.ts`, `orders.ts` | Placing the town, breakable foundations, people, traffic, orders |
| `src/fx/` | Light, shadows, post-processing, particles, sound |
| `src/ui/` | Menus and head-up display |
