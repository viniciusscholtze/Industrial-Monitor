/**
 * Prova da ligação com sensores, sem equipamento: um módulo Modbus simulado conta pulsos enquanto são provocadas
 * falhas, e a contagem do sistema precisa ser idêntica. Grava produção real; por isso só roda numa cópia do
 * projeto com "instalacaoDeTeste": true em config/padrao.json (veja docs/SENSORES.md).
 */
import { execFileSync } from 'node:child_process';
import { criarModuloModbus } from '../servicos/simulador/src/moduloModbus.js';
import { aguardar, config, lerSegredos, url } from './lib/ambiente.js';
import { iniciarServico, processoDe } from './lib/processos.js';
import { descreverServicos } from './lib/servicos.js';

const MAQUINA = 'M01';
const PULSOS_POR_SEGUNDO = 25;
if (config.instalacaoDeTeste !== true) throw new Error('Este teste grava produção real e só pode rodar numa instalação de teste.');
const segredos = lerSegredos();
const servicos = Object.fromEntries(descreverServicos(segredos).map((s) => [s.nome, s]));
const pausa = (segundos) => new Promise((r) => setTimeout(r, segundos * 1000));

let cookie = '';
async function api(rota, corpo) {
  const r = await fetch(url('nucleo') + rota, {
    signal: AbortSignal.timeout(5000), headers: { cookie, 'content-type': 'application/json' },
    ...(corpo && { method: 'POST', body: JSON.stringify(corpo) }),
  });
  cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie;
  const dados = await r.json();
  if (!r.ok) throw new Error(`${rota}: ${dados.erro}`);
  return dados;
}
// O reinício do núcleo encerra a sessão.
const entrar = () => api('/api/entrar', { senha: segredos.adminSenha });
const maquina = async () => (await api('/api/sensores')).maquinas.find((m) => m.codigo === MAQUINA);
const total = async () => (await api('/api/producao')).find((m) => m.codigo === MAQUINA).total;

async function derrubar(nome) {
  const { pid } = await processoDe(servicos[nome]);
  execFileSync('taskkill', ['/PID', String(pid), '/F'], { windowsHide: true, stdio: 'ignore' });
  await pausa(2);
  await iniciarServico(servicos[nome]);
  if (nome === 'nucleo') await entrar();
}

await entrar();
if ((await maquina()).sensor) throw new Error(`A ${MAQUINA} já tem sensor cadastrado. Este teste não mexe em sensores reais.`);

// Começa perto do limite de 16 bits, para o contador voltar a zero durante o teste.
let gerados = 0;
let girando = false;
const contador = () => (65400 + gerados) % 65536;
const modulo = criarModuloModbus({ registradores: (p) => (p === 0 ? contador() : undefined), bits: (p) => (p === 0 ? girando : undefined) });
const inicio = Date.now();
const relogio = setInterval(() => { if (girando) gerados += 1; }, 1000 / PULSOS_POR_SEGUNDO);
const conexao = {
  endereco: '127.0.0.1', porta: await modulo.abrir(), unidade: 1, tabela: 'entrada', registrador: 0, formato: 'uint16',
  ligada: { tabela: 'entrada_digital', posicao: 0, invertido: false },
};
let ok = false;
try {
  await api('/api/sensores', { maquina: MAQUINA, protocolo: 'modbus', conexao, limite: 6000, silencio: 30 });
  if (!await aguardar(async () => (await maquina()).sinal.contador !== null, 15)) throw new Error(`Sem sinal: ${(await maquina()).sinal.erro}`);
  const totalAntes = await total();
  await api('/api/sensores/contagem', { maquina: MAQUINA, contando: true, semConferencia: true });
  await pausa(3); // a primeira leitura vira o ponto de partida
  await api('/api/conferencia/iniciar', { maquina: MAQUINA, responsavel: 'Teste automático' });
  girando = true;
  await pausa(3);
  for (const [nome, provocar] of [
    ['módulo sem resposta', async () => { modulo.silenciar(true); await pausa(4); modulo.silenciar(false); }],
    ['conexão derrubada', async () => { modulo.derrubarConexoes(); await pausa(2); }],
    ['queda do leitor', () => derrubar('leitor')],
    ['queda do núcleo', () => derrubar('nucleo')],
    ['queda do Node-RED', () => derrubar('node-red')],
    ['queda do Mosquitto', () => derrubar('mosquitto')],
  ]) {
    await provocar();
    console.log(`provocada: ${nome}`);
  }
  await pausa(2);
  girando = false;
  await aguardar(async () => { const m = await maquina(); return m.sinal.contador === contador() && m.conferencia.sistema === gerados; }, 20);
  const { sistema } = (await maquina()).conferencia;
  const produzido = await total() - totalAntes;
  console.table([{ gerado: gerados, conferencia: sistema, producao: produzido, funcoes: [...modulo.funcoesRecebidas].join(' e '), segundos: Math.round((Date.now() - inicio) / 1000) }]);
  ok = gerados > 200 && sistema === gerados && produzido === gerados && ![...modulo.funcoesRecebidas].some((f) => f > 4);
  await api('/api/conferencia/concluir', { maquina: MAQUINA, manual: gerados, observacoes: 'Módulo simulado' });
} finally {
  clearInterval(relogio);
  await modulo.fechar();
}
console.log(ok ? 'Contagem exata, só com funções de leitura.' : 'FALHA: os números não conferem.');
process.exitCode = ok ? 0 : 1;
