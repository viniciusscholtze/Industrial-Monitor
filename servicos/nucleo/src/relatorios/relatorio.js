import { cruzar, duracao } from '../dominio/intervalos.js';
import { calcularIndicadores } from '../dominio/oee.js';
import { ErroDeUso } from '../erros.js';
import { inicioDoDia } from '../indicadores.js';

const MAXIMO_DIAS = 400;
const DATA = /^(\d{4})-(\d{2})-(\d{2})$/;
const AGRUPAMENTOS = ['turno', 'dia', 'semana', 'mes'];

export const COLUNAS = [
  { id: 'periodo', titulo: 'Período', tipo: 'texto' },
  { id: 'unidades', titulo: 'Produção', tipo: 'numero' },
  { id: 'meta', titulo: 'Meta', tipo: 'numero' },
  { id: 'metaPercentual', titulo: 'Meta atingida', tipo: 'percentual' },
  { id: 'diferenca', titulo: 'Diferença', tipo: 'numero' },
  { id: 'refugos', titulo: 'Refugos', tipo: 'numero' },
  { id: 'disponibilidade', titulo: 'Disponibilidade', tipo: 'percentual' },
  { id: 'performance', titulo: 'Performance', tipo: 'percentual' },
  { id: 'qualidade', titulo: 'Qualidade', tipo: 'percentual' },
  { id: 'oee', titulo: 'OEE', tipo: 'percentual' },
  { id: 'espera', titulo: 'Espera inicial', tipo: 'duracao' },
  { id: 'programado', titulo: 'Tempo programado', tipo: 'duracao' },
  { id: 'funcionando', titulo: 'Funcionando', tipo: 'duracao' },
  { id: 'parado', titulo: 'Parada', tipo: 'duracao' },
  { id: 'semDados', titulo: 'Sem dados', tipo: 'duracao' },
  { id: 'observacao', titulo: 'Observação', tipo: 'texto' },
];

const doisDigitos = (n) => String(n).padStart(2, '0');
const diaMes = (d) => `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)}`;
const dataCurta = (d) => `${diaMes(d)}/${d.getFullYear()}`;
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

function lerData(valor, nome) {
  const [, ano, mes, dia] = DATA.exec(valor ?? '') ?? [];
  const data = new Date(Number(ano), Number(mes) - 1, Number(dia));
  if (!ano || data.getMonth() !== Number(mes) - 1) throw new ErroDeUso(`Informe a data ${nome}`);
  return data;
}

/** Lê e confere os filtros recebidos da tela. */
export function lerFiltros(parametros) {
  const de = lerData(parametros.get('de'), 'inicial');
  const ate = lerData(parametros.get('ate'), 'final');
  if (ate < de) throw new ErroDeUso('A data final é anterior à inicial');
  if ((ate - de) / 86_400_000 > MAXIMO_DIAS) throw new ErroDeUso(`Escolha um período de até ${MAXIMO_DIAS} dias`);
  const agrupar = parametros.get('agrupar') ?? 'dia';
  if (!AGRUPAMENTOS.includes(agrupar)) throw new ErroDeUso('Agrupamento inválido');
  const origem = parametros.get('origem') ?? 'real';
  if (!['real', 'demo'].includes(origem)) throw new ErroDeUso('origem deve ser real ou demo');

  const coluna = parametros.get('coluna') || null;
  if (coluna && !COLUNAS.some((c) => c.id === coluna && c.tipo !== 'texto')) throw new ErroDeUso('Filtro inválido');
  const limite = (nome) => {
    const valor = parametros.get(nome);
    if (!valor) return null;
    if (!Number.isFinite(Number(valor))) throw new ErroDeUso('Informe um número no filtro');
    return Number(valor);
  };
  return {
    de, ate, agrupar, origem, maquina: parametros.get('maquina') || null, turno: parametros.get('turno') || null,
    coluna, minimo: limite('minimo'), maximo: limite('maximo'),
  };
}

