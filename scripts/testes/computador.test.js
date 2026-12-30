import assert from 'node:assert/strict';
import { test } from 'node:test';
import { valorNaTomada } from '../lib/computador.js';

test('lê o valor na tomada em qualquer idioma do Windows', () => {
  const saida = `Configuração Máxima Possível: 0xffffffff
    Índice de Configurações de Correntes Alternadas Atuais: 0x00000000
    Índice de Configurações de Correntes Contínuas Atuais: 0x00000258\n`;
  assert.equal(valorNaTomada(saida), 0);
  assert.equal(valorNaTomada('Current AC Power Setting Index: 0x00000001\nCurrent DC Power Setting Index: 0x00000000'), 1);
  assert.equal(valorNaTomada(''), null);
});
