import { execFile } from 'node:child_process';
import { dirname, join } from 'node:path';
import { criarAgenda } from '../../manutencao/src/agenda.js';
import { criarAcompanhamento } from './acompanhamento.js';
import { criarAcesso } from './api/acesso.js';
import { criarRotas } from './api/rotas.js';
import { criarServidor } from './api/servidor.js';
import { criarTelaNaRede } from './api/telaNaRede.js';
import { abrirBanco } from './armazenamento/banco.js';
import { criarCadastro } from './armazenamento/cadastro.js';
import { criarEnvioInflux } from './armazenamento/influx.js';
import { criarOcorrencias } from './armazenamento/ocorrenciasOperador.js';
import { criarProducao } from './armazenamento/producao.js';
import { criarRepositorios } from './armazenamento/repositorios.js';
import { criarSituacoes } from './armazenamento/situacoes.js';
import { criarIndicadores } from './indicadores.js';
import { conectarMqtt } from './mensageria/clienteMqtt.js';
import { criarReceptor } from './mensageria/receptor.js';
import { criarRelatorios } from './relatorios/relatorio.js';
import { criarSensores } from './sensores.js';
import { criarSimulacao } from './simulacao.js';

const UMA_HORA_MS = 3_600_000;
const INTERVALO_ACOMPANHAMENTO_MS = 2000;
// A primeira cópia do dia espera a partida do computador terminar.
const PRIMEIRA_COPIA_MS = 5 * 60_000;
const INTERVALO_COPIA_MS = 10 * 60_000;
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
const cadastro = criarCadastro(banco);
const sensores = criarSensores({ banco, cadastro, publicar: (...args) => mqtt.publicar(...args) });
const situacoes = criarSituacoes(banco);
const ocorrenciasOperador = criarOcorrencias(banco, cadastro);
const indicadores = criarIndicadores({ banco, cadastro, situacoes, ocorrenciasOperador });
const acompanhamento = criarAcompanhamento({ banco, producao, situacoes, indicadores, simulacaoAtiva: simulacao.ativa });

/** A cópia roda em outro processo, para nunca atrasar a contagem. */
const copiar = () => new Promise((ok, falhar) => {
  execFile(process.execPath, [env('IM_COPIAR'), '--automatica'], { windowsHide: true }, (erro, _, mensagens) => {
    if (!erro) ok();
    else falhar(new Error(mensagens.match(/FALHA: .+/g)?.map((m) => m.slice(7)).join('; ') ?? 'o programa de cópia não terminou'));
  });
});
const agenda = criarAgenda({ pasta: env('IM_COPIAS'), pastaDisco: dirname(env('IM_BANCO')), executar: copiar, registrarEvento });

const mqtt = conectarMqtt({
  url: env('IM_MQTT_URL'), usuario: env('IM_MQTT_USUARIO'), senha: env('IM_MQTT_SENHA'),
  assinaturas: ['im/v1/real/+/leitura', 'im/v1/demo/+/leitura', 'im/v1/simulador/estado', 'im/v1/aquisicao/erro', 'im/v1/aquisicao/leitor'],
  aoReceber: criarReceptor({ producao, simulacao, sensores, registrarEvento }),
  aoMudar(ok) {
    registrarEvento(ok ? 'info' : 'aviso', 'mqtt', ok ? 'Conectado' : 'Conexão perdida');
    if (ok) { simulacao.anunciar(); sensores.anunciar(); }
  },
});

const pastaInterface = join(import.meta.dirname, '..', '..', '..', 'interface');
const servidor = criarServidor({
  pastaInterface,
  chaveInterna: env('IM_CHAVE_INTERNA'), aoEncerrar: encerrar,
  atalhos: {
    '/painel': `${env('IM_GRAFANA_URL')}/d/im-real-geral?kiosk`,
    '/painel-demo': `${env('IM_GRAFANA_URL')}/d/im-demo-geral?kiosk`,
  },
  acesso: criarAcesso({ senha: env('IM_ADMIN_SENHA') }),
  ...criarRotas({ mqttConectado: mqtt.conectado, influx, listarMaquinas, acompanhamento, simulacao, sensores, cadastro, indicadores, ocorrenciasOperador, agenda,
    gerarRelatorio: criarRelatorios({ cadastro, indicadores, ocorrenciasOperador }),
    enderecoLocal: `http://${env('IM_ENDERECO')}:${env('IM_PORTA')}`,
  }),
});
servidor.listen(Number(env('IM_PORTA')), env('IM_ENDERECO'), () => {
  registrarEvento('info', 'nucleo', 'Iniciado');
  console.log(`Núcleo em http://${env('IM_ENDERECO')}:${env('IM_PORTA')}`);
});
// Opcional: sem ela, ou se falhar, o resto continua igual.
const telaNaRede = process.env.IM_TV_NA_REDE ? criarTelaNaRede({ pastaInterface, lerProducao: () => acompanhamento.painel('real') }) : null;
telaNaRede?.on('error', (erro) => { registrarEvento('erro', 'nucleo', `A tela da televisão na rede não abriu: ${erro.message}`); console.error(erro.message); })
  .listen(Number(process.env.IM_TV_NA_REDE), process.env.IM_TV_ENDERECO);
influx.iniciar();
setInterval(() => {
  try { acompanhamento.publicar(); } catch (erro) { console.error(erro); }
}, INTERVALO_ACOMPANHAMENTO_MS).unref();
const verificarCopia = () => agenda.verificar().catch((erro) => console.error(erro));
setTimeout(() => { verificarCopia(); setInterval(verificarCopia, INTERVALO_COPIA_MS).unref(); }, PRIMEIRA_COPIA_MS).unref();
producao.limparLeiturasAntigas();
setInterval(() => producao.limparLeiturasAntigas(), UMA_HORA_MS).unref();

let encerrando = false;
async function encerrar() {
  if (encerrando) return;
  encerrando = true;
  servidor.close();
  telaNaRede?.close();
  await Promise.all([mqtt.encerrar(), influx.encerrar()]);
  registrarEvento('info', 'nucleo', 'Encerrado normalmente');
  banco.close();
  process.exit(0);
}
process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);
