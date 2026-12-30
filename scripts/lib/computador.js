/** Condições do computador que podem interromper o monitoramento. Só consulta; não altera nada no Windows. */
import { execFileSync } from 'node:child_process';
import { statfsSync } from 'node:fs';
import { RAIZ } from './ambiente.js';
import { inicioAtivo } from './inicioAutomatico.js';

const DISCO_MINIMO_GB = 5;

/** O texto do powercfg muda com o idioma, mas os dois últimos números são sempre: na tomada e na bateria. */
export function valorNaTomada(saida) {
  const numeros = saida.match(/0x[0-9a-f]{8}/gi) ?? [];
  return numeros.length < 2 ? null : Number(numeros.at(-2));
}

const energia = (grupo, item) => valorNaTomada(execFileSync('powercfg', ['/qh', 'SCHEME_CURRENT', grupo, item], { windowsHide: true, encoding: 'latin1' }));

const consultas = [
  () => (energia('SUB_SLEEP', 'STANDBYIDLE') ? 'O Windows suspende o computador sozinho, mesmo na tomada. Veja docs/MANUAL.md.' : null),
  () => (energia('SUB_SLEEP', 'HIBERNATEIDLE') ? 'O Windows hiberna o computador sozinho, mesmo na tomada. Veja docs/MANUAL.md.' : null),
  () => (energia('SUB_BUTTONS', 'LIDACTION') ? 'Fechar a tampa interrompe o monitoramento, mesmo na tomada. Veja docs/MANUAL.md.' : null),
  () => {
    const { bavail, bsize } = statfsSync(RAIZ);
    const livre = (bavail * bsize) / 1024 ** 3;
    return livre < DISCO_MINIMO_GB ? `Restam só ${livre.toFixed(1).replace('.', ',')} GB no disco. Libere espaço.` : null;
  },
  () => (inicioAtivo() ? null : 'O sistema não abre junto com o Windows. Para ligar, execute AtivarInicioAutomatico.cmd.'),
];

export function avisosDoComputador() {
  return consultas.flatMap((consultar) => {
    try { return consultar() ?? []; } catch (erro) { return `Uma condição do computador não pôde ser consultada: ${erro.message.split('\n')[0]}`; }
  });
}