export function criarRelatorios({ cadastro, indicadores, ocorrenciasOperador }) {
  /** Junta dias (ou um turno) numa linha. Percentuais são recalculados a partir das somas, nunca pela média. */
  function criarLinha(periodo, partes, janelas, agora) {
    const calculo = calcularIndicadores(janelas);
    const somar = (campo) => partes.reduce((soma, p) => soma + p.tempos[campo], 0);
    const comMeta = partes.filter((p) => p.meta !== null);
    const meta = comMeta.length ? comMeta.reduce((soma, p) => soma + p.meta, 0) : null;
    const realizado = comMeta.reduce((soma, p) => soma + p.unidades, 0);
    const emAndamento = janelas.some((j) => j.fim > agora.getTime());
    return {
      periodo, unidades: partes.reduce((soma, p) => soma + p.unidades, 0),
      meta, metaPercentual: meta === null ? null : realizado / meta, diferenca: meta === null ? null : realizado - meta,
      refugos: janelas.some((j) => j.refugos !== null) ? calculo.refugos : null,
      disponibilidade: calculo.disponibilidade.valor, performance: calculo.performance.valor,
      qualidade: calculo.qualidade.valor, oee: calculo.oee.valor,
      espera: somar('espera'), programado: somar('programado'), funcionando: somar('funcionando'), parado: somar('parado'), semDados: somar('semDados'),
      observacao: [emAndamento ? 'Em andamento' : null, calculo.oee.motivo ? `OEE indisponível: ${calculo.oee.motivo}` : calculo.alerta].filter(Boolean).join('. '),
    };
  }

  const vazia = (l) => !l.unidades && !l.programado && !l.funcionando && !l.parado && !l.espera;

  function agruparDias(dias, { agrupar, ate }, agora) {
    if (agrupar === 'turno') {
      return dias.flatMap((d) => d.janelas.map((j) => criarLinha(`${dataCurta(new Date(j.inicio))} ${j.nome}`,
        [{ unidades: j.unidades, meta: j.meta, tempos: calcularIndicadores([j]).segundos }], [j], agora)));
    }
    const grupos = new Map();
    for (const d of dias) {
      const data = new Date(d.inicio);
      const inicio = agrupar === 'dia' ? data : agrupar === 'semana' ? inicioDoDia(data, -((data.getDay() + 6) % 7)) : new Date(data.getFullYear(), data.getMonth(), 1);
      if (!grupos.has(inicio.getTime())) grupos.set(inicio.getTime(), []);
      grupos.get(inicio.getTime()).push(d);
    }
    return [...grupos.values()].map((grupo) => {
      const primeiro = new Date(grupo[0].inicio);
      const domingo = inicioDoDia(primeiro, (7 - primeiro.getDay()) % 7);
      const nome = agrupar === 'dia' ? `${dataCurta(primeiro)} (${SEMANA[primeiro.getDay()]})`
        : agrupar === 'semana' ? `${diaMes(primeiro)} a ${dataCurta(domingo < ate ? domingo : ate)}`
          : `${MESES[primeiro.getMonth()]} de ${primeiro.getFullYear()}`;
      return criarLinha(nome, grupo, grupo.flatMap((d) => d.janelas), agora);
    }).filter((l) => !vazia(l));
  }

  /** Só o tempo dentro do horário de trabalho conta. */
  function listarParadas(maquinaId, dias, { origem, de, ate }) {
    const base = dias.flatMap((d) => d.base);
    // Um turno noturno pode terminar no dia seguinte ao fim do período.
    return ocorrenciasOperador.paradasEntre(maquinaId, origem, de.getTime(), inicioDoDia(ate, 2).getTime())
      .map(({ limite, ...p }) => {
        const segundos = Math.round(duracao(cruzar([[p.inicio, p.fim]], base)) / 1000);
        const curta = p.motivo === null && (p.fim - p.inicio) / 1000 < limite;
        return { ...p, segundos, motivo: p.motivo ?? (curta ? 'Interrupções curtas' : 'Sem motivo informado') };
      }).filter((p) => p.segundos > 0);
  }

  function somarMotivos(paradas) {
    const motivos = new Map();
    for (const { motivo, programada, segundos } of paradas) {
      const chave = `${motivo}|${programada}`;
      const m = motivos.get(chave) ?? { motivo, programada, quantidade: 0, segundos: 0 };
      m.quantidade += 1;
      m.segundos += segundos;
      motivos.set(chave, m);
    }
    return [...motivos.values()].sort((a, b) => b.segundos - a.segundos);
  }

  return function gerar(filtros, agora = new Date()) {
    const { de, ate, agrupar, origem, maquina, turno, coluna, minimo, maximo } = filtros;
    const escolhidas = maquina ? [cadastro.exigirMaquina(maquina)] : cadastro.maquinasAtivas();
    const fator = COLUNAS.find((c) => c.id === coluna)?.tipo === 'percentual' ? 0.01 : COLUNAS.find((c) => c.id === coluna)?.tipo === 'duracao' ? 60 : 1;
    const passa = (l) => !coluna || (minimo === null && maximo === null)
      || (l[coluna] !== null && (minimo === null || l[coluna] >= minimo * fator) && (maximo === null || l[coluna] <= maximo * fator));

    return {
      origem, agrupar, turno, de: dataCurta(de), ate: dataCurta(ate), geradoEm: agora.toISOString(), colunas: COLUNAS,
      maquinas: escolhidas.map((m) => {
        const dias = [];
        for (let dia = de; dia <= ate && dia <= agora; dia = inicioDoDia(dia, 1)) dias.push(indicadores.resumirDia(m.id, origem, dia, agora, turno));
        const linhas = agruparDias(dias, filtros, agora);
        const paradas = listarParadas(m.id, dias, filtros);
        return {
          codigo: m.codigo, nome: m.nome, unidade: m.unidade_plural,
          linhas: linhas.filter(passa), linhasSemFiltro: linhas.length,
          total: criarLinha('Total do período', dias, dias.flatMap((d) => d.janelas), agora),
          motivos: somarMotivos(paradas), paradas,
        };
      }),
    };
  };
}
