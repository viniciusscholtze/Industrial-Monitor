import { join } from 'node:path';
import { criarAcompanhamento } from './acompanhamento.js';
import { criarServidor } from './api/servidor.js';
import { abrirBanco } from './armazenamento/banco.js';
import { criarEnvioInflux } from './armazenamento/influx.js';
import { criarProducao } from './armazenamento/producao.js';
import { criarRepositorios } from './armazenamento/repositorios.js';
import { conectarMqtt } from './mensageria/clienteMqtt.js';
import { criarReceptor } from './mensageria/receptor.js';
import { criarSimulacao } from './simulacao.js';

const UMA_HORA_MS = 3_600_000;
const INTERVALO_ACOMPANHAMENTO_MS = 2000;
const env = (nome) => {
  if (!process.env[nome]) throw new Error(`Configuração ausente: ${nome}. Inicie pelo Iniciar.cmd.`);
  return process.env[nome];
};

const banco = abrirBanco(env('IM_BANCO'));
const { listarMaquinas, registrarEvento } = criarRepositorios(banco);
const producao = criarProducao(banco, registrarEvento);
const influx = criarEnvioInflux({
  banco, registrarEvento, url: env('IM_INFLUX_URL'), organizacao: env('IM_INFLUX_ORG'), token: env('IM_INFLUX_GRAVACAO'),
  repositorios: { real: env('IM_INFLUX_REAL'), demo: env('IM_INFLUX_DEMO') },
});
const simulacao = criarSimulacao({ banco, producao, publicar: (...args) => mqtt.publicar(...args) });
const acompanhamento = criarAcompanhamento({ banco, producao, simulacaoAtiva: simulacao.ativa });

const mqtt = conectarMqtt({
  url: env('IM_MQTT_URL'), usuario: env('IM_MQTT_USUARIO'), senha: env('IM_MQTT_SENHA'),
  assinaturas: ['im/v1/real/+/leitura', 'im/v1/demo/+/leitura', 'im/v1/simulador/estado', 'im/v1/aquisicao/erro'],
  aoReceber: criarReceptor({ producao, simulacao, registrarEvento }),
  aoMudar(ok) {
    registrarEvento(ok ? 'info' : 'aviso', 'mqtt', ok ? 'Conectado' : 'Conexão perdida');
    if (ok) simulacao.anunciar();
  },
});

const servidor = criarServidor({
  pastaInterface: join(import.meta.dirname, '..', '..', '..', 'interface'),
  chaveInterna: env('IM_CHAVE_INTERNA'), aoEncerrar: encerrar,
  atalhos: {
    '/painel': `${env('IM_GRAFANA_URL')}/d/im-real-geral?kiosk`,
    '/painel-demo': `${env('IM_GRAFANA_URL')}/d/im-demo-geral?kiosk`,
  },
  rotas: {
    'GET /api/saude': () => ({ situacao: 'ok', mqtt: mqtt.conectado() ? 'conectado' : 'desconectado', filaInflux: influx.pendentes() }),
    'GET /api/maquinas': listarMaquinas,
    'GET /api/producao': ({ parametros }) => {
      const origem = parametros.get('origem') ?? 'real';
      if (!['real', 'demo'].includes(origem)) throw new TypeError('origem deve ser real ou demo');
      return acompanhamento.situacao(origem);
    },
    'GET /api/simulacao': simulacao.situacao,
    'POST /api/simulacao': ({ corpo }) => simulacao.definir(corpo.ativa),
    'POST /api/simulacao/comando': ({ corpo }) => simulacao.comandar(corpo),
  },
});
servidor.listen(Number(env('IM_PORTA')), env('IM_ENDERECO'), () => {
  registrarEvento('info', 'nucleo', 'Iniciado');
  console.log(`Núcleo em http://${env('IM_ENDERECO')}:${env('IM_PORTA')}`);
});
influx.iniciar();
setInterval(() => {
  try { acompanhamento.publicar(); } catch (erro) { console.error(erro); }
}, INTERVALO_ACOMPANHAMENTO_MS).unref();
producao.limparLeiturasAntigas();
setInterval(() => producao.limparLeiturasAntigas(), UMA_HORA_MS).unref();

let encerrando = false;
async function encerrar() {
  if (encerrando) return;
  encerrando = true;
  servidor.close();
  await Promise.all([mqtt.encerrar(), influx.encerrar()]);
  registrarEvento('info', 'nucleo', 'Encerrado normalmente');
  banco.close();
  process.exit(0);
}
process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);
