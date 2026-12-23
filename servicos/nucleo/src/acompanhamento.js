import { classificarEstado, ESTADOS } from './dominio/estado.js';

const texto = (valor) => `"${valor.replace(/[\\"]/g, '\\$&')}"`;

/** Publica periodicamente, para os painéis, o estado e os números oficiais de cada máquina. */
export function criarAcompanhamento({ banco, producao, simulacaoAtiva }) {
  const fonteDaMaquina = banco.prepare(`
    SELECT f.silencio_segundos AS silencioSegundos, m.intervalo_inatividade_segundos AS intervaloInatividade,
           e.funcionando, e.recebida_em AS ultimaLeitura, e.ultimo_pulso_em AS ultimoPulso
    FROM fontes_sinal f JOIN maquinas m ON m.id = f.maquina_id LEFT JOIN estado_fonte e ON e.fonte_id = f.id
    WHERE m.codigo = ? AND f.origem = ? AND f.ativa = 1
    ORDER BY e.recebida_em DESC LIMIT 1`);
  const enfileirar = banco.prepare('INSERT INTO fila_influx (origem, linha) VALUES (?, ?)');
  const data = (valor) => (valor ? new Date(valor) : null);

  function situacao(origem, agora = new Date()) {
    return producao.resumo(origem, agora).map((m) => {
      const linha = fonteDaMaquina.get(m.codigo, origem);
      const fonte = linha && {
        ...linha, ultimaLeitura: data(linha.ultimaLeitura), ultimoPulso: data(linha.ultimoPulso),
        funcionando: linha.funcionando === null ? null : linha.funcionando === 1,
      };
      return { ...m, estado: classificarEstado(fonte ?? null, agora) };
    });
  }

  const publicar = banco.transaction((agora = new Date()) => {
    for (const origem of simulacaoAtiva() ? ['real', 'demo'] : ['real']) {
      for (const m of situacao(origem, agora)) {
        enfileirar.run(origem, `situacao,maquina=${m.codigo},unidade=${m.unidade} estado=${ESTADOS[m.estado]}i,nome=${texto(m.nome)}`
          + `,total=${m.total}i,hoje=${m.hoje}i,ultimo_minuto=${m.ultimoMinuto}i,ultima_hora=${m.ultimaHora}i ${agora.getTime()}`);
      }
    }
  });

  return { situacao, publicar };
}
