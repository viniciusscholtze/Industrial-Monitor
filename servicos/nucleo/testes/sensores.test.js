import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abrirBanco } from '../src/armazenamento/banco.js';
import { criarCadastro } from '../src/armazenamento/cadastro.js';
import { criarProducao } from '../src/armazenamento/producao.js';
import { criarReceptor } from '../src/mensageria/receptor.js';
import { criarSensores } from '../src/sensores.js';

const LIGACAO = { endereco: '192.168.0.50', porta: 502, unidade: 1, tabela: 'entrada', registrador: 0, formato: 'uint16', ligada: null };

function preparar(t) {
  const banco = abrirBanco(':memory:');
  t.after(() => banco.close());
  let instante = Date.now();
  const publicados = [];
  const cadastro = criarCadastro(banco);
  const producao = criarProducao(banco, () => {});
  const abrir = () => criarSensores({ banco, cadastro, publicar: (topico, m) => publicados.push(m), agora: () => new Date(instante) });
  const c = { sensores: abrir(), cadastro, publicados };
  const receptor = () => criarReceptor({ producao, sensores: c.sensores, simulacao: { ativa: () => false }, registrarEvento() {} });
  let receber = receptor();
  let sequencia = 0;
  c.reiniciarNucleo = () => { c.sensores = abrir(); receber = receptor(); };
  c.passar = (segundos) => { instante += segundos * 1000; };
  c.ler = (contador, { segundos = 1, sessao = 'a' } = {}) => {
    c.passar(segundos);
    receber('im/v1/real/M01/leitura', JSON.stringify({ fonte: 'real-m01', inicializacao: sessao, sequencia: sequencia += 1, contador, horario: new Date(instante).toISOString() }));
  };
  c.salvar = (extra = {}) => c.sensores.salvar({ maquina: 'M01', protocolo: 'modbus', conexao: LIGACAO, limite: 6000, silencio: 30, ativa: true, ...extra }, 'teste');
  c.total = () => producao.resumo('real')[0].total;
  c.situacao = () => c.sensores.listar().maquinas[0];
  c.contar = (contando, extra) => c.sensores.definirContagem({ maquina: 'M01', contando, ...extra }, 'teste');
  return c;
}
// O receptor usa o relógio do computador para recebidaEm; as leituras do teste ficam dentro da tolerância.

test('sinal em conferência não entra na produção; depois de conferido, conta só o que vier', (t) => {
  const c = preparar(t);
  c.salvar();
  assert.equal(c.publicados.at(-1).fontes[0].fonte, 'real-m01');
  c.ler(1000);
  assert.throws(() => c.contar(true), /conferência sem diferença/);
  c.sensores.iniciarConferencia({ maquina: 'M01', responsavel: 'Ana' });
  c.ler(1040); c.ler(1100);
  assert.equal(c.situacao().conferencia.sistema, 100);
  c.sensores.concluirConferencia({ maquina: 'M01', manual: 99 });
  assert.throws(() => c.contar(true), /conferência sem diferença/);
  c.sensores.iniciarConferencia({ maquina: 'M01', responsavel: 'Ana' });
  c.ler(1150);
  c.sensores.concluirConferencia({ maquina: 'M01', manual: 50 });
  c.contar(true);
  assert.equal(c.total(), 0);
  c.ler(1200); // ponto de partida
  c.ler(1210);
  assert.equal(c.total(), 10);
});

test('conferência atravessa volta do contador a zero, falha de comunicação e reinício do sistema', (t) => {
  const c = preparar(t);
  c.salvar();
  c.ler(65500);
  c.sensores.iniciarConferencia({ maquina: 'M01', responsavel: 'Ana' });
  c.ler(65530); c.ler(10);
  c.reiniciarNucleo();
  c.ler(300, { segundos: 60, sessao: 'b' });
  assert.equal(c.situacao().conferencia.sistema, 336);
});

test('leitura impossível não soma e aparece como aviso', (t) => {
  const c = preparar(t);
  c.salvar({ limite: 60 });
  c.ler(100);
  c.sensores.iniciarConferencia({ maquina: 'M01', responsavel: 'Ana' });
  c.ler(9000); c.ler(101);
  assert.deepEqual([c.situacao().conferencia.sistema, c.situacao().conferencia.avisos], [1, 1]);
});

