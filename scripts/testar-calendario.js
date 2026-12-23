/** Confere, no InfluxDB, se o histórico separa dias, semanas e meses no horário de Brasília. */
import { paineis } from '../paineis/modelos.js';
import { config, lerSegredos, url } from './lib/ambiente.js';

const { influxAdmin } = lerSegredos();
const { organizacao } = config.influxdb;
const NOME = 'teste_calendario';

async function influx(method, rota, body) {
  const r = await fetch(url('influxdb') + rota, { method, body, headers: { authorization: `Token ${influxAdmin}`, 'content-type': 'application/json' } });
  const texto = await r.text();
  if (!r.ok) throw new Error(`${rota}: ${texto}`);
  return texto;
}

// Valores que identificam, pela soma, quais instantes caíram em cada período.
const PONTOS = {
  '2026-11-29T23:59:00-03:00': 1, '2026-11-30T00:00:00-03:00': 10, '2026-11-30T23:59:00-03:00': 100,
  '2026-12-01T00:00:00-03:00': 1000, '2026-12-06T23:59:00-03:00': 10000, '2026-12-07T00:00:00-03:00': 100000,
};
const ESPERADO = { '1d': '1 110 1000 10000 100000', '1w': '1 11110 100000', '1mo': '111 111000' }; // 30/11 e 07/12 são segundas-feiras

const orgID = JSON.parse(await influx('GET', `/api/v2/orgs?org=${organizacao}`)).orgs[0].id;
const { id } = JSON.parse(await influx('POST', '/api/v2/buckets', JSON.stringify({ orgID, name: NOME, retentionRules: [] })));
try {
  await influx('POST', `/api/v2/write?org=${organizacao}&bucket=${NOME}&precision=ms`, Object.entries(PONTOS)
    .map(([t, v]) => `producao_minuto,maquina=M01,unidade=sacos unidades=${v}i,recuperadas=0i ${Date.parse(t)}`).join('\n'));
  for (const tipo of ['timeseries', 'table']) {
    const modelo = paineis['real-historico.json'].panels.find((p) => p.type === tipo).targets[0].query;
    for (const [janela, esperado] of Object.entries(ESPERADO)) {
      const query = modelo.replaceAll('${maquina}', 'M01').replaceAll('${janela}', janela).replace('v.defaultBucket', `"${NOME}"`)
        .replace('v.timeRangeStart', '2026-11-28T03:00:00Z').replace('v.timeRangeStop', '2026-12-09T03:00:00Z');
      const [cabecalho, ...linhas] = (await influx('POST', `/api/v2/query?org=${organizacao}`, JSON.stringify({ query })))
        .trim().split(/\r?\n/).map((l) => l.split(','));
      const coluna = cabecalho.indexOf(tipo === 'table' ? 'unidades' : '_value');
      const obtido = linhas.map((l) => Number(l[coluna])).filter(Boolean).sort((a, b) => a - b).join(' ');
      const ok = obtido === esperado;
      if (!ok) process.exitCode = 1;
      console.log(`${ok ? 'OK   ' : 'FALHA'} ${tipo} ${janela}: ${obtido}${ok ? '' : ` (esperado ${esperado})`}`);
    }
  }
} finally {
  await influx('DELETE', `/api/v2/buckets/${id}`);
}
