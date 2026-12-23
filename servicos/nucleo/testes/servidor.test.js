import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { criarServidor } from '../src/api/servidor.js';

async function abrir(t) {
  const chamadas = { encerrar: 0, corpo: null };
  const servidor = criarServidor({
    pastaInterface: join(import.meta.dirname, '..', '..', '..', 'interface'),
    chaveInterna: 'chave-de-teste', aoEncerrar: () => { chamadas.encerrar += 1; },
    rotas: {
      'GET /api/maquinas': () => [{ codigo: 'M01' }],
      'POST /api/simulacao': ({ corpo }) => { if (corpo.ativa !== true) throw new TypeError('ruim'); chamadas.corpo = corpo; },
    },
  }).listen(0, '127.0.0.1');
  t.after(() => servidor.close());
  await once(servidor, 'listening');
  const { port } = servidor.address();
  return { chamadas, port, base: `http://127.0.0.1:${port}` };
}

test('responde rotas, página e erros', async (t) => {
  const { base } = await abrir(t);
  assert.deepEqual(await (await fetch(`${base}/api/maquinas`)).json(), [{ codigo: 'M01' }]);
  assert.match(await (await fetch(base)).text(), /DEMONSTRAÇÃO/);
  assert.equal((await fetch(`${base}/nada`)).status, 404);
});

test('encerramento exige a chave interna', async (t) => {
  const { base, chamadas } = await abrir(t);
  assert.equal((await fetch(`${base}/interno/encerrar`, { method: 'POST' })).status, 403);
  assert.equal(chamadas.encerrar, 0);
  assert.equal((await fetch(`${base}/interno/encerrar`, { method: 'POST', headers: { 'x-chave-interna': 'chave-de-teste' } })).status, 202);
  assert.equal(chamadas.encerrar, 1);
});

test('comandos exigem JSON válido e origem local', async (t) => {
  const { base, port, chamadas } = await abrir(t);
  const enviar = (body, headers) => fetch(`${base}/api/simulacao`, { method: 'POST', body, headers: { 'content-type': 'application/json', ...headers } });
  assert.equal((await enviar('{"ativa":true}', { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await enviar('{')).status, 400);
  assert.equal((await enviar('null')).status, 400);
  assert.equal((await enviar('{"ativa":1}')).status, 400);
  assert.equal((await enviar('{"ativa":true}', { origin: 'http://site-externo.com' })).status, 403);
  assert.equal(chamadas.corpo, null);
  assert.equal((await enviar('{"ativa":true}', { origin: base })).status, 200);

  const req = request({ port, host: '127.0.0.1', path: '/api/maquinas', headers: { host: 'site-externo.com' } }).end();
  const [res] = await once(req, 'response');
  res.resume();
  assert.equal(res.statusCode, 403);
});
