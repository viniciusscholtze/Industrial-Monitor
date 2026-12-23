import { cruzar, duracao, subtrair } from './dominio/intervalos.js';
import { calcularIndicadores } from './dominio/oee.js';
import { ocorrencias } from './dominio/turnos.js';

const DIA_MS = 86_400_000;
const PARADOS = ['desligada', 'ligada_sem_produzir', 'sem_producao'];
export const inicioDoDia = (data, dias = 0) => new Date(data.getFullYear(), data.getMonth(), data.getDate() + dias);

/** Reúne turnos, metas, produção e paradas para calcular os indicadores de cada máquina. */
export function criarIndicadores({ banco, cadastro, situacoes, ocorrenciasOperador }) {
  const somaProducao = banco.prepare(`
    SELECT COALESCE(SUM(unidades), 0) AS n FROM producao_minuto WHERE maquina_id = ? AND origem = ? AND minuto >= ? AND minuto < ?`);
  const produzido = (id, origem, inicio, fim) =>
    somaProducao.get(id, origem, new Date(inicio).toISOString(), new Date(fim).toISOString()).n;

  /**
   * Turnos que começam no dia, inclusive os que ainda não começaram. Cada um usa o cadastro vigente no
   * seu fim (ou agora, se ainda aberto): mudar metas ou horários não altera turnos encerrados.
   */
  function turnosDoDia(maquinaId, dia, agora) {
    return cadastro.versoesDeTurnos(maquinaId, dia).flatMap(({ turno, desde, ate }) => ocorrencias([turno], dia, dia).filter((o) => {
      const referencia = Math.min(agora.getTime(), o.fim);
      return desde <= referencia && (ate === null || ate > referencia);
    })).sort((a, b) => a.inicio - b.inicio);
  }

  function turnosIniciados(maquinaId, desde, agora) {
    const lista = [];
    for (let dia = inicioDoDia(desde); dia <= agora; dia = inicioDoDia(dia, 1)) lista.push(...turnosDoDia(maquinaId, dia, agora));
    return lista.filter((o) => o.inicio <= agora.getTime());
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
      meta: cadastro.parametrosEm(maquinaId, new Date(fim)).metaTurno,
    };
  }

  /**
   * Produção, meta, tempos e turnos de um dia. Com nomeTurno, considera só esse turno.
   * base: intervalos em que uma parada conta (turnos sem as pausas, ou o dia inteiro se não há turnos cadastrados).
   */
  function resumirDia(maquinaId, origem, inicio, agora, nomeTurno = null) {
    const fim = Math.min(inicioDoDia(inicio, 1).getTime(), agora.getTime());
    const previstos = turnosDoDia(maquinaId, inicio, agora).filter((o) => nomeTurno === null || o.turno.nome === nomeTurno);
    const janelas = previstos.filter((o) => o.inicio <= agora.getTime()).map((o) => janela(maquinaId, origem, o, agora));
    const semCadastro = nomeTurno === null && !previstos.length && cadastro.turnosEm(maquinaId, new Date(fim)).length === 0;
    const base = semCadastro ? [[inicio.getTime(), fim]] : janelas.flatMap((j) => subtrair([j.periodo], j.pausas));

    let tempos;
    if (semCadastro) {
      const eventos = situacoes.eventos(maquinaId, origem, inicio.getTime(), fim);
      const somar = (estados) => Math.round(duracao(cruzar(base, eventos.filter((e) => estados.includes(e.estado)).map((e) => [e.inicio, e.fim]))) / 1000);
      tempos = { programado: 0, funcionando: somar(['produzindo']), parado: somar(PARADOS), semDados: 0 };
    } else tempos = calcularIndicadores(janelas).segundos;

    const unidades = nomeTurno === null ? produzido(maquinaId, origem, inicio.getTime(), inicioDoDia(inicio, 1).getTime())
      : janelas.reduce((soma, j) => soma + j.unidades, 0);
    let meta = null;
    if (nomeTurno !== null) meta = janelas.length && janelas.every((j) => j.meta !== null) ? janelas.reduce((soma, j) => soma + j.meta, 0) : null;
    // A meta diária só vale nos dias com turno previsto ou, sem turnos cadastrados, nos dias com produção.
    else if (previstos.length || (semCadastro && unidades > 0)) meta = cadastro.parametrosEm(maquinaId, new Date(fim)).metaDia;
    return { inicio: inicio.getTime(), janelas, base, tempos, unidades, meta };
  }

  const comparar = (meta, realizado, esperado = null) => (meta === null ? null : {
    meta, realizado, percentual: realizado / meta, esperado, diferenca: esperado === null ? null : realizado - esperado,
  });

  function calcular(maquinaId, origem, agora = new Date()) {
    const inicioDia = inicioDoDia(agora);
    const parametros = cadastro.parametrosEm(maquinaId, agora);
    const hoje = resumirDia(maquinaId, origem, inicioDia, agora);
    const atual = turnosIniciados(maquinaId, inicioDoDia(agora, -1), agora).findLast((o) => o.fim > agora.getTime());
    const janelaAtual = atual && janela(maquinaId, origem, atual, agora);

    // O esperado até agora acompanha o tempo programado do dia, já sem as pausas.
    const programadoDoDia = ocorrencias(cadastro.turnosEm(maquinaId, agora), inicioDia, inicioDia)
      .flatMap((o) => subtrair([[o.inicio, o.fim]], o.pausas));
    const total = duracao(programadoDoDia);
    const decorrido = duracao(cruzar(programadoDoDia, [[inicioDia.getTime(), agora.getTime()]]));
    const fracao = total ? decorrido / total : null;

    return {
      turno: janelaAtual ? { nome: janelaAtual.nome, inicio: janelaAtual.inicio, fim: janelaAtual.fim, ...calcularIndicadores([janelaAtual]) } : null,
      dia: calcularIndicadores(hoje.janelas), tempos: { funcionando: hoje.tempos.funcionando, parado: hoje.tempos.parado },
      metas: {
        dia: comparar(parametros.metaDia, hoje.unidades, parametros.metaDia !== null && fracao !== null ? Math.round(parametros.metaDia * fracao) : null),
        turno: janelaAtual ? comparar(parametros.metaTurno, janelaAtual.unidades) : null,
        hora: comparar(parametros.metaHora, produzido(maquinaId, origem, agora.getTime() - 3_600_000, agora.getTime())),
      },
    };
  }

  return {
    calcular,
    resumirDia,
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
