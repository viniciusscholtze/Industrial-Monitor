import { classificarEstado, ESTADOS, INDISPONIVEL } from './dominio/estado.js';

const INTERVALO_INDICADORES_MS = 10_000;
const texto = (valor) => `"${valor.replace(/[\\"]/g, '\\$&')}"`;
const data = (valor) => (valor ? new Date(valor) : null);

/** Mantém a linha do tempo das máquinas e publica para os painéis os números oficiais. */
export function criarAcompanhamento({ banco, producao, situacoes, indicadores, simulacaoAtiva }) {
  const fonteDaMaquina = banco.prepare(`
    SELECT f.silencio_segundos AS silencioSegundos, m.intervalo_inatividade_segundos AS intervaloInatividade,
           e.funcionando, e.recebida_em AS ultimaLeitura, e.ultimo_pulso_em AS ultimoPulso
    FROM fontes_sinal f JOIN maquinas m ON m.id = f.maquina_id LEFT JOIN estado_fonte e ON e.fonte_id = f.id
    WHERE m.id = ? AND f.origem = ? AND f.ativa = 1 AND f.contando = 1
    ORDER BY e.recebida_em DESC LIMIT 1`);
  const enfileirar = banco.prepare('INSERT INTO fila_influx (origem, linha) VALUES (?, ?)');
  let ultimosIndicadores = -Infinity;

  function lerSinais(maquinaId, origem) {
    const linha = fonteDaMaquina.get(maquinaId, origem);
    return linha ? {
      ...linha, ultimaLeitura: data(linha.ultimaLeitura), ultimoPulso: data(linha.ultimoPulso),
      funcionando: linha.funcionando === null ? null : linha.funcionando === 1,
    } : null;
  }

  function situacao(origem, agora = new Date()) {
    return producao.resumo(origem, agora).map((m) => {
      const sinais = lerSinais(m.id, origem);
      return { ...m, sinais, estado: classificarEstado(sinais, agora, indicadores.inicioDaJornada(m.id, agora)) };
    });
  }

  function linhaIndicadores(m, origem, agora) {
    const { turno, dia, tempos, metas } = indicadores.calcular(m.id, origem, agora);
    const vigente = turno ?? dia;
    const campos = {
      disponibilidade: vigente.disponibilidade.valor, performance: vigente.performance.valor,
      qualidade: vigente.qualidade.valor, oee: vigente.oee.valor,
      meta_dia: metas.dia?.meta, meta_percentual: metas.dia?.percentual, meta_esperado: metas.dia?.esperado, meta_diferenca: metas.dia?.diferenca,
      segundos_funcionando: tempos.funcionando, segundos_parada: tempos.parado,
    };
    const valores = Object.entries(campos).map(([nome, valor]) => `${nome}=${valor ?? INDISPONIVEL}`).join(',');
    const aviso = `${turno ? `Turno ${turno.nome}` : 'Fora de turno'}: ${vigente.oee.motivo ?? vigente.alerta ?? 'indicadores completos'}`;
    return `indicadores,maquina=${m.codigo} ${valores},aviso=${texto(aviso)} ${agora.getTime()}`;
  }

  const publicar = banco.transaction((agora = new Date()) => {
    const comIndicadores = agora - ultimosIndicadores >= INTERVALO_INDICADORES_MS;
    for (const origem of simulacaoAtiva() ? ['real', 'demo'] : ['real']) {
      for (const m of situacao(origem, agora)) {
        if (m.sinais) situacoes.atualizar(m.id, origem, m.estado, m.sinais, agora);
        enfileirar.run(origem, `situacao,maquina=${m.codigo},unidade=${m.unidade} estado=${ESTADOS[m.estado]}i,nome=${texto(m.nome)}`
          + `,total=${m.total}i,hoje=${m.hoje}i,ultimo_minuto=${m.ultimoMinuto}i,ultima_hora=${m.ultimaHora}i ${agora.getTime()}`);
        if (comIndicadores) enfileirar.run(origem, linhaIndicadores(m, origem, agora));
      }
    }
    if (comIndicadores) ultimosIndicadores = agora.getTime();
  });

  return {
    publicar,
    painel: (origem, agora = new Date()) => situacao(origem, agora).map(({ sinais, id, ...m }) => ({ ...m, ...indicadores.calcular(id, origem, agora) })),
  };
}
