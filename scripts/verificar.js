/** Comprova que os programas estão ativos e trocando dados entre si. */
import { existsSync, readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import mqtt from 'mqtt';
import { caminho, config, lerSegredos, respondeHttp, url } from './lib/ambiente.js';
import { avisosDoComputador } from './lib/computador.js';
import { descreverServicos } from './lib/servicos.js';
import { REDE_LOCAL } from '../servicos/nucleo/src/api/telaNaRede.js';
import { pidVivo, processoDe } from './lib/processos.js';

const s = lerSegredos();
const mqttUrl = `mqtt://${config.endereco}:${config.portas.mosquitto}`;
const { organizacao, repositorios } = config.influxdb;
const marca = Date.now();
const exigir = (condicao, mensagem) => { if (!condicao) throw new Error(mensagem); };
const conectar = (opcoes) => mqtt.connectAsync(mqttUrl, { reconnectPeriod: 0, connectTimeout: 4000, ...opcoes });

async function json(endereco, opcoes) {
  const r = await fetch(endereco, { signal: AbortSignal.timeout(10000), ...opcoes });
  exigir(r.ok, `${r.status} ${(await r.clone().text()).slice(0, 300)}`);
  return r.json();
}

async function gravarInflux(token) {
  return fetch(`${url('influxdb')}/api/v2/write?org=${organizacao}&bucket=${repositorios.diagnostico}&precision=ms`, {
    method: 'POST', headers: { authorization: `Token ${token}` }, body: `teste valor=${marca}i ${marca}`,
  });
}

const testes = {
  'Mosquitto recusa acesso sem senha': async () => {
    let cliente;
    try { cliente = await conectar({}); } catch (e) {
      exigir(e.code === 4 || e.code === 5, e.message || String(e.code));
      return;
    }
    await cliente.endAsync();
    throw new Error('aceitou conexão anônima');
  },
  'Mensagem passa por Mosquitto e Node-RED': async () => {
    const cliente = await conectar({ username: 'nucleo', password: s.mqttNucleo });
    try {
      await cliente.subscribeAsync('im/v1/diagnostico/pong', { qos: 1 });
      const resposta = new Promise((ok, falha) => {
        const prazo = setTimeout(() => falha(new Error('o Node-RED não respondeu')), 8000);
        cliente.on('message', (_, corpo) => {
          if (corpo.toString() !== String(marca)) return;
          clearTimeout(prazo);
          ok();
        });
      });
      await Promise.all([resposta, cliente.publishAsync('im/v1/diagnostico/ping', String(marca), { qos: 1 })]);
    } finally { await cliente.endAsync(); }
  },
  'Núcleo conectado ao Mosquitto': async () => {
    const saude = await json(`${url('nucleo')}/api/saude`);
    exigir(saude.mqtt === 'conectado', `MQTT ${saude.mqtt}`);
  },
  'Banco oficial contém M01 e M02': async () => {
    const codigos = (await json(`${url('nucleo')}/api/maquinas`)).map((m) => m.codigo);
    exigir(codigos.includes('M01') && codigos.includes('M02'), `encontradas: ${codigos}`);
  },
  'Cópia de segurança em dia': async () => {
    const { ultima, erro } = await json(`${url('nucleo')}/api/copia`);
    exigir(!erro, erro);
    exigir(ultima && Date.now() - new Date(ultima) < 2 * 86_400_000, 'faça uma agora com FazerCopia.cmd');
  },
  'Vigia religa o que cair': async () => {
    exigir(pidVivo({ nome: 'vigia' }), 'está parado. Execute Iniciar.cmd');
  },
  'InfluxDB grava dados': async () => {
    const r = await gravarInflux(s.influxGravacao);
    exigir(r.status === 204, `${r.status} ${await r.text()}`);
  },
  'Acesso do Grafana é somente leitura': async () => {
    const r = await gravarInflux(s.influxLeitura);
    exigir([401, 403].includes(r.status), `gravação respondeu ${r.status}`);
  },
  'Grafana lê o dado gravado no InfluxDB': async () => {
    const consulta = `from(bucket: "${repositorios.diagnostico}") |> range(start: -10m) |> filter(fn: (r) => r._measurement == "teste") |> last()`;
    const r = await json(`${url('grafana')}/api/ds/query`, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from(`admin:${s.grafanaSenha}`).toString('base64')}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: 'now-10m', to: 'now', queries: [{ refId: 'A', datasource: { uid: 'im-real', type: 'influxdb' }, query: consulta }] }),
    });
    exigir(JSON.stringify(r).includes(String(marca)), `valor não encontrado: ${JSON.stringify(r).slice(0, 300)}`);
  },
};

let falhas = 0;
for (const [nome, teste] of Object.entries(testes)) {
  try { await teste(); console.log(`OK     ${nome}`); } catch (erro) {
    falhas += 1;
    console.log(`FALHA  ${nome}: ${erro.message}`);
  }
}
const registroVigia = caminho('dados', 'registros', 'vigia.log');
const semana = new Date(Date.now() - 7 * 86_400_000).toISOString();
const religados = existsSync(registroVigia) ? readFileSync(registroVigia, 'utf8').split('\n').filter((l) => l.includes(' religado: ') && l > semana) : [];
if (religados.length) {
  const [quando, ...texto] = religados.at(-1).split(' ');
  console.log(`AVISO  Programas religados em 7 dias: ${religados.length}. Último: ${texto.join(' ')}, em ${new Date(quando).toLocaleString('pt-BR')}`);
}
for (const aviso of avisosDoComputador()) console.log(`AVISO  ${aviso}`);
if (config.tvNaRede) {
  const enderecos = Object.values(networkInterfaces()).flat().filter((r) => r.family === 'IPv4' && !r.internal && REDE_LOCAL.test(r.address));
  const aberta = await respondeHttp(`http://${config.endereco}:${config.tvNaRede}/tv`);
  if (aberta) for (const { address } of enderecos) console.log(`       Televisão na rede: http://${address}:${config.tvNaRede}/tv`);
  else { falhas += 1; console.log('FALHA  Televisão na rede: a tela não abriu. Reinicie o sistema ou troque o número em "tvNaRede"'); }
}
let total = 0;
for (const servico of descreverServicos(s)) {
  const p = await processoDe(servico);
  total += p?.memoriaMB ?? 0;
  console.log(`       ${servico.nome.padEnd(10)} ${p ? `${p.memoriaMB} MB` : 'parado'}`);
}
console.log(`       Memória total: ${total} MB`);
console.log(falhas ? `${falhas} verificação(ões) falharam.` : 'Tudo funcionando.');
process.exitCode = falhas ? 1 : 0;
