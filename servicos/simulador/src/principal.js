import mqtt from 'mqtt';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { criarModuloVirtual } from './moduloVirtual.js';

// Velocidades apenas de teste. Não representam as máquinas reais nem servem de meta.
const VELOCIDADES_DE_TESTE = { M01: 60, M02: 300 };
const INTERVALO_LEITURA_MS = 1000;
const { IM_MQTT_URL, IM_MQTT_USUARIO, IM_MQTT_SENHA, IM_PORTA, IM_ENDERECO } = process.env;

const sessao = randomBytes(6).toString('hex');
const modulos = Object.fromEntries(Object.entries(VELOCIDADES_DE_TESTE).map(([maquina, pulsosPorMinuto]) =>
  [maquina, criarModuloVirtual({ fonte: `sim-${maquina.toLowerCase()}`, sessao, pulsosPorMinuto, agora: Date.now() })]));
let ativa = false;

const cliente = mqtt.connect(IM_MQTT_URL, {
  clientId: 'im-simulador', username: IM_MQTT_USUARIO, password: IM_MQTT_SENHA, clean: true, reconnectPeriod: 2000,
});
let ultimoErro = null;
cliente.on('error', (erro) => {
  if (erro.message !== ultimoErro) console.error(`${new Date().toISOString()} MQTT: ${erro.message}`);
  ultimoErro = erro.message;
});
cliente.on('connect', () => {
  ultimoErro = null;
  cliente.subscribe(['im/v1/simulador/controle', 'im/v1/simulador/comando'], { qos: 1 });
});
cliente.on('message', (topico, corpo) => {
  try {
    const mensagem = JSON.parse(corpo.toString());
    if (topico.endsWith('/controle')) definirAtiva(mensagem.ativa === true);
    else if (ativa) {
      modulos[mensagem.maquina]?.executar(mensagem.acao, mensagem.valor, Date.now());
      publicarEstado();
    }
  } catch (erro) {
    console.error(`${new Date().toISOString()} Comando recusado: ${erro.message}`);
  }
});

function definirAtiva(nova) {
  if (ativa && !nova) for (const modulo of Object.values(modulos)) modulo.executar('parar', null, Date.now());
  ativa = nova;
  publicarEstado();
}

function publicarEstado() {
  if (!cliente.connected) return;
  const maquinas = Object.fromEntries(Object.entries(modulos).map(([codigo, m]) => [codigo, m.estado()]));
  cliente.publish('im/v1/simulador/estado', JSON.stringify({ sessao, ativa, maquinas }), { qos: 0 });
}

setInterval(() => {
  const agora = Date.now();
  for (const [maquina, modulo] of Object.entries(modulos)) {
    if (!ativa) continue;
    for (const leitura of modulo.ler(agora)) {
      cliente.publish(`im/v1/demo/${maquina}/bruto`, JSON.stringify(leitura), { qos: 1 });
    }
  }
  publicarEstado();
}, INTERVALO_LEITURA_MS);

// Usado apenas para o gerenciador saber que o simulador está de pé.
createServer((_, res) => res.end('ok')).listen(Number(IM_PORTA), IM_ENDERECO);
