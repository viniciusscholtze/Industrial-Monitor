const TEXTO = /^[\w.-]{1,64}$/;
const TOLERANCIA_FUTURO_MS = 5 * 60_000;

/** Confere uma mensagem recebida. Devolve a leitura limpa ou lança um erro com o motivo. */
export function validarLeitura(mensagem, recebidaEm = new Date()) {
  if (mensagem === null || typeof mensagem !== 'object') throw new Error('mensagem não é um objeto');
  const { fonte, inicializacao, sequencia, contador, funcionando = null, horario } = mensagem;
  if (!TEXTO.test(fonte ?? '')) throw new Error('fonte inválida');
  if (!TEXTO.test(inicializacao ?? '')) throw new Error('inicialização inválida');
  for (const [nome, valor] of Object.entries({ sequencia, contador })) {
    if (!Number.isSafeInteger(valor) || valor < 0) throw new Error(`${nome} deve ser um inteiro não negativo`);
  }
  if (funcionando !== null && typeof funcionando !== 'boolean') throw new Error('funcionando deve ser verdadeiro ou falso');

  // Relógio do módulo ausente, inválido ou adiantado: vale o horário de chegada.
  const instante = typeof horario === 'string' ? Date.parse(horario) : NaN;
  const confiavel = Number.isFinite(instante) && instante <= recebidaEm.getTime() + TOLERANCIA_FUTURO_MS;
  return {
    fonte, inicializacao, sequencia, contador, funcionando,
    horario: confiavel ? new Date(instante) : recebidaEm, recebidaEm,
  };
}
