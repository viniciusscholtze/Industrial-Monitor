import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { test } from 'node:test';
import { abrirBanco } from '../src/armazenamento/banco.js';
import { criarCadastro } from '../src/armazenamento/cadastro.js';
import { criarOcorrencias } from '../src/armazenamento/ocorrenciasOperador.js';
import { criarSituacoes } from '../src/armazenamento/situacoes.js';
import { criarIndicadores } from '../src/indicadores.js';
import { paraCsv, paraExcel } from '../src/relatorios/exportacao.js';
import { criarRelatorios, lerFiltros } from '../src/relatorios/relatorio.js';

const em = (dia, hora, minuto = 0) => new Date(2026, 0, dia, hora, minuto); // 5/1/2026 é segunda-feira
const AGORA = em(20, 12);
const turno = (nome, inicio, fim) => ({ nome, inicio, fim, dias: [1, 2, 3, 4, 5], pausas: [] });

/** Duas semanas: manhã (8h-12h) e tarde (13h-17h), com 1 h de parada toda manhã e domingo com a máquina desligada. */
function preparar(t) {
  const banco = abrirBanco(':memory:');
  t.after(() => banco.close());
  const cadastro = criarCadastro(banco);
  const ocorrenciasOperador = criarOcorrencias(banco, cadastro);
  const indicadores = criarIndicadores({ banco, cadastro, situacoes: criarSituacoes(banco), ocorrenciasOperador });
  const gerar = criarRelatorios({ cadastro, indicadores, ocorrenciasOperador });
  cadastro.salvarTurnos('M01', [turno('Manhã', '08:00', '12:00'), turno('Tarde', '13:00', '17:00')], 'teste', em(1, 0));
  cadastro.salvarParametros('M01', { cicloIdeal: 2, metaTurno: 6000, metaDia: 12000 }, 'teste', em(1, 0));

  const evento = banco.prepare("INSERT INTO eventos_estado (maquina_id, origem, estado, inicio, confirmado_ate, fim) VALUES (1, 'real', ?, ?, ?, ?)");
  const parada = banco.prepare("INSERT INTO paradas (maquina_id, origem, inicio, confirmada_ate, fim, motivo_id, observacoes) VALUES (1, 'real', ?, ?, ?, ?, ?)");
  const producao = banco.prepare("INSERT INTO producao_minuto VALUES (1, 'real', ?, ?, 0)");
  const refugo = banco.prepare("INSERT INTO refugos (maquina_id, origem, referencia, quantidade, responsavel, lancado_em) VALUES (1, 'real', ?, ?, 'Ana', ?)");
  const estados = (dia, lista) => lista.forEach(([estado, h1, h2]) => evento.run(estado, em(dia, h1).toISOString(), em(dia, h2).toISOString(), em(dia, h2).toISOString()));
  for (const dia of [5, 6, 7, 8, 9, 12, 13, 14, 15, 16]) {
    estados(dia, [['desligada', 0, 8], ['produzindo', 8, 9], ['ligada_sem_produzir', 9, 10], ['produzindo', 10, 12], ['desligada', 12, 13], ['produzindo', 13, 17], ['desligada', 17, 24]]);
    parada.run(em(dia, 9).toISOString(), em(dia, 10).toISOString(), em(dia, 10).toISOString(), dia === 5 ? 4 : null, dia === 5 ? '=1+1;"x"' : '');
    parada.run(em(dia, 17).toISOString(), em(dia, 24).toISOString(), em(dia, 24).toISOString(), null, '');
    producao.run(em(dia, 8, 30).toISOString(), 4320); // 80% de 3 h a 2 s
    producao.run(em(dia, 14).toISOString(), 7200); // 100% de 4 h
    refugo.run(em(dia, 11).toISOString(), 0, em(dia, 11).toISOString());
    refugo.run(em(dia, 16).toISOString(), 72, em(dia, 16).toISOString());
  }
  estados(11, [['desligada', 0, 24]]);
  const filtros = (dados) => lerFiltros(new URLSearchParams({ maquina: 'M01', ...dados }));
  return { banco, indicadores, gerar: (dados) => gerar(filtros(dados), AGORA) };
}
const perto = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test('dia confere com a conta à mão', (t) => {
  const { gerar } = preparar(t);
  const [m] = gerar({ de: '2026-01-05', ate: '2026-01-05' }).maquinas;
  const [l] = m.linhas;
  assert.equal(l.periodo, '05/01/2026 (seg)');
  assert.deepEqual([l.unidades, l.meta, l.diferenca, l.refugos], [11520, 12000, -480, 72]);
  assert.deepEqual([l.programado, l.funcionando, l.parado, l.semDados], [8 * 3600, 7 * 3600, 3600, 0]);
  perto(l.disponibilidade, 7 / 8);
  perto(l.performance, (11520 * 2) / (7 * 3600));
  perto(l.qualidade, (11520 - 72) / 11520);
  perto(l.oee, l.disponibilidade * l.performance * l.qualidade);
  // Fora do turno, a máquina desligada não conta como parada.
  assert.deepEqual(m.motivos, [{ motivo: 'Limpeza', programada: false, quantidade: 1, segundos: 3600 }]);
});

