import { PARADOS } from '../dominio/estado.js';

/** Sem confirmação por mais que isto, o período fica sem dados (sistema parado, por exemplo). */
export const LACUNA_MS = 15_000;

/** Mantém a linha do tempo de estados e as paradas de cada máquina. */
export function criarSituacoes(banco) {
  const sql = {
    eventoAberto: banco.prepare('SELECT * FROM eventos_estado WHERE maquina_id = ? AND origem = ? AND fim IS NULL'),
    abrirEvento: banco.prepare('INSERT INTO eventos_estado (maquina_id, origem, estado, inicio, confirmado_ate) VALUES (?, ?, ?, ?, ?)'),
    confirmarEvento: banco.prepare('UPDATE eventos_estado SET confirmado_ate = ? WHERE id = ?'),
    fecharEvento: banco.prepare('UPDATE eventos_estado SET fim = ?, confirmado_ate = ? WHERE id = ?'),
    apagarEvento: banco.prepare('DELETE FROM eventos_estado WHERE id = ?'),
    paradaAberta: banco.prepare('SELECT * FROM paradas WHERE maquina_id = ? AND origem = ? AND fim IS NULL'),
    abrirParada: banco.prepare('INSERT INTO paradas (maquina_id, origem, inicio, confirmada_ate) VALUES (?, ?, ?, ?)'),
    confirmarParada: banco.prepare('UPDATE paradas SET confirmada_ate = ? WHERE id = ?'),
    fecharParada: banco.prepare('UPDATE paradas SET fim = ? WHERE id = ?'),
    eventos: banco.prepare(`
      SELECT estado, inicio, COALESCE(fim, confirmado_ate) AS fim FROM eventos_estado
      WHERE maquina_id = ? AND origem = ? AND inicio < ? AND COALESCE(fim, confirmado_ate) > ? ORDER BY inicio`),
    producaoEmCurso: banco.prepare(`
      SELECT estado, COALESCE(fim, confirmado_ate) AS fim FROM eventos_estado
      WHERE maquina_id = ? AND origem = ? AND inicio < ? ORDER BY inicio DESC LIMIT 1`),
    primeiroDoEstado: banco.prepare(`
      SELECT inicio FROM eventos_estado WHERE maquina_id = ? AND origem = ? AND inicio >= ? AND inicio < ? AND estado = 'produzindo' ORDER BY inicio LIMIT 1`),
    ultimaEspera: banco.prepare(`
      SELECT COALESCE(fim, confirmado_ate) AS fim FROM eventos_estado
      WHERE maquina_id = ? AND origem = ? AND inicio >= ? AND inicio < ? AND estado = 'aguardando_inicio' ORDER BY inicio DESC LIMIT 1`),
  };
  const iso = (ms) => new Date(ms).toISOString();

  function inicioDoEstado(novo, anterior, { ultimaLeitura, ultimoPulso }, agora) {
    // A mudança é percebida depois de acontecer: a parada, por exemplo, começou no último pulso.
    const data = novo === 'sem_comunicacao' ? ultimaLeitura
      : anterior.estado === 'produzindo' || novo === 'produzindo' ? ultimoPulso : null;
    const instante = data ? data.getTime() : agora;
    return Math.min(agora, Math.max(instante, Date.parse(anterior.inicio)));
  }

  function atualizarEvento(maquinaId, origem, estado, sinais, agora) {
    let anterior = sql.eventoAberto.get(maquinaId, origem);
    if (anterior && agora - Date.parse(anterior.confirmado_ate) > LACUNA_MS) {
      sql.fecharEvento.run(anterior.confirmado_ate, anterior.confirmado_ate, anterior.id);
      anterior = undefined;
    }
    if (anterior?.estado === estado) {
      sql.confirmarEvento.run(iso(agora), anterior.id);
      return Date.parse(anterior.inicio);
    }
    const inicio = anterior ? inicioDoEstado(estado, anterior, sinais, agora) : agora;
    if (anterior && inicio <= Date.parse(anterior.inicio)) sql.apagarEvento.run(anterior.id);
    else if (anterior) sql.fecharEvento.run(iso(inicio), iso(inicio), anterior.id);
    sql.abrirEvento.run(maquinaId, origem, estado, iso(inicio), iso(agora));
    return inicio;
  }

  function atualizarParada(maquinaId, origem, estado, inicio, { ultimoPulso }, agora) {
    let aberta = sql.paradaAberta.get(maquinaId, origem);
    // Se houve pulso depois da última confirmação, a parada acabou enquanto ninguém observava.
    if (aberta && estado === 'aguardando_inicio') {
      // A jornada anterior terminou com a máquina parada; a nova ainda não começou.
      const observada = agora - Date.parse(aberta.confirmada_ate) <= LACUNA_MS;
      sql.fecharParada.run(observada ? iso(Math.max(inicio, Date.parse(aberta.inicio))) : aberta.confirmada_ate, aberta.id);
      return;
    }
    const retomou = aberta && (estado === 'produzindo' || (ultimoPulso && ultimoPulso.getTime() > Date.parse(aberta.confirmada_ate)));
    if (retomou) {
      const observada = agora - Date.parse(aberta.confirmada_ate) <= LACUNA_MS && estado === 'produzindo';
      const fim = observada ? Math.max(inicio, Date.parse(aberta.inicio)) : Date.parse(aberta.confirmada_ate);
      sql.fecharParada.run(iso(fim), aberta.id);
      aberta = undefined;
    }
    if (!PARADOS.has(estado)) return;
    if (aberta) sql.confirmarParada.run(iso(agora), aberta.id);
    else sql.abrirParada.run(maquinaId, origem, iso(inicio), iso(agora));
  }

  return {
    /** Deve ser chamada dentro de uma transação. */
    atualizar(maquinaId, origem, estado, sinais, agora = new Date()) {
      if (estado === 'sem_sensor') return;
      const instante = agora.getTime();
      const inicio = atualizarEvento(maquinaId, origem, estado, sinais, instante);
      atualizarParada(maquinaId, origem, estado, inicio, sinais, instante);
    },
    /** Quando a máquina começou a produzir no período, ou null. */
    primeiraProducao(maquinaId, origem, inicio, fim) {
      const emCurso = sql.producaoEmCurso.get(maquinaId, origem, iso(inicio));
      if (emCurso?.estado === 'produzindo' && Date.parse(emCurso.fim) > inicio) return inicio;
      const primeiro = sql.primeiroDoEstado.get(maquinaId, origem, iso(inicio), iso(fim));
      return primeiro ? Date.parse(primeiro.inicio) : null;
    },
    /** Até quando se confirmou que a máquina ainda não tinha começado, ou null. */
    fimDaEspera(maquinaId, origem, inicio, fim) {
      const espera = sql.ultimaEspera.get(maquinaId, origem, iso(inicio), iso(fim));
      return espera ? Date.parse(espera.fim) : null;
    },
    eventos: (maquinaId, origem, inicio, fim) => sql.eventos.all(maquinaId, origem, iso(fim), iso(inicio))
      .map((e) => ({ estado: e.estado, inicio: Date.parse(e.inicio), fim: Date.parse(e.fim) })),
  };
}
