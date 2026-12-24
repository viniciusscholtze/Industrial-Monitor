import { createServer } from 'node:net';

const LEITURAS = { 1: 'bits', 2: 'bits', 3: 'registradores', 4: 'registradores' };

/**
 * Imita um módulo contador Modbus TCP, para testar a leitura sem equipamento.
 * registradores e bits: funções que recebem a posição e devolvem o valor atual, ou undefined se não existir.
 */
export function criarModuloModbus({ registradores = () => undefined, bits = () => undefined }) {
  const conexoes = new Set();
  const funcoesRecebidas = new Set();
  let mudo = false;

  function responder(pedido) {
    const [funcao, posicao, quantidade] = [pedido[7], pedido.readUInt16BE(8), pedido.readUInt16BE(10)];
    funcoesRecebidas.add(funcao);
    const montar = (corpo) => {
      const quadro = Buffer.alloc(7 + corpo.length);
      pedido.copy(quadro, 0, 0, 4);
      quadro.writeUInt16BE(corpo.length + 1, 4);
      quadro[6] = pedido[6];
      corpo.copy(quadro, 7);
      return quadro;
    };
    const recusar = (codigo) => montar(Buffer.from([funcao + 128, codigo]));
    if (!LEITURAS[funcao]) return recusar(1);
    const valores = Array.from({ length: quantidade }, (_, i) => (LEITURAS[funcao] === 'bits' ? bits : registradores)(posicao + i));
    if (valores.some((v) => v === undefined)) return recusar(2);
    const dados = LEITURAS[funcao] === 'bits' ? Buffer.alloc(Math.ceil(quantidade / 8)) : Buffer.alloc(quantidade * 2);
    valores.forEach((v, i) => { if (LEITURAS[funcao] === 'bits') dados[i >> 3] |= Number(v) << (i % 8); else dados.writeUInt16BE(v, i * 2); });
    return montar(Buffer.concat([Buffer.from([funcao, dados.length]), dados]));
  }

  const servidor = createServer((c) => {
    conexoes.add(c);
    let recebido = Buffer.alloc(0);
    c.on('error', () => {});
    c.on('close', () => conexoes.delete(c));
    c.on('data', (dados) => {
      recebido = Buffer.concat([recebido, dados]);
      while (recebido.length >= 12) {
        const resposta = responder(recebido.subarray(0, 12));
        recebido = recebido.subarray(12);
        // Em dois pedaços, como a rede pode entregar.
        if (!mudo) { c.write(resposta.subarray(0, 5)); setImmediate(() => { if (!c.destroyed) c.write(resposta.subarray(5)); }); }
      }
    });
  });

  return {
    funcoesRecebidas,
    abrir: (porta = 0, endereco = '127.0.0.1') => new Promise((ok, falhar) => { servidor.once('error', falhar); servidor.listen(porta, endereco, () => ok(servidor.address().port)); }),
    silenciar(valor) { mudo = valor; },
    derrubarConexoes() { for (const c of conexoes) c.destroy(); },
    fechar: () => new Promise((ok) => { for (const c of conexoes) c.destroy(); servidor.close(ok); }),
  };
}
