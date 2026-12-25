import mqtt from 'mqtt';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { criarLeitor } from './leitor.js';
import { criarPlacasUsb } from './placasUsb.js';
import { placaDeTeste, portasDoComputador } from './portaSerial.js';

const TOPICO_FONTES = 'im/v1/aquisicao/fontes';
const INTERVALO_ESTADO_MS = 2000;
const { IM_MQTT_URL, IM_MQTT_USUARIO, IM_MQTT_SENHA, IM_PORTA, IM_ENDERECO, IM_PLACA_DE_TESTE } = process.env;

const cliente = mqtt.connect(IM_MQTT_URL, { clientId: 'im-leitor', username: IM_MQTT_USUARIO, password: IM_MQTT_SENHA, clean: true, reconnectPeriod: 2000 });
// Sem o Mosquitto, a leitura é descartada: o contador do módulo continua somando e a próxima traz tudo.
const publicar = (topico, conteudo, qos = 1) => { if (cliente.connected) cliente.publish(topico, JSON.stringify(conteudo), { qos }); };
const topicos = new Set([TOPICO_FONTES]);
const leitor = criarLeitor({
  sessao: randomBytes(6).toString('hex'), publicar,
  placasUsb: criarPlacasUsb(IM_PLACA_DE_TESTE ? placaDeTeste(Number(IM_PLACA_DE_TESTE)) : portasDoComputador),
  assinar(topico) { topicos.add(topico); if (cliente.connected) cliente.subscribe(topico, { qos: 1 }); },
});

let ultimoErro = null;
cliente.on('error', (erro) => {
  if (erro.message !== ultimoErro) console.error(`${new Date().toISOString()} MQTT: ${erro.message}`);
  ultimoErro = erro.message;
});
cliente.on('connect', () => { ultimoErro = null; cliente.subscribe([...topicos], { qos: 1 }); });
cliente.on('message', (topico, corpo) => {
  try {
    if (topico === TOPICO_FONTES) leitor.configurar(JSON.parse(corpo.toString()).fontes);
    else leitor.receber(topico, corpo.toString('utf8'));
  } catch (erro) { console.error(`${new Date().toISOString()} ${topico}: ${erro.message}`); }
});

leitor.iniciar();
setInterval(() => publicar('im/v1/aquisicao/leitor', leitor.estado(), 0), INTERVALO_ESTADO_MS);
// Usado apenas para o gerenciador saber que o leitor está de pé.
createServer((_, res) => res.end('ok')).listen(Number(IM_PORTA), IM_ENDERECO);
