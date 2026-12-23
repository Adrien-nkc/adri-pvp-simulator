# Spelunky 2: Interaction Physics & Gameplay Systems

> A developer-facing instructional manual for an AI game-building agent.
>
> Research cut-off: 22 December 2026. Prepared for AI-assisted game development.

## Contents

- [Executive summary](#executive-summary)
- [1. Design model: why the simulation feels interconnected](#1-design-model-why-the-simulation-feels-interconnected)
- [2. Evidence, confidence, and known limits](#2-evidence-confidence-and-known-limits)
- [3. Player controls and contextual actions](#3-player-controls-and-contextual-actions)
- [4. Player movement and collision](#4-player-movement-and-collision)
- [5. Carrying, dropping, and throwing objects](#5-carrying-dropping-and-throwing-objects)
- [6. Bombs, fuses, Paste, and explosions](#6-bombs-fuses-paste-and-explosions)
- [7. Whip, stomps, damage, and stun](#7-whip-stomps-damage-and-stun)
- [8. Entity states and combat resolution](#8-entity-states-and-combat-resolution)
- [9. Ropes, ladders, ledges, and climbing](#9-ropes-ladders-ledges-and-climbing)
- [10. Terrain, liquids, surfaces, and environmental forces](#10-terrain-liquids-surfaces-and-environmental-forces)
- [11. Traps and trigger logic](#11-traps-and-trigger-logic)
- [12. Weapons, shields, and equipment modifiers](#12-weapons-shields-and-equipment-modifiers)
- [13. Mounts, pets, and carried creatures](#13-mounts-pets-and-carried-creatures)
- [14. Enemies, shopkeepers, and other NPCs](#14-enemies-shopkeepers-and-other-npcs)
- [15. Interaction matrix](#15-interaction-matrix)
- [16. Emergent interaction recipes](#16-emergent-interaction-recipes)
- [17. Recommended AI implementation architecture](#17-recommended-ai-implementation-architecture)
- [18. State machines and event ordering](#18-state-machines-and-event-ordering)
- [19. Validation plan and test suite](#19-validation-plan-and-test-suite)
- [20. Unknowns and research priorities](#20-unknowns-and-research-priorities)
- [21. Implementation acceptance criteria](#21-implementation-acceptance-criteria)
- [References and source notes](#references-and-source-notes)
- [Closing instruction to the receiving AI](#closing-instruction-to-the-receiving-ai)

## How the AI should use this manual

Treat this document as a behavioural specification and research map. It describes player-facing rules, observable outcomes, and a recommended architecture for a new game. It does not disclose Spelunky 2 source code. The AI must not present inferred engine internals as facts about the original game.

- When answering a mechanics question, explain the input, current player state, target state, immediate result, secondary consequences, and edge cases.
- When implementing a mechanic, reproduce the observable rule first. Do not assume the original game uses the same class structure, physics engine, or update order proposed here.
- Use the evidence labels: CONFIRMED means directly stated in official material or stable across strong references; OBSERVED means reliable documented play behaviour; INFERRED means a recommended explanation or implementation model; UNKNOWN means not established.
- Never invent exact acceleration, gravity, speed, hitbox, invulnerability, fuse, or stun-frame values. Use tunable parameters and a test plan until measured.
- Do not collapse damage, stun, knockback, invulnerability, death, and recovery into a single generic hit response.
- Do not make the player the only entity that can trigger the world. Objects, enemies, NPCs, projectiles, mounts, and traps must be able to affect one another.
- Preserve deterministic, reproducible outcomes where possible. Spelunky 2’s developers explicitly described the challenge of synchronising multiple players, destructible terrain, liquid simulation, and high interactivity across a two-layer level [R1].

# Executive summary

Spelunky 2’s signature feel comes from a compact set of verbs—move, jump, crouch, whip, pick up, throw, bomb, rope, climb, ride—being applied to a world in which many entities share collision space and can trigger the same environmental systems. The best implementation model is therefore not “write a script for every funny interaction”. It is “build a small number of consistent simulation rules, then give each entity a carefully authored set of capabilities, resistances, states, and exceptions”.

The strongest documented examples are: thrown objects inherit player movement context; bombs can be thrown or gently placed by crouching; ropes can be used as traversal tools and as a damaging projectile; stunned entities are not equivalent to dead entities and have attack-specific vulnerability; arrow traps respond to objects and creatures, not just the player; ice affects dropped items as well as the player; and liquids can flow when terrain containment is destroyed [R2-R8].

> **MOST IMPORTANT IMPLEMENTATION PRINCIPLE**  A single action should be context-sensitive, and a single entity should be able to participate in multiple systems. This is the source of emergent play.

# 1. Design model: why the simulation feels interconnected

## 1.1 A grid world with dynamic inhabitants

Think of the level as a tile-authored world containing solid, one-way, destructible, climbable, hazardous, and liquid-containing tiles. Dynamic entities occupy and move through that world: players, enemies, NPCs, mounts, objects, projectiles, traps, and pickups. The world is not merely a backdrop. It is a set of active interaction surfaces and trigger volumes.

The developers described Spelunky 2 as having two-layered levels, destructible terrain, liquid simulation, and high interactivity. They also noted that entities could not simply be disabled when out of view in multiplayer because they remained part of the shared simulation [R1]. This supports a world model in which visibility and simulation activity are separate concerns.

## 1.2 Not a fully general rigid-body sandbox

Observable behaviour is highly authored. A bomb has its own throw and fuse rules; a rope becomes a climbable line; a whip has a timed attack region; a mount has a specialised jump and attack set; and terrain uses tile-aware destruction. Use physical concepts—velocity, gravity, friction, collision, impulse—but do not assume every entity is a freely simulated rigid body.

Recommended approach: custom platformer motion for the player and most creatures; specialised ballistic motion for thrown objects and projectiles; tile-aware collision and destruction; simple but consistent liquid flow; and explicit state machines for combat and status effects. Use a general physics engine only if its behaviour can be constrained to match the desired deterministic rules.

## 1.3 Shared rules create emergent outcomes

| **Shared rule** | **What it enables** |
| --- | --- |
| Any eligible entity can enter a trigger volume | A rock, corpse, pet, enemy, or projectile can activate a trap. |
| Objects can collide with terrain and other entities | Thrown objects can bounce, hit enemies, trigger switches, or rebound toward the player. |
| Entities have health and state, not just animation | An enemy can be active, stunned, carried, thrown, burning, frozen, or dead. |
| Terrain can be changed by attacks and explosives | A bomb can alter routes, release liquids, drop objects, or expose enemies. |
| Inputs are resolved against current posture and context | Standing and crouching with the same bomb input produce different placement behaviour. |
| Equipment modifies common actions | The Pitcher’s Mitt alters throwing; Paste alters bomb attachment; Powerpack modifies bombs, whip, and weapons. |

## 1.4 The game’s interaction grammar

Use the following grammar when modelling any interaction:

```text
ACTOR + INPUT/AUTOMATIC EVENT + CONTEXT + TARGET
        -> ACTION SELECTION
        -> VALIDATION (range, state, permissions, cooldown)
        -> PHYSICAL RESPONSE (velocity, position, collision)
        -> COMBAT RESPONSE (damage, stun, knockback, status)
        -> WORLD RESPONSE (terrain, liquid, trap, chain reaction)
        -> STATE TRANSITION + FEEDBACK
```

This grammar is the manual’s main implementation abstraction. A bomb throw, a whip strike, an enemy stomp, a thrown corpse, and a shield push should all pass through an event pipeline, but their action-specific effects remain distinct.

# 2. Evidence, confidence, and known limits

## 2.1 Evidence hierarchy

- Official developer statements and official patch notes: strongest for changes and stated architecture.
- Official PlayStation Blog gameplay guidance: useful for intended player-facing behaviour such as whip hitboxes, bomb radii, ropes, and mounts.
- Repeatedly tested specialist guides: useful for specific techniques, enemy states, and interaction edge cases. Treat precise numbers with caution unless independently corroborated.
- Single community observations or forum reports: useful as test hypotheses, not definitive specification.

## 2.2 What is publicly knowable

Public sources describe many outcomes but do not disclose exact player acceleration, gravity, frame-perfect hitbox timing, all enemy-specific cooldowns, fuse duration in frames, or the internal collision algorithms. The original game’s source code is not available as a public API. The reverse-engineering article located during research concerns reading selected runtime values for an external tracker; it does not reveal a complete physics implementation [R10].

## 2.3 Numerical-value policy

Treat tile measurements as descriptive units rather than hard-coded physics. Sources report an approximate bomb blast radius around two tiles and an additional tile of radius with Powerpack; they also describe an arrow-trap detection distance around seven tiles. These are useful initial test targets, not universal engine constants [R2, R3]. Do not infer circular blast geometry from a radius description alone.

> **VERSION NOTE**  The official Steam announcement archive shows v1.28 dated 23 November 2022 as the latest numbered gameplay patch visible in the archive, while a later 2025 post is a merchandise announcement. The manual uses current publicly visible official patch context, but the mechanics references are often from early post-launch testing; validate on the target platform/build [R1].

# 3. Player controls and contextual actions

## 3.1 Input is an intent, not a literal command

The input layer should express intent—throw, bomb, rope, attack, interact, jump—not directly decide every resulting movement. The action resolver then examines grounded/airborne state, facing, posture, held item, equipment, mount state, and nearby geometry.

| **Player context** | **Input** | **Documented / observed result** | **Implementation rule** |
| --- | --- | --- | --- |
| Standing; no held item | Bomb | Throws a bomb forward using an object-like trajectory. | Spawn bomb at a safe hand/origin offset and assign throw velocity. |
| Crouching | Bomb | Gently places a bomb on the ground in front of the player. | Use a low placement origin and low initial impulse; do not reuse the standing throw impulse. |
| Standing; holding direction up/down | Bomb | Directional bomb placement/throwing can be aimed; exact angle depends on control context. | Resolve direction before applying the bomb-specific motion profile. |
| Crouching beside an object | Attack / pickup | Picks up the nearby eligible object. | Check interaction radius and item pickup eligibility. |
| Holding throwable object | Attack / throw | Throws in facing direction; up/down modifies trajectory. | Use object class and player movement context to compute initial velocity. |
| Running or jumping while throwing | Throw | Thrown object inherits part of player momentum. | Add a tunable fraction of actor velocity to launch velocity. |
| Hanging from ledge; releasing object | Drop | Item falls vertically rather than being launched horizontally. | Set horizontal launch velocity near zero; retain gravity. |
| Crouching at ledge | Rope | Rope can be placed so it hangs from/over the ledge. | Select downward/front placement mode based on ledge context. |
| Down + Rope | Rope | Patch notes explicitly add downward rope deployment without requiring crouch. | Keep directional rope placement separate from simple crouch placement. |
| Climbing / hanging | Attack or throw | Player can attack and throw from climbing positions. | Keep attack/throw actions available where state permits; patch fixed climbing spam and direction edge cases. |

Sources: contextual bomb and rope behaviour [R3]; throwing and momentum behaviour [R2]; patch corrections for down+rope, attacks while climbing, bomb toss while holding an object, and Pitcher’s Mitt trajectories [R4].

## 3.2 Context priority

When multiple contexts apply, use a clear priority order. A suitable implementation order is: dead/locked state; mount-control state; climbing/hanging state; crouch posture; held-object state; grounded/airborne state; directional modifier; equipment modifier. This is a recommended implementation order, not a claim about the original code. It prevents ambiguous input handling such as crouching at a ledge while holding an item and pressing throw.

## 3.3 Crouch is a mechanical mode

Crouching should not be treated as a purely cosmetic animation. It changes the player’s action interpretation and likely changes the placement origin and collision envelope. Crouch is relevant to bomb placement, rope placement, pickup, dropping, and passing through one-way platforms. In particular, crouching and pressing jump allows the player to drop through certain one-way wooden platforms [R2].

# 4. Player movement and collision

## 4.1 Ground movement

Represent horizontal movement with a target speed and tunable acceleration/deceleration. There is no reliable public source for exact speed or acceleration constants. Include distinct walk/run modes, direction reversal, and post-impact movement response. Player-facing guides recommend deliberately switching between walking and running to manage risk, which confirms these are meaningful movement modes [R3].

Do not over-simulate inertia. A responsive platformer can use acceleration and friction while remaining tightly controllable. The objective is to match repeatable input response, not realistic mass.

## 4.2 Jumping and air control

Model jump as an authored vertical impulse or jump-velocity setting, then apply gravity each simulation step. Continue to accept horizontal air-control input while airborne. Running/jumping can influence thrown-object velocity, so the player’s motion must be available to the object-spawn system [R2]. A number of items and mounts alter jump height, fall rate, or additional jump availability.

Important jump interactions: stomp enemies from above; avoid landing on top of certain enemies with dangerous contact hitboxes; jump through one-way platforms from below; drop through one-way platforms by crouch+jump; spring traps launch both players and other entities; and shotgun recoil can add upward movement when fired during a jump [R2, R5, R6].

## 4.3 Fall, landing, and fall damage

Use fall duration/distance and landing conditions to determine fall damage. Do not assume every landing is damaging: equipment such as the Cape, Parachute, mounts, and suitable surfaces change outcomes. Landing on an enemy can itself be an attack; landing on a dangerous top-facing hazard may kill; landing on a climbable object or grabbing a ledge can interrupt a dangerous fall. Exact thresholds are not specified here and must be measured.

## 4.4 Ledges and hanging

Ledge hanging is a distinct movement state, not simply a sprite offset. The player can use ledges to suspend themselves, avoid floor hazards, reposition, throw items vertically, and attack enemies below. A specialist guide notes that hanging from a ledge, a rope, or standing on a wooden platform can create a useful position for damaging enemies approaching from below [R2].

Implement a ledge-grab probe and a stable hang anchor. Support climb-up, drop, jump-away, horizontal traversal where applicable, whip, and object release. Be careful with crouch-walking off edges: it may not enter the same ledge-grab route as a deliberate walk-off and turn.

## 4.5 Collision categories

| **Collision category** | **Meaning** | **Typical consequences** |
| --- | --- | --- |
| Solid tile | Blocks movement. | Resolve overlap and zero/rebound the blocked velocity component. |
| One-way platform | Supports from above; passable from below. | Ground only when descending onto the top; crouch+jump may drop through. |
| Climbable tile/entity | Allows attachment and vertical traversal. | Enter climb state; ordinary gravity/grounding may be suspended. |
| Hazard tile | Contact or directional collision applies a hazard rule. | Damage, stun, instant kill, status, or equipment destruction. |
| Destructible tile | Can be removed by particular attacks. | Update map collision, release contained liquid, and re-evaluate entities. |
| Trigger tile/volume | Detects eligible entity crossing or interaction. | Activate trap, switch, door, or scripted mechanism. |

# 5. Carrying, dropping, and throwing objects

## 5.1 Carrying model

The player normally carries one world item at a time. Pickup is performed by crouching/down input near an eligible object and pressing the interaction/attack button. The held entity attaches to a hand anchor and is no longer treated as an ordinary freely moving world object. The player may carry rocks, corpses, stunned creatures, pets, weapons, torches, idols, and other eligible objects [R2, R7].

## 5.2 Throwing model

A held object is launched when the throw/use input is pressed. The throw direction can be altered by up/down; running or jumping contributes momentum; hanging from a ledge makes a dropped object fall vertically. Specialist descriptions also report that lighter objects travel farther while heavier entities hit harder, although exact mass/velocity rules are not public [R2, R7].

```text
launch_velocity = authored_throw_velocity(object_type, aim_direction)
                 + inherited_velocity_factor * player_velocity
if crouch_drop or ledge_drop:
    launch_velocity = low_impulse_or_vertical_drop_profile
apply_gravity(object)
resolve_tile_collision(object)
resolve_entity_collision(object)
```

## 5.3 Throwing behaviour is object-specific

| **Object class** | **Expected behaviour** | **Key interaction cases** |
| --- | --- | --- |
| Small rock / skull / arrow | Light throwable; useful for trap activation and enemy hits. | May trigger arrow traps; can rebound in tight spaces; can damage/stun enemies. |
| Corpse / stunned creature | Heavier thrown entity. | Can hit harder, activate traps, collide with enemies, and become a secondary projectile. |
| Pet / hired hand | Carried living entity with special consequences. | Can be thrown to reposition or trigger a trap; may be hurt or killed. |
| Weapon | May be carried, dropped, fired, or thrown depending on item. | Can trigger arrow traps; a held weapon may have a separate use action. |
| Bomb | Explosive object with fuse and unique handling. | Can be thrown, gently placed, picked up, whipped, stuck with Paste, and detonated. |
| Rope | Deployable traversal item. | Creates climbable rope geometry; thrown rope can damage and stun an enemy. |
| Torch | Carryable and flammable. | Can ignite burnable blocks and cook turkeys; water extinguishes flame. |

## 5.4 Pitcher’s Mitt

The Pitcher’s Mitt changes the ordinary arcing throw into a faster, more linear path. It also allows a player with empty hands to catch certain incoming thrown objects, as described by item guides [R8]. Treat it as a modifier to the object launch/catch system, not a separate weapon. Official patch notes also fixed diagonal-throw behaviour with the mitt and corrected an overly forceful bomb drop, demonstrating that these are distinct motion modes [R4].

## 5.5 Rebounds and close-quarters risk

Objects can collide with walls and rebound. In narrow passages, an object can return toward its thrower; the rebound can strike the player or create a second collision with a nearby enemy. Do not delete every object immediately on first impact. Give object classes distinct bounce, break, stick, stop, or deflect responses. This is a major source of both risk and emergent play [R7].

# 6. Bombs, fuses, Paste, and explosions

## 6.1 Bomb deployment modes

| **Mode** | **Input context** | **Behaviour** |
| --- | --- | --- |
| Forward throw | Bomb action while standing, facing a direction. | Bomb is launched with a forward arc. |
| Aimed throw | Bomb action with a directional modifier. | Bomb is launched along an adjusted direction/trajectory. |
| Gentle placement | Bomb action while crouching. | Bomb is placed close to the player with little launch force. |
| Reposition active bomb | Pick up or whip an already placed/thrown bomb. | Bomb location/velocity changes, but its fuse is generally still a live concern. |
| Sticky bomb | Paste equipped. | Bomb attaches to eligible surfaces or enemies rather than continuing to roll away. |
| Power bomb | Powerpack equipped. | Larger explosion footprint; also modifies whip and weapon behaviour. |

Crouched bomb placement is directly described in the community guide: crouching while pressing the bomb button sets the bomb gently in front of the player. The guide notes that a player may pick it up again and throw it into the air shortly before detonation [R3]. Bombs otherwise use the thrown-object system and detonate after a short fuse [R9].

## 6.2 Bomb lifecycle

```text
INVENTORY
  -> SPAWNED / ARMED
  -> AIRBORNE or PLACED
  -> COLLIDING / BOUNCING / ROLLING / STUCK
  -> FUSE EXPIRES
  -> EXPLOSION EVENT
  -> DAMAGE + TERRAIN DESTRUCTION + CHAIN REACTION
  -> DESTROYED
```

Use a fuse timer attached to the bomb instance. Do not reset the timer merely because the bomb bounces, is whipped, or is picked up unless direct testing establishes such behaviour. The game supports repositioning bombs by whipping or picking them up; the main tactical risk is that the fuse continues to matter [R2].

## 6.3 Bomb impact versus explosion

Separate the bomb body’s collision from the explosion. The body can hit an entity before detonation and produce impact/stun/knockback behaviour; the explosion is a later area event with its own damage and terrain effects. Contemporary reporting on the 1.15 patch specifically notes the risk of being stunned by Olmec’s thrown bombs, while the patch itself changed when Olmec throws them [R4, R11]. Treat bomb impact as an explicit event, not as an explosion-radius check.

## 6.4 Paste

Paste converts bombs into sticky bombs that adhere to surfaces and enemies. It is a placement modifier: the bomb’s ballistic travel gets it near the target, then attachment prevents ordinary continued rolling/bouncing. This allows precise demolition and attaching a bomb to a large enemy. Sticky bombs can still be picked up and thrown according to the item guide [R6].

## 6.5 Powerpack

Powerpack changes several systems simultaneously: larger bomb explosions, a fiery whip, and faster or modified weapon behaviour including reduced recoil on some weapons [R3]. Because it modifies multiple action families, implement it as an equipment modifier queried by each relevant subsystem, not as a single global “damage multiplier”.

## 6.6 Explosion resolution

The exact hitbox geometry is not publicly established by the sources reviewed. Descriptions place the standard blast at approximately two tiles and Powerpack at about one additional tile, but the engine may combine tile destruction, line-of-effect, blast cells, and entity hitboxes [R2, R3]. For a recreation, use a configurable explosion query with explicit tests for obstacles and target positions. Do not decide that it must be a perfect circle based on the animation.

An explosion should be able to: damage entities; stun or knock back where the hit type calls for it; destroy eligible terrain; ignite or trigger special objects; trigger explosive chain reactions; alter liquid containment; and change navigation. Some objects are exceptions: Ice Caves landmines, for example, are documented as not detonating from an ordinary explosion but can activate when touched by a body or other qualifying event [R5].

## 6.7 Bomb-specific test cases

- Stand still and throw horizontally; record spawn offset, apex, landing point, and fuse-to-detonation time.
- Crouch and deploy; compare initial velocity and placement distance with the standing throw.
- Run, jump, and throw; measure inherited player velocity.
- Place a bomb, whip it, pick it up, and rethrow it; record whether the fuse remains unchanged.
- Apply Paste and throw against a wall, ceiling, floor, and enemy; record attachment rules.
- Repeat each test with Powerpack and map changes in blast footprint and object response.
- Test a bomb body colliding with a player separately from the explosion damaging the player.

# 7. Whip, stomps, damage, and stun

## 7.1 Whip is a timed attack, not a static forward ray

The whip has a specific range and hitbox, notably different from the first game. The official PlayStation guide explicitly warns players that the Spelunky 2 whip hitbox differs from Spelunky HD and notes the usefulness of a backward-facing whip against bats [R12]. This means the attack must use an authored, time-varying hit region tied to attack phase and facing, rather than a single broad line in front of the player.

Model attack startup, active frames, and recovery separately. The visual whip animation should not be assumed to be identical to the hitbox. Support a back-whip or rear-facing collision possibility where observed. The whip can also interact with objects such as bombs and torches, and it can knock arrows out of the air with precise timing [R3, R13].

## 7.2 Stomping

The player’s feet are a weapon. Landing on enemy heads can damage or kill many enemies; the result is enemy-specific. Some enemies are hazardous to stomp, some are immune to the whip, and Spike Shoes improve stomp damage against eligible targets. A player can also use hanging positions to place their feet/attack geometry safely above enemies below [R2, R8].

## 7.3 Stun is an attack-vulnerability state

Stun is not equivalent to damage or death. A stunned target is temporarily unable to behave normally and is visually indicated by stars. The GameFAQs guide reports that stunned entities are protected from whip and stomp damage while down, but can still be damaged by thrown objects or other attacks; the Steam guide independently notes that stunned enemies do not take whip damage unless Powerpack is equipped [R2, R3]. The fiery Powerpack whip is therefore a meaningful exception.

A reliable combat sequence is: hit an active enemy to damage and stun it; do not assume a second ordinary whip/stomp will finish it during the stun state; instead use a thrown item or weapon, exploit a hazard, or wait for the enemy to recover. The whip is reported to create a longer stun than other attacks [R2].

## 7.4 Damage pipeline

| **Concept** | **Meaning** | **Must remain separate?** |
| --- | --- | --- |
| Damage | Subtracts health or applies a lethal result. | Yes |
| Stun | Temporarily disables ordinary behaviour / some actions. | Yes |
| Knockback | Changes velocity or position after an impact. | Yes |
| Hit invulnerability | Short window during which additional hits may be ignored. | Yes |
| Status effect | Burning, freezing, poison, curse, or other persistent condition. | Yes |
| Death | Removes active behaviour and enters corpse/drop logic. | Yes |
| Recovery | Returns a stunned or disabled entity to normal AI. | Yes |

The general guide reports brief post-hit invulnerability for players, enemies, and NPCs [R2]. Implement the protection as a per-entity timer or state gate; do not assume it suppresses every environmental effect unless tested. Distinguish this hit invulnerability from stun protection.

## 7.5 Player damage and chain displacement

A hit may interrupt movement and shift momentum. This can be more dangerous than the raw health loss because the player can be pushed into a second enemy or trap. For this reason, knockback, hit-stun, input lock, and invulnerability should be tuned independently. A weak trap may cause only limited damage yet produce a severe positional consequence [R14].

# 8. Entity states and combat resolution

## 8.1 Recommended generic states

| **State** | **Purpose** | **Typical transitions** |
| --- | --- | --- |
| Idle / patrol | Normal non-hostile or waiting behaviour. | Alert, move, attack, stunned, carried. |
| Active / moving | Walking, flying, swimming, climbing, or pursuing. | Attack, damaged, stunned, environmental status. |
| Attacking | An authored attack sequence. | Recovery, damaged, stunned, dead. |
| Damaged / hit-react | Short reaction to an incoming event. | Active, stunned, invulnerable, dead. |
| Stunned | Temporary disabled state, with attack-specific vulnerability. | Wake-up, carried, thrown, dead. |
| Carried | Attached to player or another carrier. | Thrown, dropped, rescued, killed. |
| Thrown / airborne | Object-like movement after release. | Collision, bounce, stun, land, break, dead. |
| Frozen / burning / poisoned | Status state that modifies normal behaviour. | Expire, shatter, burn out, death, recovery. |
| Dead / corpse | No normal AI; may remain physically useful. | Carried, thrown, destroyed, despawned. |

## 8.2 Per-entity properties

Do not force all entities to share every property. Use components or data records where applicable:

- transform: position, velocity, facing, rotation if needed;
- collision: bounds, collision masks, foot/ground probe, climb probe;
- movement: gravity scale, ground speed, air control, acceleration, friction, swim rules;
- combat: health, damage multipliers, immunity flags, stun duration, hit cooldown, knockback response;
- interaction: carryable, throwable, trigger weight/class, can activate traps, can be attached to;
- environment: water response, fire resistance, lava immunity, ice friction modifier, poison susceptibility;
- AI: awareness, target selection, navigation, current behaviour, attack cooldown;
- inventory/equipment: held entity, back item, active weapon, mount state;
- lifecycle: active, stunned, carried, frozen, dead, corpse/drop behaviour.

## 8.3 Entity-specific exceptions

The entity system must permit exceptions. Examples include enemies that cannot be whipped, enemies that are dangerous to stomp, objects too small to trigger arrow traps, mounts with fire immunity, armoured targets, projectiles that pop poison bubbles, and bosses with damageable weak points. Official patch notes document fixes for collisions involving armoured Olmites, frozen Olmites, and multiple projectile/environment edge cases [R1].

# 9. Ropes, ladders, ledges, and climbing

## 9.1 Rope as deployed traversal geometry

A rope is not principally a swinging rope simulation. It is a limited-use item that creates a vertical climbable path. The player can climb up/down, hang from it, jump off, and use attacks or throws from the rope. Ropes can be stacked through deliberate placement and movement [R2, R9].

The rope action is contextual: standard deployment anchors above the player; jumping while deploying can reach a higher attachment; crouched deployment at a ledge can place a rope over/down from the ledge; down+rope was explicitly added so a player can send a rope downward without first crouching [R4]. A later official announcement archive also records a fix so throwing a rope while crouching consistently creates it on the next tile [R1].

## 9.2 Rope as an attack

A thrown rope can hit an enemy for one point of damage and stun it [R2]. Therefore, rope deployment should create a transient projectile/attack event before or while it establishes climb geometry. This is a useful example of one action serving a traversal and combat role.

## 9.3 Climbing interactions

- Support ladders, vines, ropes, chains, and other climbable objects as attachable surfaces with different placement rules.
- Permit attacks and object throws from climbing positions where the action is supported.
- Rope/ladder climbing can interact with traps; official patch notes later state that players climbing ropes and ladders trigger bear traps [R1].
- Climbing Gloves allow grabbing wall points without a ledge; holding toward the wall attaches, while returning input to neutral releases [R3].
- Trees and some environmental forms provide similar directional grab behaviour [R6].
- Shotgun and other recoil-heavy attacks can knock a player off a rope or ladder when not positioned against a wall; Powerpack reduces some recoil [R3].

# 10. Terrain, liquids, surfaces, and environmental forces

## 10.1 Destructible terrain

Terrain has material-specific rules: solid, destructible, burnable, movable, slippery, one-way, climbable, or liquid-containing. Explosions and selected weapons can alter terrain, changing navigation and exposing new interactions. After terrain destruction, run a world update: refresh collision, release supported liquids, let unsupported objects fall, and re-evaluate trapped entities.

## 10.2 Liquids

The developers explicitly describe liquid simulation and destructible terrain as part of the high-interactivity world [R1]. Public gameplay guides report that water and lava flow downhill when containment is removed [R15]. Treat liquid flow as a separate simulation system interacting with tile occupancy and gravity, not as a static decorative tile.

### Water

- Water slows player movement and also slows thrown objects; thrown objects may move too slowly to damage enemies effectively underwater.
- The player can swim upward using jump input; there is no oxygen timer in the documented Tide Pool guidance.
- Jumping on enemy heads underwater is not available in the same way as on land.
- Water extinguishes flame and can make torches unlit; some weapons such as Freeze Ray are ineffective underwater.
- Axolotls are particularly capable in water; different enemies and projectiles have different underwater rules [R16].

### Lava

Lava is a lethal environmental hazard for the player. Destroying or drilling through the terrain that contains lava can release it into lower spaces, changing routes and threatening entities below. Do not make all liquids share one rule set: lava’s lethality, ignition behaviour, and object response differ from water [R15].

## 10.3 Ice and slippery surfaces

Ice changes the ground friction profile. The effect applies not only to the player but also to dropped items, which can slide and make precise placement difficult. Spike Shoes remove the sliding effect. Guides recommend using jumps and air control to manage carried momentum on ice [R17].

## 10.4 Fire, webs, thorns, and other surfaces

| **Surface / effect** | **Player response** | **Object / entity response** |
| --- | --- | --- |
| Fire / flame | Can damage or ignite; can destroy/explode certain back equipment. | Ignites eligible objects and enemies; torches can light burnable terrain; water douses flame. |
| Thorny vines / thorn blocks | Contact damages from sides/bottom; footwear or mount traits can change safe traversal. | Can damage enemies and other entities; exceptions are entity-specific. |
| Webs | Can impede movement depending on entity and weapon. | Webgun can immobilise some enemies and projectiles; machete can cut webs. |
| Ice | Reduces ground traction; Spike Shoes remove slip effect. | Dropped objects also slide; surface friction must be entity-aware. |
| Conveyor belt | Applies directional movement to entities/objects in contact. | Can transport dropped items and alter bomb/physics outcomes; test classes separately. |
| Quicksand | Changes movement and can alter equipment behaviour. | Mount interactions and backpack/cape edge cases have received patches [R4]. |

# 11. Traps and trigger logic

## 11.1 Universal trigger principle

Traps should detect eligible world entities, not merely query “is player nearby?”. This is a defining principle of Spelunky 2. The arrow trap can be activated by thrown items, bodies, pets, and other entities; even an arrow fired by another trap can trigger it. Some small ambient creatures are too small to activate it [R13, R14].

## 11.2 Arrow trap

- The trap detects a target crossing its firing lane within a limited range; community guides report approximately seven tiles.
- It normally fires a single arrow, so baiting it with a rock, skull, pot, corpse, pet, weapon, rope, or other eligible object can disarm it.
- A fired arrow is a physical projectile and can hit an entity or another object; a whip can knock it out of the air with tight timing.
- An arrow hit can deal significant damage and shift momentum, possibly sending the player into another hazard.
- Do not assume every small creature triggers it; a dung beetle is a documented too-small example [R13, R14].

## 11.3 Other trap categories

| **Trap family** | **Core trigger / physical rule** | **Interactions to implement** |
| --- | --- | --- |
| Spikes / floor spikes | Lethal or severe when landed on from above; side approach can be safe in some layouts. | Directional collision; fall velocity and approach side matter. |
| Totem / Tiki / Lion traps | Proximity or trigger causes a forceful horizontal strike. | Damage + stun + knockback; can hit player or enemy. |
| Bear traps | Trigger when an entity enters the jaw/trigger region. | Can affect players on ropes/ladders; can catch eligible entities and objects. |
| Crush traps / sliding walls | Moving solid mass travels toward a wall or closes a passage. | Crush test, safe-position resolution, push/displacement, damage/death. |
| Falling platforms / log traps / spike balls | Gravity-driven moving hazard falls and impacts whatever lies below. | Impact and crush damage to multiple categories; may trigger landmines. |
| Landmines / powder boxes | Contact, ignition, or configured trigger activates fuse/explosion. | Different activation causes; some explosive types do not chain from generic blast. |
| Spring traps | Contact launches an entity upward. | Apply impulse to player, enemies, and objects, then run ordinary airborne collisions. |
| Spear / snap / tentacle traps | Local trigger activates a directional or timed hitbox. | Authored hitbox, trigger cooldown, retract/reset behaviour. |

Do not force all traps into one sensor script. Create a reusable trigger interface but give each trap a specific activation condition, active duration, hit response, reset rule, and list of affected categories.

# 12. Weapons, shields, and equipment modifiers

## 12.1 Weapons

| **Weapon / tool** | **Behaviour class** | **Important physics or interaction rules** |
| --- | --- | --- |
| Shotgun | Short-range spread projectile weapon. | High recoil; firing during a jump can boost the player upward (shotgun jump); recoil can dismount/knock player from unsupported climbables. |
| Freeze Ray | Linear freezing projectile. | Freezes eligible entities; frozen targets may shatter from sufficient impact/fall; weak/ineffective underwater. |
| Crossbow | Projectile launcher. | Bolt has its own travel/collision; arrows may persist or interact with other systems. |
| Webgun | Control / immobilisation. | Webs can trap some enemies or projectiles; does not act as a generic damage weapon. |
| Boomerang | Out-and-back projectile. | Must track outbound/return path; can hit on either pass and may collide with terrain/entities. |
| Machete | Melee weapon. | Short-range attack; can cut webs and burnable blocks; separate from whip timing and hitbox. |
| Mattock | Terrain tool. | Limited-use block destruction; not a generic projectile. |
| Camera | Area / flash attack. | Can defeat or stun certain enemy classes; enemy susceptibility varies. |
| Shield | Facing-based defence and push tool. | Blocks or reflects eligible projectiles; can push objects/enemies; Metal Shield can crush against walls. |
| Plasma Cannon | High-power projectile/explosion weapon. | Explosion and projectile rules should be separate; very high environmental impact. |
| Teleporter | Spatial relocation tool. | Can telefrag targets; collision with a solid wall can kill the user. |

## 12.2 Shields

Wooden and Metal Shields are not interchangeable. Wooden Shield provides front-facing protection and can reflect projectiles, but has limited durability and may break when pushing/crushing unsuitable objects. Metal Shield is effectively durable/indestructible in normal use and can push/crush enemies and objects against walls; this creates a hazard for valuable or explosive objects. Keep front/back protection directional [R6, R8].

## 12.3 Movement and back equipment

| **Equipment** | **Primary behavioural modification** | **Implementation note** |
| --- | --- | --- |
| Cape | Holding jump in air slows descent; helps avoid fall damage and manage spike/ledge drops. | Modify vertical velocity / fall mode while held. |
| Vlad’s Cape | Cape-like fall control plus special jump behaviour. | Keep its special jump state separate; quicksand/dismount edge cases were patched. |
| Parachute | Automatically deploys after sufficient fall; single-use. | Trigger threshold, slow descent, allow user to cancel; do not consume on throw if deployed (patch fix). |
| Jetpack | Finite aerial thrust/fuel. | Separate fuel resource and thrust action; landing can reset/recharge according to observed game rule. |
| Hoverpack | Sustained hover/slow fall with repositioning. | Toggle/hold behaviour should stop fall promptly; this was patched. |
| Telepack | Midair teleport with direction selection. | Validate destination collision; telefrag risk; can trigger unexpectedly during jump/climb contexts. |
| Spring Shoes | Substantially increases jump height. | Modify jump impulse; do not scale all velocity. |
| Spike Shoes | Adds stomp damage and protects against some thorn/ice hazards. | Add collision-response and environment modifiers. |
| Climbing Gloves | Allows attaching to wall surfaces without a ledge. | Probe wall; attach while pressing toward; release on neutral/opposite. |
| Pitcher’s Mitt | Makes throws more linear/fast and can catch some incoming objects. | Modify throw profile and add catch collision handling. |
| Paste | Makes bombs stick to targets/surfaces. | Change bomb collision response, not player movement. |
| Powerpack | Larger bombs, fiery whip, altered/faster weapon behaviour and recoil. | Equipment hooks in multiple systems; not a universal stat boost. |

# 13. Mounts, pets, and carried creatures

## 13.1 Mount is a player-control mode

When riding a mount, the player’s movement/attack model is partly replaced by the mount’s control set. The mount has its own health/interaction properties and can absorb some hits. A mount changes jump availability, traversal, attack options, and sometimes environmental resistance. Treat mount occupancy as an explicit composite state, not as a cosmetic sprite layered under the player.

| **Mount** | **Movement / attack role** | **Special interactions** |
| --- | --- | --- |
| Cave Turkey | Rideable; double jump; glide/fall control; peck attack. | Can be carried when not ridden; has health and can absorb damage; can be cooked after death for food; safe traversal against some hazards is mount-specific. |
| Rock Dog | Rideable; double jump; ranged fire-breath attack. | Mount itself is fire-immune; riding provides fire-related protection, but backpack explosion edge cases remain. Wild Rock Dogs attack from the front. |
| Axolotl | Aquatic mount; double jump and teleport-like third jump action. | Bubble attack can encapsulate/move entities; strong swimmer; wild bubbles can trap a player in a stun-like loop; direction can be influenced while bubbled. |
| Mech suit | Special rideable vehicle rather than ordinary animal mount. | Has its own attack, destructive movement, limited flight, and breakdown stun/explosion behaviour. |

Every animal mount is associated with an additional jump. For Cave Turkey and Rock Dog, a further up+jump input can dismount upward and effectively create another jump opportunity; mount jump height can be shortened by releasing jump, according to patch history [R18]. Do not implement all mounts with identical special actions: Axolotl behaviour is materially different [R16].

## 13.2 Taming and damage absorption

Cave Turkeys are tamed by remaining mounted while they settle. Rock Dogs and Axolotls are dangerous when approached from the front because their wild attack patterns target the player. Mounts absorb damage while ridden, but mount death or dismount can abruptly expose the player to the same hazard. The mount may be carried as a world entity; this changes its collision participation and makes it available for trap manipulation or rescue [R12, R16, R19].

## 13.3 Pets and companions

Pets and hired hands are not ordinary rocks. They have health, AI, movement, and rescue outcomes, but the player can pick them up, place them, and throw them. A pet can be used to trigger a trap, but doing so may injure or kill it. Delivering a pet to an exit can reward the player with health and cure poison according to the game guide [R3]. Their carried state should preserve identity and health rather than converting them into inert props.

# 14. Enemies, shopkeepers, and other NPCs

## 14.1 Build enemies from behaviour profiles

Do not attempt one generic enemy AI that only changes speed and health. Use behaviour profiles: ground patrol, charging/rolling, flying, wall/ceiling crawling, aquatic swimming, projectile caster, melee lunger, trap-like stationary actor, and boss pattern. Each profile has detection, movement, attack, and recovery logic, while all remain participants in the shared physics/interaction pipeline.

| **Enemy archetype** | **Behaviour examples** | **Interaction implications** |
| --- | --- | --- |
| Ground patrol / wanderer | Caveman-like enemies, snakes, scorpions. | Can be hit, stunned, stomped if eligible, carried when stunned, and thrown into hazards. |
| Flying / ceiling crawler | Bats, bees, spiders, hanging spiders. | Need air/ceiling navigation and alternate whip timing; can trigger traps and be hit by projectiles. |
| Charge / roll | Lizards, Quillback, other charging enemies. | High momentum; break terrain; can be baited into traps or made to collide with walls/objects. |
| Projectile caster | Imps, Anubis, hermit crabs, some bosses. | Projectile is its own entity and may be reflected, intercepted, frozen, or destroy terrain. |
| Aquatic | Fish, axolotl, pangxie, large fish. | Water-specific movement, attack, collision, and vulnerability rules. |
| Armoured / protected | Armoured Olmites and similar enemies. | Use armour-layer collision and projectile exceptions; fragile thrown objects may break on armour. |
| Boss / large entity | Olmec, Tiamat, Kingu, etc. | Multi-phase state machine, targetable weak points, authored attack and arena collision rules. |

## 14.2 Stunned enemies remain useful world objects

A stunned enemy can be picked up and thrown, used to activate an arrow trap, or thrown into another enemy or environmental hazard. This is a key example of combat, object handling, and trap systems sharing the same entity. A dead enemy may leave a corpse that remains carriable/throwable; do not despawn all enemy entities immediately on death [R2, R13].

## 14.3 Shopkeepers

Shopkeepers are armed with shotguns and have fast, aggressive reactions. Their behaviour changes sharply when the player steals or attacks. Enraged shopkeepers pursue the player through later stages and can guard exits. Crucially, they interact with common level geometry and can climb ropes, so they are not a scripted ranged turret constrained to one shop room [R3, R12].

A shopkeeper implementation needs: neutral/shop-guard state; threat detection; hostility escalation; weapon firing with recoil; pursuit/pathfinding; platform and rope traversal; damage/stun/death response; and long-lived hostility state across level transitions. Keep the global hostility flag separate from the current entity AI state.

## 14.4 Enemy-versus-enemy and world interactions

Enemies may attack, collide with, or be damaged by one another and by environmental hazards. Let enemy projectiles collide with world entities; let enemies activate traps; let rolling enemies destroy tiles; and let explosive chain reactions affect non-player targets. The developer’s description of high interactivity and liquid/destructible terrain is a direct reason to implement a world-wide event pipeline [R1].

# 15. Interaction matrix

This matrix is a capability guide for a recreation. “Yes” means a commonly documented interaction or an intended core capability. “Conditional” means highly entity-specific. “Unknown” means do not implement as universal without testing. The original game has many per-entity exceptions.

| **Actor / object** | **Player** | **Enemy / NPC** | **Trap** | **Terrain** | **Liquid / fire** |
| --- | --- | --- | --- | --- | --- |
| Thrown rock / skull | Can hit and stun; can rebound. | Can damage/stun; may kill. | Can trigger arrow traps and some switches. | Bounces/breaks/blocks by object class. | Surface-specific. |
| Corpse / stunned body | Can hit player if rebounding/other collisions. | Can damage, stun, or displace. | Can trigger many traps. | Can land, slide, or be crushed. | Can burn/sink/float depending type. |
| Bomb body | Impact may stun/knock. | Can impact; then explode. | May trigger or destroy. | Bounces/rolls/sticks; blast destroys eligible tiles. | Water/lava interactions need item-specific rules. |
| Bomb explosion | Damages player. | Damages eligible enemies/NPCs. | Can destroy/activate many traps; exceptions. | Destroys eligible terrain. | May release/alter liquid containment. |
| Rope projectile | Can hit co-op/player in some contexts. | Documented 1 damage + stun. | Can trigger arrow trap. | Creates climb geometry. | May pass through/attach per placement rules. |
| Whip | Can hit other players in multiplayer. | Can damage/stun active enemies; stunned target exception. | Can hit/activate selected objects. | Can ignite or interact with objects. | Fire/underwater rules differ. |
| Projectile / arrow | Can damage/stun. | Can damage; armour exceptions. | Can trigger other traps. | Collides, breaks, sticks, or passes. | Velocity/weapon effectiveness may change. |
| Mount | Can be ridden/carried; absorbs some hits. | Can attack or collide. | Can trigger traps. | Moves over terrain; special traversal. | Species-specific resistance/swimming. |
| Shield | Protects from front-facing attacks. | Pushes/crushes eligible targets. | Can block/redirect projectiles. | Can push objects into walls. | Avoid assuming universal resistance. |
| Water / ice / lava | Changes speed, traction, or lethality. | Changes movement/survival by species. | Can alter trigger behaviour. | Flows/melts/spills/changes support. | Water extinguishes fire; lava lethal. |

> **IMPORTANT**  This is not an assertion that every object interacts with every other category. Use per-entity permissions and exceptions. The matrix is a design checklist to prevent the common error of hard-coding player-only interactions.

# 16. Emergent interaction recipes

Each recipe is a reproducible behaviour chain. Use these as design exemplars and validation scenarios; exact damage, frames, and collision offsets still require measurement.

### 1. Crouched bomb placement

Setup / input: Stand beside a target surface; press bomb to throw forward. Repeat while crouching.

Expected chain: Standing mode launches an arc; crouch mode places bomb gently near the player. Fuse then proceeds independently.

What it tests: Validates contextual input, placement origin, launch profile, fuse lifecycle.

### 2. Mid-air bomb timing

Setup / input: Place or throw a bomb, then pick it up/rethrow it near detonation.

Expected chain: A live bomb can be repositioned; accurate timing can create an aerial explosion.

What it tests: Validates pickup eligibility and persistent fuse state.

### 3. Whip-repositioned bomb

Setup / input: Place a bomb near an edge or target; hit it with whip.

Expected chain: The bomb moves to a new position/velocity and may roll or bounce before exploding.

What it tests: Validates whip-object collision and object-specific response.

### 4. Paste attachment

Setup / input: Throw a pasted bomb toward wall, ceiling, or large enemy.

Expected chain: Bomb sticks to eligible contact and detonates in place.

What it tests: Validates sticky collision state.

### 5. Powerpack bomb change

Setup / input: Repeat bomb placement/throw with Powerpack.

Expected chain: Blast footprint is larger; terrain/entity consequences expand.

What it tests: Validates equipment modifiers across explosion queries.

### 6. Bomb impact versus blast

Setup / input: Allow a thrown bomb to hit a player before detonation; separately test explosion.

Expected chain: Impact reaction and blast damage are distinct events.

What it tests: Validates contact-hit and explosion pipelines.

### 7. Rock disarms arrow trap

Setup / input: Throw rock through the arrow trap’s firing lane before crossing.

Expected chain: Trap fires once at the rock; player can cross after the projectile is spent.

What it tests: Validates non-player trigger detection.

### 8. Corpse disarms arrow trap

Setup / input: Stun an eligible enemy, pick it up, and throw it through trap lane.

Expected chain: The body activates the trap and absorbs the arrow.

What it tests: Validates stun-to-carry transition and trigger weight.

### 9. Pet as trap trigger

Setup / input: Carry a pet through an arrow trap lane or throw it into the lane.

Expected chain: Trap fires; pet may take damage and may not survive repeated hazards.

What it tests: Validates carried living entity and damage transfer.

### 10. Whip intercepts arrow

Setup / input: Stand at measured distance; time whip as arrow approaches.

Expected chain: Whip hitbox can knock the arrow out of the air.

What it tests: Validates timed hitbox against projectile collision.

### 11. Whip then throw finisher

Setup / input: Whip an active enemy; while it is stunned, throw a rock/weapon at it.

Expected chain: Whip stuns; thrown object can still damage the stunned target.

What it tests: Validates attack-specific stun vulnerability.

### 12. Powerpack whip on stunned target

Setup / input: Stun enemy, then whip again with Powerpack.

Expected chain: Fiery whip can damage targets ordinary whip cannot damage while stunned.

What it tests: Validates equipment exception to stun protection.

### 13. Stomp from a hanging position

Setup / input: Hang from ledge/rope above an approaching enemy; attack/drop timing.

Expected chain: Player attacks or positions feet against enemy below without standing on same floor.

What it tests: Validates vertical combat geometry.

### 14. Rope as attack

Setup / input: Throw rope so its trajectory crosses an enemy.

Expected chain: Rope deals damage and stun, then creates climbable geometry.

What it tests: Validates dual-purpose action event.

### 15. Rope down from ledge

Setup / input: At ledge, crouch or hold down and deploy rope.

Expected chain: Rope is placed down/over the edge rather than only above the player.

What it tests: Validates context-sensitive rope placement and patch-specific rules.

### 16. Shotgun jump

Setup / input: Jump and fire shotgun with correct timing.

Expected chain: Weapon recoil adds upward movement, extending the jump.

What it tests: Validates recoil-to-player impulse.

### 17. Pitcher’s Mitt trajectory

Setup / input: Throw same object with and without Mitt.

Expected chain: Mitt makes throw more linear and faster; incoming object may be caught if hands are free.

What it tests: Validates throw profile and catch interaction.

### 18. Ice slide for dropped item

Setup / input: Drop a rock or carried item onto ice.

Expected chain: Item slides even when player is stationary; Spike Shoes remove player slip.

What it tests: Validates surface effects apply to objects, not only player.

### 19. Water slows object

Setup / input: Throw an object underwater and compare with dry-land test.

Expected chain: Object movement is slowed; attack effectiveness may be reduced.

What it tests: Validates fluid-specific object motion.

### 20. Water extinguishes torch

Setup / input: Carry a lit torch into water.

Expected chain: Flame is extinguished; torch remains an object that can be relit.

What it tests: Validates status transition rather than object deletion.

### 21. Liquid release from terrain damage

Setup / input: Bomb a wall/floor containing a liquid pocket.

Expected chain: Liquid flows into newly open spaces and may block a route or damage entities.

What it tests: Validates terrain-liquid dependency.

### 22. Shield push into wall

Setup / input: Walk forward holding Metal Shield toward an enemy near wall.

Expected chain: Enemy is pushed and can be crushed against wall.

What it tests: Validates directional collision and crush rules.

### 23. Shield and explosive hazard

Setup / input: Push an explosive object toward a wall.

Expected chain: Object may be crushed/triggered and become dangerous to player.

What it tests: Validates object-specific shield exclusions.

### 24. Freeze then impact

Setup / input: Freeze eligible enemy and cause it to fall/strike a surface.

Expected chain: Frozen target can shatter under sufficient impact; not a generic death timer.

What it tests: Validates frozen-state physics.

### 25. Web controls projectile

Setup / input: Use Webgun against eligible enemy/projectile.

Expected chain: Web restrains or stops; it need not deal ordinary health damage.

What it tests: Validates non-damaging control status.

### 26. Mount absorbs a hit

Setup / input: Ride a turkey or Rock Dog into a low-damage enemy/trap.

Expected chain: Mount absorbs some damage before player is exposed.

What it tests: Validates composite mount health.

### 27. Axolotl bubble control

Setup / input: Encounter wild Axolotl from front; then repeat while mounted.

Expected chain: Wild bubble can trap player but allows some air control; tamed mount fires bubbles.

What it tests: Validates species-specific projectile/control states.

### 28. Climbing shopkeeper pursuit

Setup / input: Aggravate shopkeeper, then escape via rope.

Expected chain: Hostile shopkeeper can climb rope and pursue.

What it tests: Validates AI navigation on climbable geometry.

### 29. Falling platform and landmine

Setup / input: Place/trigger landmine beneath falling platform or body.

Expected chain: Falling entity can activate mine; the mine then explodes on its own fuse.

What it tests: Validates entity-triggered mine activation.

### 30. One-way platform drop

Setup / input: Stand on wooden one-way platform; crouch+jump.

Expected chain: Player drops through rather than jumping upward.

What it tests: Validates platform collision mode and input mapping.

### 31. Spring trap launches objects

Setup / input: Send player, enemy, and a loose object onto spring trap.

Expected chain: Each eligible category is launched upward.

What it tests: Validates reusable impulse trigger.

### 32. Arrow-on-arrow chain

Setup / input: Fire one arrow trap at another trap’s lane.

Expected chain: Projectile can activate another trap.

What it tests: Validates projectile-as-trigger.

### 33. Explosion changes route and AI

Setup / input: Detonate bomb near destructible wall with enemy and liquid behind it.

Expected chain: Terrain changes; liquid spills; enemy falls or is displaced; AI replans.

What it tests: Validates cross-system chain reaction.

### 34. Carried object moves through wall correction

Setup / input: Carry an object beside a moving/sliding wall.

Expected chain: Held entity is repositioned smoothly rather than left stuck inside wall.

What it tests: Validates attachment-anchor collision correction; official patch fixed this class of issue [R1].

# 17. Recommended AI implementation architecture

## 17.1 System overview

```text
INPUT
  -> PLAYER ACTION RESOLVER
  -> ENTITY STATE / PERMISSION CHECK
  -> PHYSICS STEP (movement, gravity, surfaces)
  -> COLLISION DETECTION + RESOLUTION
  -> INTERACTION EVENT QUEUE
  -> DAMAGE / STUN / STATUS RESOLUTION
  -> WORLD MUTATION (terrain, liquids, traps)
  -> AI UPDATE / NAVIGATION
  -> ANIMATION + AUDIO + PARTICLES
```

The precise original update order is unknown. This is a robust recommended ordering. For actions that depend on immediate response, process critical interaction events in the same tick or use a deterministic event queue with explicit phases.

## 17.2 Core entity schema

```text
Entity {
  id, kind, tags
  transform: position, velocity, facing
  collider: bounds, mask, sensorFlags
  movement: gravityScale, groundSpeed, airControl, frictionProfile
  state: primaryState, statusEffects, timers
  combat: health, resistances, immunity, stunRules, knockbackRules
  interaction: carryable, throwable, triggerClass, attachable
  environment: waterResponse, fireResponse, iceResponse, lavaResponse
  equipment: modifiers[]
  ai: behaviourProfile, awareness, target, cooldowns
  lifecycle: active, carriedBy, destroyed, corpseType
}
```

Use component composition or data-driven configuration. A Rock should not require an Enemy class. A stunned enemy may acquire object-like properties while carried, then return to enemy/corpse lifecycle when released. A bomb remains a bomb while carried; it must preserve its fuse timer and special collision response.

## 17.3 Interaction event schema

```text
InteractionEvent {
  sourceEntityId
  targetEntityId or targetTileId
  eventType: contact | attack | throw | trigger | explosion | pickup | release
  sourceCategory / attackCategory
  direction, impactVelocity, contactPoint
  requestedDamage, requestedStun, requestedKnockback
  flags: bypassInvulnerability?, ignoresArmour?, environmental?
}
```

Resolve the event using both source and target metadata. An arrow hitting an armoured Olmite, a rope hitting an enemy, a whip striking a stunned target, and a bomb exploding beside liquid should not be treated as the same generic collision.

## 17.4 Player action resolver pseudocode

```text
resolveBombInput(player, input):
    if player.dead or player.inputLocked: return
    if player.mountState.requiresMountControl: return mountAction(...)
    if player.isCrouching: mode = GENTLE_PLACE
    else: mode = THROW
    aim = resolveAim(input.direction, player.facing, player.posture)
    bomb = consumeBombInventory()
    spawnBombAt(contextualBombOrigin(player, mode, aim))
    applyBombLaunchProfile(bomb, mode, aim, player.velocity, equipment)
    startFuse(bomb)
resolveHeldItemThrow(player, input):
    item = player.heldEntity
    if not item: return
    if input.down or player.isHanging: mode = DROP_PROFILE
    else: mode = THROW_PROFILE
    direction = resolveThrowDirection(input, player.facing)
    velocity = profile(item, mode, direction)
             + inheritedMomentum(player.velocity, item)
    detach(item, player)
    setVelocity(item, velocity)
```

## 17.5 Separate systems

- Player controller: input buffering, posture, grounded/airborne, ledge and climb state.
- Physics controller: movement, gravity, friction, water, ice, conveyor and recoil modifiers.
- Collision system: tile collision, one-way platforms, sensors, entity overlap and swept projectiles.
- Interaction system: pickup, throw, attach, reflect, catch, trigger, push, mount, dismount.
- Combat system: damage, stun, knockback, immunity, armour, status, death and corpse lifecycle.
- World system: destructible tiles, liquids, fire, switches, doors and moving platforms.
- AI system: target detection, attack planning, navigation, climbing, hazard awareness and recovery.
- Equipment system: declarative modifiers queried by the relevant systems.

## 17.6 Tile-aware explosion and liquid model

For a tile-based world, treat a blast as a set of candidate tiles/entities around an origin. For every candidate, test material susceptibility and any blocking/line-of-effect rule. After terrain destruction, recompute liquid connectivity and let liquid flow through newly opened cells. Do not let rendering order determine physics order.

```text
resolveExplosion(bomb):
    candidates = queryBlastCandidates(bomb.position, bomb.blastProfile)
    for candidate in candidates:
        if blocksBlast(candidate): continue
        if candidate.isEntity:
            queueDamage(candidate, explosionDamageFor(candidate))
            queueKnockback(candidate, explosionImpulse(candidate))
        else if candidate.isTile and canDestroy(candidate.material):
            queueTileDestruction(candidate)
    applyQueuedTerrainChanges()
    updateLiquidFlowFromChangedCells()
    triggerEligibleSecondaryExplosives()
```

## 17.7 Collision correctness

Use swept collision for fast-moving arrows, bombs, and other projectiles so they do not tunnel through thin traps or small entities. Use explicit contact normals and separate response modes: bounce, stop, slide, attach, break, damage, stun, reflect, pass-through, and trigger. Entity and terrain collision should be resolvable independently.

## 17.8 Determinism and update order

For multiplayer or deterministic replay, use a fixed simulation timestep and stable event ordering. The developers described determinism fixes across physics, AI, random generation, and logic for cross-platform play, and explained the cost of keeping many entities active across a double-layered level [R1]. Use deterministic random seeds and sort simultaneous events by stable ID/priority.

# 18. State machines and event ordering

## 18.1 Player state machine

```text
IDLE <-> WALK/RUN <-> CROUCH
  |          |          |
  +------> JUMP -> FALL -> LAND
                 |       |
                 +-> WHIP / THROW / BOMB / ROPE
                 +-> LEDGE_HANG <-> CLIMB
                 +-> SWIM
                 +-> STUNNED -> RECOVERY
                 +-> RIDING_MOUNT <-> DISMOUNT
Any living state -> DEAD
```

This diagram is conceptual. Do not permit every transition from every state. Define an explicit transition table per state; for example, stunned/dead states suppress ordinary input, while hanging permits selected attacks and drops.

## 18.2 Object state machine

```text
WORLD_IDLE -> HELD -> THROWN -> AIRBORNE
    ^             |             |
    |             +-> GENTLE_DROP|
    |                           +-> BOUNCING -> RESTING
    |                           +-> STUCK / ATTACHED
    |                           +-> BROKEN / DESTROYED
    +---------------------------+
```

## 18.3 Bomb state machine

```text
INVENTORY -> SPAWNED/ARMED -> AIRBORNE / PLACED
                                  |
                  +---------------+--------------+
                  |               |              |
               BOUNCE           ROLL           STUCK
                  |               |              |
                  +---------------+--------------+
                                  |
                             FUSE EXPIRES
                                  |
                              EXPLODING
                                  |
                             DESTROYED
```

## 18.4 Enemy state machine

```text
SLEEP / PATROL -> ALERT -> MOVE / ATTACK -> RECOVERY
       |                |          |
       +--------------> STUNNED <---+
                            |
                     WAKE / RECOVER
                            |
                         ACTIVE
                            |
                     DEAD -> CORPSE
```

## 18.5 Event ordering rules

- Input sampling precedes action selection; the same input can resolve differently depending on posture and current state.
- Collision detection generates candidate events; it must not immediately mutate all systems in arbitrary order.
- Damage resolution checks invulnerability, armour, immunity, and current vulnerability before applying health loss.
- Stun and knockback are separate consequences and can be accepted or rejected independently.
- Terrain mutation occurs before dependent liquid/navigation updates.
- Trap activation and explosive chain reactions are queued deterministically to avoid recursive, order-dependent behaviour.
- Death changes AI behaviour but may leave a physical corpse entity that remains throwable/collidable.
- Visual effects and animation are outputs of state; they must not be the sole source of truth for collision.

# 19. Validation plan and test suite

Implement each mechanic behind tunable data and test it in isolated rooms before testing systemic combinations. Record build/platform, exact input sequence, player equipment, target entity, tile material, outcome, and video/frame evidence. Use the same seeded room when possible.

| **ID** | **System** | **Test setup** | **Record / pass criteria** |
| --- | --- | --- | --- |
| P-01 | Movement | Walk/run on flat floor | Measure acceleration, max speed, stopping distance. |
| P-02 | Movement | Reverse direction while running | Check reversal delay and momentum. |
| P-03 | Jump | Jump from standstill and while running | Compare jump height and horizontal range. |
| P-04 | Jump | Hold versus tap jump | Determine variable-height behaviour. |
| P-05 | Fall | Drop from increasing heights onto safe floor | Find fall-damage threshold. |
| P-06 | Ledge | Approach ledge at multiple speeds | Check grab eligibility and anchor position. |
| P-07 | Crouch | Crouch and move into narrow space | Measure collision envelope and movement constraints. |
| O-01 | Pickup | Pick up small/light/heavy objects | Measure pickup range and allowed categories. |
| O-02 | Throw | Throw from standstill | Record launch origin and velocity. |
| O-03 | Throw | Throw while running | Measure inherited momentum. |
| O-04 | Throw | Throw while jumping | Measure inherited vertical/horizontal velocity. |
| O-05 | Throw | Drop while crouched | Check placement distance and impulse. |
| O-06 | Throw | Drop while hanging | Verify near-vertical fall. |
| O-07 | Mitt | Repeat throws with Pitcher’s Mitt | Compare launch vector and catch behaviour. |
| B-01 | Bomb | Standing bomb deployment | Record arc, bounce, fuse, blast region. |
| B-02 | Bomb | Crouched bomb deployment | Compare with standing mode. |
| B-03 | Bomb | Directional bomb input | Map aim angles. |
| B-04 | Bomb | Pick up/whip/rethrow live bomb | Verify fuse persistence and motion response. |
| B-05 | Bomb | Paste against each surface class | Map attachment eligibility. |
| B-06 | Bomb | Powerpack blast versus standard | Measure tile/entity footprint. |
| B-07 | Bomb | Bomb body collision without blast | Separate impact response from explosion. |
| W-01 | Whip | Hit target at several animation phases | Map active hitbox timing and range. |
| W-02 | Whip | Front and back-whip against flying target | Map directional hit regions. |
| W-03 | Whip | Whip arrow projectile | Measure interception window. |
| C-01 | Combat | Whip an active enemy | Record damage/stun/knockback. |
| C-02 | Combat | Whip a stunned enemy | Verify protection from standard whip. |
| C-03 | Combat | Use Powerpack whip on stunned enemy | Verify exception. |
| C-04 | Combat | Throw object at stunned enemy | Verify vulnerability and damage. |
| C-05 | Combat | Two quick hits in succession | Measure hit invulnerability. |
| R-01 | Rope | Deploy vertically, crouched, and down+rope | Map anchor and placement modes. |
| R-02 | Rope | Hit enemy with rope | Verify damage and stun. |
| R-03 | Rope | Climb through bear trap trigger | Verify climbable movement triggers traps. |
| E-01 | Water | Walk/swim/throw under water | Measure slowdown and object interaction. |
| E-02 | Ice | Drop object and walk on ice with/without Spike Shoes | Measure friction modifiers. |
| E-03 | Liquid | Destroy tile containing water/lava | Verify flow and entity response. |
| T-01 | Trap | Rock, corpse, pet, arrow activate arrow trap | Map accepted trigger classes and size threshold. |
| T-02 | Trap | Whip incoming arrow | Verify projectile interception. |
| T-03 | Trap | Falling platform onto landmine | Verify activation chain. |
| M-01 | Mount | Ride each mount and test damage | Map mount health and player damage absorption. |
| M-02 | Mount | Jump/double jump/dismount inputs | Map jump sequence and input release behaviour. |
| M-03 | Mount | Water/fire/thorn interactions | Map species-specific resistance. |
| S-01 | Shield | Reflect multiple projectile types | Build reflection matrix. |
| S-02 | Shield | Push enemy/object into wall | Test crush and item destruction rules. |
| AI-01 | AI | Enrage shopkeeper and escape via rope | Verify climb pursuit and persistence. |
| AI-02 | AI | Stun enemy while changing floor/entering tile | Check edge-case state transitions. |
| SYS-01 | System | Bomb near liquid, enemies, and terrain | Validate multi-system event order. |
| SYS-02 | System | Four entities trigger same trap same frame | Verify stable deterministic event order. |
| SYS-03 | System | Keep off-screen entity active across layer/room | Verify simulation and visibility separation. |

# 20. Unknowns and research priorities

The following details should remain parameterised until directly tested against the target version/platform. Public evidence is not sufficient to provide authoritative internal values:

- Exact player horizontal acceleration, deceleration, maximum run speed, gravity, jump impulse, air control, and fall-speed cap.
- Exact animation frames and spatial bounds for forward whip, back-whip, crouch whip, air whip, and climbing whip hitboxes.
- Exact durations of player/enemy stun, hit invulnerability, recovery, and attack cooldown; whether these differ by attack source or entity class.
- Exact bomb fuse length, bounce coefficients, rolling friction, blast shape, blast occlusion, and per-material destruction rules.
- Whether every live bomb can always be picked up in every state and whether any environmental effect changes its fuse.
- Per-entity mass, throw coefficients, collision responses, and trap-trigger size thresholds.
- Exact water drag/buoyancy values, liquid update frequency, flow rate, and interactions for each item class.
- Exact damage and immunity tables for every enemy, boss, mount, NPC, and hazard.
- Platform-specific controller timing, frame rate, input buffering, and co-op synchronisation differences.
- The exact original implementation language, classes, collision engine, and update order.

## 20.1 Experimental method

Use controlled one-variable experiments. Start with an empty room, a known tile grid, one entity, and a fixed player position. Record gameplay at a stable frame rate. Use frame-by-frame review or memory telemetry only where lawful and available. Change one factor per trial: posture, direction, speed, equipment, target material, or entity class. Repeat tests to distinguish deterministic behaviour from timing error.

## 20.2 Prioritisation

| **Priority** | **Research first** | **Why** |
| --- | --- | --- |
| P0 | Contextual inputs; bomb lifecycle; throw momentum; stun/invulnerability; arrow trap trigger classes. | These define the core feel and many emergent interactions. |
| P1 | Whip hitboxes; player movement; rope placement; damage and knockback. | These govern moment-to-moment platforming and combat. |
| P2 | Liquid and terrain interaction; mounts; shields; equipment modifiers. | These create multi-system and traversal combinations. |
| P3 | Rare enemy/boss edge cases; multiplayer timing; unusual status interactions. | Important for completeness after core architecture is stable. |

# 21. Implementation acceptance criteria

A recreation is not successful merely because the player can jump, whip, and throw a bomb. It should pass these higher-level criteria:

- The same input produces different results when posture/context changes, without requiring separate arbitrary buttons for every action.
- Thrown objects respond to player movement and object type, and their collisions can create secondary outcomes.
- Bomb body impact, fuse, explosion, terrain destruction, and chain reaction are distinct but connected events.
- Stun, hit immunity, damage, knockback, and recovery are independently modelled.
- Enemies, corpses, pets, projectiles, and traps all participate in the world interaction system.
- Terrain destruction can alter liquids, navigation, support, and object trajectories.
- Equipment modifies only the relevant systems and creates meaningful trade-offs and exceptions.
- Mounts change control and collision behaviour rather than acting as an extra sprite or health counter.
- Interactions are deterministic enough to debug and reproduce, including simultaneous events.
- The AI can explain each result with a trace: input -> selected action -> physics -> collision -> interaction -> state change.

# References and source notes

The links below are the principal sources used to assemble this manual. Guide content is often based on early post-launch testing, so numerical and edge-case details should be verified against the exact game build being used. Official announcements and patch notes have been preferred where possible.

**[R1] Mossmouth / Spelunky 2 — Official Steam announcements and patch archive.** Official developer posts. Includes v1.28, v1.26 multiplayer/architecture explanation, and later gameplay-fix history. https://steamcommunity.com/app/418530/announcements/

**[R2] InfernoSD — Spelunky 2 Walkthrough & Guide, “How to Play”.** Specialist guide covering object pickup/throwing, momentum inheritance, bomb radius, ropes, climbing, water, stun, invulnerability, and rope damage. https://gamefaqs.gamespot.com/ps4/226260-spelunky-2/faqs/78666/how-to-play

**[R3] Hillsider — “An (almost) comprehensive guide to Spelunky 2” (Steam Community).** Community mechanics guide covering crouched bomb placement, stunned-target vulnerability, items, Powerpack, weapons, mounts, and world hazards. https://steamcommunity.com/sharedfiles/filedetails/?id=2243460184

**[R4] Spelunky 2 Patch Notes 1.15.0 (SteamDB mirror of update notes).** Officially sourced patch-note text: bomb toss while holding an item, rope/ladder grabs during attack, down+rope, Pitcher’s Mitt diagonal fixes, pickup responsiveness, and collision changes. https://steamdb.info/patchnotes/5770744/

**[R5] InfernoSD — Spelunky 2 Walkthrough & Guide, “World 5”.** Ice friction, dropped-item sliding, landmines, spring traps, and falling platforms. https://gamefaqs.gamespot.com/ps4/226260-spelunky-2/faqs/78666/world-5

**[R6] InfernoSD — Spelunky 2 Walkthrough & Guide, “World 2: Jungle”.** Shield properties, thorn/terrain interactions, and region-specific equipment. https://gamefaqs.gamespot.com/ps4/226260-spelunky-2/faqs/78666/world-2-jungle

**[R7] Keenan McCall — Twinfinite, “How to Pick up & Throw Items & Objects”.** Carry, throw, direction, object weight/impact, rebound risk, and trap use. https://twinfinite.net/guides/spelunky-2-pick-up-throw-objects-items/

**[R8] Gameranx — “The Item Compendium”.** Item and equipment descriptions, including Pitcher’s Mitt, mobility items, and shield/weapon categories. https://gameranx.com/features/id/210050/article/spelunky-2-the-item-compendium-what-every-item-does-how-to-get-them-all/

**[R9] Keenan McCall — Twinfinite, “How to Use Bombs”.** Bomb activation and directional throw basics. https://twinfinite.net/guides/spelunky-2-use-bombs/

**[R10] Nick Hoskins — “Reverse-Engineering Spelunky 2”.** Explains limitations of public modding interfaces and an external telemetry/reverse-engineering project; not a full physics disclosure. https://nickhoskins.com/posts/reverse-engineering-spelunky-2/

**[R11] PC Gamer — “A major new Spelunky 2 patch makes Olmec heaps less annoying”.** Contemporary explanation of 1.15 changes and bomb-stun risk in Olmec encounter. https://www.pcgamer.com/a-major-new-spelunky-2-patch-makes-olmec-heaps-less-annoying/

**[R12] PlayStation Blog — Nick Suttner, “Surviving Spelunky 2”.** Official PlayStation gameplay tips covering whip hitbox difference, bomb radius, rope attacks/shopkeeper climbing, mounts, torches, and systemic learning. https://blog.playstation.com/2020/09/17/surviving-spelunky-2-tips-for-a-successful-expedition-transition/

**[R13] Ian Walker — Kotaku, “Whipping Arrows Out Of The Air Is Still Super Satisfying In Spelunky 2”.** Whip interception of arrow-trap projectiles and the timed hitbox behaviour. https://kotaku.com/whipping-arrows-out-of-the-air-is-still-super-satisfyin-1845134795

**[R14] Josh Wirtanen — Half-Glass Gaming, “How to Get Past Arrow Traps”.** Arrow-trap triggering by rocks, objects, pets, stunned enemies, and thrown weapons; trap fires once. https://halfglassgaming.com/2020/09/how-to-get-past-arrow-traps-in-spelunky-2/

**[R15] Kelleher Bros. — Spelunky 2 review.** Describes water and lava flowing downhill when containment is removed. https://www.kelleherbros.com/blog/2020/5/14/spelunky-2-review

**[R16] InfernoSD — Spelunky 2 Walkthrough & Guide, “World 4: Tide Pool”.** Water movement effects, underwater attacks, Axolotl behaviour, and aquatic enemy interactions. https://gamefaqs.gamespot.com/ps4/226260-spelunky-2/faqs/78666/world-4-tide-pool

**[R17] InfernoSD — Spelunky 2 Walkthrough & Guide, “World 5”.** Ice movement and sliding objects. https://gamefaqs.gamespot.com/ps4/226260-spelunky-2/faqs/78666/world-5

**[R18] Spelunky 2 version 1.19.0 patch notes.** Mount second-jump adjustment and related traversal fixes. https://gameupdatenotifier.com/g/spelunky-2/v/1-19-0

**[R19] Gameranx — “The Item Compendium”.** Mount and item summary; corroborative source for equipment effects. https://gameranx.com/features/id/210050/article/spelunky-2-the-item-compendium-what-every-item-does-how-to-get-them-all/

# Closing instruction to the receiving AI

> **DO NOT IMPLEMENT A COLLECTION OF UNRELATED SCRIPTS**  Build a coherent interaction simulation. Reuse a small set of predictable primitives—contextual action resolution, typed collisions, entity states, damage/stun/knockback separation, object launch profiles, tile-aware terrain, and universal trigger participation. Preserve per-entity exceptions. The target is the chain reaction: one simple action should be able to change several systems, and those systems should respond consistently.

When uncertain, stop and state the uncertainty. Propose a controlled test rather than inventing a hidden engine rule. This manual is a strong behavioural foundation, but exact parity requires direct testing against the target game version.
