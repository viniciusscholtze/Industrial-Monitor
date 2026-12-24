import { validarTurnos } from '../dominio/turnos.js';
import { ErroDeUso } from '../erros.js';

const CODIGO = /^[A-Z0-9][A-Z0-9-]{0,19}$/;

export function texto(valor, nome, { maximo = 200, obrigatorio = true } = {}) {
  if (valor === undefined || valor === null) valor = '';
  if (typeof valor !== 'string' || valor.length > maximo) throw new ErroDeUso(`${nome}: texto inválido`);
  if (obrigatorio && !valor.trim()) throw new ErroDeUso(`Preencha o campo ${nome}`);
  return valor.trim();
}
export const numeroOuNulo = (valor, nome, { inteiro = true, maximo = 1e9 } = {}) => {
  if (valor === null || valor === undefined) return null;
  if (typeof valor !== 'number' || !(valor > 0) || valor > maximo || (inteiro && !Number.isInteger(valor))) {
    throw new ErroDeUso(`${nome}: informe um número ${inteiro ? 'inteiro ' : ''}maior que zero`);
  }
  return valor;
};

/** Máquinas, turnos e parâmetros de produção, com histórico de alterações. */
export function criarCadastro(banco) {
  const sql = {
    maquina: banco.prepare('SELECT * FROM maquinas WHERE codigo = ?'),
    maquinas: banco.prepare('SELECT * FROM maquinas ORDER BY ativa DESC, codigo'),
    inserirMaquina: banco.prepare(`
      INSERT INTO maquinas (codigo, nome, descricao, tipo, unidade_singular, unidade_plural, monitoramento_ativo, ativa, intervalo_inatividade_segundos)
      VALUES (@codigo, @nome, @descricao, @tipo, @unidadeSingular, @unidadePlural, @monitoramentoAtivo, @ativa, @intervaloInatividade)`),
    alterarMaquina: banco.prepare(`
      UPDATE maquinas SET nome = @nome, descricao = @descricao, tipo = @tipo, monitoramento_ativo = @monitoramentoAtivo,
        ativa = @ativa, intervalo_inatividade_segundos = @intervaloInatividade WHERE codigo = @codigo`),
    turnos: banco.prepare('SELECT * FROM turnos WHERE maquina_id = @id AND vigente_desde <= @em AND (vigente_ate IS NULL OR vigente_ate > @em) ORDER BY inicio'),
    versoesDeTurnos: banco.prepare('SELECT * FROM turnos WHERE maquina_id = ? AND (vigente_ate IS NULL OR vigente_ate > ?)'),
    encerrarTurnos: banco.prepare('UPDATE turnos SET vigente_ate = ? WHERE maquina_id = ? AND vigente_ate IS NULL'),
    inserirTurno: banco.prepare('INSERT INTO turnos (maquina_id, nome, inicio, fim, dias, pausas, vigente_desde) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    parametros: banco.prepare(`
      SELECT ciclo_ideal_segundos AS cicloIdeal, meta_hora AS metaHora, meta_turno AS metaTurno, meta_dia AS metaDia
      FROM parametros_producao WHERE maquina_id = @id AND vigente_desde <= @em AND (vigente_ate IS NULL OR vigente_ate > @em)`),
    encerrarParametros: banco.prepare('UPDATE parametros_producao SET vigente_ate = ? WHERE maquina_id = ? AND vigente_ate IS NULL'),
    inserirParametros: banco.prepare(`
      INSERT INTO parametros_producao (maquina_id, ciclo_ideal_segundos, meta_hora, meta_turno, meta_dia, vigente_desde)
      VALUES (?, @cicloIdeal, @metaHora, @metaTurno, @metaDia, ?)`),
    auditar: banco.prepare(`
      INSERT INTO auditoria (usuario, acao, entidade, entidade_id, valor_anterior, valor_novo) VALUES (?, ?, ?, ?, ?, ?)`),
    auditoria: banco.prepare(`
      SELECT a.horario, a.usuario, a.acao, a.entidade, m.codigo AS maquina, a.valor_anterior AS anterior, a.valor_novo AS novo
      FROM auditoria a LEFT JOIN maquinas m ON m.id = a.entidade_id AND a.entidade IN ('maquina', 'turnos', 'parametros', 'sensor', 'contagem')
      ORDER BY a.id DESC LIMIT 100`),
  };
  const SEM_PARAMETROS = { cicloIdeal: null, metaHora: null, metaTurno: null, metaDia: null };
  const auditar = (usuario, acao, entidade, id, anterior, novo) => sql.auditar.run(
    usuario, acao, entidade, id, anterior === null ? null : JSON.stringify(anterior), JSON.stringify(novo));

  function exigirMaquina(codigo) {
    const maquina = typeof codigo === 'string' ? sql.maquina.get(codigo) : undefined;
    if (!maquina) throw new ErroDeUso('Máquina não encontrada');
    return maquina;
  }
  const lerTurno = (t) => ({ nome: t.nome, inicio: t.inicio, fim: t.fim, dias: JSON.parse(t.dias), pausas: JSON.parse(t.pausas) });
  const lerTurnos = (id, em) => sql.turnos.all({ id, em: em.toISOString() }).map(lerTurno);
  const lerParametros = (id, em) => sql.parametros.get({ id, em: em.toISOString() }) ?? SEM_PARAMETROS;
  const apresentar = (m) => ({
    codigo: m.codigo, nome: m.nome, descricao: m.descricao, tipo: m.tipo,
    unidadeSingular: m.unidade_singular, unidadePlural: m.unidade_plural,
    monitoramentoAtivo: m.monitoramento_ativo === 1, ativa: m.ativa === 1, intervaloInatividade: m.intervalo_inatividade_segundos,
  });

  return {
    auditar,
    exigirMaquina,
    maquinasAtivas: () => sql.maquinas.all().filter((m) => m.ativa === 1),
    turnosEm: lerTurnos,
    /** Todas as versões de turnos que valeram em algum momento depois da data. */
    versoesDeTurnos: (id, desde) => sql.versoesDeTurnos.all(id, desde.toISOString()).map((t) => ({
      turno: lerTurno(t), desde: Date.parse(t.vigente_desde), ate: t.vigente_ate && Date.parse(t.vigente_ate),
    })),
    parametrosEm: lerParametros,
    auditoria: () => sql.auditoria.all(),
    configuracao: (agora = new Date()) => sql.maquinas.all().map((m) => ({
      ...apresentar(m), turnos: lerTurnos(m.id, agora), parametros: lerParametros(m.id, agora),
    })),

    salvarMaquina: banco.transaction((dados, usuario) => {
      const codigo = texto(dados.codigo, 'Código', { maximo: 20 }).toUpperCase();
      if (!CODIGO.test(codigo)) throw new ErroDeUso('Código: use só letras sem acento, números e hífen');
      const atual = sql.maquina.get(codigo);
      if (dados.nova && atual) throw new ErroDeUso(`Já existe uma máquina com o código ${codigo}`);
      if (!dados.nova && !atual) throw new ErroDeUso('Máquina não encontrada');
      const nova = {
        codigo, nome: texto(dados.nome, 'Nome', { maximo: 80 }), descricao: texto(dados.descricao, 'Descrição', { maximo: 500, obrigatorio: false }),
        tipo: texto(dados.tipo, 'Tipo', { maximo: 60 }),
        // A unidade não muda depois do cadastro: isso misturaria unidades diferentes no mesmo histórico.
        unidadeSingular: atual ? atual.unidade_singular : texto(dados.unidadeSingular, 'Unidade no singular', { maximo: 30 }),
        unidadePlural: atual ? atual.unidade_plural : texto(dados.unidadePlural, 'Unidade no plural', { maximo: 30 }),
        monitoramentoAtivo: dados.monitoramentoAtivo === true, ativa: dados.ativa === true,
        intervaloInatividade: numeroOuNulo(dados.intervaloInatividade, 'Tempo sem pulsos', { maximo: 86_400 }) ?? 60,
      };
      if (!/^[\p{L}\d-]+$/u.test(nova.unidadeSingular + nova.unidadePlural)) throw new ErroDeUso('Unidade: use uma única palavra');
      const valores = { ...nova, monitoramentoAtivo: Number(nova.monitoramentoAtivo), ativa: Number(nova.ativa) };
      if (atual) sql.alterarMaquina.run(valores); else sql.inserirMaquina.run(valores);
      auditar(usuario, atual ? 'alterar' : 'cadastrar', 'maquina', exigirMaquina(codigo).id, atual ? apresentar(atual) : null, nova);
    }),

    salvarTurnos: banco.transaction((codigo, turnos, usuario, agora = new Date()) => {
      const { id } = exigirMaquina(codigo);
      const novos = validarTurnos(turnos);
      const atuais = lerTurnos(id, agora);
      if (JSON.stringify(atuais) === JSON.stringify([...novos].sort((a, b) => a.inicio.localeCompare(b.inicio)))) return;
      const horario = agora.toISOString();
      sql.encerrarTurnos.run(horario, id);
      for (const t of novos) sql.inserirTurno.run(id, t.nome, t.inicio, t.fim, JSON.stringify(t.dias), JSON.stringify(t.pausas), horario);
      auditar(usuario, 'alterar', 'turnos', id, atuais, novos);
    }),

    salvarParametros: banco.transaction((codigo, dados, usuario, agora = new Date()) => {
      const { id } = exigirMaquina(codigo);
      const novos = {
        cicloIdeal: numeroOuNulo(dados?.cicloIdeal, 'Tempo de ciclo ideal', { inteiro: false, maximo: 86_400 }),
        metaHora: numeroOuNulo(dados?.metaHora, 'Meta por hora'), metaTurno: numeroOuNulo(dados?.metaTurno, 'Meta por turno'),
        metaDia: numeroOuNulo(dados?.metaDia, 'Meta diária'),
      };
      const atuais = lerParametros(id, agora);
      if (JSON.stringify(atuais) === JSON.stringify(novos)) return;
      const horario = agora.toISOString();
      sql.encerrarParametros.run(horario, id);
      sql.inserirParametros.run(id, horario, novos);
      auditar(usuario, 'alterar', 'parametros', id, atuais, novos);
    }),
  };
}
