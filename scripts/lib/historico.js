/** Histórico real do InfluxDB, usado pela cópia de segurança e pela restauração. */
import { createWriteStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { config, lerSegredos, url } from './ambiente.js';
import { linhasDe } from '../../servicos/manutencao/src/copias.js';
import { converterCsv } from '../../servicos/manutencao/src/linhasInflux.js';

const LOTE = 5000;
const PRAZO_MS = 10 * 60_000;
const { organizacao, repositorios } = config.influxdb;

async function influx(rota, opcoes) {
  const r = await fetch(url('influxdb') + rota, { signal: AbortSignal.timeout(PRAZO_MS), ...opcoes, headers: { authorization: `Token ${lerSegredos().influxAdmin}`, ...opcoes?.headers } });
  if (!r.ok) throw new Error(`o InfluxDB respondeu ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r;
}

/** Pela consulta, e não pelos arquivos do InfluxDB, que ainda guardam o que já foi apagado. */
export async function exportarHistorico(destino) {
  let resposta;
  try {
    resposta = await influx(`/api/v2/query?org=${organizacao}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        query: `from(bucket: "${repositorios.real}") |> range(start: 0, stop: 2100-01-01T00:00:00Z) |> drop(columns: ["_start", "_stop"])`,
        dialect: { header: true, delimiter: ',', annotations: ['datatype'] },
      }),
    });
  } catch (erro) { throw new Error(erro.cause ? 'o InfluxDB não está em execução' : erro.message); }
  const recebidas = createInterface({ input: Readable.fromWeb(resposta.body), crlfDelay: Infinity });
  await pipeline(async function* gerar() { for await (const linha of converterCsv(recebidas)) yield `${linha}\n`; }, createGzip(), createWriteStream(destino));
}

/** Troca todo o histórico real pelo da cópia. */
export async function restaurarHistorico(arquivo) {
  const destino = `org=${organizacao}&bucket=${repositorios.real}`;
  await influx(`/api/v2/delete?${destino}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ start: '1970-01-01T00:00:00Z', stop: '2100-01-01T00:00:00Z' }) });
  let lote = [];
  let total = 0;
  const gravar = async () => { if (lote.length) await influx(`/api/v2/write?${destino}&precision=ns`, { method: 'POST', body: lote.join('\n') }); total += lote.length; lote = []; };
  for await (const linha of linhasDe(arquivo)) { lote.push(linha); if (lote.length === LOTE) await gravar(); }
  await gravar();
  return total;
}
