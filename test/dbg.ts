const ctxStub = new Proxy({}, { get: (_t,p)=>(p==='canvas'?{}:()=>{}), set: ()=>true });
(globalThis as any).document = { createElement: () => ({ width:0, height:0, getContext: () => ctxStub }) };
(globalThis as any).__dbgRope = true;
import { Engine } from '../src/game/engine';
import { TILE } from '../src/game/types';
const DT = 1/60;
const eng = new Engine();
eng.enemies=[]; eng.items=[];
eng.ropes.push({ id:99999, x:500, top:100, bottom:1150, minY:140, maxY:34*TILE-10, layer:0, dead:false });
const p = eng.players[0];
p.x=500; p.y=34*TILE-1; p.onGround=true; p.alive=true;
eng.setKey('KeyW', true);
for (let i=0;i<56;i++){
  const press = i%6===0;
  if (press) eng.setKey('Space', true);
  if (i%6===3) eng.setKey('Space', false);
  console.log('frame',i, press?'PRESS':'');
  eng.update(DT);
  console.log('  -> y',p.y.toFixed(2),'onRope',p.onRope,'vy',p.vy.toFixed(1));
}
