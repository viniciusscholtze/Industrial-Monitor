import Database from 'better-sqlite3';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const PASTA_MIGRACOES = join(import.meta.dirname, 'migracoes');

/** Abre o banco oficial e aplica as migrações pendentes. */
export function abrirBanco(caminho, pastaMigracoes = PASTA_MIGRACOES) {
  if (caminho !== ':memory:') mkdirSync(dirname(caminho), { recursive: true });
  const banco = new Database(caminho);
  try {
    banco.pragma('journal_mode = WAL');
    // FULL: uma transação confirmada resiste também à queda de energia.
    banco.pragma('synchronous = FULL');
    banco.pragma('foreign_keys = ON');
    banco.pragma('busy_timeout = 5000');
    migrar(banco, pastaMigracoes);
    return banco;
  } catch (erro) {
    banco.close();
    throw erro;
  }
}

function migrar(banco, pasta) {
  const arquivos = readdirSync(pasta).filter((nome) => /^\d{3}_.+\.sql$/.test(nome)).sort();
  const versaoAtual = banco.pragma('user_version', { simple: true });
  if (versaoAtual > arquivos.length) {
    throw new Error(`O banco está na versão ${versaoAtual}, mais nova que este programa (${arquivos.length}).`);
  }
  arquivos.forEach((nome, indice) => {
    const versao = indice + 1;
    if (Number(nome.slice(0, 3)) !== versao) throw new Error(`Migração fora de sequência: ${nome}`);
    if (versao <= versaoAtual) return;
    banco.transaction(() => {
      banco.exec(readFileSync(join(pasta, nome), 'utf8'));
      banco.pragma(`user_version = ${versao}`);
    })();
  });
}
