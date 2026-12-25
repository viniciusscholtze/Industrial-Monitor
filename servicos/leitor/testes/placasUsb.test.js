import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { montarLinha } from '../../simulador/src/placaUsb.js';
import { criarLeitor } from '../src/leitor.js';
import { calcularVerificacao, criarPlacasUsb, interpretarLinha } from '../src/placasUsb.js';

const LEONARDO = { path: 'COM3', friendlyName: 'Arduino Leonardo (COM3)', vendorId: '2341' };
const CH340 = { path: 'COM7', friendlyName: 'USB-SERIAL CH340 (COM7)', vendorId: '1A86' };

function preparar(t, portas = [LEONARDO]) {
  const c = { portas, abertas: [], publicadas: [], agora: 1_800_000_000_000, erroAoAbrir: null };
  const placasUsb = criarPlacasUsb({
    listar: async () => c.portas,
    abrir: async (caminho) => {
      if (c.erroAoAbrir) throw new Error(c.erroAoAbrir);
      const conexao = new PassThrough();
      conexao.caminho = caminho;
      conexao.write = () => assert.fail('o leitor não pode escrever na placa');
      c.abertas.push(conexao);
      return conexao;
    },
    agora: () => c.agora,
  });
  const leitor = criarLeitor({ sessao: 's', publicar: (topico, m) => c.publicadas.push([topico, m]), assinar() {}, placasUsb });
  t.after(() => leitor.encerrar());
  c.leitor = leitor;
  c.fonte = (maquina, conexao) => ({ fonte: `real-${maquina.toLowerCase()}`, maquina, protocolo: 'usb', conexao: { porta: null, entrada: 1, ...conexao } });
  c.enviar = (texto) => c.abertas.at(-1).emit('data', Buffer.from(texto));
  c.passar = async (segundos) => { c.agora += segundos * 1000; await leitor.lerTodos(); };
  c.erro = (fonte = 'real-m01') => leitor.estado().fontes[fonte]?.erro;
  return c;
}
const linha = (partida, sequencia, a, b = 0) => montarLinha(`IM1;A1B2C3D4;${partida};${sequencia};${a};${b}`);

test('verificação da linha segue o CRC-16/CCITT-FALSE', () => assert.equal(calcularVerificacao('123456789'), '29B1'));

test('linha corrompida, incompleta ou de outro programa é ignorada', () => {
  const boa = linha(2, 9, 4294967295, 7).trim();
  assert.deepEqual(interpretarLinha(boa), { inicializacao: 'A1B2C3D4-2', sequencia: 9, contadores: [4294967295, 7] });
  for (const ruim of ['', ';', 'Olá', boa.slice(3), boa.replace(';9;', ';8;'), boa.slice(0, -1), `${boa}0`]) assert.equal(interpretarLinha(ruim), null, ruim);
});

test('uma placa atende duas máquinas, sem repetir leituras e sem escrever nela', async (t) => {
  const c = preparar(t);
  c.leitor.configurar([c.fonte('M01'), c.fonte('M02', { porta: 'COM3', entrada: 2 })]);
  await c.leitor.lerTodos();
  assert.equal(c.abertas.length, 1);
  assert.equal(c.publicadas.length, 0);
  c.enviar('C3D4;1;0;999;999;AAAA\r\nIM1;A1B2'); // ligou no meio de uma linha
  c.enviar(linha(1, 5, 10, 20).slice(8));
  c.enviar(linha(1, 6, 11, 21));
  await c.passar(1);
  await c.passar(1);
  assert.deepEqual(c.publicadas.map(([topico, m]) => [topico, m.inicializacao, m.sequencia, m.contador]), [
    ['im/v1/real/M01/bruto', 'A1B2C3D4-1', 6, 11], ['im/v1/real/M02/bruto', 'A1B2C3D4-1', 6, 21]]);
});

test('cabo solto e religado em outra porta: volta sozinho', async (t) => {
  const c = preparar(t);
  c.leitor.configurar([c.fonte('M01')]);
  await c.leitor.lerTodos();
  c.enviar(linha(1, 1, 5));
  await c.passar(1);
  c.portas = [];
  c.abertas[0].destroy();
  await new Promise((r) => setImmediate(r));
  await c.passar(4);
  assert.match(c.erro(), /nenhuma placa/);
  c.portas = [{ ...LEONARDO, path: 'COM5' }];
  await c.passar(4);
  c.enviar(linha(1, 9, 8));
  await c.passar(1);
  assert.equal(c.abertas.at(-1).caminho, 'COM5');
  assert.equal(c.erro(), null);
  assert.deepEqual(c.publicadas.map(([, m]) => m.contador), [5, 8]);
});

test('placa muda avisa e é reaberta', async (t) => {
  const c = preparar(t);
  c.leitor.configurar([c.fonte('M01')]);
  await c.leitor.lerTodos();
  await c.passar(6);
  assert.match(c.erro(), /programa contador/);
  await c.passar(15);
  assert.equal(c.abertas.length, 2);
  assert.ok(c.abertas[0].destroyed);
});

test('não abre aparelhos desconhecidos por tentativa e explica o que fazer', async (t) => {
  const c = preparar(t, [CH340]);
  c.leitor.configurar([c.fonte('M01')]);
  await c.leitor.lerTodos();
  assert.equal(c.abertas.length, 0);
  assert.match(c.erro(), /escolha a porta/);
  c.leitor.configurar([c.fonte('M01', { porta: 'COM7' })]);
  await c.passar(1);
  assert.equal(c.abertas[0].caminho, 'COM7');
  c.portas = [LEONARDO, { ...LEONARDO, path: 'COM4' }];
  c.leitor.configurar([c.fonte('M01')]);
  await c.passar(4);
  assert.match(c.erro(), /mais de uma/);
  assert.ok(c.abertas[0].destroyed);
  assert.deepEqual(c.leitor.estado().portas.map((p) => p.caminho), ['COM3', 'COM4']);
});

test('porta ocupada por outro programa', async (t) => {
  const c = preparar(t);
  c.erroAoAbrir = 'Opening COM3: Access denied';
  c.leitor.configurar([c.fonte('M01')]);
  await c.leitor.lerTodos();
  assert.match(c.erro(), /em uso por outro programa/);
  c.erroAoAbrir = null;
  await c.passar(1);
  c.enviar(linha(1, 1, 1));
  await c.passar(1);
  assert.equal(c.erro(), null);
});
