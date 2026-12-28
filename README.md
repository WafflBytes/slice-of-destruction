# Slice of Destruction

A pizza delivery game where the shortest route goes through somebody's living room. Every house, fence, tree and lamp
post is built from separate parts (studs, drywall, bricks, trusses, shingles, furniture). Break enough of what holds a
house up and it comes down.

![The delivery car inside a house, seen through the front porch](docs/screenshot-house.jpg)

## Play

**[Play in the browser](https://wafflbytes.github.io/slice-of-destruction/)**, or download `index.html` from the
[latest release](https://github.com/WafflBytes/slice-of-destruction/releases/latest) and double-click it. It is one
self-contained file of about 5 MB and needs no server or internet connection.

Use Chrome or Edge on a computer with a keyboard or gamepad; there are no touch controls. A desktop graphics card is
recommended. The game picks a picture quality that suits your graphics card; you can change it in Settings.

- **Start shift:** deliver hot pizzas before the clock runs out. Each delivery adds a few seconds, and fewer after every trip. When the bag is empty, go back to the pizzeria for more.
- **Free roam:** the same town without a clock. Choose Clock out in the pause menu to see your receipt.
- **Rampage:** the pizzeria's tank. No clock and no orders: flatten cars, drive through houses and shell the rest. How many of the 48 homes can you level?

| Action | Keyboard / mouse | Gamepad |
| --- | --- | --- |
| Drive, brake, reverse | W / S or arrow up / down | Right / left trigger |
| Steer | A / D or arrow left / right | Left stick |
| Handbrake | Space | A |
| Boost | Shift | X |
| Slow motion | Q | Left bumper |
| Throw a pizza (within 30 m) | F or left click | Right bumper |
| Next order / pick an order | Tab / 1 to 4 | D-pad |
| Change camera | C | Y |
| Put the car back on its wheels (twice: tow it to the road) | R | Back |
| Horn | H | Left stick click |
| Radio on or off | M | Right stick click |
| Pause | Esc or P | Start |

In rampage the controls are the same, except that the mouse, the arrow keys or the right stick aim the gun, F, left click or the right bumper fires it, and C also has a gun sight. Steer without throttle to turn on the spot: one track stands still and the other pulls the tank around.

To hand a pizza over, stop next to the customer. You cannot pass it through a wall: make a door, or throw it. To repair the car, stop at the pizzeria or the gas station.
If the car is wedged in rubble, keep the throttle down: it works itself free.

![Driving through the living room and kitchen of an open-plan house](docs/screenshot-inside.jpg)

## Develop

You need Node.js 22.12 or newer.

    npm install
    npm run dev          # http://localhost:5173, and lab.html?m=<name> for single modules
    npm run typecheck
    npm run build        # writes dist/index.html

| Tool | What it does |
| --- | --- |
| `tools/sim.ts` | Crash test for one building without a browser: `node --experimental-transform-types tools/sim.ts house 1 18 0 7` |
| `tools/matrix.sh` | 42 crash tests over all house types, in about 15 seconds (needs Bash and Python) |
| `tools/shot.mjs` | Screenshots on the real graphics card. `--inject tools/play.js` adds scripted driving, `--inject tools/bot.js` a bot that plays by itself |

Every push to `main` is type-checked, built and published to GitHub Pages.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how destruction works and where to find each module.
Three.js draws the game and Jolt runs the physics. All models, textures and sounds are generated in code.

## License

[MIT](LICENSE). The built game includes [Three.js](https://github.com/mrdoob/three.js) and
[Jolt Physics](https://github.com/jrouwe/JoltPhysics.js), both under the MIT License; their notices are at the top of the built file.
