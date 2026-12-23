import { cruzar, duracao, subtrair } from './dominio/intervalos.js';
import { calcularIndicadores } from './dominio/oee.js';
import { ocorrencias } from './dominio/turnos.js';

const DIA_MS = 86_400_000;
const PARADOS = ['desligada', 'ligada_sem_produzir', 'sem_producao'];

/** Reúne turnos, metas, produção e paradas para calcular os indicadores de cada máquina. */
export function criarIndicadores({ banco, cadastro, situacoes, ocorrenciasOperador }) {
  const somaProducao = banco.prepare(`
    SELECT COALESCE(SUM(unidades), 0) AS n FROM producao_minuto WHERE maquina_id = ? AND origem = ? AND minuto >= ? AND minuto < ?`);
  const produzido = (id, origem, inicio, fim) =>
    somaProducao.get(id, origem, new Date(inicio).toISOString(), new Date(fim).toISOString()).n;

  /**
   * Turnos iniciados até agora. Cada um usa o cadastro vigente no seu fim (ou agora, se ainda aberto):
   * mudar metas ou horários não altera turnos encerrados.
   */
  function turnosIniciados(maquinaId, desde, agora) {
    const lista = [];
    const hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
    for (let dia = new Date(desde.getFullYear(), desde.getMonth(), desde.getDate()); dia <= hoje; dia.setDate(dia.getDate() + 1)) {
      const candidatos = cadastro.versoesDeTurnos(maquinaId, dia);
      const validos = candidatos.flatMap(({ turno, desde: de, ate }) => ocorrencias([turno], dia, dia).filter((o) => {
        const referencia = Math.min(agora.getTime(), o.fim);
        return de <= referencia && (ate === null || ate > referencia);
      }));
      lista.push(...validos.filter((o) => o.inicio <= agora.getTime()));
    }
    return lista.sort((a, b) => a.inicio - b.inicio);
  }

  function janela(maquinaId, origem, o, agora) {
    const fim = Math.min(o.fim, agora.getTime());
    return {
      nome: o.turno.nome, inicio: o.inicio, fim: o.fim, periodo: [o.inicio, fim], pausas: o.pausas,
      paradasProgramadas: ocorrenciasOperador.paradasProgramadas(maquinaId, origem, o.inicio, fim),
      eventos: situacoes.eventos(maquinaId, origem, o.inicio, fim),
      unidades: produzido(maquinaId, origem, o.inicio, o.fim),
      refugos: ocorrenciasOperador.refugosEntre(maquinaId, origem, o.inicio, o.fim),
      cicloIdeal: cadastro.parametrosEm(maquinaId, new Date(fim)).cicloIdeal,
    };
  }

  const comparar = (meta, realizado, esperado = null) => (meta === null ? null : {
    meta, realizado, percentual: realizado / meta, esperado, diferenca: esperado === null ? null : realizado - esperado,
  });

  function calcular(maquinaId, origem, agora = new Date()) {
    const inicioDia = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
    const amanha = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1);
    const parametros = cadastro.parametrosEm(maquinaId, agora);
    const recentes = turnosIniciados(maquinaId, new Date(inicioDia.getTime() - DIA_MS / 2), agora);
    const janelasHoje = recentes.filter((o) => o.inicio >= inicioDia.getTime()).map((o) => janela(maquinaId, origem, o, agora));
    const atual = recentes.findLast((o) => o.fim > agora.getTime());
    const janelaAtual = atual && janela(maquinaId, origem, atual, agora);

    // Tempos do dia: dentro do horário programado, se houver turnos; senão, do dia inteiro.
    const eventosHoje = situacoes.eventos(maquinaId, origem, inicioDia.getTime(), agora.getTime());
    const base = janelasHoje.length ? null : [[inicioDia.getTime(), agora.getTime()]];
    const dia = calcularIndicadores(janelasHoje);
    const somar = (estados) => Math.round(duracao(cruzar(base ?? [], eventosHoje.filter((e) => estados.includes(e.estado)).map((e) => [e.inicio, e.fim]))) / 1000);
    const tempos = base ? { funcionando: somar(['produzindo']), parado: somar(PARADOS) } : { funcionando: dia.segundos.funcionando, parado: dia.segundos.parado };

    // O esperado até agora acompanha o tempo programado do dia, já sem as pausas.
    const programadoDoDia = ocorrencias(cadastro.turnosEm(maquinaId, agora), inicioDia, inicioDia)
      .flatMap((o) => subtrair([[o.inicio, o.fim]], o.pausas));
    const total = duracao(programadoDoDia);
    const decorrido = duracao(cruzar(programadoDoDia, [[inicioDia.getTime(), agora.getTime()]]));
    const fracao = total ? decorrido / total : null;
    const produzidoHoje = produzido(maquinaId, origem, inicioDia.getTime(), amanha.getTime());

    return {
      turno: janelaAtual ? { nome: janelaAtual.nome, inicio: janelaAtual.inicio, fim: janelaAtual.fim, ...calcularIndicadores([janelaAtual]) } : null,
      dia, tempos,
      metas: {
        dia: comparar(parametros.metaDia, produzidoHoje, parametros.metaDia !== null && fracao !== null ? Math.round(parametros.metaDia * fracao) : null),
        turno: janelaAtual ? comparar(parametros.metaTurno, janelaAtual.unidades) : null,
        hora: comparar(parametros.metaHora, produzido(maquinaId, origem, agora.getTime() - 3_600_000, agora.getTime())),
      },
    };
  }

  return {
    calcular,
    /** Turnos dos últimos dias, para o operador escolher onde lançar o refugo. */
    turnosRecentes(maquinaId, origem, dias, agora = new Date()) {
      return turnosIniciados(maquinaId, new Date(agora.getTime() - dias * DIA_MS), agora).reverse().map((o) => ({
        nome: o.turno.nome, inicio: o.inicio, fim: o.fim,
        unidades: produzido(maquinaId, origem, o.inicio, o.fim),
        refugos: ocorrenciasOperador.refugosEntre(maquinaId, origem, o.inicio, o.fim),
      }));
    },
  };
}
