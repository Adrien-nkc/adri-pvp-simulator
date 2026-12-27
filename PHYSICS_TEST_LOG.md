# Spelunky 2 physics comparison

One block is one tile. Distances start at release. Reference numbers below are printed by the Spelunky 2 Throw logger on flat ground. Unmeasured values are marked pending.
The Throw logger is AI-written and unverified. Its readings below are provisional; independent grid checks are pending. Do not treat the printed precision as verified physics.

## Rock

Idle forward, facing left: picked up the rock with S+J, waited, then pressed J. Logger: rose 0.55 tile, first landed 5.52 tiles forward, then stopped 8.16 tiles forward and 0.25 tile below release after 62 frames. Launch: 0.230 horizontal, 0.110 upward tiles/frame. Bounce height and slide distance are pending.

Game idle forward: before the partial fix the first arc looked shorter and the slide longer. After the partial fix, the user reports it still differs; the bounce looked taller. Exact game distances and bounce height are pending. Not a pass. The taller-bounce trace's conditions and build are unconfirmed.

Idle up, facing right: held W and pressed J while standing. Logger: rose 2.53 tiles, first landed 10.81 tiles forward, then stopped 16.89 tiles forward and 0.37 tile below release after 105 frames. Launch: 0.230 horizontal and 0.230 upward tiles/frame. Game retest pending; the earlier run was obstructed.

Idle put-down, facing right: held S and pressed J. Logger: rose 0.03 tile, first landed 0.56 tile forward and stopped 0.60 tile forward, 0.03 tile below release after 30 frames. Launch: 0.080 horizontal and 0.030 upward tiles/frame. Game comparison pending.

Walk forward, facing right: held Shift+D for 600 ms, then J. Movement Default was Run, so Shift selects walking. Logger: rose 0.55 tile, first landed 7.26 tiles forward, then stopped 11.14 tiles forward and 0.25 tile below release after 64 frames. Launch: 0.303 horizontal and 0.110 upward tiles/frame. No collision observed. Game comparison pending.

Run forward, facing right: held D for 600 ms, then J with Movement Default set to Run. Logger: rose 0.55 tile, first landed 9.00 tiles forward, then stopped 14.26 tiles forward and 0.25 tile below release after 66 frames. Launch: 0.375 horizontal and 0.110 upward tiles/frame. No collision observed. Game comparison pending.

Simulation only (not a visual test): Devin's initial idle-forward regression reported a rise of 0.739 tile, first landing at 7.300 tiles, and a stop at 7.767 tiles after 58 frames. Codex later corrected its measurement and reported a stop at 7.767 tiles after 57 frames, versus the logger's 8.16 at 62. The live game comparison still needs a controlled retest.

Pending: verify logger values against the grid; make precise game comparisons and retests; test all remaining throws for rocks, caveman bodies, held bombs and new bombs; test hits on bodies, objects and walls, whips, and explosions. For jumps, record Space hold duration and throw timing.

## Repeated idle-forward rock visual

Spelunky 2: repeated on flat ground, facing right. Picked up a spawned rock with S+J, turned, waited, then pressed J. No hit was observed. The grid trace shows a long first arc and a shallow second bounce. The logger again printed 0.55 tile rise, 5.52 tiles to first landing and 8.16 tiles to its final position, 0.25 tile below release. It printed 62 frames. These numbers are still provisional; an exact independent grid reading is pending.

Game, current partial fix: picked up a rock, faced left, waited and pressed J on flat ground with T and G on. No hit was observed. Its second bounce was visibly taller than in Spelunky 2. Screen readings were 57 pixels over an 85-pixel tile in the game, and 8 pixels over a 42.5-pixel tile in Spelunky 2. These are raster readings, not exact physics measurements; exact bounce heights and distances remain pending.

Logger review: it infers landing from vertical speed and waits over 20 still frames before reporting stopped. The printed frame count is not the instant motion stopped.

Idle rock put-down, live game: On flat ground I picked up the real rock, faced left, waited idle, then pressed S+J with T and G on. It made a short arc and stopped without an observed hit. In the displayed trace, 10 grid tiles spanned 847 screen pixels; the visible release end was at x=778 and the stopped rock center at x=698. The trace rose 6 screen pixels from its visible release end. These are screen readings, not exact physics values: the release and contact points are uncertain. Independent tile measurements and a matched grid check in Spelunky 2 remain pending. The provisional Spelunky 2 logger reported 0.03 tile rise, 0.56 tile to first land and 0.60 tile to stop; the visual trace suggests the game put-down travels farther, but this is not yet a precise comparison.

## Independent frame-step check: idle forward rock

Spelunky 2, flat floor, idle and facing left. I selected the rock in Overlunky's Entity panel and stepped the engine one frame at a time, reading its position and velocity directly rather than from the throw logger. Pressing S and J together on the first step produced a forward throw, not a put-down; crouch was not established first. The first detached state is frame 0 below. Shift+Space also made the player jump after release; the rock moved away and no hit was seen. Repeat without that side effect if possible.

From frame 0, the rock rose 0.550 tiles, first hit the floor 5.520 tiles forward at frame 24, bounced 0.180 tiles high, hit the floor again 7.800 tiles forward at frame 36, slid 0.360 tiles and stopped 8.160 tiles forward at frame 41. The logger's 62-frame count includes its 21-frame stillness wait.

Entity panel samples: at frame 0 position (18.871,90.910), velocity (-0.230,0.110); frame 23 velocity (-0.230,-0.120); frame 24 after floor contact (-0.230,0.065); frame 25 (-0.190,0.055); frame 37 (-0.150,0.000); frame 41 (0.000,0.000). Positions are in tiles, velocities in tiles per frame. These are one case, not universal rules.

Rock global-attribute friction field (copied from Overlunky): 0.04000. This agrees with the 0.040 horizontal decrement seen on ground in the measured throw; other conditions remain untested.

Rock UID 1234 Global attributes - Elasticity (copied from UI): 1.00000. Type attribute only; do not infer the collision formula without further frame-step tests.

## Rock: running with S+J (exploratory)

S2: held D for 600 ms, then pressed S and J nearly together while still holding D. The rock traced a long forward-like arc. Other rocks and an old trace were nearby, so collisions and the final position remain uncertain. Repeat on a clear floor; game comparison pending.

## S2 idle rock put-down repeat (visual)

After pickup, teleporting the player also moved the selected rock. On flat ground facing left, I held S for about 250 ms then pressed J. It came to rest roughly one tile ahead of the player by the grid (visual estimate). A toast labeled it idle down, but the persistent panel still showed the older forward row. Exact center offset and UID remain unverified; repeat with clean selection. Game retest pending.

Game repeat: T and H on; held rock confirmed, idle facing right. Held S about 250 ms then J. The rock traced a short arc and stopped without a visible hit. Inspect pixels: player center about 960, rock center about 1057, scale about 84.8 px/tile, or 1.14 tiles ahead. An older cyan trace overlaps; exact bounce and slide are unclear. S2 center offset remains approximate, so no precise delta yet.
