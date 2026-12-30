import assert from 'node:assert/strict';
import { test } from 'node:test';
import { criarVigia } from '../src/vigia.js';

function cenario(nomes = ['a', 'b']) {
  const c = { relogio: 0, vivos: new Set(nomes), mudos: new Set(), acoes: [], registros: [], erro: null };
  c.vigia = criarVigia({
    servicos: nomes.map((nome) => ({ nome })),
    vivo: (s) => c.vivos.has(s.nome),
    responde: async (s) => !c.mudos.has(s.nome),
    iniciar: async (s) => { c.acoes.push(`iniciar ${s.nome}`); if (c.erro) throw new Error(c.erro); c.vivos.add(s.nome); c.mudos.delete(s.nome); },
    parar: async (s) => { c.acoes.push(`parar ${s.nome}`); c.vivos.delete(s.nome); },
    registrar: (t) => c.registros.push(t),
    agora: () => c.relogio,
  });
  c.rondas = async (n, passo = 15_000) => { for (let i = 0; i < n; i += 1) { await c.vigia.ronda(); c.relogio += passo; } };
  return c;
}

test('não mexe em quem está funcionando', async () => {
  const c = cenario();
  await c.rondas(20);
  assert.deepEqual(c.acoes, []);
});

test('religa só o que caiu, na primeira ronda', async () => {
  const c = cenario();
  c.vivos.delete('b');
  await c.rondas(3);
  assert.deepEqual(c.acoes, ['iniciar b']);
  assert.deepEqual(c.registros, ['b religado: tinha caído']);
});

test('tolera lentidão passageira e reinicia quem travou de vez', async () => {
  const c = cenario();
  await c.rondas(1);
  c.mudos.add('a');
  await c.rondas(7);
  c.mudos.clear();
  await c.rondas(1);
  c.mudos.add('a');
  await c.rondas(7);
  assert.deepEqual(c.acoes, []);
  await c.rondas(1);
  assert.deepEqual(c.acoes, ['parar a', 'iniciar a']);
});

test('espera cada vez mais entre tentativas, sem repetir o registro', async () => {
  const c = cenario(['a']);
  c.vivos.clear();
  c.erro = 'programa não instalado';
  await c.rondas(240); // uma hora
  assert.ok(c.acoes.length >= 12 && c.acoes.length <= 20, `${c.acoes.length} tentativas`);
  assert.deepEqual(c.registros, ['a não pôde ser religado: programa não instalado']);
  c.erro = null;
  await c.rondas(21);
  assert.equal(c.registros.at(-1), 'a religado: tinha caído');
});

test('não derruba quem ainda está abrindo num computador lento', async () => {
  const c = cenario(['a']);
  c.mudos.add('a');
  await c.rondas(39);
  assert.deepEqual(c.acoes, []);
  await c.rondas(1);
  assert.deepEqual(c.acoes, ['parar a', 'iniciar a']);
});

test('um programa lento para abrir não atrasa os outros nem é aberto duas vezes', async () => {
  const acoes = [];
  let liberar;
  const vigia = criarVigia({
    servicos: [{ nome: 'lento' }, { nome: 'rapido' }], vivo: () => false, responde: async () => false,
    iniciar: (s) => { acoes.push(s.nome); return s.nome === 'lento' ? new Promise((r) => { liberar = r; }) : Promise.resolve(); },
    parar: async () => {}, registrar() {}, agora: () => acoes.length * 1e6,
  });
  const primeira = vigia.ronda();
  await vigia.ronda();
  assert.equal(acoes.filter((n) => n === 'lento').length, 1);
  assert.ok(acoes.includes('rapido'));
  liberar();
  await primeira;
});

test('uma falha não impede de religar os outros', async () => {
  const c = cenario();
  c.vivos.clear();
  c.erro = 'x';
  await c.rondas(1);
  assert.deepEqual(c.acoes, ['iniciar a', 'iniciar b']);
});
