# LOOPCREW

A five-level time-loop heist for one player and up to five recorded clones. Every model, icon, effect and sound is generated locally. The game runs entirely in the browser with Three.js and Web Audio.

## Play immediately

Open `LOOPCREW.html` in a modern desktop browser with WebGL 2 enabled. The standalone file works offline. To play from the source project, use Node.js 22.23 or later and npm.

```sh
npm ci
npm run dev
```

Open the local address printed by Vite. To build, run `npm run build`. This type-checks the project, builds the static site in `dist/`, and creates `dist/LOOPCREW.html` as a single-file edition. Run `npm run preview` to serve the production build locally.

## Your first heist

1. Hold **W** to walk up-right. Stop on the blue plate when the red door opens.
2. Press **Space**, then choose **Keep**. Your clone will retrace the walk and stay on the plate.
3. In the new loop, press **W** briefly to line up with the doorway. Use **D** to cross once the clone opens it. Approach the yellow diamond and press **E**.
4. Carry it onto the green exit. Choose **Watch full replay** to see the winning run and its entire crew together.

The clock starts on your first move, interaction or speed change. Use the question mark for the field guide and optional hints for the selected level. You can open any heist from **Levels**. The game saves completion marks locally when browser storage is available. Switching levels or reloading clears the current recordings.

## Music and motion

The score is original and synthesized live. It idles on a ticking clock, then adds strings, drums and brass as the loop runs down, when a guard is alerted and when someone takes the loot. The last five seconds speed up. Later heists play faster with their own string figure. Turn the music off separately from sound effects in the pause menu.

The lights follow the beat. If your system asks for reduced motion, camera movement and interface animations are turned off.

## Controls

| Control | Action |
| --- | --- |
| WASD or arrows | Move along the floor grid. W goes up-right, D down-right, S down-left and A up-left. Combine keys for diagonals. |
| E | Interact with a nearby panel or take the loot. Plates respond to weight. |
| Space | End the loop early, or skip a winning replay. In a dialog, press the selected button. |
| K | Keep a finished recording when there is room. |
| R | Retry the current loop with the same crew. |
| F | Cycle through 1×, 2× and 4× speed. |
| Esc or P | Pause. Esc also dismisses the guide. |
| M | Toggle sound. |
| Touch | Drag the joystick in the direction you want to move, tap E to interact and use the on-screen controls for loop actions. |

**Keep** adds a numbered clone. **Retry** discards the current attempt. **Restart level** clears the whole crew. Select a numbered clone under the board to delete it and reset the current attempt. The timeline shows each recording in its clone's color, the current player in yellow, movement as solid bars and interactions as white marks.

## Rules and levels

Clones repeat the original inputs in the changed world. If an interaction has a different outcome or a clone drifts more than 0.12 tiles from its recorded path, it stops, turns red and emits a noise. The guard follows a route to the noise and returns to its post. A decoy panel rings a remote speaker behind the guard. A sighting of any runner or contact with an active laser ends the loop immediately. Failed attempts can still be kept. A crew member carrying the loot must reach the exit before time runs out.

| Heist | Time | Puzzle |
| --- | ---: | --- |
| Pressure Point | 20 s | Leave a clone on the plate to hold a door. |
| False Signal | 20 s | Coordinate a remote decoy with a crossing. |
| Blind Spot | 18 s | Disable the camera while the plate holder moves. |
| Time Lock | 16 s | Coordinate a plate holder, a switch operator and a runner. |
| Crossed Wires | 24 s | Combine the camera, plate, laser and guard. Using the one-shot switch early breaks a clone's plan. |

## Tests

```sh
npm test
npm run test:browser
```

The first command runs the headless Node tests. They play scripted input sequences for all five levels, compare complete states during deterministic replay and cover blocked paths, mismatched interactions, noise, alarms, timing, deletion and the clone limit. They do not require a browser or a GPU.

The second command starts a temporary Vite server and drives a headless browser through Playwright. Windows uses installed Microsoft Edge by default. On other systems, install the browser once with `npx playwright install chromium`. Set `BROWSER_CHANNEL` to `chrome` or `msedge` to select an installed browser. An optional `BASE_URL` can point to an already served build or an absolute file URL for the standalone version. Screenshots go into `screenshots/` or the directory set by `GAME_SHOTS`. Console errors and uncaught page exceptions fail the test.

GitHub runs both commands on every pull request and before each publish. A failing test stops the site from updating.

## Project layout

- `src/sim.ts` implements fixed 60 Hz movement, collision, interactions, guard navigation, sight, recordings and victory. A frame stores its input mask, position and interaction result. Clones act oldest first. An early recording leaves its clone standing still after its last tick.
- `src/levels.ts` contains the tile maps, timers, signal connections and hints. Coordinates identify tile centers.
- `src/models.ts` and `src/view.ts` build and render the isometric scene. Vision cones use the simulation's wall intersections.
- `src/main.ts` converts input into ticks, draws the HUD and manages attempts and replays. `src/audio.ts` synthesizes sound effects and mixes them with the score in `src/music.ts`. `src/effects.ts` draws sparks, dust and confetti. Visual effects never change the simulation.
- `tests/solutions.ts` contains reproducible input sequences. `tests/browser.mjs` and `tests/heist.mjs` exercise the UI through Playwright.
