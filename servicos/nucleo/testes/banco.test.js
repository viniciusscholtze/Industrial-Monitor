import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { abrirBanco } from '../src/armazenamento/banco.js';
import { criarRepositorios } from '../src/armazenamento/repositorios.js';

function pastaTemporaria(t) {
  const pasta = mkdtempSync(join(tmpdir(), 'im-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  return pasta;
}

test('cadastra as duas máquinas iniciais com unidades próprias', () => {
  const banco = abrirBanco(':memory:');
  const maquinas = criarRepositorios(banco).listarMaquinas();
  assert.deepEqual(maquinas.map((m) => [m.codigo, m.unidadePlural]), [['M01', 'sacos'], ['M02', 'folhas']]);
  banco.close();
});

test('reabrir o banco preserva os dados e não repete migrações', (t) => {
  const caminho = join(pastaTemporaria(t), 'teste.db');
  let banco = abrirBanco(caminho);
  banco.prepare("UPDATE maquinas SET nome = 'Editada' WHERE codigo = 'M01'").run();
  banco.close();
  banco = abrirBanco(caminho);
  const maquinas = criarRepositorios(banco).listarMaquinas();
  assert.equal(maquinas.length, 2);
  assert.equal(maquinas[0].nome, 'Editada');
  banco.close();
});

test('migração com erro é desfeita por inteiro', (t) => {
  const pasta = pastaTemporaria(t);
  const caminho = join(pasta, 'teste.db');
  writeFileSync(join(pasta, '001_ok.sql'), 'CREATE TABLE a (x);');
  writeFileSync(join(pasta, '002_ruim.sql'), 'CREATE TABLE b (x); ISTO NAO E SQL;');
  assert.throws(() => abrirBanco(caminho, pasta));
  writeFileSync(join(pasta, '002_ruim.sql'), 'CREATE TABLE b (x);');
  const banco = abrirBanco(caminho, pasta);
  assert.equal(banco.pragma('user_version', { simple: true }), 2);
  banco.close();
});

test('recusa banco criado por versão mais nova', (t) => {
  const caminho = join(pastaTemporaria(t), 'teste.db');
  const banco = abrirBanco(caminho);
  banco.pragma('user_version = 999');
  banco.close();
  assert.throws(() => abrirBanco(caminho), /mais nova/);
});
