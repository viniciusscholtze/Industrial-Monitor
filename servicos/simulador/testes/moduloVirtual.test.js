import assert from 'node:assert/strict';
import { test } from 'node:test';
import { criarModuloVirtual } from '../src/moduloVirtual.js';

const criar = (pulsosPorMinuto = 60) => criarModuloVirtual({ fonte: 'sim-m01', sessao: 's', pulsosPorMinuto, agora: 0 });

test('gera a quantidade exata, sem acumular erro de arredondamento', () => {
  const m = criar(70);
  m.executar('iniciar', null, 0);
  for (let t = 100; t <= 600_000; t += 100) m.ler(t);
  assert.equal(m.estado().gerados, 700);
});
test('parar, retomar e mudar a velocidade', () => {
  const m = criar(60);
  m.executar('iniciar', null, 0);
  m.executar('parar', null, 10_000);
  m.executar('iniciar', null, 20_000);
  m.executar('velocidade', 120, 25_000);
  m.ler(30_000);
  assert.equal(m.estado().gerados, 10 + 5 + 10);
  assert.throws(() => m.executar('velocidade', 0, 30_000), /inteiro entre/);
  assert.throws(() => m.executar('constructor', 0, 30_000), /desconhecida/);
});
test('continua contando sem comunicação', () => {
  const m = criar(60);
  m.executar('iniciar', null, 0);
  m.executar('cortarComunicacao', null, 1000);
  assert.deepEqual(m.ler(5000), []);
  m.executar('restaurarComunicacao', null, 60_000);
  assert.equal(m.ler(60_000)[0].contador, 60);
});
test('parada continua ligada; desligada não', () => {
  const m = criar(60);
  m.executar('iniciar', null, 0);
  m.executar('parar', null, 1000);
  assert.equal(m.ler(1000)[0].funcionando, true);
  m.executar('desligar', null, 2000);
  assert.equal(m.ler(2000)[0].funcionando, false);
  assert.equal(m.estado().gerados, 1);
});
test('alterna produção e parada no ciclo automático', () => {
  const m = criar(60);
  m.executar('ciclo', { produzirSegundos: 10, pararSegundos: 5 }, 0);
  m.ler(30_000);
  assert.equal(m.estado().gerados, 20);
});
test('falhas simuladas: repetição, atraso, reinício e virada', () => {
  const m = criar(6000);
  m.executar('iniciar', null, 0);
  m.ler(1000);
  m.executar('repetirMensagem', null, 1500);
  m.executar('atrasarMensagem', null, 1500);
  assert.deepEqual(m.ler(2000).map((l) => l.sequencia), [1, 1, 0]);
  m.executar('reiniciarModulo', null, 2000);
  assert.partialDeepStrictEqual(m.ler(3000)[0], { inicializacao: 's-1', sequencia: 0, contador: 300 });
  m.executar('reiniciarSemMemoria', null, 3000);
  assert.partialDeepStrictEqual(m.ler(4000)[0], { inicializacao: 's-2', sequencia: 0, contador: 100 });
  assert.equal(m.ler(4000 + 655_360)[0].contador, 100);
});
