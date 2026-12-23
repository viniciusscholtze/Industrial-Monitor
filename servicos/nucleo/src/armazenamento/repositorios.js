export function criarRepositorios(banco) {
  const listar = banco.prepare(`
    SELECT codigo, nome, descricao, tipo,
           unidade_singular AS unidadeSingular, unidade_plural AS unidadePlural,
           monitoramento_ativo AS monitoramentoAtivo
    FROM maquinas WHERE ativa = 1 ORDER BY codigo`);
  const registrar = banco.prepare(
    'INSERT INTO eventos_sistema (nivel, origem, mensagem, detalhes) VALUES (?, ?, ?, ?)');

  return {
    listarMaquinas: () =>
      listar.all().map((m) => ({ ...m, monitoramentoAtivo: m.monitoramentoAtivo === 1 })),
    registrarEvento: (nivel, origem, mensagem, detalhes = null) =>
      registrar.run(nivel, origem, mensagem, detalhes && JSON.stringify(detalhes)),
  };
}
