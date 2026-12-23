/** Modelos dos painéis do Grafana. Após alterar, execute: npm run paineis */

const AZUL = '#257de0';
const ESTADOS = {
  0: ['Desligada', '#6f7c88'],
  1: ['Ligada sem produzir', '#f2a600'],
  2: ['Produzindo', '#008a17'],
  3: ['Sem produção', '#f2a600'],
  4: ['Sem comunicação', '#6b3fa0'],
  5: ['Sem sensor instalado', '#9aa5b1'],
};
const ORIGENS = {
  real: { fonte: 'im-real', nome: '', etiqueta: 'producao-real' },
  demo: { fonte: 'im-demo', nome: 'DEMONSTRAÇÃO: ', etiqueta: 'demonstracao' },
};
// O Brasil não adota horário de verão; o deslocamento fixo dispensa a base de fusos no Windows.
const FUSO = 'import "timezone"\noption location = timezone.fixed(offset: -3h)\n';

// O InfluxDB inicia semanas na quinta-feira; quatro dias de deslocamento levam o início à segunda.
const deslocamentoDa = (janela) => `if "${janela}" == "1w" then 4d else 0d`;

const DE_CADA_MAQUINA = '|> filter(fn: (r) => r.maquina == "${maquina}")';
const situacaoAtual = (campo, filtro = DE_CADA_MAQUINA) => `from(bucket: v.defaultBucket)
  |> range(start: -20s)
  |> filter(fn: (r) => r._measurement == "situacao" and r._field == "${campo}")
  ${filtro}
  |> last()`;

const mapaEstados = [{
  type: 'value',
  options: Object.fromEntries(Object.entries(ESTADOS).map(([codigo, [text, color]], index) => [codigo, { text, color, index }])),
}];
const posicao = (x, y, w, h) => ({ x, y, w, h });
const porMaquina = { repeat: 'maquina', repeatDirection: 'h', maxPerRow: 2 };

function criarPainel(origem, dados) {
  const { consultas = [], ...resto } = dados;
  const datasource = { type: 'influxdb', uid: ORIGENS[origem].fonte };
  return {
    datasource,
    targets: consultas.map((query, i) => ({ refId: 'ABCDEFGH'[i], datasource, query })),
    ...resto,
  };
}

const numeros = (titulo, gridPos, campos, extra = {}) => ({
  type: 'stat', title: titulo, gridPos,
  consultas: campos.map(([campo]) => situacaoAtual(campo)),
  fieldConfig: {
    defaults: { decimals: 0, unit: 'locale', noValue: '–', color: { mode: 'fixed', fixedColor: 'text' } },
    overrides: campos.map(([, nome], i) => ({
      matcher: { id: 'byFrameRefID', options: 'ABCDEFGH'[i] }, properties: [{ id: 'displayName', value: nome }],
    })),
  },
  options: {
    reduceOptions: { calcs: ['lastNotNull'], fields: '', values: false },
    textMode: 'value_and_name', colorMode: 'value', graphMode: 'none', justifyMode: 'center', orientation: 'vertical', wideLayout: false,
  },
  ...extra,
});

const barras = (titulo, gridPos, consulta, extra = {}) => ({
  type: 'timeseries', title: titulo, gridPos, consultas: [consulta],
  fieldConfig: {
    defaults: {
      displayName: 'Unidades', decimals: 0, unit: 'locale', min: 0, noValue: 'Sem produção registrada no período',
      color: { mode: 'fixed', fixedColor: AZUL },
      custom: { drawStyle: 'bars', barAlignment: 1, barWidthFactor: 0.8, fillOpacity: 100, lineWidth: 0, showPoints: 'never', axisSoftMin: 0 },
    },
    overrides: [],
  },
  options: { legend: { showLegend: false, displayMode: 'hidden', placement: 'bottom', calcs: [] }, tooltip: { mode: 'single', sort: 'none' } },
  ...extra,
});

const producaoPorPeriodo = (janela, inicio = 'v.timeRangeStart') => `${FUSO}from(bucket: v.defaultBucket)
  |> range(start: ${inicio}, stop: v.timeRangeStop)
  |> filter(fn: (r) => r._measurement == "producao_minuto" and r._field == "unidades")
  ${DE_CADA_MAQUINA}
  |> group()
  |> aggregateWindow(every: ${janela}, offset: ${deslocamentoDa(janela)}, fn: sum, createEmpty: true, timeSrc: "_start")
  |> fill(value: 0)
  |> keep(columns: ["_time", "_value"])`;

const faixaDemo = {
  type: 'text', title: '', transparent: true, gridPos: posicao(0, 0, 24, 2),
  options: {
    mode: 'html',
    content: '<div style="background:#f5b400;color:#2a1f00;text-align:center;font-weight:700;font-size:18px;padding:10px">DADOS DE DEMONSTRAÇÃO: esta produção é simulada, não vem das máquinas</div>',
  },
};

