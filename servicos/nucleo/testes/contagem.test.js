import assert from 'node:assert/strict';
import { test } from 'node:test';
import { avaliarLeitura } from '../src/dominio/contagem.js';
import { validarLeitura } from '../src/dominio/leitura.js';

const T0 = Date.parse('2026-01-05T12:00:00Z');
const FONTE = { moduloContador: 65536, zeraAoReiniciar: false, limiteUnidadesMinuto: null, silencioSegundos: 30 };
const leitura = (contador, sequencia, segundos = sequencia, inicializacao = 'a') =>
  ({ contador, sequencia, inicializacao, horario: new Date(T0 + segundos * 1000) });
const avaliar = (anterior, atual, fonte = {}) => avaliarLeitura(anterior, atual, { ...FONTE, ...fonte });

test('primeira leitura só define a referência', () => {
  assert.deepEqual(avaliar(null, leitura(48210, 1)), { situacao: 'referencia', incremento: 0 });
});
test('soma a diferença, mesmo com mensagens perdidas no caminho', () => {
  assert.equal(avaliar(leitura(10, 1), leitura(11, 2)).incremento, 1);
  assert.equal(avaliar(leitura(10, 1), leitura(17, 9)).incremento, 7);
});
test('ignora mensagem repetida ou fora de ordem', () => {
  assert.equal(avaliar(leitura(10, 5), leitura(10, 5)).situacao, 'repetida');
  assert.equal(avaliar(leitura(10, 5), leitura(8, 4)).situacao, 'repetida');
});
test('virada do contador não perde unidades', () => {
  const r = avaliar(leitura(65530, 1), leitura(4, 2));
  assert.equal(r.incremento, 10);
  assert.equal(r.aviso, undefined);
});
test('contador que volta a zero soma o que veio depois e avisa', () => {
  const r = avaliar(leitura(5000, 1), leitura(3, 1, 2, 'b'));
  assert.equal(r.incremento, 3);
  assert.match(r.aviso, /voltou de 5000 para 3/);
});
test('reinício com contador preservado soma só a diferença', () => {
  assert.equal(avaliar(leitura(5000, 9), leitura(5004, 0, 10, 'b')).incremento, 4);
});
test('módulo que zera ao reiniciar conta tudo desde o reinício', () => {
  assert.equal(avaliar(leitura(5, 9), leitura(8, 0, 10, 'b'), { zeraAoReiniciar: true }).incremento, 8);
});
test('salto impossível fica suspeito e é aceito quando o tempo o torna possível', () => {
  const limite = { limiteUnidadesMinuto: 60 };
  assert.equal(avaliar(leitura(0, 0), leitura(500, 1), limite).situacao, 'suspeita');
  assert.equal(avaliar(leitura(0, 0), leitura(500, 600), limite).incremento, 500);
});
test('produção após longo silêncio é marcada como recuperada', () => {
  assert.equal(avaliar(leitura(0, 0), leitura(90, 1, 31)).situacao, 'recuperada');
  assert.equal(avaliar(leitura(0, 0), leitura(0, 1, 31)).situacao, 'normal');
});

const valida = { fonte: 'sim-m01', inicializacao: 'a', sequencia: 1, contador: 2, funcionando: true, horario: '2026-01-05T12:00:00Z' };
test('recusa mensagens malformadas', () => {
  for (const defeito of [{ contador: -1 }, { contador: 1.5 }, { contador: '7' }, { sequencia: null }, { fonte: 'a b' },
    { inicializacao: undefined }, { funcionando: 1 }]) {
    assert.throws(() => validarLeitura({ ...valida, ...defeito }), undefined, JSON.stringify(defeito));
  }
  assert.throws(() => validarLeitura(null));
});
test('usa o horário de chegada quando o relógio do módulo não serve', () => {
  const chegada = new Date('2026-01-05T12:00:10Z');
  assert.equal(validarLeitura(valida, chegada).horario.toISOString(), '2026-01-05T12:00:00.000Z');
  for (const horario of [undefined, 'ontem', '2030-01-01T00:00:00Z']) {
    assert.equal(validarLeitura({ ...valida, horario }, chegada).horario, chegada);
  }
});
