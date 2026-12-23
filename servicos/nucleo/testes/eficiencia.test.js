import assert from 'node:assert/strict';
import { test } from 'node:test';
import { criarAcesso } from '../src/api/acesso.js';
import { abrirBanco } from '../src/armazenamento/banco.js';
import { criarCadastro } from '../src/armazenamento/cadastro.js';
import { criarOcorrencias } from '../src/armazenamento/ocorrenciasOperador.js';
import { criarSituacoes } from '../src/armazenamento/situacoes.js';
import { criarIndicadores } from '../src/indicadores.js';

// Segunda-feira, 5 de janeiro de 2026.
const as = (hora, minuto = 0, segundo = 0, dia = 5) => new Date(2026, 0, dia, hora, minuto, segundo);
const TODOS = [0, 1, 2, 3, 4, 5, 6];
const TURNO = { nome: 'Manhã', inicio: '08:00', fim: '16:00', dias: TODOS, pausas: [{ nome: 'Almoço', inicio: '12:00', fim: '13:00' }] };

function preparar(t) {
  const banco = abrirBanco(':memory:');
  t.after(() => banco.close());
  const cadastro = criarCadastro(banco);
  const situacoes = criarSituacoes(banco);
  const operador = criarOcorrencias(banco, cadastro);
  const indicadores = criarIndicadores({ banco, cadastro, situacoes, ocorrenciasOperador: operador });
  /** Observa a máquina a cada 5 s no período, como o sistema ligado faria. */
  const observar = (estado, de, ate, ultimoPulso = null) => {
    for (let i = de.getTime(); i <= ate.getTime(); i += 5000) {
      const agora = new Date(i);
      situacoes.atualizar(1, 'real', estado, { ultimaLeitura: agora, ultimoPulso: estado === 'produzindo' ? agora : ultimoPulso }, agora);
    }
  };
  const produzir = (quando, unidades) => banco.prepare("INSERT INTO producao_minuto VALUES (1, 'real', ?, ?, 0)").run(quando.toISOString(), unidades);
  const eventos = () => banco.prepare('SELECT estado, inicio, fim FROM eventos_estado ORDER BY inicio').all();
  const paradas = () => banco.prepare('SELECT id, inicio, fim, programada FROM paradas ORDER BY inicio').all();
  return { banco, cadastro, situacoes, operador, indicadores, observar, produzir, eventos, paradas };
}

test('parada começa no último pulso e termina na retomada', (t) => {
  const { observar, eventos, paradas } = preparar(t);
  observar('produzindo', as(8), as(9));
  observar('produzindo', as(9, 0, 5), as(9, 1));
  observar('ligada_sem_produzir', as(9, 1, 5), as(9, 5), as(9)); // último pulso às 9h
  observar('desligada', as(9, 5, 5), as(9, 10), as(9));
  observar('produzindo', as(9, 10, 5), as(9, 20));
  assert.deepEqual(paradas().map((p) => [p.inicio, p.fim]), [[as(9).toISOString(), as(9, 10, 5).toISOString()]]);
  assert.deepEqual(eventos().map((e) => [e.estado, e.inicio]), [
    ['produzindo', as(8).toISOString()], ['ligada_sem_produzir', as(9).toISOString()],
    ['desligada', as(9, 5, 5).toISOString()], ['produzindo', as(9, 10, 5).toISOString()]]);
});

test('sistema desligado no meio da parada: sem pulsos novos, a mesma parada continua', (t) => {
  const { observar, paradas, situacoes } = preparar(t);
  observar('desligada', as(8), as(8, 10), as(7));
  observar('desligada', as(9), as(9, 10), as(7));
  assert.deepEqual(paradas().map((p) => [p.inicio, p.fim]), [[as(8).toISOString(), null]]);
  const semDados = situacoes.eventos(1, 'real', as(8).getTime(), as(10).getTime());
  assert.deepEqual(semDados.map((e) => [e.inicio, e.fim]), [[as(8).getTime(), as(8, 10).getTime()], [as(9).getTime(), as(9, 10).getTime()]]);
});

test('falta de comunicação não cria parada; se houve produção no intervalo, encerra a anterior', (t) => {
  const { observar, paradas } = preparar(t);
  observar('produzindo', as(8), as(8, 10));
  observar('sem_comunicacao', as(8, 10, 5), as(8, 20));
  assert.equal(paradas().length, 0);
  observar('desligada', as(8, 20, 5), as(8, 30), as(8, 10));
  observar('sem_comunicacao', as(8, 30, 5), as(8, 40));
  observar('produzindo', as(8, 40, 5), as(8, 50));
  const [p, ...resto] = paradas();
  assert.equal(resto.length, 0);
  assert.equal(p.fim, as(8, 30).toISOString());
});

