import { createConnection } from 'node:net';

/**
 * Funções Modbus permitidas. São todas de leitura: o leitor não tem como escrever no módulo.
 */
const FUNCOES = { bobina: 1, entrada_digital: 2, retencao: 3, entrada: 4 };
const ERROS = { 1: 'função não aceita', 2: 'registrador inexistente', 3: 'quantidade inválida', 4: 'falha interna do módulo', 6: 'módulo ocupado', 11: 'dispositivo não respondeu' };
const TAMANHO_MAXIMO = 260;

/** Conexão Modbus TCP com um módulo. Faz um pedido por vez, como muitos módulos exigem. */
export function criarClienteModbus({ endereco, porta, prazoMs = 2000 }) {
  let conexao = null;
  let recebido = Buffer.alloc(0);
  let transacao = 0;
  let pendente = null;
  let fila = Promise.resolve();

  function derrubar(erro) {
    conexao?.destroy();
    conexao = null;
    recebido = Buffer.alloc(0);
    const p = pendente;
    pendente = null;
    p?.falhar(erro);
  }

  function conectar() {
    return new Promise((ok, falhar) => {
      const nova = createConnection({ host: endereco, port: porta });
      const prazo = setTimeout(() => nova.destroy(new Error('o módulo não respondeu')), prazoMs);
      const falhou = (erro) => { clearTimeout(prazo); falhar(new Error(erro.code === 'ECONNREFUSED' ? 'o módulo recusou a conexão' : erro.code ? `sem conexão com o módulo (${erro.code})` : erro.message)); };
      nova.once('error', falhou);
      nova.once('connect', () => {
        clearTimeout(prazo);
        nova.off('error', falhou);
        nova.setNoDelay(true);
        conexao = nova;
        nova.on('data', aoReceber);
        nova.on('error', () => {});
        nova.on('close', () => { if (conexao === nova) derrubar(new Error('o módulo encerrou a conexão')); });
        ok();
      });
    });
  }

  function aoReceber(dados) {
    recebido = Buffer.concat([recebido, dados]);
    while (recebido.length >= 8) {
      const tamanho = recebido.readUInt16BE(4) + 6;
      if (recebido.readUInt16BE(2) !== 0 || tamanho < 9 || tamanho > TAMANHO_MAXIMO) return derrubar(new Error('resposta que não é Modbus TCP'));
      if (recebido.length < tamanho) return undefined;
      const quadro = recebido.subarray(0, tamanho);
      recebido = recebido.subarray(tamanho);
      // Resposta atrasada de um pedido que já venceu: não pertence ao pedido atual.
      if (!pendente || quadro.readUInt16BE(0) !== pendente.transacao) continue;
      const p = pendente;
      pendente = null;
      p.receber(quadro);
    }
    return undefined;
  }

  async function pedir(unidade, tabela, posicao, quantidade) {
    if (!conexao) await conectar();
    const funcao = FUNCOES[tabela];
    transacao = (transacao + 1) % 65536;
    const pedido = Buffer.alloc(12);
    pedido.writeUInt16BE(transacao, 0);
    pedido.writeUInt16BE(6, 4);
    pedido.writeUInt8(unidade, 6);
    pedido.writeUInt8(funcao, 7);
    pedido.writeUInt16BE(posicao, 8);
    pedido.writeUInt16BE(quantidade, 10);
    let prazo;
    try {
      const quadro = await new Promise((receber, falhar) => {
        pendente = { transacao, receber, falhar };
        prazo = setTimeout(() => derrubar(new Error('o módulo não respondeu a tempo')), prazoMs);
        conexao.write(pedido);
      });
      if (quadro[6] !== unidade) throw new Error('resposta de outro dispositivo');
      if (quadro[7] === funcao + 128) throw new Error(`o módulo recusou a leitura: ${ERROS[quadro[8]] ?? `código ${quadro[8]}`}`);
      const bytes = tabela === 'bobina' || tabela === 'entrada_digital' ? Math.ceil(quantidade / 8) : quantidade * 2;
      if (quadro[7] !== funcao || quadro[8] !== bytes || quadro.length !== 9 + bytes) throw new Error('resposta incompleta do módulo');
      return quadro.subarray(9);
    } finally { clearTimeout(prazo); }
  }

  return {
    ler(unidade, tabela, posicao, quantidade) {
      const resultado = fila.then(() => pedir(unidade, tabela, posicao, quantidade));
      fila = resultado.catch(() => {});
      return resultado;
    },
    encerrar: () => derrubar(new Error('leitor encerrado')),
  };
}

export function lerContador(dados, formato) {
  if (formato === 'uint16') return dados.readUInt16BE(0);
  const [primeiro, segundo] = [dados.readUInt16BE(0), dados.readUInt16BE(2)];
  // Os módulos divergem sobre qual dos dois registradores vem primeiro.
  return formato === 'uint32' ? primeiro * 65536 + segundo : segundo * 65536 + primeiro;
}
