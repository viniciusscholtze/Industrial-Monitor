import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { cpSync, createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';

const BANCO = 'banco.db.gz';
export const HISTORICO = 'historico.lp.gz';
const MANIFESTO = 'manifesto.json';
const NOME = /^(copia|antes-da-restauracao)_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/;
const DIA_MS = 86_400_000;
const MANTER_DIAS = 30;
const MANTER_SEMPRE = 5;
// O histórico dos gráficos cresce todo dia; o banco oficial, com os totais por minuto, continua pequeno.
const MANTER_HISTORICO = 3;
const ESPACO_MINIMO = 500 * 1048576;

export const espacoLivre = (pasta) => { const d = statfsSync(pasta); return d.bavail * d.bsize; };

async function resumoDe(arquivo) {
  const hash = createHash('sha256');
  for await (const parte of createReadStream(arquivo)) hash.update(parte);
  return hash.digest('hex');
}

function nomeDe(tipo, data) {
  const n = (v) => String(v).padStart(2, '0');
  return `${tipo}_${data.getFullYear()}-${n(data.getMonth() + 1)}-${n(data.getDate())}_${n(data.getHours())}-${n(data.getMinutes())}-${n(data.getSeconds())}`;
}

/** Confere um banco por inteiro e devolve a versão e os totais. */
function examinarBanco(arquivo) {
  const banco = new Database(arquivo);
  try {
    // Sem WAL, a cópia é um arquivo só.
    banco.pragma('journal_mode = DELETE');
    const problema = banco.pragma('integrity_check', { simple: true });
    if (problema !== 'ok') throw new Error(`o banco copiado está danificado (${problema})`);
    if (banco.pragma('foreign_key_check').length) throw new Error('o banco copiado tem registros sem vínculo');
    return {
      versaoBanco: banco.pragma('user_version', { simple: true }),
      totais: banco.prepare('SELECT m.codigo AS maquina, c.origem, c.total FROM contadores c JOIN maquinas m ON m.id = c.maquina_id ORDER BY 1, 2').all(),
    };
  } finally { banco.close(); }
}

/** Lê um arquivo compactado até o fim, o que também confere se ele está inteiro. */
export async function* linhasDe(arquivo) {
  const descompactado = createGunzip();
  const lendo = pipeline(createReadStream(arquivo), descompactado);
  lendo.catch(() => {});
  for await (const linha of createInterface({ input: descompactado, crlfDelay: Infinity })) if (linha) yield linha;
  await lendo;
}

/**
 * Copia o banco oficial com o sistema em funcionamento e só dá a cópia por pronta depois de conferi-la.
 * exportarHistorico(destino): grava o histórico do InfluxDB; se falhar, a cópia fica marcada como incompleta.
 */
export async function criarCopia({ arquivoBanco, pasta, exportarHistorico, tipo = 'copia', agora = new Date() }) {
  if (!existsSync(arquivoBanco)) throw new Error('o banco oficial não foi encontrado');
  mkdirSync(pasta, { recursive: true });
  if (espacoLivre(pasta) < ESPACO_MINIMO) throw new Error('há menos de 500 MB livres no disco');
  const nome = nomeDe(tipo, agora);
  const parcial = join(pasta, `${nome}.parcial`);
  mkdirSync(parcial);
  try {
    const copiado = join(parcial, 'banco.db');
    const banco = new Database(arquivoBanco, { readonly: true, timeout: 5000 });
    try { await banco.backup(copiado); } finally { banco.close(); }
    const exame = examinarBanco(copiado);
    await pipeline(createReadStream(copiado), createGzip(), createWriteStream(join(parcial, BANCO)));
    rmSync(copiado);

    let historico = null;
    let semHistorico = null;
    try {
      await exportarHistorico(join(parcial, HISTORICO));
      historico = 0;
      for await (const _ of linhasDe(join(parcial, HISTORICO))) historico += 1;
    } catch (erro) {
      semHistorico = erro.message;
      historico = null;
      rmSync(join(parcial, HISTORICO), { force: true });
    }
    const arquivos = {};
    for (const arquivo of readdirSync(parcial)) arquivos[arquivo] = await resumoDe(join(parcial, arquivo));
    const manifesto = { criadaEm: agora.toISOString(), ...exame, historico, semHistorico, arquivos };
    writeFileSync(join(parcial, MANIFESTO), `${JSON.stringify(manifesto, null, 2)}\n`, { flush: true });
    renameSync(parcial, join(pasta, nome));
    return { nome, ...manifesto };
  } catch (erro) {
    rmSync(parcial, { recursive: true, force: true });
    throw erro;
  }
}

/** Cópias prontas, da mais nova para a mais antiga. */
export function listarCopias(pasta) {
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta).filter((nome) => NOME.test(nome)).flatMap((nome) => {
    try { return [{ nome, ...JSON.parse(readFileSync(join(pasta, nome, MANIFESTO), 'utf8')) }]; } catch { return []; }
  }).sort((a, b) => b.criadaEm.localeCompare(a.criadaEm));
}

/** Confere uma cópia guardada. Lança um erro com o motivo se ela não servir. */
export async function conferirCopia(pasta, nome) {
  const copia = listarCopias(pasta).find((c) => c.nome === nome);
  if (!copia?.arquivos?.[BANCO]) throw new Error('cópia não encontrada ou incompleta');
  for (const [arquivo, resumo] of Object.entries(copia.arquivos)) {
    const local = join(pasta, nome, arquivo);
    if (arquivo === HISTORICO && !existsSync(local)) continue; // retirado das cópias antigas
    if (!existsSync(local) || await resumoDe(local) !== resumo) throw new Error(`o arquivo ${arquivo} desta cópia está danificado`);
  }
  return { ...copia, temHistorico: existsSync(join(pasta, nome, HISTORICO)) };
}

/** Extrai o banco de uma cópia para um arquivo novo e o confere. */
export async function extrairBanco(pasta, nome, destino) {
  await pipeline(createReadStream(join(pasta, nome, BANCO)), createGunzip(), createWriteStream(destino));
  return examinarBanco(destino);
}

/** Leva a cópia para outro disco e confere o que chegou lá. */
export async function duplicarCopia(pasta, nome, destino) {
  if (!existsSync(destino)) throw new Error(`a pasta ${destino} não está acessível`);
  const parcial = join(destino, `${nome}.parcial`);
  rmSync(parcial, { recursive: true, force: true });
  cpSync(join(pasta, nome), parcial, { recursive: true });
  renameSync(parcial, join(destino, nome));
  await conferirCopia(destino, nome);
}

/** Apaga só cópias feitas pelo sistema, reconhecidas pelo nome. */
export function descartarAntigas(pasta, agora = new Date()) {
  listarCopias(pasta).forEach(({ nome, criadaEm }, posicao) => {
    if (posicao >= MANTER_SEMPRE && agora - new Date(criadaEm) > MANTER_DIAS * DIA_MS) rmSync(join(pasta, nome), { recursive: true });
    else if (posicao >= MANTER_HISTORICO) rmSync(join(pasta, nome, HISTORICO), { force: true });
  });
  // Restos de uma cópia interrompida.
  for (const nome of readdirSync(pasta)) {
    if (nome.endsWith('.parcial') && NOME.test(nome.slice(0, -8)) && agora - statSync(join(pasta, nome)).mtimeMs > DIA_MS) rmSync(join(pasta, nome), { recursive: true });
  }
}
