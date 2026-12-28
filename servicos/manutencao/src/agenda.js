import { espacoLivre, listarCopias } from './copias.js';

const NOVA_TENTATIVA_MS = 3_600_000;
const POUCO_ESPACO = 2 * 1024 ** 3;

/** Garante uma cópia por dia, sem depender de o computador estar ligado num horário certo. */
export function criarAgenda({ pasta, pastaDisco, executar, registrarEvento, agora = () => new Date(), medirEspaco = espacoLivre }) {
  let ultima = null;
  let erro = null;
  let tentadaEm = -Infinity;
  let executando = false;
  let livre = null;

  const examinar = () => {
    ultima = listarCopias(pasta).find((c) => c.nome.startsWith('copia_')) ?? null;
    try { livre = medirEspaco(pastaDisco); } catch { livre = null; }
  };
  const feitaHoje = () => ultima !== null && ultima.historico !== null && new Date(ultima.criadaEm).toDateString() === agora().toDateString();

  return {
    async verificar() {
      if (executando) return;
      examinar();
      if (feitaHoje()) { erro = null; return; }
      if (agora() - tentadaEm < NOVA_TENTATIVA_MS) return;
      tentadaEm = agora().getTime();
      executando = true;
      try {
        await executar();
        erro = null;
        registrarEvento('info', 'backup', 'Cópia de segurança feita');
      } catch (e) {
        erro = e.message;
        registrarEvento('aviso', 'backup', 'A cópia de segurança falhou', { erro: e.message });
      } finally { executando = false; examinar(); }
    },
    situacao() {
      if (ultima === null && livre === null) examinar();
      return { ultima: ultima?.criadaEm ?? null, erro, livreGB: livre === null ? null : Math.round(livre / 1024 ** 3 * 10) / 10, poucoEspaco: livre !== null && livre < POUCO_ESPACO };
    },
  };
}
