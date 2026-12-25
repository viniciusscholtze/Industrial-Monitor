const FABRICANTES_ARDUINO = ['2341', '2a03'];
const LINHA = /^IM1;([0-9A-F]{8});(\d{1,10});(\d{1,10});(\d{1,10});(\d{1,10})$/;
const LINHA_MAXIMA = 200;
const LISTAR_A_CADA_MS = 3000;
const VALIDADE_MS = 5000;
const REABRIR_APOS_MS = 20_000;

export function calcularVerificacao(texto) { // CRC-16/CCITT-FALSE, igual ao do programa da placa
  let crc = 0xffff;
  for (const byte of Buffer.from(texto, 'latin1')) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i += 1) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Interpreta uma linha enviada pela placa. Devolve null se estiver incompleta ou corrompida. */
export function interpretarLinha(linha) {
  const corte = linha.lastIndexOf(';');
  const partes = LINHA.exec(linha.slice(0, Math.max(corte, 0)));
  if (!partes || calcularVerificacao(partes[0]) !== linha.slice(corte + 1)) return null;
  const [, placa, partida, sequencia, ...contadores] = partes;
  return { inicializacao: `${placa}-${partida}`, sequencia: Number(sequencia), contadores: contadores.map(Number) };
}

function explicar(erro, caminho) {
  if (/access denied|acesso negado|EBUSY|EACCES/i.test(erro.message)) return `a porta ${caminho} está em uso por outro programa. Feche o Arduino IDE`;
  return `não foi possível abrir a porta ${caminho} (${erro.message})`;
}

/**
 * Lê as placas ligadas por USB. Nunca escreve nelas.
 * listar(): portas do computador. abrir(caminho): conexão que emite data, error e close.
 */
export function criarPlacasUsb({ listar, abrir, agora = Date.now }) {
  const abertas = new Map();
  let portas = [];
  let listadasEm = -Infinity;
  let trabalhando = false;
  let encerrado = false;

  /** Porta escolhida ou, sem escolha, a única placa Arduino ligada. Outros aparelhos nunca são abertos por tentativa. */
  function localizar(escolhida) {
    if (escolhida) {
      if (portas.some((p) => p.caminho === escolhida)) return escolhida;
      throw new Error(`a porta ${escolhida} não existe. Verifique o cabo USB`);
    }
    const placas = portas.filter((p) => p.arduino);
    if (placas.length === 1) return placas[0].caminho;
    throw new Error(placas.length ? 'há mais de uma placa Arduino. Escolha a porta' : portas.length ? 'nenhuma placa Arduino identificada. Verifique o cabo USB ou escolha a porta' : 'nenhuma placa ligada por USB');
  }

  function fechar(caminho) {
    const placa = abertas.get(caminho);
    abertas.delete(caminho);
    placa?.conexao?.destroy();
  }

  async function conectar(caminho) {
    const placa = { conexao: null, leitura: null, em: agora(), erro: null };
    abertas.set(caminho, placa);
    try {
      const conexao = await abrir(caminho);
      if (encerrado || abertas.get(caminho) !== placa) { conexao.on('error', () => {}); conexao.destroy(); return; }
      placa.conexao = conexao;
      placa.em = agora();
      let recebido = '';
      conexao.on('data', (dados) => {
        const linhas = (recebido + dados.toString('latin1')).split('\n');
        recebido = linhas.pop().slice(-LINHA_MAXIMA);
        for (const linha of linhas) {
          const leitura = interpretarLinha(linha.trim());
          if (leitura) { placa.leitura = { ...leitura, horario: new Date(agora()) }; placa.em = agora(); }
        }
      });
      conexao.on('error', () => {});
      conexao.on('close', () => { if (abertas.get(caminho) === placa) abertas.delete(caminho); });
    } catch (erro) { placa.erro = explicar(erro, caminho); }
  }

  return {
    portas: () => portas,

    /** Atualiza a lista de portas e abre as que faltam. escolhidas: porta de cada sensor, ou null para localizar. */
    async preparar(escolhidas) {
      if (trabalhando || encerrado) return;
      trabalhando = true;
      try {
        if (agora() - listadasEm >= LISTAR_A_CADA_MS) {
          portas = (await listar()).map((p) => ({ caminho: p.path.toUpperCase(), nome: p.friendlyName ?? p.path, arduino: FABRICANTES_ARDUINO.includes((p.vendorId ?? '').toLowerCase()) }));
          listadasEm = agora();
        }
        const usadas = new Set();
        for (const escolhida of escolhidas) { try { usadas.add(localizar(escolhida)); } catch { /* informado em ler */ } }
        for (const [caminho, placa] of abertas) {
          if (!usadas.has(caminho) || placa.erro || agora() - placa.em > REABRIR_APOS_MS) fechar(caminho);
        }
        await Promise.all([...usadas].filter((c) => !abertas.has(c)).map(conectar));
      } finally { trabalhando = false; }
    },

    /** Última contagem da entrada, ou null se a placa acabou de ser ligada. */
    ler({ porta, entrada }) {
      const caminho = localizar(porta);
      const placa = abertas.get(caminho);
      if (placa?.erro) throw new Error(placa.erro);
      if (!placa || agora() - placa.em > VALIDADE_MS) throw new Error(`a placa na porta ${caminho} não está enviando a contagem. Confira se o programa contador foi gravado nela`);
      if (!placa.leitura) return null;
      const { contadores, ...leitura } = placa.leitura;
      return { ...leitura, contador: contadores[entrada - 1] };
    },

    encerrar() { encerrado = true; for (const caminho of [...abertas.keys()]) fechar(caminho); },
  };
}
