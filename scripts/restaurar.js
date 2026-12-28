/** Recupera o banco oficial e o histórico a partir de uma cópia de segurança. */
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { caminho, config, lerSegredos } from './lib/ambiente.js';
import { exportarHistorico, restaurarHistorico } from './lib/historico.js';
import { iniciarServico, pararServico, processoDe } from './lib/processos.js';
import { descreverServicos } from './lib/servicos.js';
import { conferirCopia, criarCopia, extrairBanco, HISTORICO, listarCopias } from '../servicos/manutencao/src/copias.js';

const PASTA = caminho('dados', 'copias');
const BANCO = caminho('dados', 'sqlite', 'industrial-monitor.db');
const PARTES = ['', '-wal', '-shm'];
const numero = new Intl.NumberFormat('pt-BR');
const versaoAtual = readdirSync(caminho('servicos', 'nucleo', 'src', 'armazenamento', 'migracoes')).filter((n) => n.endsWith('.sql')).length;

async function escolher() {
  const lugares = [PASTA, config.copiaExterna, process.argv[2] && resolve(process.argv[2])].filter(Boolean);
  const copias = [...new Set(lugares)].flatMap((pasta) => listarCopias(pasta).map((c) => ({ ...c, pasta })))
    .sort((a, b) => b.criadaEm.localeCompare(a.criadaEm));
  if (!copias.length) throw new Error('nenhuma cópia encontrada em dados/copias');
  copias.forEach((c, i) => {
    const totais = c.totais.filter((t) => t.origem === 'real').map((t) => `${t.maquina}: ${numero.format(t.total)}`).join(', ');
    console.log(`${String(i + 1).padStart(3)}. ${new Date(c.criadaEm).toLocaleString('pt-BR')}  ${totais || 'sem produção real'}${existsSync(join(c.pasta, c.nome, HISTORICO)) ? '' : '  (sem histórico dos gráficos)'}${c.nome.startsWith('antes') ? '  (feita antes de uma restauração)' : ''}${c.pasta === PASTA ? '' : `  em ${c.pasta}`}`);
  });
  const entrada = createInterface({ input: process.stdin, output: process.stdout });
  // Um leitor só: respostas enviadas juntas não se perdem entre uma pergunta e outra.
  const respostas = entrada[Symbol.asyncIterator]();
  const perguntar = async (texto) => { process.stdout.write(texto); return ((await respostas.next()).value ?? '').trim(); };
  try {
    const copia = copias[Number(await perguntar('\nNúmero da cópia a restaurar (Enter para desistir): ')) - 1];
    if (!copia) return null;
    console.log('\nOs dados atuais serão trocados pelos da cópia. Antes, eles serão guardados.');
    return (await perguntar('Para confirmar, digite RESTAURAR: ')) === 'RESTAURAR' ? copia : null;
  } finally { entrada.close(); }
}

async function restaurar({ pasta, nome }) {
  const copia = await conferirCopia(pasta, nome);
  if (copia.versaoBanco > versaoAtual) throw new Error('esta cópia é de uma versão mais nova do sistema. Atualize o sistema antes');
  const novo = `${BANCO}.novo`;
  mkdirSync(caminho('dados', 'sqlite'), { recursive: true });
  rmSync(novo, { force: true });
  await extrairBanco(pasta, nome, novo);
  console.log('Cópia conferida.');

  const servicos = descreverServicos(lerSegredos());
  const influxdb = servicos.find((s) => s.nome === 'influxdb');
  const ativos = [];
  for (const s of servicos) if (await processoDe(s)) ativos.push(s);
  for (const s of [...servicos].reverse()) if (s !== influxdb) await pararServico(s);
  try {
    let influxPronto = true;
    try { await iniciarServico(influxdb); } catch (erro) { influxPronto = false; console.error(`Aviso: o InfluxDB não iniciou (${erro.message})`); }

    // Os arquivos atuais nunca são apagados sem outra cópia conferida deles.
    const marca = `.substituido-${Date.now()}`;
    let guardada = null;
    if (existsSync(BANCO)) {
      try {
        guardada = await criarCopia({ arquivoBanco: BANCO, pasta: PASTA, exportarHistorico, tipo: 'antes-da-restauracao' });
        console.log(`Dados atuais guardados em dados/copias/${guardada.nome}`);
      } catch (erro) { console.error(`Aviso: o banco atual não pôde ser copiado (${erro.message}). Os arquivos dele ficarão em dados/sqlite, com o final ${marca}`); }
    }
    const movidos = [];
    try {
      for (const parte of PARTES) if (existsSync(BANCO + parte)) { renameSync(BANCO + parte, BANCO + marca + parte); movidos.push(parte); }
      renameSync(novo, BANCO);
    } catch (erro) {
      for (const parte of movidos) renameSync(BANCO + marca + parte, BANCO + parte);
      throw erro;
    }
    if (!guardada && influxPronto && copia.temHistorico) await exportarHistorico(caminho('dados', 'copias', `historico${marca}.lp.gz`)).catch(() => {});
    if (guardada) for (const parte of movidos) rmSync(BANCO + marca + parte);
    console.log('Banco oficial restaurado.');

    if (!copia.temHistorico) console.log('Esta cópia não tem o histórico dos gráficos; ele foi mantido como estava.');
    else if (!influxPronto || (guardada && guardada.historico === null)) throw new Error('o banco oficial foi restaurado, mas o histórico dos gráficos não. Verifique o InfluxDB e restaure de novo');
    else console.log(`Histórico dos gráficos restaurado: ${numero.format(await restaurarHistorico(join(pasta, nome, HISTORICO)))} registros.`);
  } finally {
    rmSync(novo, { force: true });
    if (!ativos.includes(influxdb)) await pararServico(influxdb);
    for (const s of ativos) console.log(`${s.nome.padEnd(10)} ${await iniciarServico(s).catch((e) => `FALHA: ${e.message}`)}`);
  }
}

try {
  const copia = await escolher();
  if (copia) { await restaurar(copia); console.log('\nRestauração concluída.'); } else console.log('Nada foi alterado.');
} catch (erro) { console.error(`\nFALHA: ${erro.message}`); process.exitCode = 1; }
