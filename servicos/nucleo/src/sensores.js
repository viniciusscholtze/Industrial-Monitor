import { numeroOuNulo, texto } from './armazenamento/cadastro.js';
import { validarConexao } from './dominio/conexao.js';
import { avaliarLeitura } from './dominio/contagem.js';
import { ErroDeUso } from './erros.js';

const VALIDADE_MS = 10_000;
const TOPICO_FONTES = 'im/v1/aquisicao/fontes';

/** Cadastro dos sensores reais, situação do sinal e conferência com a contagem manual. */
export function criarSensores({ banco, cadastro, publicar, agora = () => new Date() }) {
  const sql = {
    todas: banco.prepare(`
      SELECT f.*, m.codigo FROM fontes_sinal f JOIN maquinas m ON m.id = f.maquina_id
      WHERE f.origem = 'real' AND f.conexao IS NOT NULL ORDER BY m.codigo`),
    daMaquina: banco.prepare("SELECT * FROM fontes_sinal WHERE maquina_id = ? AND origem = 'real'"),
    porIdentificador: banco.prepare("SELECT * FROM fontes_sinal WHERE identificador = ? AND origem = 'real'"),
    inserir: banco.prepare(`
      INSERT INTO fontes_sinal (maquina_id, identificador, origem, protocolo, conexao, modulo_contador, zera_ao_reiniciar, limite_unidades_minuto, silencio_segundos, ativa, contando)
      VALUES (@maquinaId, @identificador, 'real', @protocolo, @conexao, @moduloContador, @zeraAoReiniciar, @limite, @silencio, @ativa, 0)`),
    alterar: banco.prepare(`
      UPDATE fontes_sinal SET protocolo = @protocolo, conexao = @conexao, modulo_contador = @moduloContador, zera_ao_reiniciar = @zeraAoReiniciar, limite_unidades_minuto = @limite,
        silencio_segundos = @silencio, ativa = @ativa, contando = @contando WHERE id = @id`),
    contar: banco.prepare('UPDATE fontes_sinal SET contando = ? WHERE id = ?'),
    // Sem referência, a próxima leitura vira o novo ponto de partida.
    esquecerReferencia: banco.prepare('DELETE FROM estado_fonte WHERE fonte_id = ?'),
    aberta: banco.prepare('SELECT * FROM conferencias WHERE fonte_id = ? AND fim IS NULL'),
    abrir: banco.prepare('INSERT INTO conferencias (fonte_id, conexao, inicio, ultima_leitura, responsavel) VALUES (?, ?, ?, ?, ?)'),
    avancar: banco.prepare('UPDATE conferencias SET ultima_leitura = ?, sistema = sistema + ?, avisos = avisos + ? WHERE id = ?'),
    concluir: banco.prepare('UPDATE conferencias SET fim = ?, manual = ?, observacoes = ? WHERE id = ?'),
    cancelar: banco.prepare('DELETE FROM conferencias WHERE id = ?'),
    concluidas: banco.prepare('SELECT * FROM conferencias WHERE fonte_id = ? AND fim IS NOT NULL ORDER BY id DESC LIMIT 20'),
  };
  /** Última leitura recebida de cada fonte, conte ela ou não. */
  const ultimas = new Map();
  let leitor = { fontes: {} };
  let leitorEm = 0;

  const anunciar = () => publicar(TOPICO_FONTES, {
    fontes: sql.todas.all().filter((f) => f.ativa === 1)
      .map((f) => ({ fonte: f.identificador, maquina: f.codigo, protocolo: f.protocolo, conexao: JSON.parse(f.conexao) })),
  }, { retain: true });

  function exigirFonte(codigo) {
    const fonte = sql.daMaquina.get(cadastro.exigirMaquina(codigo).id);
    if (!fonte) throw new ErroDeUso('Cadastre antes o sensor desta máquina');
    return fonte;
  }
  const leituraRecente = (fonte) => {
    const leitura = ultimas.get(fonte.identificador);
    return leitura && agora() - leitura.recebidaEm <= VALIDADE_MS ? leitura : null;
  };
  const apresentar = (f) => ({
    protocolo: f.protocolo, conexao: JSON.parse(f.conexao), limite: f.limite_unidades_minuto, silencio: f.silencio_segundos,
    ativa: f.ativa === 1, contando: f.contando === 1,
  });
  const conferidaExata = (fonte) => sql.concluidas.all(fonte.id).some((c) => c.conexao === fonte.conexao && c.sistema > 0 && c.sistema === c.manual);
  const apresentarConferencia = (c) => c && ({
    inicio: c.inicio, fim: c.fim, sistema: c.sistema, manual: c.manual, avisos: c.avisos, responsavel: c.responsavel, observacoes: c.observacoes,
  });

  function conferir(fonte, leitura) {
    const c = sql.aberta.get(fonte.id);
    if (!c) return;
    const guardada = c.ultima_leitura && JSON.parse(c.ultima_leitura);
    const anterior = guardada && { ...guardada, horario: new Date(guardada.horario) };
    // Mensagem atrasada, de antes de o módulo reiniciar.
    if (anterior && leitura.inicializacao !== anterior.inicializacao && leitura.horario < anterior.horario) return;
    // A mesma conta da produção oficial, para a conferência valer para ela.
    const { situacao, incremento, aviso } = avaliarLeitura(anterior, leitura, {
      moduloContador: fonte.modulo_contador, zeraAoReiniciar: fonte.zera_ao_reiniciar === 1,
      limiteUnidadesMinuto: fonte.limite_unidades_minuto, silencioSegundos: fonte.silencio_segundos,
    });
    if (situacao === 'repetida') return;
    const aceita = situacao !== 'suspeita';
    sql.avancar.run(aceita ? resumir(leitura) : c.ultima_leitura, incremento, aviso ? 1 : 0, c.id);
  }
  const resumir = ({ inicializacao, sequencia, contador, horario }) => JSON.stringify({ inicializacao, sequencia, contador, horario: horario.toISOString() });

  return {
    anunciar,
    atualizarLeitor(estado) { leitor = estado; leitorEm = agora().getTime(); },

    /** Acompanha uma leitura real. Devolve se ela deve entrar na produção. */
    observar(leitura) {
      const fonte = sql.porIdentificador.get(leitura.fonte);
      if (!fonte || fonte.ativa !== 1 || fonte.conexao === null) return true; // a contagem decide e registra a recusa
      ultimas.set(leitura.fonte, leitura);
      conferir(fonte, leitura);
      return fonte.contando === 1;
    },

    listar() {
      const leitorAtivo = agora().getTime() - leitorEm <= VALIDADE_MS;
      return {
        leitorAtivo,
        portas: (leitorAtivo && leitor.portas) || [],
        maquinas: cadastro.maquinasAtivas().map((m) => {
          const base = { codigo: m.codigo, nome: m.nome, unidade: m.unidade_plural };
          const fonte = sql.daMaquina.get(m.id);
          if (!fonte) return { ...base, sensor: null, conferencias: [] };
          const leitura = leituraRecente(fonte);
          return {
            ...base, sensor: apresentar(fonte), exata: conferidaExata(fonte),
            sinal: { contador: leitura?.contador ?? null, ligada: leitura?.funcionando ?? null, erro: (leitorAtivo && leitor.fontes?.[fonte.identificador]?.erro) || null },
            conferencia: apresentarConferencia(sql.aberta.get(fonte.id)) ?? null,
            conferencias: sql.concluidas.all(fonte.id).map((c) => ({ ...apresentarConferencia(c), configuracaoAtual: c.conexao === fonte.conexao })),
          };
        }),
      };
    },

    salvar(dados, usuario) {
      banco.transaction(() => {
        const maquina = cadastro.exigirMaquina(dados.maquina);
        const { conexao, moduloContador, zeraAoReiniciar } = validarConexao(dados.protocolo, dados.conexao);
        const limite = numeroOuNulo(dados.limite, 'Velocidade máxima');
        if (limite === null) throw new ErroDeUso('Informe a velocidade máxima: sem ela, uma leitura errada poderia somar produção que não existiu');
        const nova = {
          protocolo: dados.protocolo, conexao: JSON.stringify(conexao), moduloContador, zeraAoReiniciar: Number(zeraAoReiniciar), limite,
          silencio: numeroOuNulo(dados.silencio, 'Segundos sem leitura', { maximo: 3600 }) ?? 30, ativa: Number(dados.ativa !== false),
        };
        const atual = sql.daMaquina.get(maquina.id);
        const repetida = nova.ativa && sql.todas.all().find((f) => f.ativa === 1 && f.maquina_id !== maquina.id && f.protocolo === nova.protocolo && f.conexao === nova.conexao);
        if (repetida) throw new ErroDeUso(`Este sinal já está ligado à ${repetida.codigo}`);
        if (!atual) sql.inserir.run({ ...nova, maquinaId: maquina.id, identificador: `real-${maquina.codigo.toLowerCase()}` });
        else {
          const mesmaLigacao = atual.conexao === nova.conexao && atual.protocolo === nova.protocolo;
          if (!mesmaLigacao && sql.aberta.get(atual.id)) throw new ErroDeUso('Conclua ou cancele a conferência antes de mudar a ligação');
          // Outra ligação é outro contador: sem isto, a diferença entre os dois viraria produção.
          if (!mesmaLigacao) { sql.esquecerReferencia.run(atual.id); ultimas.delete(atual.identificador); }
          sql.alterar.run({ ...nova, id: atual.id, contando: mesmaLigacao ? atual.contando : 0 });
        }
        cadastro.auditar(usuario, atual ? 'alterar' : 'cadastrar', 'sensor', maquina.id, atual ? apresentar(atual) : null, apresentar(sql.daMaquina.get(maquina.id)));
      })();
      anunciar();
    },

    definirContagem: banco.transaction(({ maquina, contando, semConferencia }, usuario) => {
      if (typeof contando !== 'boolean') throw new ErroDeUso('Informe se a contagem deve ficar ligada');
      const fonte = exigirFonte(maquina);
      if ((fonte.contando === 1) === contando) return;
      if (contando && fonte.ativa !== 1) throw new ErroDeUso('O sensor está desativado');
      if (contando && !conferidaExata(fonte) && semConferencia !== true) throw new ErroDeUso('Faça antes uma conferência sem diferença, com a ligação atual');
      if (contando) sql.esquecerReferencia.run(fonte.id);
      sql.contar.run(Number(contando), fonte.id);
      cadastro.auditar(usuario, contando ? 'ligar' : 'desligar', 'contagem', fonte.maquina_id, null, { contando, conferida: conferidaExata(fonte) });
    }),

    iniciarConferencia: banco.transaction(({ maquina, responsavel }) => {
      const fonte = exigirFonte(maquina);
      const nome = texto(responsavel, 'Responsável', { maximo: 60 });
      if (sql.aberta.get(fonte.id)) throw new ErroDeUso('Já há uma conferência em andamento');
      const leitura = leituraRecente(fonte);
      if (!leitura) throw new ErroDeUso('O sistema não está recebendo o sinal desta máquina');
      sql.abrir.run(fonte.id, fonte.conexao, agora().toISOString(), resumir(leitura), nome);
    }),

    concluirConferencia: banco.transaction(({ maquina, manual, observacoes }) => {
      const fonte = exigirFonte(maquina);
      const aberta = sql.aberta.get(fonte.id);
      if (!aberta) throw new ErroDeUso('Não há conferência em andamento');
      if (!Number.isInteger(manual) || manual < 1 || manual > 1e9) throw new ErroDeUso('Contagem manual: informe um número inteiro maior que zero');
      if (!leituraRecente(fonte)) throw new ErroDeUso('Sem sinal agora. Espere a comunicação voltar para a contagem ficar completa');
      sql.concluir.run(agora().toISOString(), manual, texto(observacoes, 'Observações', { maximo: 500, obrigatorio: false }), aberta.id);
    }),

    cancelarConferencia({ maquina }) {
      const aberta = sql.aberta.get(exigirFonte(maquina).id);
      if (!aberta) throw new ErroDeUso('Não há conferência em andamento');
      sql.cancelar.run(aberta.id);
    },
  };
}
