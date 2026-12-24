import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { caminho, config, lerSegredos, respondeHttp, url } from './lib/ambiente.js';
import { descreverServicos } from './lib/servicos.js';
import { iniciarServico, pararServico, processoDe } from './lib/processos.js';

const [comando, ...opcoes] = process.argv.slice(2);
const segredos = lerSegredos();
if (!segredos.influxGravacao || !segredos.mqttSimulador || !segredos.adminSenha) {
  console.error('Falta configurar o sistema ou esta versão. Execute Configurar.cmd.');
  process.exit(1);
}
const servicos = descreverServicos(segredos);

// Simula a falta de internet: tudo que não for local vai para um endereço que não responde.
const SEM_INTERNET = {
  HTTP_PROXY: 'http://127.0.0.1:9', HTTPS_PROXY: 'http://127.0.0.1:9',
  NO_PROXY: `localhost,${config.endereco}`, NODE_USE_ENV_PROXY: '1',
};

const TENTATIVAS_AUTOMATICAS = 3;
const ESPERA_AUTOMATICA_SEGUNDOS = 180;

async function executarEmCada(lista, acao) {
  let falhas = 0;
  for (const servico of lista) {
    try {
      console.log(`${servico.nome.padEnd(10)} ${await acao(servico)}`);
    } catch (erro) {
      falhas += 1;
      console.error(`${servico.nome.padEnd(10)} FALHA: ${erro.message}`);
    }
  }
  process.exitCode = falhas ? 1 : 0;
  return falhas === 0;
}

/** Partida junto com o Windows: tolera a lentidão do momento, deixa registro e abre o painel. */
async function iniciarComWindows() {
  mkdirSync(caminho('dados', 'registros'), { recursive: true });
  const registrar = (texto) => appendFileSync(caminho('dados', 'registros', 'partida.log'), `${new Date().toISOString()} ${texto}\n`);
  for (const nivel of ['log', 'error']) {
    const original = console[nivel];
    console[nivel] = (texto) => { registrar(texto); original(texto); };
  }
  console.log('Iniciando o Industrial Monitor. Esta janela se fecha sozinha.');
  let pronto = false;
  for (let i = 0; i < TENTATIVAS_AUTOMATICAS && !pronto; i += 1) {
    pronto = await executarEmCada(servicos, (s) => iniciarServico(s, { espera: ESPERA_AUTOMATICA_SEGUNDOS }));
  }
  if (!await respondeHttp(`${url('nucleo')}/api/saude`)) return;
  const pagina = await respondeHttp(`${url('grafana')}/api/health`) ? '/painel' : '/';
  spawn('rundll32', ['url.dll,FileProtocolHandler', url('nucleo') + pagina], { detached: true, stdio: 'ignore' }).unref();
}

if (comando === 'iniciar' && opcoes.includes('--automatico')) {
  await iniciarComWindows();
} else if (comando === 'iniciar') {
  const ambienteExtra = opcoes.includes('--sem-internet') ? SEM_INTERNET : {};
  await executarEmCada(servicos, (s) => iniciarServico(s, { ambienteExtra }));
} else if (comando === 'parar') {
  await executarEmCada([...servicos].reverse(), pararServico);
} else if (comando === 'estado') {
  await executarEmCada(servicos, async (s) => {
    const p = await processoDe(s);
    return p ? `em execução (${p.memoriaMB} MB)` : 'parado';
  });
} else {
  console.error('Use: iniciar [--sem-internet | --automatico] | parar | estado');
  process.exitCode = 1;
}
