import { Engine } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE, PLAYER_W } from '../src/game/types';
const DT = 1/60;
const eng = new Engine();
const p = eng.players[0];
p.x = 53*TILE - PLAYER_W - 20; p.y = 24*TILE;
p.vx=0;p.vy=0;p.onGround=true;p.facing=1;
eng.enemies.length=0; for(const pr of eng.props) pr.alive=false;
eng.setKey('KeyS',true); eng.setKey('KeyD',true);
let seen=false;
for(let i=0;i<180;i++){
  eng.update(DT);
  if(p.crawlOff&&!seen){seen=true;console.log('detect i',i,'x',p.x.toFixed(2),'y',p.y.toFixed(2),'dir',p.crawlOff.dir,'yt',p.crawlOff.yTarget.toFixed(1));}
  if(i%10===0||p.hanging) console.log(i,'x',p.x.toFixed(2),'y',p.y.toFixed(2),'crawl',!!p.crawlOff,'hang',p.hanging);
  if(p.hanging&&!p.crawlOff)break;
}
