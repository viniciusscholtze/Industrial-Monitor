import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abrirBanco } from '../src/armazenamento/banco.js';
import { criarEnvioInflux } from '../src/armazenamento/influx.js';
import { criarProducao } from '../src/armazenamento/producao.js';
import { criarRepositorios } from '../src/armazenamento/repositorios.js';

const AGORA = new Date(2026, 0, 5, 12, 0, 0);

function preparar(t) {
  const banco = abrirBanco(':memory:');
  t.after(() => banco.close());
  const { registrarEvento } = criarRepositorios(banco);
  const producao = criarProducao(banco, registrarEvento);
  const enviar = (contador, sequencia, { maquina = 'M01', inicializacao = 's1-0', fonte = `sim-${maquina.toLowerCase()}`, origem = 'demo' } = {}) => {
    const horario = new Date(AGORA.getTime() + sequencia * 1000);
    return producao.registrarLeitura(origem, maquina, { fonte, inicializacao, sequencia, contador, funcionando: true, horario, recebidaEm: horario });
  };
  const resumo = (origem = 'demo') => producao.resumo(origem, new Date(AGORA.getTime() + 10_000));
  return { banco, producao, registrarEvento, enviar, resumo };
}

test('contadores das máquinas são independentes', (t) => {
  const { enviar, resumo } = preparar(t);
  enviar(0, 0); enviar(5, 1);
  enviar(0, 0, { maquina: 'M02' }); enviar(40, 1, { maquina: 'M02' });
  assert.deepEqual(resumo().map((m) => [m.total, m.hoje, m.ultimoMinuto, m.unidade]), [[5, 5, 5, 'sacos'], [40, 40, 40, 'folhas']]);
  assert.deepEqual(resumo('real').map((m) => m.total), [0, 0]);
});

test('repetições, atrasos e mensagens de antes do reinício não contam de novo', (t) => {
  const { enviar, resumo, producao } = preparar(t);
  enviar(0, 0); enviar(5, 1); enviar(5, 1); enviar(3, 0);
  enviar(7, 0 + 2, { inicializacao: 's1-1' });
  assert.equal(enviar(6, 3).situacao, 'repetida');
  assert.equal(resumo()[0].total, 7);
  assert.equal(producao.unidadesDaSessao('sim-m01', 's1'), 7);
  assert.equal(producao.unidadesDaSessao('sim-m01', 's'), 0);
});

test('falha no meio da gravação desfaz tudo, e a próxima leitura recupera', (t) => {
  const { banco, enviar, resumo } = preparar(t);
  enviar(0, 0);
  banco.exec("CREATE TRIGGER falha BEFORE INSERT ON fila_influx BEGIN SELECT RAISE(ABORT, 'disco cheio'); END");
  assert.throws(() => enviar(5, 1), /disco cheio/);
  assert.equal(resumo()[0].total, 0);
  banco.exec('DROP TRIGGER falha');
  enviar(9, 2);
  assert.equal(resumo()[0].total, 9);
  assert.equal(resumo()[0].hoje, 9);
});

test('recusa fonte desconhecida, de outra máquina ou de outra origem', (t) => {
  const { enviar } = preparar(t);
  assert.throws(() => enviar(1, 1, { fonte: 'intrusa' }));
  assert.throws(() => enviar(1, 1, { maquina: 'M02', fonte: 'sim-m01' }));
  assert.throws(() => enviar(1, 1, { origem: 'real' }));
  assert.throws(() => enviar(65536, 1), /acima do limite/);
});

test('leitura suspeita é registrada, mas não somada', (t) => {
  const { banco, enviar, resumo } = preparar(t);
  enviar(0, 0);
  assert.equal(enviar(60000, 1).situacao, 'suspeita');
  assert.equal(enviar(8, 2).incremento, 8);
  assert.equal(resumo()[0].total, 8);
  assert.equal(banco.prepare("SELECT COUNT(*) n FROM eventos_sistema WHERE nivel = 'aviso'").get().n, 1);
});

test('limpeza apaga só leituras antigas e preserva os totais', (t) => {
  const { producao, enviar, resumo } = preparar(t);
  enviar(0, 0); enviar(5, 1);
  assert.equal(producao.limparLeiturasAntigas(new Date(AGORA.getTime() + 6 * 86_400_000)), 0);
  assert.equal(producao.limparLeiturasAntigas(new Date(AGORA.getTime() + 8 * 86_400_000)), 2);
  assert.equal(resumo()[0].total, 5);
});

test('fila do InfluxDB só é esvaziada após confirmação', async (t) => {
  const { banco, enviar, registrarEvento } = preparar(t);
  enviar(0, 0); enviar(5, 1);
  let status = 503;
  const corpos = [];
  const envio = criarEnvioInflux({
    banco, registrarEvento, url: 'http://teste', organizacao: 'o', token: 't', repositorios: { real: 'r', demo: 'd' },
    buscar: async (endereco, { body }) => { corpos.push([endereco, body]); return new Response(null, { status }); },
  });
  await assert.rejects(envio.enviarPendentes());
  assert.equal(envio.pendentes(), 3);
  status = 204;
  await envio.enviarPendentes();
  assert.equal(envio.pendentes(), 0);
  assert.match(corpos.at(-1)[0], /bucket=d&/);
  assert.match(corpos.at(-1)[1], /^producao,maquina=M01,unidade=saco incremento=5i,acumulado=5i,funcionando=1i \d{13}$/m);
});
