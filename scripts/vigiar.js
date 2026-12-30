/** Fica aberto junto com o sistema e religa o que cair. É iniciado e encerrado com os outros programas. */
import { appendFileSync } from 'node:fs';
import { caminho, lerSegredos } from './lib/ambiente.js';
import { iniciarServico, pararServico, pidVivo, responde } from './lib/processos.js';
import { descreverServicos } from './lib/servicos.js';
import { criarVigia } from '../servicos/manutencao/src/vigia.js';

const INTERVALO_MS = 15_000;
const vigia = criarVigia({
  servicos: descreverServicos(lerSegredos()).filter((s) => s.nome !== 'vigia'),
  vivo: pidVivo, responde, iniciar: (s) => iniciarServico(s, { espera: 180 }), parar: pararServico,
  registrar: (texto) => appendFileSync(caminho('dados', 'registros', 'vigia.log'), `${new Date().toISOString()} ${texto}\n`),
});
setInterval(() => vigia.ronda().catch((erro) => console.error(new Date().toISOString(), erro.message)), INTERVALO_MS);
