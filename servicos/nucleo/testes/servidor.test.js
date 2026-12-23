import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { criarServidor } from '../src/api/servidor.js';

test('API informa saúde, máquinas e protege o encerramento', async (t) => {
  let encerrado = 0;
  const servidor = criarServidor({
    repositorios: { listarMaquinas: () => [{ codigo: 'M01' }] },
    mqttConectado: () => false, chaveInterna: 'chave-de-teste', aoEncerrar: () => { encerrado += 1; },
  }).listen(0, '127.0.0.1');
  t.after(() => servidor.close());
  await once(servidor, 'listening');
  const base = `http://127.0.0.1:${servidor.address().port}`;

  assert.deepEqual(await (await fetch(`${base}/api/saude`)).json(), { situacao: 'ok', mqtt: 'desconectado' });
  assert.deepEqual(await (await fetch(`${base}/api/maquinas`)).json(), [{ codigo: 'M01' }]);
  assert.equal((await fetch(`${base}/nada`)).status, 404);
  assert.equal((await fetch(`${base}/interno/encerrar`, { method: 'POST' })).status, 403);
  assert.equal(encerrado, 0);
  const ok = await fetch(`${base}/interno/encerrar`, { method: 'POST', headers: { 'x-chave-interna': 'chave-de-teste' } });
  assert.equal(ok.status, 202);
  assert.equal(encerrado, 1);
});
