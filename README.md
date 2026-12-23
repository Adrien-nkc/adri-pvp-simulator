# Adri PvP Simulator — Spelunky-style co-op caves

A local Spelunky 2-inspired exploration prototype built with React, TypeScript, and Vite.

The game uses a shared destructible cave world with a front layer and a back layer. It runs fullscreen with no HUD: P1 (Ana) is playable and P2 is an idle cyan dummy.

## Controls

### Player 1 (Ana)
- `A` / `D` — move (run by default)
- `Shift` — walk while moving
- `Space` — jump; on a rope it cancels the climb and hops off
- `S` — crouch; crouch + `S` also deploys a rope downward
- `W` — climb up a rope / aim throws upward
- `J` — whip; crouch + `J` picks up when your hand is empty
- `K` — throw/place a bomb from inventory
- `L` — deploy a rope from inventory
- `;` — enter a nearby door / change layer

`R` resets the level.

## Design notes

- One held world item per player (currently rocks); bombs and ropes are inventory counts, starting at 4 each.
- Ropes become climbable geometry; jump or left/right input gets you off.
- Doors teleport between paired locations on the front and back layers.
- Whips, stomps, thrown items, bombs, and explosions interact with enemies, items, ropes, doors, and destructible terrain.
- Sprites are extracted Spelunky 2 textures under `public/spelunky/textures/`.
