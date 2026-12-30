/** Liga ou desliga a abertura do sistema junto com o Windows. */
import { ativarInicio, desativarInicio, inicioAtivo } from './lib/inicioAutomatico.js';

const acoes = { ativar: ativarInicio, desativar: desativarInicio, estado() {} };
const acao = process.argv[2] ?? 'estado';
if (Object.hasOwn(acoes, acao)) {
  acoes[acao]();
  console.log(inicioAtivo() ? 'Início automático LIGADO: o sistema abrirá quando você entrar no Windows.' : 'Início automático DESLIGADO.');
} else {
  console.error('Use: ativar | desativar | estado');
  process.exitCode = 1;
}