test('parada programada sai do tempo programado; indicadores conferem com a conta à mão', (t) => {
  const { cadastro, operador, indicadores, observar, produzir, paradas } = preparar(t);
  cadastro.salvarTurnos('M01', [TURNO], 'teste', as(7));
  cadastro.salvarParametros('M01', { cicloIdeal: 2, metaHora: null, metaTurno: 8000, metaDia: 7000 }, 'teste', as(7));
  observar('produzindo', as(8), as(10));
  observar('desligada', as(10, 0, 5), as(11), as(10));
  observar('produzindo', as(11, 0, 5), as(12));
  produzir(as(9), 4050);
  // 8h às 12h = 240 min. Produzindo ≈ 180 min.
  let r = indicadores.calcular(1, 'real', as(12)).turno;
  assert.ok(Math.abs(r.disponibilidade.valor - 0.75) < 0.001);
  assert.ok(Math.abs(r.performance.valor - 0.75) < 0.001); // 4050 × 2 s = 135 min de 180
  assert.match(r.oee.motivo, /refugo/);
  const [parada] = paradas();
  operador.classificarParada({ id: parada.id, motivoId: 4, programada: true, observacoes: '', responsavel: 'Ana' });
  const janela = indicadores.turnosRecentes(1, 'real', 1, as(12))[0];
  operador.lancarRefugo({ maquinaId: 1, origem: 'real', janela, quantidade: 81, motivo: '', responsavel: 'Ana' }, as(12));
  const tudo = indicadores.calcular(1, 'real', as(12));
  r = tudo.turno;
  assert.ok(r.disponibilidade.valor > 0.999);
  assert.ok(Math.abs(r.qualidade.valor - 0.98) < 1e-9);
  assert.ok(Math.abs(r.oee.valor - 0.75 * 0.98) < 0.001);
  // Meta diária de 7.000 em 7 h programadas: após 4 h, esperam-se 4.000.
  assert.deepEqual(tudo.metas.dia, { meta: 7000, realizado: 4050, percentual: 4050 / 7000, esperado: 4000, diferenca: 50 });
  assert.equal(tudo.metas.turno.realizado, 4050);
  assert.equal(tudo.metas.hora, null);
});

test('mudar metas e turnos não altera turnos encerrados', (t) => {
  const { cadastro, indicadores, observar, produzir } = preparar(t);
  cadastro.salvarTurnos('M01', [TURNO], 'teste', as(7));
  cadastro.salvarParametros('M01', { cicloIdeal: 2 }, 'teste', as(7));
  observar('produzindo', as(8), as(16));
  produzir(as(9), 7200);
  const antes = indicadores.calcular(1, 'real', as(17)).dia;
  cadastro.salvarParametros('M01', { cicloIdeal: 4 }, 'teste', as(18));
  cadastro.salvarTurnos('M01', [{ ...TURNO, inicio: '10:00' }], 'teste', as(18));
  assert.deepEqual(indicadores.calcular(1, 'real', as(19)).dia, antes);
  const nomes = indicadores.turnosRecentes(1, 'real', 2, as(11, 0, 0, 6)).map((x) => new Date(x.inicio).getHours());
  assert.deepEqual(nomes, [10, 8]);
});

test('cadastro feito no meio do turno já vale para o turno em andamento', (t) => {
  const { cadastro, indicadores, observar } = preparar(t);
  observar('produzindo', as(8), as(10));
  cadastro.salvarTurnos('M01', [TURNO], 'teste', as(9));
  assert.equal(indicadores.calcular(1, 'real', as(10)).turno.nome, 'Manhã');
  assert.match(indicadores.calcular(2, 'real', as(10)).dia.oee.motivo, /Nenhum turno/);
});

test('sem turnos cadastrados, mostra os tempos do dia, sem inventar indicadores', (t) => {
  const { indicadores, observar } = preparar(t);
  observar('produzindo', as(8), as(9));
  observar('desligada', as(9, 0, 5), as(9, 30), as(9));
  const r = indicadores.calcular(1, 'real', as(9, 30));
  assert.deepEqual(r.tempos, { funcionando: 3600, parado: 1800 });
  assert.equal(r.turno, null);
  assert.equal(r.dia.oee.valor, null);
  assert.deepEqual(r.metas, { dia: null, turno: null, hora: null });
});