function montar(origem, { uid, titulo, periodo, atualizacao, variaveis = [], paineis }) {
  const { fonte, nome, etiqueta } = ORIGENS[origem];
  const deslocamento = origem === 'demo' ? 2 : 0;
  const deslocados = paineis.map((p) => ({ ...p, gridPos: { ...p.gridPos, y: p.gridPos.y + deslocamento } }));
  // Devolve "M01|M01 · Nome": a expressão regular separa o código (valor) do texto mostrado.
  const consultaMaquinas = `from(bucket: v.defaultBucket)
  |> range(start: -10y)
  |> filter(fn: (r) => r._measurement == "situacao" and r._field == "nome")
  |> last()
  |> group()
  |> map(fn: (r) => ({_value: r.maquina + "|" + r.maquina + " · " + r._value}))`;
  return {
    uid: `im-${origem}-${uid}`, title: `${nome}${titulo}`, tags: ['industrial-monitor', etiqueta],
    schemaVersion: 41, version: 1, editable: false, graphTooltip: 0, timezone: 'America/Sao_Paulo', weekStart: 'monday',
    time: { from: periodo[0], to: periodo[1] }, refresh: atualizacao,
    timepicker: { refresh_intervals: ['5s', '30s', '1m', '5m'] },
    links: [{ type: 'dashboards', title: 'Painéis', tags: [etiqueta], asDropdown: false, includeVars: false, keepTime: false, targetBlank: false }],
    annotations: { list: [] },
    templating: {
      list: [{
        name: 'maquina', label: 'Máquina', type: 'query', datasource: { type: 'influxdb', uid: fonte },
        query: { query: consultaMaquinas, refId: 'maquinas' }, definition: 'Máquinas', regex: '/^(?<value>[^|]+)\\|(?<text>.+)$/',
        refresh: 1, sort: 1, multi: true, includeAll: true, current: { text: ['All'], value: ['$__all'] }, options: [],
      }, ...variaveis],
    },
    panels: [...(origem === 'demo' ? [faixaDemo] : []), ...deslocados]
      .map((p, i) => ({ id: i + 1, ...criarPainel(origem, p) })),
  };
}

const visaoGeral = (origem) => montar(origem, {
  uid: 'geral', titulo: 'Visão geral', periodo: ['now/d', 'now'], atualizacao: '5s',
  paineis: [
    {
      type: 'stat', title: 'Produção de hoje por unidade', gridPos: posicao(0, 0, 9, 4),
      consultas: [`${situacaoAtual('hoje', '')}
  |> group(columns: ["unidade"])
  |> sum()`],
      fieldConfig: { defaults: { displayName: '${__field.labels.unidade}', decimals: 0, unit: 'locale', noValue: 'Sistema sem dados', color: { mode: 'fixed', fixedColor: 'text' } }, overrides: [] },
      options: { reduceOptions: { calcs: ['lastNotNull'], fields: '', values: false }, textMode: 'value_and_name', colorMode: 'value', graphMode: 'none', justifyMode: 'center', orientation: 'vertical', wideLayout: false },
    },
    ...[['Máquinas produzindo', 9, 'r._value == 2'], ['Máquinas sem produzir', 14, 'r._value == 0 or r._value == 1 or r._value == 3'], ['Máquinas sem sinal', 19, 'r._value >= 4']]
      .map(([title, x, condicao]) => ({
        type: 'stat', title, gridPos: posicao(x, 0, 5, 4),
        consultas: [`${situacaoAtual('estado', '')}
  |> group()
  |> map(fn: (r) => ({_value: if ${condicao} then 1 else 0, _time: r._time}))
  |> toInt()
  |> sum()`],
        fieldConfig: { defaults: { displayName: title, decimals: 0, noValue: '–', color: { mode: 'fixed', fixedColor: 'text' } }, overrides: [] },
        options: { reduceOptions: { calcs: ['lastNotNull'], fields: '', values: false }, textMode: 'value', colorMode: 'value', graphMode: 'none', justifyMode: 'center', orientation: 'auto' },
      })),
    {
      type: 'stat', title: '${maquina:text}', gridPos: posicao(0, 4, 12, 3), ...porMaquina,
      consultas: [situacaoAtual('estado')],
      fieldConfig: { defaults: { displayName: 'Situação', mappings: mapaEstados, noValue: 'Sistema sem dados', color: { mode: 'fixed', fixedColor: '#6f7c88' } }, overrides: [] },
      options: { reduceOptions: { calcs: ['lastNotNull'], fields: '', values: false }, textMode: 'value', colorMode: 'background_solid', graphMode: 'none', justifyMode: 'center', orientation: 'auto', wideLayout: false },
    },
    numeros('${maquina:text}: produção', posicao(0, 7, 12, 5),
      [['hoje', 'Hoje'], ['ultimo_minuto', 'Último minuto'], ['ultima_hora', 'Última hora'], ['total', 'Acumulado']], porMaquina),
    barras('${maquina:text}: produção por hora, hoje', posicao(0, 12, 12, 8), producaoPorPeriodo('1h'), porMaquina),
    {
      type: 'state-timeline', title: 'Situação das máquinas ao longo do dia', gridPos: posicao(0, 20, 24, 6),
      consultas: [`from(bucket: v.defaultBucket)
  |> range(start: v.timeRangeStart, stop: v.timeRangeStop)
  |> filter(fn: (r) => r._measurement == "situacao" and r._field == "estado")
  |> group(columns: ["maquina"])
  |> aggregateWindow(every: if int(v: v.windowPeriod) < int(v: 10s) then 10s else v.windowPeriod, fn: last, createEmpty: true, timeSrc: "_start")
  |> keep(columns: ["_time", "_value", "maquina"])`],
      fieldConfig: { defaults: { displayName: '${__field.labels.maquina}', mappings: mapaEstados, color: { mode: 'fixed', fixedColor: '#6f7c88' }, custom: { fillOpacity: 100, lineWidth: 0, spanNulls: false } }, overrides: [] },
      options: { mergeValues: true, showValue: 'never', alignValue: 'left', rowHeight: 0.7, legend: { showLegend: true, displayMode: 'list', placement: 'bottom' }, tooltip: { mode: 'single', sort: 'none' } },
    },
  ],
});

