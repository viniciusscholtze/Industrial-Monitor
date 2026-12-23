/**
 * Prova de contagem com o sistema ligado: provoca falhas durante a produção simulada e exige que o
 * total contado seja idêntico ao gerado. Usa apenas dados de demonstração. Dura cerca de um minuto.
 */
import { execFileSync } from 'node:child_process';
import { aguardar, config, lerSegredos, url } from './lib/ambiente.js';
import { iniciarServico, processoDe } from './lib/processos.js';
import { descreverServicos } from './lib/servicos.js';

const MAQUINAS = ['M01', 'M02'];
const segredos = lerSegredos();
const servicos = Object.fromEntries(descreverServicos(segredos).map((s) => [s.nome, s]));
const pausa = (segundos) => new Promise((r) => setTimeout(r, segundos * 1000));

async function api(rota, corpo) {
  const r = await fetch(url('nucleo') + rota, {
    signal: AbortSignal.timeout(5000),
    ...(corpo && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) }),
  });
  const dados = await r.json();
  if (!r.ok) throw new Error(`${rota}: ${dados.erro}`);
  return dados;
}
const comandar = (maquina, acao, valor) => api('/api/simulacao/comando', { maquina, acao, valor });
const emTodas = async (acao, valor) => { for (const m of MAQUINAS) await comandar(m, acao, valor); };

async function derrubar(nome, segundosParado) {
  const { pid } = await processoDe(servicos[nome]);
  execFileSync('taskkill', ['/PID', String(pid), '/F'], { windowsHide: true, stdio: 'ignore' });
  await pausa(segundosParado);
  await iniciarServico(servicos[nome]);
}

async function somaInflux(maquina, inicio) {
  const { organizacao, repositorios } = config.influxdb;
  const query = `from(bucket: "${repositorios.demo}") |> range(start: ${inicio}) |> filter(fn: (r) => r._measurement == "producao" and r._field == "incremento" and r.maquina == "${maquina}") |> group() |> sum()`;
  const r = await fetch(`${url('influxdb')}/api/v2/query?org=${organizacao}`, {
    method: 'POST', body: JSON.stringify({ query }),
    headers: { authorization: `Token ${segredos.influxLeitura}`, 'content-type': 'application/json', accept: 'application/csv' },
  });
  if (!r.ok) throw new Error(`InfluxDB: ${await r.text()}`);
  const [cabecalho, linha] = (await r.text()).trim().split(/\r?\n/).map((l) => l.split(','));
  return linha ? Number(linha[cabecalho.indexOf('_value')]) : 0;
}

const estavaAtiva = (await api('/api/simulacao')).ativa;
await api('/api/simulacao', { ativa: true });
if (!(await aguardar(async () => (await api('/api/simulacao')).simuladorDisponivel, 10))) throw new Error('O simulador não respondeu.');
await emTodas('restaurarComunicacao');
await emTodas('parar');
await pausa(3);

const totais = async () => Object.fromEntries((await api('/api/producao?origem=demo')).map((m) => [m.codigo, m.total]));
const inicio = new Date().toISOString();
const antes = { totais: await totais(), maquinas: (await api('/api/simulacao')).maquinas };

const falhas = [
  ['mensagens repetidas e atrasadas', async () => { await emTodas('repetirMensagem'); await emTodas('atrasarMensagem'); await pausa(2); }],
  ['corte de comunicação', async () => { await emTodas('cortarComunicacao'); await pausa(4); await emTodas('restaurarComunicacao'); }],
  ['reinício do módulo', async () => { await emTodas('reiniciarModulo'); await pausa(2); }],
  ['queda do núcleo', () => derrubar('nucleo', 3)],
  ['queda do Node-RED', () => derrubar('node-red', 3)],
  ['queda do Mosquitto', () => derrubar('mosquitto', 3)],
  ['queda do InfluxDB', () => derrubar('influxdb', 3)],
  ['queda do Grafana', () => derrubar('grafana', 1)],
];
try {
  await comandar('M01', 'velocidade', 1370);
  await comandar('M02', 'velocidade', 5990);
  await emTodas('iniciar');
  await pausa(2);
  for (const [nome, provocar] of falhas) {
    await provocar();
    console.log(`provocada: ${nome}`);
  }
  await pausa(2);
} finally {
  await aguardar(async () => { try { return (await api('/api/saude')).mqtt === 'conectado'; } catch { return false; } }, 20);
  await pausa(3);
  await emTodas('parar');
}

const conferir = async () => {
  const [agora, simulacao, saude] = [await totais(), await api('/api/simulacao'), await api('/api/saude')];
  const linhas = [];
  for (const codigo of MAQUINAS) {
    linhas.push({
      maquina: codigo,
      gerado: simulacao.maquinas[codigo].gerados - antes.maquinas[codigo].gerados,
      contado: agora[codigo] - antes.totais[codigo],
      influxdb: await somaInflux(codigo, inicio),
    });
  }
  return { linhas, ok: saude.filaInflux === 0 && linhas.every((l) => l.gerado > 0 && l.gerado === l.contado && l.contado === l.influxdb) };
};
let resultado;
await aguardar(async () => { resultado = await conferir(); return resultado.ok; }, 45);
await comandar('M01', 'velocidade', antes.maquinas.M01.pulsosPorMinuto);
await comandar('M02', 'velocidade', antes.maquinas.M02.pulsosPorMinuto);
await pausa(1);
if (!estavaAtiva) await api('/api/simulacao', { ativa: false });
console.table(resultado.linhas);
console.log(resultado.ok ? 'Contagem exata.' : 'FALHA: os números não conferem.');
process.exitCode = resultado.ok ? 0 : 1;