test('refugo: limites, soma e cancelamento', (t) => {
  const { cadastro, operador, indicadores, produzir } = preparar(t);
  cadastro.salvarTurnos('M01', [TURNO], 'teste', as(7));
  produzir(as(9), 100);
  const lancar = (quantidade, responsavel = 'Ana') => operador.lancarRefugo({
    maquinaId: 1, origem: 'real', janela: indicadores.turnosRecentes(1, 'real', 1, as(17))[0], quantidade, responsavel }, as(17));
  assert.throws(() => lancar(101), /maior que a produção/);
  assert.throws(() => lancar(-1), /inteiro/);
  assert.throws(() => lancar(1, ' '), /Responsável/);
  lancar(60);
  assert.throws(() => lancar(41), /maior que a produção/);
  const [r] = operador.refugos('real', as(0));
  operador.cancelarRefugo({ id: r.id, responsavel: 'Ana' });
  assert.throws(() => operador.cancelarRefugo({ id: r.id, responsavel: 'Ana' }), /não encontrado/);
  assert.equal(indicadores.turnosRecentes(1, 'real', 1, as(17))[0].refugos, null);
});

test('máquinas: cadastro, unidade imutável e auditoria', (t) => {
  const { cadastro } = preparar(t);
  const dados = { nova: true, codigo: 'm03', nome: 'Rebobinadeira', tipo: 'rebobinadeira', unidadeSingular: 'rolo', unidadePlural: 'rolos', monitoramentoAtivo: true, ativa: true, intervaloInatividade: 30 };
  cadastro.salvarMaquina(dados, 'administrador');
  assert.throws(() => cadastro.salvarMaquina(dados, 'administrador'), /Já existe/);
  assert.throws(() => cadastro.salvarMaquina({ ...dados, codigo: 'M 4' }, 'administrador'), /Código/);
  assert.throws(() => cadastro.salvarMaquina({ ...dados, codigo: 'M04', unidadePlural: 'rolos,x=1' }, 'administrador'), /única palavra/);
  cadastro.salvarMaquina({ ...dados, nova: false, nome: 'Outra', unidadePlural: 'folhas', ativa: false }, 'administrador');
  const m = cadastro.configuracao().find((x) => x.codigo === 'M03');
  assert.deepEqual([m.nome, m.unidadePlural, m.ativa], ['Outra', 'rolos', false]);
  assert.deepEqual(cadastro.auditoria().map((a) => [a.acao, a.maquina]), [['alterar', 'M03'], ['cadastrar', 'M03']]);
  assert.throws(() => cadastro.salvarParametros('M01', { cicloIdeal: -1 }, 'x'), /maior que zero/);
});

test('acesso do administrador: senha, sessão e bloqueio por tentativas', () => {
  let instante = 0;
  const acesso = criarAcesso({ senha: 'certa', agora: () => instante });
  const req = (cookie) => ({ headers: { cookie } });
  const cookie = acesso.entrar('certa');
  assert.match(cookie, /HttpOnly; SameSite=Strict/);
  const valor = cookie.split(';')[0];
  assert.equal(acesso.autorizado(req(valor)), true);
  assert.equal(acesso.autorizado(req('im_sessao=x')), false);
  assert.equal(acesso.autorizado(req()), false);
  for (let i = 0; i < 5; i += 1) assert.throws(() => acesso.entrar('errada'), /incorreta/);
  assert.throws(() => acesso.entrar('certa'), /Aguarde/);
  instante = 60_001;
  acesso.entrar('certa');
  acesso.sair(req(valor));
  assert.equal(acesso.autorizado(req(valor)), false);
});

test('interrupção curta não pede motivo ao operador', (t) => {
  const { observar, operador, paradas } = preparar(t);
  observar('desligada', as(8), as(8, 0, 10));
  observar('produzindo', as(8, 0, 15), as(8, 5));
  observar('desligada', as(8, 5, 5), as(8, 10), as(8, 5));
  assert.equal(paradas().length, 2);
  assert.deepEqual(operador.paradas('real', as(0), as(8, 10)).map((p) => [p.inicio, p.emAndamento]), [[as(8, 5).toISOString(), true]]);
});
