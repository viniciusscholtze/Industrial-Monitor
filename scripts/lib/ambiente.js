import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const RAIZ = join(import.meta.dirname, '..', '..');
export const caminho = (...partes) => join(RAIZ, ...partes);
export const config = JSON.parse(readFileSync(caminho('config', 'padrao.json'), 'utf8'));
export const url = (servico) => `http://${config.endereco}:${config.portas[servico]}`;

const ARQUIVO_SEGREDOS = caminho('config', 'segredos.json');

export function lerSegredos() {
  if (!existsSync(ARQUIVO_SEGREDOS)) return {};
  return JSON.parse(readFileSync(ARQUIVO_SEGREDOS, 'utf8'));
}

export function salvarSegredos(segredos) {
  // Grava ao lado e troca, para uma interrupção não deixar o arquivo pela metade.
  writeFileSync(`${ARQUIVO_SEGREDOS}.novo`, `${JSON.stringify(segredos, null, 2)}\n`);
  renameSync(`${ARQUIVO_SEGREDOS}.novo`, ARQUIVO_SEGREDOS);
}

export async function aguardar(condicao, segundos) {
  const limite = Date.now() + segundos * 1000;
  while (Date.now() < limite) {
    if (await condicao()) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

export async function respondeHttp(endereco) {
  try {
    return (await fetch(endereco, { signal: AbortSignal.timeout(2000) })).ok;
  } catch {
    return false;
  }
}
