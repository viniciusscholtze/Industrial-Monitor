import { ErroDeUso } from '../erros.js';
import { texto } from './cadastro.js';

const RECENTE_MS = 30_000;

/** Classificação de paradas e lançamento de refugos, feitos pelo operador. */
export function criarOcorrencias(banco, cadastro) {
  const sql = {
    motivos: banco.prepare('SELECT id, nome FROM motivos_parada WHERE ativo = 1 ORDER BY id'),
    paradas: banco.prepare(`
      SELECT p.id, m.codigo AS maquina, m.nome AS nomeMaquina, p.inicio, p.fim, p.confirmada_ate AS confirmadaAte,
             p.motivo_id AS motivoId, t.nome AS motivo, p.programada, p.observacoes, p.responsavel, p.maquina_id AS maquinaId
      FROM paradas p JOIN maquinas m ON m.id = p.maquina_id LEFT JOIN motivos_parada t ON t.id = p.motivo_id
      WHERE p.origem = ? AND COALESCE(p.fim, p.confirmada_ate) > ?
        -- Interrupções mais curtas que o limite de inatividade contam no tempo parado, mas não pedem motivo.
        AND (p.fim IS NULL OR p.motivo_id IS NOT NULL
          OR (julianday(p.fim) - julianday(p.inicio)) * 86400 >= m.intervalo_inatividade_segundos)
      ORDER BY p.inicio DESC LIMIT 300`),
    parada: banco.prepare('SELECT motivo_id AS motivoId, programada, observacoes, responsavel FROM paradas WHERE id = ?'),
    classificar: banco.prepare('UPDATE paradas SET motivo_id = ?, programada = ?, observacoes = ?, responsavel = ? WHERE id = ?'),
    programadas: banco.prepare(`
      SELECT inicio, COALESCE(fim, confirmada_ate) AS fim FROM paradas
      WHERE maquina_id = ? AND origem = ? AND programada = 1 AND inicio < ? AND COALESCE(fim, confirmada_ate) > ?`),
    paradasEntre: banco.prepare(`
      SELECT p.inicio, COALESCE(p.fim, p.confirmada_ate) AS fim, t.nome AS motivo, p.programada, p.observacoes, p.responsavel,
             m.intervalo_inatividade_segundos AS limite
      FROM paradas p JOIN maquinas m ON m.id = p.maquina_id LEFT JOIN motivos_parada t ON t.id = p.motivo_id
      WHERE p.maquina_id = ? AND p.origem = ? AND p.inicio < ? AND COALESCE(p.fim, p.confirmada_ate) > ? ORDER BY p.inicio`),
    inserirRefugo: banco.prepare(`
      INSERT INTO refugos (maquina_id, origem, referencia, quantidade, motivo, responsavel, lancado_em) VALUES (?, ?, ?, ?, ?, ?, ?)`),
    refugos: banco.prepare(`
      SELECT r.id, m.codigo AS maquina, m.unidade_plural AS unidade, r.referencia, r.quantidade, r.motivo, r.responsavel, r.lancado_em AS lancadoEm
      FROM refugos r JOIN maquinas m ON m.id = r.maquina_id
      WHERE r.origem = ? AND r.referencia > ? AND r.cancelado_em IS NULL ORDER BY r.id DESC LIMIT 200`),
    somaRefugos: banco.prepare(`
      SELECT SUM(quantidade) AS total FROM refugos
      WHERE maquina_id = ? AND origem = ? AND referencia >= ? AND referencia < ? AND cancelado_em IS NULL`),
    cancelarRefugo: banco.prepare('UPDATE refugos SET cancelado_em = ?, cancelado_por = ? WHERE id = ? AND cancelado_em IS NULL'),
  };
  const iso = (ms) => new Date(ms).toISOString();

  return {
    motivos: () => sql.motivos.all(),
    paradas: (origem, desde, agora = new Date()) => sql.paradas.all(origem, desde.toISOString()).map(({ confirmadaAte, ...p }) => {
      const emAndamento = p.fim === null && agora - new Date(confirmadaAte) < RECENTE_MS;
      return { ...p, programada: p.programada === 1, emAndamento, fim: emAndamento ? null : p.fim ?? confirmadaAte };
    }),
    paradasProgramadas: (maquinaId, origem, inicio, fim) =>
      sql.programadas.all(maquinaId, origem, iso(fim), iso(inicio)).map((p) => [Date.parse(p.inicio), Date.parse(p.fim)]),
    paradasEntre: (maquinaId, origem, inicio, fim) => sql.paradasEntre.all(maquinaId, origem, iso(fim), iso(inicio))
      .map((p) => ({ ...p, inicio: Date.parse(p.inicio), fim: Date.parse(p.fim), programada: p.programada === 1 })),
    refugosEntre: (maquinaId, origem, inicio, fim) => sql.somaRefugos.get(maquinaId, origem, iso(inicio), iso(fim)).total,
    refugos: (origem, desde) => sql.refugos.all(origem, desde.toISOString()),

    classificarParada: banco.transaction(({ id, motivoId, programada, observacoes, responsavel }) => {
      const atual = Number.isInteger(id) ? sql.parada.get(id) : undefined;
      if (!atual) throw new ErroDeUso('Parada não encontrada');
      if (!sql.motivos.all().some((m) => m.id === motivoId)) throw new ErroDeUso('Escolha o motivo da parada');
      const nome = texto(responsavel, 'Responsável', { maximo: 60 });
      const nova = { motivoId, programada: Number(programada === true), observacoes: texto(observacoes, 'Observações', { maximo: 500, obrigatorio: false }), responsavel: nome };
      sql.classificar.run(nova.motivoId, nova.programada, nova.observacoes, nome, id);
      cadastro.auditar(nome, 'classificar', 'parada', id, atual, nova);
    }),

    /** janela: { inicio, fim, unidades } do turno escolhido. */
    lancarRefugo: banco.transaction(({ maquinaId, origem, janela, quantidade, motivo, responsavel }, agora = new Date()) => {
      if (!Number.isSafeInteger(quantidade) || quantidade < 0) throw new ErroDeUso('Quantidade: informe um número inteiro, a partir de zero');
      const nome = texto(responsavel, 'Responsável', { maximo: 60 });
      const jaLancado = sql.somaRefugos.get(maquinaId, origem, iso(janela.inicio), iso(janela.fim)).total ?? 0;
      if (jaLancado + quantidade > janela.unidades) {
        throw new ErroDeUso(`O refugo (${jaLancado + quantidade}) não pode ser maior que a produção do turno (${janela.unidades})`);
      }
      const referencia = Math.min(agora.getTime(), janela.fim - 1);
      const { lastInsertRowid } = sql.inserirRefugo.run(maquinaId, origem, iso(referencia), quantidade,
        texto(motivo, 'Motivo', { obrigatorio: false }), nome, agora.toISOString());
      cadastro.auditar(nome, 'lancar', 'refugo', Number(lastInsertRowid), null, { quantidade });
    }),

    cancelarRefugo: banco.transaction(({ id, responsavel }) => {
      const nome = texto(responsavel, 'Responsável', { maximo: 60 });
      if (!Number.isInteger(id) || !sql.cancelarRefugo.run(new Date().toISOString(), nome, id).changes) throw new ErroDeUso('Lançamento não encontrado');
      cadastro.auditar(nome, 'cancelar', 'refugo', id, null, { cancelado: true });
    }),
  };
}
