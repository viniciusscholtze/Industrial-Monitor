/** Estados possíveis. O código numérico é o usado nos painéis; não reutilize um código antigo. */
export const ESTADOS = {
  desligada: 0,
  ligada_sem_produzir: 1,
  produzindo: 2,
  sem_producao: 3,
  sem_comunicacao: 4,
  sem_sensor: 5,
  aguardando_inicio: 6,
};

/** Estados em que a máquina está sem produzir, com o sistema enxergando isso. */
export const PARADOS = new Set(['desligada', 'ligada_sem_produzir', 'sem_producao']);

/** Valor enviado aos painéis quando um indicador não pode ser calculado; eles o mostram como "Indisponível". */
export const INDISPONIVEL = -1_000_000_000_000;

/**
 * Classifica a máquina. Falta de comunicação e falta de sensor nunca são tratadas como parada.
 * fonte: null quando a máquina ainda não tem sensor cadastrado.
 * inicioJornada: antes do primeiro pulso da jornada, a máquina está aguardando o início, não parada.
 */
export function classificarEstado(fonte, agora, inicioJornada = null) {
  const estado = classificarSinais(fonte, agora);
  const comecou = inicioJornada === null || (fonte?.ultimoPulso && fonte.ultimoPulso >= inicioJornada);
  return PARADOS.has(estado) && !comecou ? 'aguardando_inicio' : estado;
}

function classificarSinais(fonte, agora) {
  if (!fonte) return 'sem_sensor';
  const segundosDesde = (data) => (data ? (agora - data) / 1000 : Infinity);
  if (segundosDesde(fonte.ultimaLeitura) > fonte.silencioSegundos) return 'sem_comunicacao';

  const pulsoNaUltimaLeitura = fonte.ultimoPulso !== null && fonte.ultimoPulso.getTime() === fonte.ultimaLeitura.getTime();
  if (fonte.funcionando === false && !pulsoNaUltimaLeitura) return 'desligada';
  if (segundosDesde(fonte.ultimoPulso) <= fonte.intervaloInatividade) return 'produzindo';
  // Sem sensor de corrente (null), só se sabe que não há produção.
  return fonte.funcionando === null ? 'sem_producao' : 'ligada_sem_produzir';
}
