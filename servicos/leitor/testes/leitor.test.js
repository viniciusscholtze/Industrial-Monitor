import assert from 'node:assert/strict';
import { test } from 'node:test';
import { criarModuloModbus } from '../../simulador/src/moduloModbus.js';
import { criarClienteModbus, lerContador } from '../src/clienteModbus.js';
import { criarLeitor } from '../src/leitor.js';

async function preparar(t, valores = {}) {
  const estado = { contador: 70000, ligada: true, ...valores };
  const modulo = criarModuloModbus({
    registradores: (p) => [estado.contador >>> 16, estado.contador & 65535][p - 10],
    bits: (p) => (p === 3 ? estado.ligada : undefined),
  });
  const porta = await modulo.abrir();
  t.after(() => modulo.fechar());
  const publicadas = [];
  const topicos = [];
  const leitor = criarLeitor({ sessao: 's', publicar: (topico, m) => publicadas.push([topico, m]), assinar: (x) => topicos.push(x) });
  t.after(() => leitor.encerrar());
  const fonte = (extra = {}) => ({
    fonte: 'real-m01', maquina: 'M01', protocolo: 'modbus',
    conexao: { endereco: '127.0.0.1', porta, unidade: 1, tabela: 'entrada', registrador: 10, formato: 'uint32', ligada: null, ...extra },
  });
  return { estado, modulo, porta, publicadas, topicos, leitor, fonte };
}

test('lê o contador de 32 bits e o sinal de máquina ligada, só com funções de leitura', async (t) => {
  const { leitor, fonte, publicadas, estado, modulo } = await preparar(t);
  leitor.configurar([fonte({ ligada: { tabela: 'entrada_digital', posicao: 3, invertido: false } })]);
  await leitor.lerTodos();
  estado.contador += 5; estado.ligada = false;
  await leitor.lerTodos();
  assert.deepEqual(publicadas.map(([topico, m]) => [topico, m.contador, m.funcionando, m.sequencia]), [
    ['im/v1/real/M01/bruto', 70000, true, 0], ['im/v1/real/M01/bruto', 70005, false, 1]]);
  assert.deepEqual([...modulo.funcoesRecebidas].sort(), [2, 4]);
});

test('formatos do contador', () => {
  const dados = Buffer.from([0, 1, 0x11, 0x70]);
  assert.equal(lerContador(dados, 'uint32'), 70000);
  assert.equal(lerContador(Buffer.from([0x11, 0x70, 0, 1]), 'uint32_invertido'), 70000);
  assert.equal(lerContador(Buffer.from([0xff, 0xff]), 'uint16'), 65535);
  assert.equal(lerContador(Buffer.from([0xff, 0xff, 0xff, 0xff]), 'uint32'), 4294967295);
});

test('erros do módulo não publicam leitura e a comunicação volta sozinha', async (t) => {
  const { leitor, fonte, publicadas, modulo } = await preparar(t);
  leitor.configurar([fonte({ registrador: 99 })]);
  await leitor.lerTodos();
  assert.match(leitor.estado().fontes['real-m01'].erro, /registrador inexistente/);
  leitor.configurar([fonte()]);
  await leitor.lerTodos();
  modulo.derrubarConexoes();
  await new Promise((r) => setTimeout(r, 50));
  await leitor.lerTodos();
  assert.equal(publicadas.length, 2);
  assert.equal(leitor.estado().fontes['real-m01'].erro, null);
});

test('módulo mudo vence o prazo; a resposta atrasada não é aceita como nova', async (t) => {
  const { modulo, porta } = await preparar(t);
  const cliente = criarClienteModbus({ endereco: '127.0.0.1', porta, prazoMs: 100 });
  t.after(() => cliente.encerrar());
  modulo.silenciar(true);
  await assert.rejects(cliente.ler(1, 'entrada', 10, 2), /não respondeu/);
  modulo.silenciar(false);
  assert.equal(lerContador(await cliente.ler(1, 'entrada', 10, 2), 'uint32'), 70000);
});

test('módulo desligado não atrapalha a leitura do outro', async (t) => {
  const { leitor, fonte, publicadas } = await preparar(t);
  leitor.configurar([{ ...fonte({ porta: 1 }), fonte: 'real-m02', maquina: 'M02' }, fonte()]);
  await leitor.lerTodos();
  assert.deepEqual(publicadas.map(([x]) => x), ['im/v1/real/M01/bruto']);
  assert.match(leitor.estado().fontes['real-m02'].erro, /recusou|sem conexão/);
});

test('módulo MQTT: número puro, campo interno e mensagens ruins', async (t) => {
  const { leitor, publicadas, topicos } = await preparar(t);
  const fonte = (conexao) => ({ fonte: 'real-m01', maquina: 'M01', protocolo: 'mqtt', conexao: { topico: 'im/modulos/a', campoContador: null, campoLigada: null, ...conexao } });
  leitor.configurar([fonte({})]);
  leitor.receber('im/modulos/a', '123');
  leitor.receber('im/modulos/outro', '999');
  leitor.configurar([fonte({ campoContador: 'dados.total', campoLigada: 'on' })]);
  leitor.receber('im/modulos/a', '{"dados":{"total":"124"},"on":1}');
  assert.deepEqual(publicadas.map(([, m]) => [m.contador, m.funcionando]), [[123, null], [124, true]]);
  for (const ruim of ['x', '{}', '{"dados":{"total":-1}}', '{"dados":{"total":1.5}}', '{"dados":{"total":5}}']) {
    leitor.receber('im/modulos/a', ruim);
    assert.ok(leitor.estado().fontes['real-m01'].erro, ruim);
  }
  assert.equal(publicadas.length, 2);
  assert.ok(topicos.includes('im/modulos/a'));
});
