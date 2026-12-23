import { abrirBanco } from './armazenamento/banco.js';
import { criarRepositorios } from './armazenamento/repositorios.js';
import { conectarMqtt } from './mensageria/clienteMqtt.js';
import { criarServidor } from './api/servidor.js';

const env = (nome) => {
  if (!process.env[nome]) throw new Error(`Configuração ausente: ${nome}. Inicie pelo Iniciar.cmd.`);
  return process.env[nome];
};

const banco = abrirBanco(env('IM_BANCO'));
const repositorios = criarRepositorios(banco);

const mqtt = conectarMqtt({
  url: env('IM_MQTT_URL'), usuario: env('IM_MQTT_USUARIO'), senha: env('IM_MQTT_SENHA'),
  aoMudar: (ok) => repositorios.registrarEvento(ok ? 'info' : 'aviso', 'mqtt', ok ? 'Conectado' : 'Conexão perdida'),
});

let encerrando = false;
async function encerrar() {
  if (encerrando) return;
  encerrando = true;
  servidor.close();
  await mqtt.encerrar();
  repositorios.registrarEvento('info', 'nucleo', 'Encerrado normalmente');
  banco.close();
  process.exit(0);
}

const servidor = criarServidor({
  repositorios, mqttConectado: mqtt.conectado, chaveInterna: env('IM_CHAVE_INTERNA'), aoEncerrar: encerrar,
});
servidor.listen(Number(env('IM_PORTA')), env('IM_ENDERECO'), () => {
  repositorios.registrarEvento('info', 'nucleo', 'Iniciado');
  console.log(`Núcleo em http://${env('IM_ENDERECO')}:${env('IM_PORTA')}`);
});
process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);
