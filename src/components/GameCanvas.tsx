import { useEffect, useRef } from 'react';
import { stepFixed, FIXED_DT, type Engine } from '../game/engine';
import { CONFIG } from '../game/config';
import { renderScene } from '../game/render';
import { SoundPlayer } from '../game/sound';
import { MusicPlayer } from '../game/music';

const SPRITE_URL = '/textures/characters/char_cyan.png';

export default function GameCanvas({ engine, onReset }: { engine: Engine; onReset: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const shopEntities: Partial<Record<keyof typeof CONFIG.shop.itemSpecs, HTMLImageElement>> = {};
    for (const [id, spec] of Object.entries(CONFIG.shop.itemSpecs)) {
      if (spec.spriteUrl) {
        const im = new Image();
        im.src = spec.spriteUrl;
        shopEntities[id as keyof typeof CONFIG.shop.itemSpecs] = im;
      }
    }

    const images = {
      player: new Image(),
      floor: new Image(),
      border: new Image(),
      caveman: new Image(),
      items: new Image(),
      blood: new Image(),
      bg: new Image(),
      fxExplosion: new Image(),
      fxBig: new Image(),
      rubble: new Image(),
      hud: new Image(),
      corpse: new Image(),
      floorWood: new Image(),
      shopkeeper: new Image(),
      hudText: new Image(),
      dieRoll: new Image(),
      usaFlag: new Image(),
      shopEntities,
    };
    images.player.src = SPRITE_URL;
    images.floor.src = CONFIG.floorSheetUrl;
    images.border.src = CONFIG.borderSheetUrl;
    images.caveman.src = CONFIG.cavemanSheetUrl;
    images.items.src = CONFIG.itemsSheetUrl;
    images.blood.src = CONFIG.blood.sheetUrl;
    images.bg.src = CONFIG.bgUrl;
    images.fxExplosion.src = CONFIG.bomb.explosionSheetUrl;
    images.fxBig.src = CONFIG.shotgun.muzzleFlash.sheetUrl;
    images.rubble.src = CONFIG.explosionEffects.rubbleSheetUrl;
    images.hud.src = CONFIG.hud.sheetUrl;
    images.corpse.src = '/textures/extracted/CHAR/char_colin_northward__a12.png';
    images.floorWood.src = CONFIG.shop.woodSheetUrl;
    images.shopkeeper.src = CONFIG.shop.shopkeeperSheetUrl;
    images.hudText.src = CONFIG.shop.hudTextSheetUrl;
    images.dieRoll.src = CONFIG.die.rollSheetUrl;
    images.usaFlag.src = CONFIG.shop.usaFlagUrl;
    void document.fonts?.load(`italic 600 40px "${CONFIG.shop.dialogue.fontFamily}"`).catch(() => {});
    const sound = new SoundPlayer();
    const music = new MusicPlayer(engine.shop.rooms[0]?.shopType);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = Math.floor(canvas.clientWidth * dpr);
      canvas.height = Math.floor(canvas.clientHeight * dpr);
    };
    resize();
    window.addEventListener('resize', resize);

    const onKey = (down: boolean) => (e: KeyboardEvent) => {
      if (down) music.ensureStarted();
      if (down && e.code === 'KeyR' && !e.repeat) {
        onReset();
        return;
      }
      if (down && e.code === 'KeyM' && !e.repeat) {
        music.toggle();
        return;
      }
      engine.setKey(e.code, down);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
    };
    const keyDown = onKey(true);
    const keyUp = onKey(false);
    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    const onPointer = () => music.ensureStarted();
    canvas.addEventListener('pointerdown', onPointer);

    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const frame = (now: number) => {
      // Fixed 1/60 s physics steps; real elapsed time is capped at 0.1 s.
      // Key events land between frames: presses stay pending in `pressed`
      // until the next substep, so each is handled exactly once.
      const dtReal = Math.min((now - last) / 1000, 0.1);
      acc = stepFixed(engine, acc, dtReal);
      last = now;
      for (const ev of engine.drainSounds()) {
        sound.play(ev);
        if (ev === 'shopEnter') music.enterShop();
        else if (ev === 'shopExit') music.exitShop();
      }
      music.tick(dtReal);
      renderScene(ctx, engine, images, canvas.clientWidth, canvas.clientHeight, dpr, now / 1000, acc / FIXED_DT);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    (window as any).gameEngine = engine;
    (window as any).solidAt = (tx: number, ty: number) => (engine as any).solidAt(tx, ty);
    (window as any).carryUpdate = (p: any, dt: number) => (engine as any).carryUpdate(p, dt);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      canvas.removeEventListener('pointerdown', onPointer);
      music.dispose();
      delete (window as any).gameEngine;
    };
  }, [engine, onReset]);

  return <canvas ref={canvasRef} className="w-full h-full block" />;
}
