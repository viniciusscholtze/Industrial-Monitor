/** Religa o programa que caiu ou que deixou de responder. Quem sabe ligar, parar e conferir é quem chama. */
const FALHAS_SEGUIDAS = 8;
// Abrindo num computador sobrecarregado, um programa pode levar minutos. Derrubá-lo aí o impediria de terminar.
const FALHAS_NA_PARTIDA = 40;
const ESPERA_INICIAL_MS = 15_000;
const ESPERA_MAXIMA_MS = 5 * 60_000;

export function criarVigia({ servicos, vivo, responde, iniciar, parar, registrar, agora = Date.now }) {
  const situacao = new Map(servicos.map((s) => [s.nome, { ocupado: false, jaRespondeu: false, semResposta: 0, espera: ESPERA_INICIAL_MS, proxima: 0, ultimoErro: null }]));

  async function conferir(servico, s) {
    if (agora() < s.proxima) return;
    const emExecucao = vivo(servico);
    if (emExecucao && await responde(servico)) {
      if (s.ultimoErro) registrar(`${servico.nome} religado: voltou a responder`);
      Object.assign(s, { jaRespondeu: true, semResposta: 0, espera: ESPERA_INICIAL_MS, ultimoErro: null });
      return;
    }
    // Lentidão passageira não é motivo para derrubar um programa que continua aberto.
    if (emExecucao) {
      s.semResposta += 1;
      if (s.semResposta < (s.jaRespondeu ? FALHAS_SEGUIDAS : FALHAS_NA_PARTIDA)) return;
    }
    Object.assign(s, { jaRespondeu: false, semResposta: 0 });
    try {
      if (emExecucao) await parar(servico);
      await iniciar(servico);
      registrar(`${servico.nome} religado: ${emExecucao ? 'não respondia' : 'tinha caído'}`);
      s.ultimoErro = null;
    } catch (erro) {
      if (erro.message !== s.ultimoErro) registrar(`${servico.nome} não pôde ser religado: ${erro.message}`);
      s.ultimoErro = erro.message;
    }
    // Um programa que cai sem parar é religado cada vez mais devagar, até responder numa conferência.
    s.proxima = agora() + s.espera;
    s.espera = Math.min(s.espera * 2, ESPERA_MAXIMA_MS);
  }

  async function conferirSeLivre(servico) {
    const s = situacao.get(servico.nome);
    if (s.ocupado) return;
    s.ocupado = true;
    try { await conferir(servico, s); } finally { s.ocupado = false; }
  }

  /** Cada programa por si: a demora de um não atrasa a volta dos outros. */
  return { ronda: () => Promise.all(servicos.map(conferirSeLivre)) };
}
