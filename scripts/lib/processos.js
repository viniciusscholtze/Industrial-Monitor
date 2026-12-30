import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, closeSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { promisify } from 'node:util';
import { aguardar, caminho, config, respondeHttp } from './ambiente.js';

const executar = promisify(execFile);
const LIMITE_REGISTRO = 10 * 1024 * 1024;
const arquivoPid = (nome) => caminho('dados', 'execucao', `${nome}.pid`);
const ESPERA_OUTRA_PARTIDA = 200;
const RESERVA_VENCIDA_MS = 5 * 60_000;

const existe = (pid) => {
  try { process.kill(pid, 0); return true; } catch { return false; }
};
const lerPid = (arquivo) => {
  try { return Number(readFileSync(arquivo, 'utf8')) || null; } catch { return null; }
};

/** Conferência leve, sem abrir o PowerShell: há um processo com o número gravado. */
export const pidVivo = (servico) => {
  const pid = lerPid(arquivoPid(servico.nome));
  return pid !== null && existe(pid);
};

export const responde = (servico) => (servico.saude ? respondeHttp(servico.saude) : !servico.porta || portaOcupada(servico.porta));

/** Processos auxiliares abertos por um programa, reconhecidos pela pasta do executável. */
async function processosAuxiliares(servico) {
  if (!servico.pastaProcessos) return [];
  const { stdout } = await executar('powershell', ['-NoProfile', '-Command',
    "Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($env:IM_PASTA + '\\', 'OrdinalIgnoreCase') } | ForEach-Object { \"$($_.ProcessId) $($_.WorkingSetSize)\" }"],
  { windowsHide: true, env: { ...process.env, IM_PASTA: servico.pastaProcessos } });
  return stdout.trim().split(/\r?\n/).filter(Boolean).map((linha) => {
    const [pid, memoria] = linha.split(' ').map(Number);
    return { pid, memoria };
  });
}

/** Uma queda do programa principal pode deixar auxiliares abertos, consumindo memória. */
async function encerrarOrfaos(servico) {
  for (const { pid } of await processosAuxiliares(servico)) {
    await executar('taskkill', ['/PID', String(pid), '/F'], { windowsHide: true }).catch(() => {});
  }
}

/** Processo gravado no arquivo PID, somente se ainda for o mesmo programa. */
export async function processoDe(servico) {
  if (!existsSync(arquivoPid(servico.nome))) return null;
  const pid = Number(readFileSync(arquivoPid(servico.nome), 'utf8'));
  if (!Number.isInteger(pid) || pid <= 0) return null;
  const { stdout } = await executar('powershell', ['-NoProfile', '-Command',
    `$p = Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}'; if ($p) { @{ caminho = $p.ExecutablePath; comando = $p.CommandLine; memoria = [long]$p.WorkingSetSize } | ConvertTo-Json -Compress }`],
  { windowsHide: true });
  if (!stdout.trim()) return null;
  const p = JSON.parse(stdout);
  const mesmo = p.caminho?.toLowerCase() === servico.executavel.toLowerCase()
    && p.comando?.toLowerCase().includes(servico.argumentos.find((a) => a.includes('\\'))?.toLowerCase() ?? '');
  if (!mesmo) return null;
  const auxiliares = (await processosAuxiliares(servico)).filter((a) => a.pid !== pid);
  const memoria = auxiliares.reduce((soma, a) => soma + a.memoria, p.memoria);
  return { pid, memoriaMB: Math.round(memoria / 1048576) };
}

export function portaOcupada(porta) {
  return new Promise((resolver) => {
    const c = createConnection({ host: config.endereco, port: porta, timeout: 1000 });
    const fim = (valor) => { c.destroy(); resolver(valor); };
    c.once('connect', () => fim(true)).once('error', () => fim(false)).once('timeout', () => fim(false));
  });
}