test('todos os agrupamentos chegam ao mesmo total', (t) => {
  const { gerar } = preparar(t);
  const periodo = { de: '2026-01-01', ate: '2026-01-31' };
  const esperado = gerar({ ...periodo, agrupar: 'dia' }).maquinas[0].total;
  assert.equal(esperado.unidades, 115200);
  // 14 dias com turno até 20/1 ao meio-dia: 13 completos e a manhã do dia 20.
  for (const [agrupar, quantidade] of [['turno', 27], ['dia', 14], ['semana', 4], ['mes', 1]]) {
    const { linhas, total } = gerar({ ...periodo, agrupar }).maquinas[0];
    assert.equal(linhas.length, quantidade, agrupar);
    assert.deepEqual(total, esperado, agrupar);
    for (const campo of ['unidades', 'programado', 'funcionando', 'parado']) assert.equal(linhas.reduce((s, l) => s + l[campo], 0), esperado[campo], `${agrupar} ${campo}`);
  }
});

test('nomes de semana e mês respeitam o período escolhido', (t) => {
  const { gerar } = preparar(t);
  const nomes = (dados) => gerar(dados).maquinas[0].linhas.map((l) => l.periodo);
  assert.deepEqual(nomes({ de: '2026-01-07', ate: '2026-01-14', agrupar: 'semana' }), ['07/01 a 11/01/2026', '12/01 a 14/01/2026']);
  assert.deepEqual(nomes({ de: '2026-01-07', ate: '2026-01-14', agrupar: 'mes' }), ['janeiro de 2026']);
});

test('filtro de turno usa produção e meta só daquele turno', (t) => {
  const { gerar } = preparar(t);
  const [m] = gerar({ de: '2026-01-05', ate: '2026-01-06', turno: 'Manhã' }).maquinas;
  assert.deepEqual([m.total.unidades, m.total.meta, m.total.programado], [8640, 12000, 8 * 3600]);
  perto(m.total.disponibilidade, 0.75);
});

test('filtro por limite esconde linhas, mas não muda o total', (t) => {
  const { gerar } = preparar(t);
  const [m] = gerar({ de: '2026-01-05', ate: '2026-01-09', agrupar: 'turno', coluna: 'disponibilidade', maximo: '80' }).maquinas;
  assert.equal(m.linhas.length, 5);
  assert.equal(m.linhasSemFiltro, 10);
  assert.equal(m.total.unidades, 57600);
});

test('relatório e painel mostram os mesmos números', (t) => {
  const { gerar, indicadores } = preparar(t);
  const painel = indicadores.calcular(1, 'real', new Date(em(17, 0) - 1000));
  const [linha] = gerar({ de: '2026-01-16', ate: '2026-01-16' }).maquinas[0].linhas;
  assert.equal(painel.dia.oee.valor, linha.oee);
  assert.deepEqual(painel.tempos, { funcionando: linha.funcionando, parado: linha.parado });
  assert.equal(painel.metas.dia.realizado, linha.unidades);
});

test('dia sem turno não vira parada no painel', (t) => {
  const { indicadores } = preparar(t);
  assert.deepEqual(indicadores.calcular(1, 'real', em(11, 20)).tempos, { funcionando: 0, parado: 0 });
});

test('recusa filtros inválidos', () => {
  const recusa = (dados) => assert.throws(() => lerFiltros(new URLSearchParams({ de: '2026-01-05', ate: '2026-01-05', ...dados })));
  for (const dados of [{ de: '2026-02-30' }, { de: '' }, { ate: '2026-01-04' }, { de: '2020-01-01' }, { agrupar: 'ano' }, { coluna: 'periodo' }, { minimo: 'x' }, { origem: 'x' }]) recusa(dados);
});

test('CSV usa o formato brasileiro e neutraliza fórmulas', (t) => {
  const { gerar } = preparar(t);
  const relatorio = gerar({ de: '2026-01-05', ate: '2026-01-05' });
  const [cabecalho, linha] = paraCsv(relatorio).toString('utf8').split('\r\n');
  assert.ok(cabecalho.startsWith('\uFEFFMáquina;Nome;Unidade;Período;Produção'));
  assert.match(linha, /^M01;Convertedora de papel para sacos;sacos;05\/01\/2026 \(seg\);11520;12000;96,0%;-480;72;87,5%;91,4%;99,4%;79,5%;0:00;8:00;7:00;1:00;0:00;/);
  assert.ok(paraCsv(relatorio, 'paradas').toString('utf8').includes(`05/01/2026 09:00:00;05/01/2026 10:00:00;1:00;Limpeza;Não;"'=1+1;""x""";`));
});

test('Excel guarda números, percentuais e horários de verdade', async (t) => {
  const { gerar } = preparar(t);
  const livro = new ExcelJS.Workbook();
  await livro.xlsx.load(await paraExcel(gerar({ de: '2026-01-05', ate: '2026-01-06' })));
  assert.deepEqual(livro.worksheets.map((p) => p.name), ['M01 Produção', 'M01 Paradas']);
  const linha = livro.worksheets[0].getRow(5);
  assert.equal(linha.getCell(2).value, 11520);
  assert.equal(linha.getCell(6 + 1).numFmt, '0.0%');
  assert.equal(linha.getCell(12).value.toISOString(), '1899-12-30T08:00:00.000Z'); // 8 h, no calendário do Excel
  assert.equal(livro.worksheets[0].getRow(7).getCell(1).value, 'Total do período');
  const parada = livro.worksheets[1].getRow(5);
  assert.equal(parada.getCell(1).value.toISOString(), '2026-01-05T09:00:00.000Z');
  assert.equal(parada.getCell(6).value, '=1+1;"x"');
});
