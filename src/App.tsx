import { useCallback, useState } from 'react';
import { Engine } from './game/engine';
import GameCanvas from './components/GameCanvas';

export default function App() {
  const [engine, setEngine] = useState(() => Engine.createMatch());
  const reset = useCallback(() => setEngine(Engine.createMatch()), []);
  return (
    <div className="w-screen h-screen bg-black overflow-hidden">
      <GameCanvas engine={engine} onReset={reset} />
    </div>
  );
}
