import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { paineis } from './modelos.js';

const destino = join(import.meta.dirname, 'grafana', 'dashboards');
mkdirSync(destino, { recursive: true });
for (const [nome, painel] of Object.entries(paineis)) {
  writeFileSync(join(destino, nome), `${JSON.stringify(painel, null, 2)}\n`);
}