const PERIODOS = [['Hora', '1h'], ['Dia', '1d'], ['Semana', '1w'], ['Mês', '1mo']];
const historico = (origem) => montar(origem, {
  uid: 'historico', titulo: 'Histórico de produção', periodo: ['now-7d/d', 'now'], atualizacao: '1m',
  variaveis: [{
    name: 'janela', label: 'Agrupar por', type: 'custom', query: PERIODOS.map(([t, v]) => `${t} : ${v}`).join(','),
    options: PERIODOS.map(([text, value]) => ({ text, value, selected: value === '1d' })),
    current: { text: 'Dia', value: '1d', selected: true }, multi: false, includeAll: false,
  }],
  paineis: [
    {
      type: 'stat', title: '${maquina:text}: total no período', gridPos: posicao(0, 0, 12, 4), ...porMaquina,
      consultas: [`from(bucket: v.defaultBucket)
  |> range(start: v.timeRangeStart, stop: v.timeRangeStop)
  |> filter(fn: (r) => r._measurement == "producao_minuto" and r._field == "unidades")
  ${DE_CADA_MAQUINA}
  |> group(columns: ["unidade"])
  |> sum()`],
      fieldConfig: { defaults: { displayName: '${__field.labels.unidade}', decimals: 0, unit: 'locale', noValue: 'Sem produção registrada no período', color: { mode: 'fixed', fixedColor: 'text' } }, overrides: [] },
      options: { reduceOptions: { calcs: ['lastNotNull'], fields: '', values: false }, textMode: 'value_and_name', colorMode: 'value', graphMode: 'none', justifyMode: 'center', orientation: 'auto', wideLayout: false },
    },
    barras('${maquina:text}: produção por período', posicao(0, 4, 12, 9), producaoPorPeriodo('${janela}'), porMaquina),
    {
      type: 'table', title: '${maquina:text}: tabela', gridPos: posicao(0, 13, 12, 11), ...porMaquina,
      consultas: [`${FUSO}from(bucket: v.defaultBucket)
  |> range(start: v.timeRangeStart, stop: v.timeRangeStop)
  |> filter(fn: (r) => r._measurement == "producao_minuto")
  ${DE_CADA_MAQUINA}
  |> group(columns: ["_field"])
  |> aggregateWindow(every: \${janela}, offset: ${deslocamentoDa('${janela}')}, fn: sum, createEmpty: false, timeSrc: "_start")
  |> group()
  |> pivot(rowKey: ["_time"], columnKey: ["_field"], valueColumn: "_value")
  |> keep(columns: ["_time", "unidades", "recuperadas"])
  |> sort(columns: ["_time"], desc: true)`],
      fieldConfig: {
        defaults: { decimals: 0, unit: 'locale', custom: { align: 'right' } },
        overrides: [
          { matcher: { id: 'byName', options: '_time' }, properties: [{ id: 'displayName', value: 'Início do período' }, { id: 'unit', value: 'time:DD/MM/YYYY HH:mm' }, { id: 'custom.align', value: 'left' }] },
          { matcher: { id: 'byName', options: 'unidades' }, properties: [{ id: 'displayName', value: 'Unidades' }] },
          { matcher: { id: 'byName', options: 'recuperadas' }, properties: [{ id: 'displayName', value: 'Das quais recuperadas' }] },
        ],
      },
      transformations: [{ id: 'organize', options: { indexByName: { _time: 0, unidades: 1, recuperadas: 2 }, excludeByName: {}, renameByName: {} } }],
      options: { showHeader: true, cellHeight: 'sm' },
    },
  ],
});

export const paineis = Object.fromEntries(Object.keys(ORIGENS).flatMap((origem) => [
  [`${origem}-geral.json`, visaoGeral(origem)],
  [`${origem}-historico.json`, historico(origem)],
]));
