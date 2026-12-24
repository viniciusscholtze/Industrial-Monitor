import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abrirBanco } from '../src/armazenamento/banco.js';
import { criarCadastro } from '../src/armazenamento/cadastro.js';
import { criarOcorrencias } from '../src/armazenamento/ocorrenciasOperador.js';
import { criarSituacoes } from '../src/armazenamento/situacoes.js';
import { classificarEstado } from '../src/dominio/estado.js';
import { criarIndicadores } from '../src/indicadores.js';

// 5 de janeiro de 2026, segunda-feira.
const as = (hora, minuto = 0, dia = 5) => new Date(2026, 0, dia, hora, minuto);
const turno = (nome, inicio, fim) => ({ nome, inicio, fim, dias: [0, 1, 2, 3, 4, 5, 6], pausas: [] });
const perto = (a, b) => assert.ok(Math.abs(a - b) < 0.001, `${a} ≠ ${b}`);

function preparar(t, turnos = [turno('Manhã', '08:00', '16:00')]) {
  const banco = abrirBanco(':memory:');
  t.after(() => banco.close());
  const cadastro = criarCadastro(banco);
  const situacoes = criarSituacoes(banco);
  const indicadores = criarIndicadores({ banco, cadastro, situacoes, ocorrenciasOperador: criarOcorrencias(banco, cadastro) });
  if (turnos.length) cadastro.salvarTurnos('M01', turnos, 'teste', as(0, 0, 1));
  let ultimoPulso = null;
  /** O sistema observa a máquina no período, com ou sem pulsos, e deduz o estado sozinho. */
  const observar = (produzindo, de, ate) => {
    for (let i = de.getTime(); i < ate.getTime(); i += 5000) {
      const agora = new Date(i);
      if (produzindo) ultimoPulso = agora;
      const sinais = { silencioSegundos: 30, intervaloInatividade: 60, funcionando: null, ultimaLeitura: agora, ultimoPulso };
      situacoes.atualizar(1, 'real', classificarEstado(sinais, agora, indicadores.inicioDaJornada(1, agora)), sinais, agora);
    }
  };
  const produzir = (quando, unidades, recuperadas = 0) => banco.prepare("INSERT INTO producao_minuto VALUES (1, 'real', ?, ?, ?)").run(quando.toISOString(), unidades, recuperadas);
  const paradas = () => banco.prepare('SELECT inicio, fim FROM paradas ORDER BY inicio').all();
  return { indicadores, observar, produzir, paradas, turno: (agora) => indicadores.calcular(1, 'real', agora).turno };
}

test('espera antes do primeiro pulso não é parada nem reduz a disponibilidade', (t) => {
  const c = preparar(t);
  c.observar(false, as(7), as(8, 30));
  let r = c.turno(as(8, 30));
  assert.match(r.oee.motivo, /ainda não começou/);
  assert.equal(r.segundos.parado, 0);
  c.observar(true, as(8, 30), as(9, 30));
  c.observar(false, as(9, 30), as(10, 30));
  r = c.turno(as(10, 30));
  assert.equal(r.segundos.espera, 1800);
  assert.equal(r.segundos.programado, 7200);
  perto(r.disponibilidade.valor, 0.5);
  assert.equal(c.paradas().length, 1); // só a das 9h30
});

test('computador ligado depois do início do turno: mede a partir do primeiro pulso', (t) => {
  const c = preparar(t);
  c.observar(false, as(9), as(9, 10));
  c.observar(true, as(9, 10), as(10, 10));
  c.produzir(as(9, 10), 100);
  const r = c.turno(as(10, 10));
  perto(r.disponibilidade.valor, 1);
  assert.ok(r.segundos.semDados <= 5);
  assert.equal(r.segundos.espera, 70 * 60);
});

test('se a máquina já rodava antes de o computador ligar, o período continua sem dados', (t) => {
  const c = preparar(t);
  c.observar(true, as(10), as(11));
  c.produzir(as(10), 2100, 2000);
  assert.match(c.turno(as(11)).disponibilidade.motivo, /Faltam dados/);
});

test('poucas unidades recuperadas, como as de um módulo que liga com a máquina, não impedem a medição', (t) => {
  const c = preparar(t);
  c.observar(true, as(10), as(11));
  c.produzir(as(10), 2100, 3);
  perto(c.turno(as(11)).disponibilidade.valor, 1);
});

test('quebra que atravessa turnos emendados continua como parada', (t) => {
  const c = preparar(t, [turno('Tarde', '14:00', '22:00'), turno('Noite', '22:00', '06:00')]);
  c.observar(true, as(14), as(21));
  c.observar(false, as(21), as(2, 0, 6));
  const r = c.turno(as(2, 0, 6));
  assert.equal(r.nome, 'Noite');
  assert.equal(r.disponibilidade.valor, 0);
  assert.equal(r.segundos.espera, 0);
  assert.equal(c.paradas()[0].fim, null);
});

test('o dia seguinte começa aguardando, e a parada da véspera é encerrada', (t) => {
  const c = preparar(t);
  c.observar(true, as(8), as(16));
  c.observar(false, as(16), as(17)); // computador desligado às 17h
  c.observar(false, as(7, 0, 6), as(9, 0, 6));
  const [p, ...resto] = c.paradas();
  assert.equal(resto.length, 0);
  assert.ok(new Date(p.fim) <= as(17));
  assert.match(c.turno(as(9, 0, 6)).oee.motivo, /ainda não começou/);
});

test('sem turnos cadastrados, a jornada é o dia e a falta de comunicação não vira espera', (t) => {
  const c = preparar(t, []);
  c.observar(false, as(7), as(8));
  c.observar(true, as(8), as(9));
  assert.deepEqual(c.indicadores.calcular(1, 'real', as(9)).tempos, { funcionando: 3595, parado: 0 }); // última observação às 8:59:55
  const mudo = { silencioSegundos: 30, intervaloInatividade: 60, funcionando: null, ultimaLeitura: as(7), ultimoPulso: null };
  assert.equal(classificarEstado(mudo, as(8), as(0)), 'sem_comunicacao');
});
