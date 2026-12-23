import { useCallback, useState } from 'react';
import { Engine } from './game/engine';
import GameCanvas from './components/GameCanvas';

export default function App() {
  const [engine, setEngine] = useState(() => new Engine());
  const reset = useCallback(() => setEngine(new Engine()), []);
  return (
    <div className="w-screen h-screen bg-black overflow-hidden">
      <GameCanvas engine={engine} onReset={reset} />
    </div>
  );
}
