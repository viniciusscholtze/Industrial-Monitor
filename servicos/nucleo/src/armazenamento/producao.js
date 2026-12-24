import { avaliarLeitura } from '../dominio/contagem.js';

const DIAS_DE_LEITURAS = 7;

/** Contagem oficial: leitura, total e fila do InfluxDB são gravados juntos ou não são gravados. */
export function criarProducao(banco, registrarEvento) {
  const sql = {
    fonte: banco.prepare(`
      SELECT f.id, f.origem, f.maquina_id AS maquinaId, f.modulo_contador AS moduloContador,
             f.zera_ao_reiniciar AS zeraAoReiniciar, f.limite_unidades_minuto AS limiteUnidadesMinuto,
             f.silencio_segundos AS silencioSegundos, m.codigo, m.unidade_singular AS unidade, m.unidade_plural AS unidadePlural
      FROM fontes_sinal f JOIN maquinas m ON m.id = f.maquina_id
      WHERE f.identificador = ? AND f.ativa = 1 AND f.contando = 1 AND m.ativa = 1 AND m.monitoramento_ativo = 1`),
    estado: banco.prepare('SELECT * FROM estado_fonte WHERE fonte_id = ?'),
    inicializacaoConhecida: banco.prepare('SELECT 1 FROM inicializacoes_fonte WHERE fonte_id = ? AND inicializacao = ?'),
    gravarLeitura: banco.prepare(`
      INSERT OR IGNORE INTO leituras
        (fonte_id, inicializacao, sequencia, contador, incremento, funcionando, situacao, horario, recebida_em)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    gravarEstado: banco.prepare(`
      INSERT INTO estado_fonte
        (fonte_id, inicializacao, sequencia, contador, funcionando, horario, recebida_em, ultimo_pulso_em)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT DO UPDATE SET inicializacao = excluded.inicializacao, sequencia = excluded.sequencia,
        contador = excluded.contador, funcionando = excluded.funcionando,
        horario = excluded.horario, recebida_em = excluded.recebida_em,
        ultimo_pulso_em = COALESCE(excluded.ultimo_pulso_em, ultimo_pulso_em)`),
    somarInicializacao: banco.prepare(`
      INSERT INTO inicializacoes_fonte VALUES (?, ?, ?)
      ON CONFLICT DO UPDATE SET unidades = unidades + excluded.unidades`),
    somarTotal: banco.prepare(`
      INSERT INTO contadores VALUES (?, ?, ?)
      ON CONFLICT DO UPDATE SET total = total + excluded.total RETURNING total`),
    somarMinuto: banco.prepare(`
      INSERT INTO producao_minuto VALUES (?, ?, ?, ?, ?)
      ON CONFLICT DO UPDATE SET unidades = unidades + excluded.unidades, recuperadas = recuperadas + excluded.recuperadas
      RETURNING unidades, recuperadas`),
    enfileirar: banco.prepare('INSERT INTO fila_influx (origem, linha) VALUES (?, ?)'),
    limpar: banco.prepare('DELETE FROM leituras WHERE recebida_em < ?'),
    resumo: banco.prepare(`
      SELECT m.id, m.codigo, m.nome, m.unidade_plural AS unidade, COALESCE(c.total, 0) AS total,
        (SELECT COALESCE(SUM(unidades), 0) FROM producao_minuto p
          WHERE p.maquina_id = m.id AND p.origem = @origem AND p.minuto >= @inicioDia) AS hoje,
        (SELECT COALESCE(SUM(l.incremento), 0) FROM leituras l JOIN fontes_sinal f ON f.id = l.fonte_id
          WHERE f.maquina_id = m.id AND f.origem = @origem AND l.horario > @umMinutoAtras) AS ultimoMinuto,
        (SELECT COALESCE(SUM(l.incremento), 0) FROM leituras l JOIN fontes_sinal f ON f.id = l.fonte_id
          WHERE f.maquina_id = m.id AND f.origem = @origem AND l.horario > @umaHoraAtras) AS ultimaHora,
        (SELECT MAX(e.recebida_em) FROM estado_fonte e JOIN fontes_sinal f ON f.id = e.fonte_id
          WHERE f.maquina_id = m.id AND f.origem = @origem) AS ultimaLeitura
      FROM maquinas m LEFT JOIN contadores c ON c.maquina_id = m.id AND c.origem = @origem
      WHERE m.ativa = 1 AND m.monitoramento_ativo = 1 ORDER BY m.codigo`),
    porSessao: banco.prepare(`
      SELECT COALESCE(SUM(i.unidades), 0) AS unidades
      FROM inicializacoes_fonte i JOIN fontes_sinal f ON f.id = i.fonte_id
      WHERE f.identificador = ? AND substr(i.inicializacao, 1, length(?)) = ?`),
  };

  const registrarLeitura = banco.transaction((origem, codigo, leitura) => {
    const fonte = sql.fonte.get(leitura.fonte);
    if (!fonte || fonte.origem !== origem || fonte.codigo !== codigo) {
      throw new Error(`fonte "${leitura.fonte}" não cadastrada ou inativa para ${codigo} (${origem})`);
    }
    if (fonte.moduloContador !== null && leitura.contador >= fonte.moduloContador) {
      throw new Error(`contador ${leitura.contador} acima do limite do módulo`);
    }
    fonte.zeraAoReiniciar = fonte.zeraAoReiniciar === 1;

    const estado = sql.estado.get(fonte.id);
    const anterior = estado && { ...estado, horario: new Date(estado.horario) };
    if (anterior && anterior.inicializacao !== leitura.inicializacao
      && sql.inicializacaoConhecida.get(fonte.id, leitura.inicializacao)) {
      return { situacao: 'repetida', incremento: 0 };
    }
    const resultado = avaliarLeitura(anterior ?? null, leitura, fonte);
    if (resultado.situacao === 'repetida') return resultado;

    const { inicializacao, sequencia, contador } = leitura;
    const { situacao, incremento, aviso } = resultado;
    const funcionando = leitura.funcionando === null ? null : Number(leitura.funcionando);
    const horario = leitura.horario.toISOString();
    const recebidaEm = leitura.recebidaEm.toISOString();
    const gravada = sql.gravarLeitura.run(
      fonte.id, inicializacao, sequencia, contador, incremento, funcionando, situacao, horario, recebidaEm).changes;
    if (!gravada) return { situacao: 'repetida', incremento: 0 };
    if (aviso) registrarEvento('aviso', codigo, aviso, { fonte: leitura.fonte, sequencia, contador });
    if (situacao === 'suspeita') return resultado;

    sql.gravarEstado.run(fonte.id, inicializacao, sequencia, contador, funcionando, horario, recebidaEm,
      incremento > 0 ? recebidaEm : null);
    sql.somarInicializacao.run(fonte.id, inicializacao, incremento);
    const { total } = sql.somarTotal.get(fonte.maquinaId, origem, incremento);
    if (incremento > 0) {
      const minuto = `${horario.slice(0, 16)}:00.000Z`;
      const parcial = sql.somarMinuto.get(fonte.maquinaId, origem, minuto, incremento, situacao === 'recuperada' ? incremento : 0);
      // Leva o total do minuto, não a diferença: cada envio substitui o anterior e reenviar não duplica.
      sql.enfileirar.run(origem, `producao_minuto,maquina=${codigo},unidade=${fonte.unidadePlural} `
        + `unidades=${parcial.unidades}i,recuperadas=${parcial.recuperadas}i ${Date.parse(minuto)}`);
    }
    const ligada = funcionando === null ? '' : `,funcionando=${funcionando}i`;
    sql.enfileirar.run(origem,
      `producao,maquina=${codigo},unidade=${fonte.unidade} incremento=${incremento}i,acumulado=${total}i${ligada} ${leitura.horario.getTime()}`);
    return { ...resultado, total };
  }).immediate;

  return {
    registrarLeitura,
    resumo(origem, agora = new Date()) {
      const inicioDia = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
      return sql.resumo.all({
        origem, inicioDia: inicioDia.toISOString(),
        umMinutoAtras: new Date(agora - 60_000).toISOString(), umaHoraAtras: new Date(agora - 3_600_000).toISOString(),
      });
    },
    unidadesDaSessao: (fonte, sessao) => sql.porSessao.get(fonte, `${sessao}-`, `${sessao}-`).unidades,
    limparLeiturasAntigas: (agora = new Date()) =>
      sql.limpar.run(new Date(agora - DIAS_DE_LEITURAS * 86_400_000).toISOString()).changes,
  };
}
