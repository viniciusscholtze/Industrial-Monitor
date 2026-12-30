/**
 * Prova da ligação com sensores, sem equipamento: um módulo Modbus simulado (M01) ou, com o argumento "usb",
 * uma placa Arduino simulada (M02) conta pulsos enquanto são provocadas
 * falhas, e a contagem do sistema precisa ser idêntica. Grava produção real; por isso só roda numa cópia do
 * projeto com "instalacaoDeTeste": true em config/padrao.json (veja docs/SENSORES.md).
 */
import { execFileSync } from 'node:child_process';
import { criarModuloModbus } from '../servicos/simulador/src/moduloModbus.js';
import { criarPlacaUsb } from '../servicos/simulador/src/placaUsb.js';
import { aguardar, config, lerSegredos, url } from './lib/ambiente.js';
import { iniciarServico, pidVivo, processoDe, responde } from './lib/processos.js';
import { descreverServicos } from './lib/servicos.js';

const POR_USB = process.argv.includes('usb');
// Com "vigia", quem religa os programas derrubados é o próprio sistema.
const PELO_VIGIA = process.argv.includes('vigia');
const MAQUINA = POR_USB ? 'M02' : 'M01';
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
  if (PELO_VIGIA) {
    if (!await aguardar(async () => pidVivo(servicos[nome]) && await responde(servicos[nome]), 240)) throw new Error(`o vigia não religou: ${nome}`);
  } else {
    await pausa(2);
    await iniciarServico(servicos[nome]);
  }
  if (nome === 'nucleo') await entrar();
}

await entrar();
if ((await maquina()).sensor) throw new Error(`A ${MAQUINA} já tem sensor cadastrado. Este teste não mexe em sensores reais.`);

let gerados = 0;
let girando = false;

/** Cada equipamento: contador atual, ligação a cadastrar, falhas próprias e conferência de que ninguém escreveu nele. */
async function criarModulo() {
  // Começa perto do limite de 16 bits, para o contador voltar a zero durante o teste.
  const contador = () => (65400 + gerados) % 65536;
  const modulo = criarModuloModbus({ registradores: (p) => (p === 0 ? contador() : undefined), bits: (p) => (p === 0 ? girando : undefined) });
  const conexao = {
    endereco: '127.0.0.1', porta: await modulo.abrir(), unidade: 1, tabela: 'entrada', registrador: 0, formato: 'uint16',
    ligada: { tabela: 'entrada_digital', posicao: 0, invertido: false },
  };
  return {
    protocolo: 'modbus', conexao, contador, pulso() {}, fechar: modulo.fechar,
    falhas: [
      ['módulo sem resposta', async () => { modulo.silenciar(true); await pausa(4); modulo.silenciar(false); }],
      ['conexão derrubada', async () => { modulo.derrubarConexoes(); await pausa(2); }],
    ],
    soLeitura: () => ![...modulo.funcoesRecebidas].some((f) => f > 4),
  };
}
async function criarPlaca() {
  const placa = criarPlacaUsb();
  await placa.abrir(config.portas.placaDeTeste);
  return {
    protocolo: 'usb', conexao: { porta: null, entrada: 2 }, contador: () => placa.contador(2), pulso: () => placa.pulso(2), fechar: placa.fechar,
    falhas: [
      ['placa sem resposta', async () => { placa.silenciar(true); await pausa(4); placa.silenciar(false); }],
      ['cabo solto', async () => { placa.puxarCabo(); await pausa(2); }],
      // Parada: o que contaria entre o último envio e a queda de energia se perde de verdade.
      ['queda de energia da placa', async () => { girando = false; await pausa(3); placa.reiniciar(); girando = true; await pausa(2); }],
    ],
    soLeitura: () => placa.bytesRecebidos() === 0,
  };
}
const equipamento = await (POR_USB ? criarPlaca() : criarModulo());
const { contador } = equipamento;
const inicio = Date.now();
const relogio = setInterval(() => { if (girando) { gerados += 1; equipamento.pulso(); } }, 1000 / PULSOS_POR_SEGUNDO);
let ok = false;
try {
  await api('/api/sensores', { maquina: MAQUINA, protocolo: equipamento.protocolo, conexao: equipamento.conexao, limite: 6000, silencio: 30 });
  if (!await aguardar(async () => (await maquina()).sinal.contador !== null, 15)) throw new Error(`Sem sinal: ${(await maquina()).sinal.erro}`);
  const totalAntes = await total();
  await api('/api/sensores/contagem', { maquina: MAQUINA, contando: true, semConferencia: true });
  await pausa(3); // a primeira leitura vira o ponto de partida
  await api('/api/conferencia/iniciar', { maquina: MAQUINA, responsavel: 'Teste automático' });
  girando = true;
  await pausa(3);
  for (const [nome, provocar] of [
    ...equipamento.falhas,
    ['queda do leitor', () => derrubar('leitor')],
    ['queda do núcleo', () => derrubar('nucleo')],
    ['queda do Node-RED', () => derrubar('node-red')],
    ['queda do Mosquitto', () => derrubar('mosquitto')],
    ...(PELO_VIGIA ? [['queda do InfluxDB', () => derrubar('influxdb')], ['queda do Grafana', () => derrubar('grafana')]] : []),
  ]) {
    await provocar();
    console.log(`provocada: ${nome}`);
  }
  await pausa(2);
  girando = false;
  await aguardar(async () => { const m = await maquina(); return m.sinal.contador === contador() && m.conferencia.sistema === gerados; }, 60);
  const { sistema } = (await maquina()).conferencia;
  const produzido = await total() - totalAntes;
  console.table([{ gerado: gerados, conferencia: sistema, producao: produzido, soLeitura: equipamento.soLeitura(), segundos: Math.round((Date.now() - inicio) / 1000) }]);
  ok = gerados > 200 && sistema === gerados && produzido === gerados && equipamento.soLeitura();
  await api('/api/conferencia/concluir', { maquina: MAQUINA, manual: gerados, observacoes: 'Equipamento simulado' });
} finally {
  clearInterval(relogio);
  await equipamento.fechar();
}
console.log(ok ? 'Contagem exata, sem escrever no equipamento.' : 'FALHA: os números não conferem.');
process.exitCode = ok ? 0 : 1;
