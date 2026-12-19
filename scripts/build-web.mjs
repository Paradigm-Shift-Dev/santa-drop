// Builds the website into ./web: the game files plus a copy of Three.js.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'web');
rmSync(out, { recursive: true, force: true });
cpSync(join(root, 'src'), out, { recursive: true });
mkdirSync(join(out, 'vendor'));
for (const file of ['three.module.js', 'three.core.js']) {
  cpSync(join(root, 'node_modules/three/build', file), join(out, 'vendor', file));
}
writeFileSync(join(out, 'three.js'), "export * from './vendor/three.module.js';\n");
console.log('Website built in ./web');