/** Reserva a partida: o vigia e uma pessoa podem tentar ligar o mesmo programa ao mesmo tempo. */
async function reservarPartida(nome) {
  mkdirSync(caminho('dados', 'execucao'), { recursive: true });
  const reserva = caminho('dados', 'execucao', `${nome}.partindo`);
  const reservar = () => {
    try { writeFileSync(reserva, String(process.pid), { flag: 'wx' }); return true; } catch (erro) {
      if (erro.code !== 'EEXIST') throw erro;
      const dono = lerPid(reserva);
      const idade = Date.now() - (statSync(reserva, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
      // Quem reservou foi encerrado no meio, ou o computador desligou: a reserva não vale mais.
      if ((dono !== null && !existe(dono)) || idade > RESERVA_VENCIDA_MS) rmSync(reserva, { force: true });
      return false;
    }
  };
  if (!await aguardar(reservar, ESPERA_OUTRA_PARTIDA)) throw new Error('outra partida deste programa não terminou');
  return () => rmSync(reserva, { force: true });
}

export async function iniciarServico(servico, opcoes) {
  const liberar = await reservarPartida(servico.nome);
  try { return await partir(servico, opcoes); } finally { liberar(); }
}

async function partir(servico, { ambienteExtra = {}, espera = 180 } = {}) {
  if (await processoDe(servico)) return 'já estava em execução';
  if (!existsSync(servico.executavel)) throw new Error('programa não instalado');
  await encerrarOrfaos(servico);
  // Logo depois de um encerramento, o Windows pode levar alguns segundos para liberar a porta.
  if (servico.porta && !await aguardar(async () => !await portaOcupada(servico.porta), 10)) throw new Error(`a porta ${servico.porta} está em uso por outro programa`);

  mkdirSync(caminho('dados', 'registros'), { recursive: true });
  if (servico.pastaDados) mkdirSync(servico.pastaDados, { recursive: true });
  const registro = caminho('dados', 'registros', `${servico.nome}.log`);
  if (existsSync(registro) && statSync(registro).size > LIMITE_REGISTRO) renameSync(registro, `${registro}.anterior`);
  const saida = openSync(registro, 'a');
  const filho = spawn(servico.executavel, servico.argumentos, {
    detached: true, windowsHide: true, stdio: ['ignore', saida, saida],
    env: { ...process.env, ...servico.ambiente, ...ambienteExtra },
  });
  closeSync(saida);
  let falha = null;
  filho.once('error', (e) => { falha = e.message; });
  filho.once('exit', (codigo) => { falha ??= `encerrou com código ${codigo}`; });
  if (filho.pid) writeFileSync(arquivoPid(servico.nome), String(filho.pid));
  filho.unref();

  const ok = await aguardar(async () => falha || responde(servico), espera);
  if (falha || !ok) throw new Error(`${falha ?? 'não respondeu a tempo'}. Veja dados/registros/${servico.nome}.log`);
  return 'iniciado';
}

export async function pararServico(servico) {
  const processo = await processoDe(servico);
  if (!processo) {
    await encerrarOrfaos(servico);
    rmSync(arquivoPid(servico.nome), { force: true });
    return 'já estava parado';
  }
  const terminou = () => !existe(processo.pid);
  let normal = false;
  if (servico.encerramento) {
    try {
      await fetch(servico.encerramento.endereco, {
        method: 'POST', headers: { 'x-chave-interna': servico.encerramento.chave }, signal: AbortSignal.timeout(3000),
      });
      normal = await aguardar(terminou, 10);
    } catch { /* sem resposta: encerra pelo sistema operacional */ }
  }
  if (!normal) {
    await executar('taskkill', ['/PID', String(processo.pid), ...(servico.pouparFilhos ? [] : ['/T']), '/F'], { windowsHide: true }).catch(() => {});
    if (!(await aguardar(terminou, 10))) throw new Error('não foi possível encerrar');
  }
  await encerrarOrfaos(servico);
  rmSync(arquivoPid(servico.nome), { force: true });
  return 'parado';
}
