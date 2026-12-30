import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { criarTelaNaRede } from '../src/api/telaNaRede.js';

async function abrir(t) {
  const c = { leituras: 0, relogio: 0 };
  const servidor = criarTelaNaRede({
    pastaInterface: join(import.meta.dirname, '..', '..', '..', 'interface'),
    lerProducao: () => { c.leituras += 1; return [{ codigo: 'M01', leitura: c.leituras }]; }, agora: () => c.relogio,
  }).listen(0, '127.0.0.1');
  t.after(() => servidor.close());
  await once(servidor, 'listening');
  c.port = servidor.address().port;
  c.base = `http://127.0.0.1:${c.port}`;
  return c;
}

test('a rede só alcança a tela da televisão', async (t) => {
  const { base } = await abrir(t);
  assert.match(await (await fetch(`${base}/tv`)).text(), /Televisão/);
  assert.equal((await fetch(`${base}/comum/comum.js`)).status, 200);
  for (const rota of ['/operador', '/configuracao', '/sensores', '/relatorios', '/simulador', '/painel', '/api/configuracao', '/api/sensores', '/api/entrar', '/api/copia', '/interno/encerrar', '/..%2fconfig%2fsegredos.json']) {
    assert.equal((await fetch(base + rota)).status, 404, rota);
  }
  for (const rota of ['/api/simulacao', '/api/entrar', '/interno/encerrar', '/api/producao']) {
    assert.equal((await fetch(base + rota, { method: 'POST', body: '{}' })).status, 405, rota);
  }
});

test('mostra sempre a produção real e poupa o banco', async (t) => {
  const c = await abrir(t);
  const ler = async () => (await (await fetch(`${c.base}/api/producao?origem=demo`)).json())[0].leitura;
  assert.deepEqual([await ler(), await ler()], [1, 1]);
  c.relogio = 2000;
  assert.equal(await ler(), 2);
});

test('recusa acesso por nome de site', async (t) => {
  const { port } = await abrir(t);
  const req = request({ port, host: '127.0.0.1', path: '/api/producao', headers: { host: 'site-externo.com' } }).end();
  const [res] = await once(req, 'response');
  res.resume();
  assert.equal(res.statusCode, 403);
});
