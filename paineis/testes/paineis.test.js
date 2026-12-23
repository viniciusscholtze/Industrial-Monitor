import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ESTADOS } from '../../servicos/nucleo/src/dominio/estado.js';
import { paineis } from '../modelos.js';

test('arquivos do Grafana estão atualizados com os modelos', () => {
  for (const [nome, painel] of Object.entries(paineis)) {
    const gravado = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'grafana', 'dashboards', nome), 'utf8'));
    assert.deepEqual(gravado, JSON.parse(JSON.stringify(painel)), `${nome}: execute npm run paineis`);
  }
});
test('painel real nunca lê a demonstração, e o de demonstração sempre avisa', () => {
  for (const [nome, painel] of Object.entries(paineis)) {
    const conteudo = JSON.stringify(painel);
    const demo = nome.startsWith('demo');
    assert.equal(conteudo.includes('im-demo'), demo);
    assert.equal(conteudo.includes('"im-real"'), !demo);
    assert.equal(conteudo.includes('DADOS DE DEMONSTRAÇÃO'), demo);
  }
});
test('todos os estados têm nome no painel', () => {
  const painel = paineis['real-geral.json'].panels.find((p) => p.type === 'state-timeline');
  assert.deepEqual(Object.keys(painel.fieldConfig.defaults.mappings[0].options).map(Number), Object.values(ESTADOS).sort());
});
