/** Executa no Grafana todas as consultas dos painéis e aponta as que falham. */
import { lerSegredos, url } from '../scripts/lib/ambiente.js';
import { paineis } from './modelos.js';

const autorizacao = `Basic ${Buffer.from(`admin:${lerSegredos().grafanaSenha}`).toString('base64')}`;
let falhas = 0;
for (const [arquivo, painel] of Object.entries(paineis)) {
  const variaveis = painel.templating.list.filter((v) => v.type === 'query').map((v) => ({ title: `variável ${v.name}`, targets: [{ refId: 'A', datasource: v.datasource, query: v.query.query }] }));
  for (const p of [...variaveis, ...painel.panels.filter((x) => x.targets.length)]) {
    const queries = p.targets.map((alvo) => ({ ...alvo, intervalMs: 600_000, maxDataPoints: 1000, query: alvo.query.replaceAll('${maquina}', 'M01').replaceAll('${janela}', '1d') }));
    const r = await fetch(`${url('grafana')}/api/ds/query`, {
      method: 'POST', headers: { authorization: autorizacao, 'content-type': 'application/json' },
      body: JSON.stringify({ from: 'now-7d', to: 'now', queries }),
    });
    const resultados = Object.values((await r.json()).results ?? {});
    const erro = resultados.find((x) => x.error)?.error ?? (resultados.length ? null : `resposta ${r.status}`);
    if (erro) falhas += 1;
    const ultimos = resultados.flatMap((x) => x.frames ?? []).flatMap((f) => f.data.values.slice(-1)).map((v) => v.at(-1));
    console.log(`${erro ? 'FALHA' : 'OK   '} ${arquivo} · ${p.title}: ${erro ?? JSON.stringify(ultimos).slice(0, 110)}`);
  }
}
process.exitCode = falhas ? 1 : 0;
