import { config, lerSegredos } from './lib/ambiente.js';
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
  if (falhas) process.exitCode = 1;
}

if (comando === 'iniciar') {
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
  console.error('Use: iniciar [--sem-internet] | parar | estado');
  process.exitCode = 1;
}
