import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { abrirBanco } from '../../nucleo/src/armazenamento/banco.js';
import { criarAgenda } from '../src/agenda.js';
import { conferirCopia, criarCopia, descartarAntigas, duplicarCopia, extrairBanco, HISTORICO, linhasDe, listarCopias } from '../src/copias.js';

const DIA = 86_400_000;
function preparar(t) {
  const raiz = mkdtempSync(join(tmpdir(), 'im-copias-'));
  const arquivoBanco = join(raiz, 'oficial.db');
  const banco = abrirBanco(arquivoBanco);
  t.after(() => { banco.close(); rmSync(raiz, { recursive: true, force: true }); });
  const somar = (n) => banco.prepare("INSERT INTO contadores SELECT id, 'real', ? FROM maquinas WHERE codigo = 'M01' ON CONFLICT DO UPDATE SET total = total + excluded.total").run(n);
  const pasta = join(raiz, 'copias');
  const exportarHistorico = async (destino) => writeFileSync(destino, gzipSync('a x=1 1\nb x=2 2\n'));
  return { raiz, pasta, banco, somar, copiar: (extra) => criarCopia({ arquivoBanco, pasta, exportarHistorico, ...extra }) };
}

test('copia com o banco aberto e em uso, confere e recupera o total daquele momento', async (t) => {
  const c = preparar(t);
  c.somar(100);
  const { nome, totais, historico } = await c.copiar();
  c.somar(50);
  assert.deepEqual(totais, [{ maquina: 'M01', origem: 'real', total: 100 }]);
  assert.equal(historico, 2);
  assert.deepEqual(readdirSync(join(c.pasta, nome)).sort(), ['banco.db.gz', 'historico.lp.gz', 'manifesto.json']);
  assert.equal((await conferirCopia(c.pasta, nome)).temHistorico, true);
  const extraido = await extrairBanco(c.pasta, nome, join(c.raiz, 'novo.db'));
  assert.equal(extraido.totais[0].total, 100);
  const linhas = [];
  for await (const l of linhasDe(join(c.pasta, nome, HISTORICO))) linhas.push(l);
  assert.deepEqual(linhas, ['a x=1 1', 'b x=2 2']);
});

test('sem InfluxDB, o banco oficial ainda é copiado e o motivo fica registrado', async (t) => {
  const c = preparar(t);
  const { nome, historico, semHistorico } = await c.copiar({ exportarHistorico: async () => { throw new Error('fora do ar'); } });
  assert.deepEqual([historico, semHistorico], [null, 'fora do ar']);
  assert.equal((await conferirCopia(c.pasta, nome)).temHistorico, false);
  const cortado = await c.copiar({ agora: new Date(Date.now() + 5000), exportarHistorico: async (d) => writeFileSync(d, gzipSync('a x=1 1\n').subarray(0, 12)) });
  assert.equal(cortado.historico, null);
});

test('cópia danificada é recusada; falha não deixa cópia pela metade', async (t) => {
  const c = preparar(t);
  const { nome } = await c.copiar();
  appendFileSync(join(c.pasta, nome, 'banco.db.gz'), 'x');
  await assert.rejects(conferirCopia(c.pasta, nome), /danificado/);
  writeFileSync(join(c.raiz, 'ruim.db'), 'isto não é um banco');
  await assert.rejects(c.copiar({ arquivoBanco: join(c.raiz, 'ruim.db'), agora: new Date(Date.now() + 5000) }));
  assert.equal(readdirSync(c.pasta).length, 1);
});

test('segunda cópia em outra pasta é conferida; pasta ausente avisa', async (t) => {
  const c = preparar(t);
  const { nome } = await c.copiar();
  await assert.rejects(duplicarCopia(c.pasta, nome, join(c.raiz, 'pendrive')), /não está acessível/);
  mkdirSync(join(c.raiz, 'pendrive'));
  await duplicarCopia(c.pasta, nome, join(c.raiz, 'pendrive'));
  assert.equal(listarCopias(join(c.raiz, 'pendrive')).length, 1);
});

test('guarda 30 dias, sempre as 5 últimas, e não apaga o que não criou', async (t) => {
  const c = preparar(t);
  const hoje = new Date(2026, 5, 30, 12);
  for (const dias of [0, 1, 2, 29, 31, 40, 41]) await c.copiar({ agora: new Date(hoje - dias * DIA) });
  mkdirSync(join(c.pasta, 'copia_minha'));
  descartarAntigas(c.pasta, hoje);
  const restantes = listarCopias(c.pasta);
  assert.equal(restantes.length, 5);
  assert.deepEqual(restantes.map((r) => existsSync(join(c.pasta, r.nome, HISTORICO))), [true, true, true, false, false]);
  assert.ok(existsSync(join(c.pasta, 'copia_minha')));
  assert.equal((await conferirCopia(c.pasta, restantes[4].nome)).temHistorico, false);
});

test('agenda: uma cópia por dia; falha avisa e tenta de novo uma hora depois', async (t) => {
  const c = preparar(t);
  let agora = new Date(2026, 5, 10, 8);
  let falhar = true;
  let vezes = 0;
  const eventos = [];
  const agenda = criarAgenda({
    pasta: c.pasta, pastaDisco: c.raiz, agora: () => agora, medirEspaco: () => 1024 ** 3,
    registrarEvento: (nivel) => eventos.push(nivel),
    executar: async () => { vezes += 1; if (falhar) throw new Error('disco cheio'); await c.copiar({ agora }); },
  });
  const passar = async (horas) => { agora = new Date(agora.getTime() + horas * 3_600_000); await agenda.verificar(); };
  await agenda.verificar();
  assert.deepEqual([agenda.situacao().erro, agenda.situacao().poucoEspaco], ['disco cheio', true]);
  await passar(0.5);
  assert.equal(vezes, 1);
  falhar = false;
  await passar(1);
  assert.equal(agenda.situacao().erro, null);
  assert.equal(agenda.situacao().ultima, agora.toISOString());
  await passar(5);
  assert.equal(vezes, 2);
  await passar(12);
  assert.equal(vezes, 3);
  assert.deepEqual(eventos, ['aviso', 'info', 'info']);
});
