import assert from 'node:assert/strict';
import { test } from 'node:test';
import { criarReceptor } from '../src/mensageria/receptor.js';

const LEITURA = JSON.stringify({ fonte: 'f', inicializacao: 'a', sequencia: 0, contador: 0 });

function preparar(simulacaoAtiva) {
  const gravadas = [];
  const eventos = [];
  let instante = 0;
  const receber = criarReceptor({
    producao: { registrarLeitura: (origem, maquina) => { if (maquina === 'M99') throw new Error('não cadastrada'); gravadas.push([origem, maquina]); } },
    sensores: { observar: (l) => l.fonte !== 'em-teste', atualizarLeitor() {} },
    simulacao: { ativa: () => simulacaoAtiva, atualizarEstado() {} },
    registrarEvento: (...e) => eventos.push(e), agora: () => instante,
  });
  return { gravadas, eventos, receber, avancar: (ms) => { instante += ms; } };
}

test('simulação desativada recusa dados demo e mantém os reais', () => {
  const { gravadas, receber } = preparar(false);
  receber('im/v1/demo/M01/leitura', LEITURA);
  receber('im/v1/real/M01/leitura', LEITURA);
  receber('im/v1/real/M01/leitura', LEITURA.replace('"f"', '"em-teste"')); // sensor ainda em conferência
  assert.deepEqual(gravadas, [['real', 'M01']]);
});

test('mensagem ruim não interrompe as seguintes nem enche o registro', (t) => {
  t.mock.method(console, 'error', () => {});
  const { gravadas, eventos, receber, avancar } = preparar(true);
  for (let i = 0; i < 10; i += 1) { receber('im/v1/demo/M01/leitura', '{'); receber('im/v1/demo/M99/leitura', LEITURA); }
  assert.equal(eventos.length, 2);
  avancar(60_001);
  receber('im/v1/demo/M99/leitura', LEITURA);
  assert.equal(eventos.length, 3);
  receber('im/v1/demo/M01/leitura', LEITURA);
  assert.equal(gravadas.length, 1);
});
