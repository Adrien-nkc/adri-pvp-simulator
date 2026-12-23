import { rolldown } from 'rolldown';
const b = await rolldown({ input: 'test/gameplay.test.ts' });
await b.write({ file: 'test/.build/gameplay.test.mjs', format: 'esm' });