test('mudar a ligação desliga a contagem e não soma a diferença entre dois módulos', (t) => {
  const c = preparar(t);
  c.salvar();
  c.ler(100);
  c.contar(true, { semConferencia: true });
  c.ler(100); c.ler(110);
  c.salvar({ limite: 5000 });
  assert.equal(c.situacao().sensor.contando, true);
  c.salvar({ conexao: { ...LIGACAO, registrador: 2 } });
  assert.equal(c.situacao().sensor.contando, false);
  assert.equal(c.situacao().sinal.contador, null);
  c.contar(true, { semConferencia: true });
  c.ler(150); c.ler(151);
  assert.equal(c.total(), 11);
});

test('sem sinal recente não se inicia nem conclui conferência', (t) => {
  const c = preparar(t);
  c.salvar();
  assert.throws(() => c.sensores.iniciarConferencia({ maquina: 'M01', responsavel: 'Ana' }), /não está recebendo/);
  c.ler(1);
  c.sensores.iniciarConferencia({ maquina: 'M01', responsavel: 'Ana' });
  c.passar(3600);
  assert.throws(() => c.sensores.concluirConferencia({ maquina: 'M01', manual: 5 }), /Sem sinal/);
  c.sensores.cancelarConferencia({ maquina: 'M01' });
  assert.equal(c.situacao().conferencia, null);
});

test('recusa ligações inválidas ou fora da rede local', (t) => {
  const c = preparar(t);
  const recusa = (conexao, motivo) => assert.throws(() => c.salvar({ conexao: { ...LIGACAO, ...conexao } }), motivo);
  recusa({ endereco: '8.8.8.8' }, /rede local/);
  recusa({ endereco: 'modulo.com' }, /formato/);
  recusa({ registrador: 70000 }, /Registrador/);
  recusa({ formato: 'constructor' }, /Formato/);
  recusa({ tabela: 'escrita' }, /registrador/);
  assert.throws(() => c.salvar({ limite: null }), /velocidade máxima/);
  assert.throws(() => c.salvar({ protocolo: 'mqtt', conexao: { topico: 'im/v1/#' } }), /Tópico/);
  c.salvar({ protocolo: 'mqtt', conexao: { topico: 'im/modulos/m01', campoContador: 'total', modulo: null } });
  assert.equal(c.situacao().sensor.conexao.campoContador, 'total');
});

test('Arduino por USB: queda de energia da placa não perde nem repete contagem', (t) => {
  const c = preparar(t);
  const usb = { protocolo: 'usb', conexao: { porta: null, entrada: 1 } };
  c.salvar(usb);
  c.ler(100, { sessao: 'P-1' });
  c.sensores.iniciarConferencia({ maquina: 'M01', responsavel: 'Ana' });
  c.contar(true, { semConferencia: true });
  c.ler(100, { sessao: 'P-1' }); c.ler(110, { sessao: 'P-1' });
  // Religada com o computador desligado: contou 150 desde então, mais do que a última leitura.
  c.ler(150, { sessao: 'P-2', segundos: 60 });
  c.ler(151, { sessao: 'P-2' });
  c.ler(111, { sessao: 'P-1', segundos: -30 }); // mensagem atrasada de antes da queda
  c.passar(30);
  assert.equal(c.situacao().conferencia.sistema, 161);
  assert.equal(c.total(), 161);
  assert.equal(c.situacao().sensor.contando, true);
});

test('Arduino por USB: valida a ligação e não deixa duas máquinas usarem o mesmo sinal', (t) => {
  const c = preparar(t);
  const salvar = (maquina, conexao) => c.salvar({ maquina, protocolo: 'usb', conexao });
  assert.throws(() => salvar('M01', { porta: '/dev/x', entrada: 1 }), /Porta USB/);
  assert.throws(() => salvar('M01', { porta: null, entrada: 3 }), /Entrada/);
  salvar('M01', { porta: 'com3', entrada: 1 });
  assert.equal(c.situacao().sensor.conexao.porta, 'COM3');
  assert.throws(() => salvar('M02', { porta: 'COM3', entrada: 1 }), /M01/);
  salvar('M02', { porta: 'COM3', entrada: 2 });
});
