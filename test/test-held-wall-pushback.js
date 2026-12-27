// Run this in the browser console while the game is running
// This tests that held objects get pushed back when a wall is in the way

function testHeldWallPushback() {
  const engine = window.gameEngine;
  const solidAt = window.solidAt;
  const carryUpdate = window.carryUpdate;

  if (!engine || !solidAt || !carryUpdate) {
    console.error('Game engine not properly exposed. Make sure the game is running.');
    return;
  }

  const TILE = 64;
  const player = engine.players[0];

  console.log('=== Testing Held Object Wall Pushback ===\n');

  // Helper to check if box overlaps solid tiles
  function checkNoOverlap(x, y, w, h) {
    const y0 = Math.floor((y - h) / TILE);
    const y1 = Math.floor((y - 0.001) / TILE);
    const x0 = Math.floor(x / TILE);
    const x1 = Math.floor((x + w - 0.001) / TILE);

    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (solidAt(tx, ty)) {
          return false; // Overlap detected
        }
      }
    }
    return true; // No overlap
  }

  // Test 1: Pot against left wall (facing left)
  console.log('Test 1: Pot against left wall (facing left)');
  player.x = 1.5 * TILE;
  player.y = 32 * TILE;
  player.facing = -1;
  player.crouching = true;

  const pot = engine.props.find(p => p.kind === 'pot');
  if (pot) {
    pot.x = player.x;
    pot.y = player.y;
    player.held = pot;
    carryUpdate(player, 1/60);

    const noOverlap = checkNoOverlap(pot.x, pot.y, pot.w, pot.h);
    const playerXUnchanged = player.x === 1.5 * TILE;

    console.log(`  Pot x: ${pot.x}, y: ${pot.y}, w: ${pot.w}, h: ${pot.h}`);
    console.log(`  No overlap: ${noOverlap} ${noOverlap ? '✓' : '✗'}`);
    console.log(`  Player X unchanged: ${playerXUnchanged} ${playerXUnchanged ? '✓' : '✗'}`);

    player.held = null;
  }

  // Test 2: Pot against right wall (facing right)
  console.log('\nTest 2: Pot against right wall (facing right)');
  player.x = 62 * TILE;
  player.y = 32 * TILE;
  player.facing = 1;
  player.crouching = true;

  if (pot) {
    pot.x = player.x;
    pot.y = player.y;
    player.held = pot;
    carryUpdate(player, 1/60);

    const noOverlap = checkNoOverlap(pot.x, pot.y, pot.w, pot.h);
    const playerXUnchanged = player.x === 62 * TILE;

    console.log(`  Pot x: ${pot.x}, y: ${pot.y}, w: ${pot.w}, h: ${pot.h}`);
    console.log(`  No overlap: ${noOverlap} ${noOverlap ? '✓' : '✗'}`);
    console.log(`  Player X unchanged: ${playerXUnchanged} ${playerXUnchanged ? '✓' : '✗'}`);

    player.held = null;
  }

  // Test 3: Stunned caveman against left wall
  console.log('\nTest 3: Stunned caveman against left wall (facing left)');
  player.x = 1.5 * TILE;
  player.y = 32 * TILE;
  player.facing = -1;
  player.crouching = true;

  const caveman = engine.enemies[0];
  if (caveman) {
    caveman.x = player.x;
    caveman.y = player.y;
    caveman.stunT = 5;
    caveman.alive = true;
    player.held = caveman;
    carryUpdate(player, 1/60);

    const noOverlap = checkNoOverlap(caveman.x, caveman.y, caveman.w, caveman.h);
    const playerXUnchanged = player.x === 1.5 * TILE;

    console.log(`  Caveman x: ${caveman.x}, y: ${caveman.y}, w: ${caveman.w}, h: ${caveman.h}`);
    console.log(`  No overlap: ${noOverlap} ${noOverlap ? '✓' : '✗'}`);
    console.log(`  Player X unchanged: ${playerXUnchanged} ${playerXUnchanged ? '✓' : '✗'}`);

    player.held = null;
  }

  // Test 4: Corpse (dummy) against right wall
  console.log('\nTest 4: Corpse (dummy) against right wall (facing right)');
  player.x = 62 * TILE;
  player.y = 32 * TILE;
  player.facing = 1;
  player.crouching = true;

  const dummy = engine.players[1];
  if (dummy) {
    dummy.x = player.x;
    dummy.y = player.y;
    dummy.alive = false;
    player.held = dummy;
    carryUpdate(player, 1/60);

    const noOverlap = checkNoOverlap(dummy.x, dummy.y, dummy.w, dummy.h);
    const playerXUnchanged = player.x === 62 * TILE;

    console.log(`  Dummy x: ${dummy.x}, y: ${dummy.y}, w: ${dummy.w}, h: ${dummy.h}`);
    console.log(`  No overlap: ${noOverlap} ${noOverlap ? '✓' : '✗'}`);
    console.log(`  Player X unchanged: ${playerXUnchanged} ${playerXUnchanged ? '✓' : '✗'}`);

    player.held = null;
  }

  console.log('\n=== Tests complete ===');
  console.log('All tests should show ✓ for both "No overlap" and "Player X unchanged"');
}

testHeldWallPushback();
