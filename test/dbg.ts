const ctxStub = new Proxy({}, { get: (_t,p)=>(p==='canvas'?{}:()=>{}), set: ()=>true });
(globalThis as any).document = { createElement: () => ({ width:0, height:0, getContext: () => ctxStub }) };
(globalThis as any).__dbgRope = true;
import { Engine, FIXED_DT } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE } from '../src/game/types';
const DT = FIXED_DT;
const eng = new Engine();
eng.enemies.length = 0;
eng.props.length = 0;
const p = eng.players[0];
p.x = 500;
p.y = CONFIG.groundTopRow * TILE;
p.onGround = true;
eng.setKey('KeyL', true);
eng.update(DT);
eng.setKey('KeyL', false);
for (let i = 0; i < 60; i++) eng.update(DT);
eng.setKey('KeyW', true);
for (let i=0;i<56;i++){
  const press = i%6===0;
  if (press) eng.setKey('Space', true);
  if (i%6===3) eng.setKey('Space', false);
  console.log('frame',i, press?'PRESS':'');
  eng.update(DT);
  console.log('  -> y',p.y.toFixed(2),'onRope',p.onRope,'vy',p.vy.toFixed(1));
}
