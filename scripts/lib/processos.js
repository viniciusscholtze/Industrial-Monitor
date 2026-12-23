import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, closeSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { promisify } from 'node:util';
import { aguardar, caminho, config, respondeHttp } from './ambiente.js';

const executar = promisify(execFile);
const LIMITE_REGISTRO = 10 * 1024 * 1024;
const arquivoPid = (nome) => caminho('dados', 'execucao', `${nome}.pid`);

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

export async function iniciarServico(servico, { ambienteExtra = {}, espera = 90 } = {}) {
  if (await processoDe(servico)) return 'já estava em execução';
  if (!existsSync(servico.executavel)) throw new Error('programa não instalado');
  await encerrarOrfaos(servico);
  if (await portaOcupada(servico.porta)) throw new Error(`a porta ${servico.porta} está em uso por outro programa`);

  mkdirSync(caminho('dados', 'execucao'), { recursive: true });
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

  const pronto = () => (servico.saude ? respondeHttp(servico.saude) : portaOcupada(servico.porta));
  const ok = await aguardar(async () => falha || pronto(), espera);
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
  const terminou = () => {
    try { process.kill(processo.pid, 0); return false; } catch { return true; }
  };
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
    await executar('taskkill', ['/PID', String(processo.pid), '/T', '/F'], { windowsHide: true }).catch(() => {});
    if (!(await aguardar(terminou, 10))) throw new Error('não foi possível encerrar');
  }
  await encerrarOrfaos(servico);
  rmSync(arquivoPid(servico.nome), { force: true });
  return 'parado';
}
