import assert from 'node:assert/strict';
import { test } from 'node:test';
import { criarAcompanhamento } from '../src/acompanhamento.js';
import { abrirBanco } from '../src/armazenamento/banco.js';
import { criarCadastro } from '../src/armazenamento/cadastro.js';
import { criarOcorrencias } from '../src/armazenamento/ocorrenciasOperador.js';
import { criarProducao } from '../src/armazenamento/producao.js';
import { criarSituacoes } from '../src/armazenamento/situacoes.js';
import { criarIndicadores } from '../src/indicadores.js';
import { classificarEstado } from '../src/dominio/estado.js';

const AGORA = new Date('2026-01-05T15:00:00Z');
const ha = (segundos) => new Date(AGORA - segundos * 1000);
const estado = (dados) => classificarEstado({
  silencioSegundos: 30, intervaloInatividade: 60, funcionando: true, ultimaLeitura: ha(1), ultimoPulso: ha(1), ...dados,
}, AGORA);

test('classifica cada situação', () => {
  assert.equal(classificarEstado(null, AGORA), 'sem_sensor');
  assert.equal(estado({}), 'produzindo');
  assert.equal(estado({ ultimoPulso: ha(60) }), 'produzindo');
  assert.equal(estado({ ultimoPulso: ha(61) }), 'ligada_sem_produzir');
  assert.equal(estado({ ultimoPulso: null }), 'ligada_sem_produzir');
  assert.equal(estado({ ultimoPulso: ha(2), funcionando: false }), 'desligada');
  assert.equal(estado({ funcionando: false }), 'produzindo');
});
test('sem sensor de corrente, não afirma que a máquina está ligada', () => {
  assert.equal(estado({ funcionando: null }), 'produzindo');
  assert.equal(estado({ funcionando: null, ultimoPulso: ha(61) }), 'sem_producao');
});
test('falta de comunicação não é parada', () => {
  assert.equal(estado({ ultimaLeitura: ha(31), ultimoPulso: ha(31) }), 'sem_comunicacao');
  assert.equal(estado({ ultimaLeitura: null, ultimoPulso: null }), 'sem_comunicacao');
});

test('publica os números oficiais, e dados demo só com a simulação ativa', (t) => {
  const banco = abrirBanco(':memory:');
  t.after(() => banco.close());
  const producao = criarProducao(banco, () => {});
  let ativa = false;
  const cadastro = criarCadastro(banco);
  const situacoes = criarSituacoes(banco);
  const indicadores = criarIndicadores({ banco, cadastro, situacoes, ocorrenciasOperador: criarOcorrencias(banco, cadastro) });
  const acompanhamento = criarAcompanhamento({ banco, producao, situacoes, indicadores, simulacaoAtiva: () => ativa });
  const enviar = (contador, sequencia) => producao.registrarLeitura('demo', 'M01', {
    fonte: 'sim-m01', inicializacao: 'a', sequencia, contador, funcionando: true, horario: ha(10 - sequencia), recebidaEm: ha(10 - sequencia),
  });
  enviar(0, 0); enviar(7, 1);
  const linhas = () => {
    banco.exec('DELETE FROM fila_influx');
    acompanhamento.publicar(AGORA);
    return banco.prepare("SELECT origem, linha FROM fila_influx WHERE linha LIKE 'situacao%' ORDER BY id").all();
  };
  assert.deepEqual(linhas().map((l) => l.origem), ['real', 'real']);
  ativa = true;
  const [real, , demo] = linhas();
  assert.match(real.linha, /^situacao,maquina=M01,unidade=sacos estado=5i,nome="Convertedora de papel para sacos",total=0i/);
  assert.match(demo.linha, /estado=2i,.*total=7i,hoje=7i,ultimo_minuto=7i,ultima_hora=7i 1767625200000$/);
});

test('produção por minuto é enviada como total do minuto', (t) => {
  const banco = abrirBanco(':memory:');
  t.after(() => banco.close());
  const producao = criarProducao(banco, () => {});
  for (const [sequencia, contador] of [[0, 0], [1, 5], [2, 9]]) {
    const horario = new Date(AGORA.getTime() + sequencia * 1000);
    producao.registrarLeitura('demo', 'M01', { fonte: 'sim-m01', inicializacao: 'a', sequencia, contador, funcionando: null, horario, recebidaEm: horario });
  }
  assert.deepEqual(banco.prepare("SELECT linha FROM fila_influx WHERE linha LIKE 'producao_minuto%' ORDER BY id").pluck().all(), [
    'producao_minuto,maquina=M01,unidade=sacos unidades=5i,recuperadas=0i 1767625200000',
    'producao_minuto,maquina=M01,unidade=sacos unidades=9i,recuperadas=0i 1767625200000',
  ]);
});
