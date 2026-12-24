import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cruzar, duracao, subtrair, unir } from '../src/dominio/intervalos.js';
import { calcularIndicadores } from '../src/dominio/oee.js';
import { ocorrencias, validarTurnos } from '../src/dominio/turnos.js';

const MIN = 60_000;
const min = (a, b) => [a * MIN, b * MIN];
const evento = (estado, a, b) => ({ estado, inicio: a * MIN, fim: b * MIN });

test('intervalos: união, cruzamento e subtração', () => {
  assert.deepEqual(unir([[5, 8], [0, 3], [2, 4], [9, 9]]), [[0, 4], [5, 8]]);
  assert.deepEqual(cruzar([[0, 10]], [[-5, 2], [8, 20]]), [[0, 2], [8, 10]]);
  assert.deepEqual(subtrair([[0, 10]], [[2, 3], [9, 12], [2.5, 4]]), [[0, 2], [4, 9]]);
  assert.equal(duracao([[0, 5], [3, 8]]), 8);
});

// Exemplo conferido à mão: turno de 480 min, pausa de 60 e limpeza programada de 20 → 400 min programados.
// Parada não programada de 40 min → 360 min funcionando. Disponibilidade 360/400 = 90%.
// Ciclo de 2 s: 360 min permitem 10.800 unidades; foram feitas 8.640 → performance 80%.
// 432 refugos → qualidade 8.208/8.640 = 95%. OEE = 0,9 × 0,8 × 0,95 = 68,4%.
const EXEMPLO = {
  nome: 'Manhã', periodo: min(0, 480), pausas: [min(240, 300)], paradasProgramadas: [min(100, 120)],
  eventos: [evento('produzindo', 0, 100), evento('ligada_sem_produzir', 100, 120), evento('produzindo', 120, 200),
    evento('desligada', 200, 300), evento('produzindo', 300, 480)],
  unidades: 8640, refugos: 432, cicloIdeal: 2,
};
const perto = (obtido, esperado) => assert.ok(Math.abs(obtido - esperado) < 1e-9, `${obtido} ≠ ${esperado}`);

test('OEE confere com o exemplo feito à mão', () => {
  const r = calcularIndicadores([EXEMPLO]);
  perto(r.disponibilidade.valor, 0.9);
  perto(r.performance.valor, 0.8);
  perto(r.qualidade.valor, 0.95);
  perto(r.oee.valor, 0.684);
  assert.deepEqual(r.segundos, { programado: 24000, funcionando: 21600, parado: 2400, semDados: 0, espera: 0 });
});

test('dados ausentes deixam o indicador indisponível, com o motivo', () => {
  const caso = (mudanca) => calcularIndicadores([{ ...EXEMPLO, ...mudanca }]);
  let r = calcularIndicadores([]);
  assert.match(r.oee.motivo, /Nenhum turno/);
  r = caso({ cicloIdeal: null });
  assert.equal(r.performance.valor, null);
  perto(r.disponibilidade.valor, 0.9);
  assert.match(r.oee.motivo, /ciclo ideal/);
  r = caso({ refugos: null });
  assert.match(r.oee.motivo, /refugo do turno Manhã/);
  perto(caso({ refugos: 0 }).qualidade.valor, 1);
  r = caso({ eventos: EXEMPLO.eventos.slice(0, 4).concat(evento('sem_comunicacao', 300, 480)) });
  assert.match(r.oee.motivo, /Faltam dados de 180 min/);
  r = caso({ unidades: 0, eventos: [evento('desligada', 0, 480)] });
  assert.equal(r.disponibilidade.valor, 0);
  assert.equal(r.oee.valor, null);
});

test('pequena falta de dados sai da conta, sem virar parada', () => {
  const r = calcularIndicadores([{ ...EXEMPLO, pausas: [], paradasProgramadas: [], eventos: [evento('produzindo', 0, 460), evento('sem_comunicacao', 460, 480)] }]);
  perto(r.disponibilidade.valor, 1);
  assert.equal(r.segundos.semDados, 1200);
});

test('performance acima de 100% é mostrada com alerta', () => {
  const r = calcularIndicadores([{ ...EXEMPLO, cicloIdeal: 4 }]);
  perto(r.performance.valor, 1.6);
  assert.match(r.alerta, /ciclo ideal/);
});

test('vários turnos são somados antes de dividir', () => {
  const curto = { ...EXEMPLO, nome: 'Extra', periodo: min(600, 700), pausas: [], paradasProgramadas: [], eventos: [evento('desligada', 600, 700)], unidades: 0, refugos: null };
  const r = calcularIndicadores([EXEMPLO, curto]);
  perto(r.disponibilidade.valor, 360 / 500);
  perto(r.qualidade.valor, 0.95);
});

const TURNO = { nome: 'Noite', inicio: '22:00', fim: '06:00', dias: [1], pausas: [{ nome: 'Ceia', inicio: '02:00', fim: '03:00' }] };
test('turno que passa da meia-noite pertence ao dia em que começa', () => {
  const segunda = new Date(2026, 0, 5);
  const [o, ...resto] = ocorrencias([TURNO], new Date(2026, 0, 4), new Date(2026, 0, 6));
  assert.equal(resto.length, 0);
  assert.equal(o.inicio, new Date(2026, 0, 5, 22).getTime());
  assert.equal(o.fim, new Date(2026, 0, 6, 6).getTime());
  assert.deepEqual(o.pausas, [[new Date(2026, 0, 6, 2).getTime(), new Date(2026, 0, 6, 3).getTime()]]);
  assert.equal(segunda.getDay(), 1);
});
test('recusa cadastros de turno incoerentes', () => {
  const recusa = (mudanca, motivo) => assert.throws(() => validarTurnos([{ ...TURNO, ...mudanca }]), motivo);
  assert.equal(validarTurnos([TURNO]).length, 1);
  recusa({ inicio: '25:00' }, /início/);
  recusa({ dias: [] }, /dia da semana/);
  recusa({ pausas: [{ nome: 'Almoço', inicio: '12:00', fim: '13:00' }] }, /fora do horário/);
  recusa({ pausas: [{ nome: 'x', inicio: '05:30', fim: '06:30' }] }, /fora do horário/);
  assert.throws(() => validarTurnos([TURNO, { ...TURNO, nome: 'Manhã', inicio: '05:00', fim: '13:00', dias: [2], pausas: [] }]), /sobrepõem/);
  assert.throws(() => validarTurnos([{ ...TURNO, dias: [6], pausas: [] }, { nome: 'Dom', inicio: '05:00', fim: '08:00', dias: [0], pausas: [] }]), /sobrepõem/);
});
