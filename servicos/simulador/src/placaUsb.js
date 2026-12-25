import { createServer } from 'node:net';

function verificacao(texto) { // escrita à parte, para o teste não repetir um eventual erro do leitor
  let crc = 0xffff;
  for (const c of texto) for (let bit = 7, byte = c.charCodeAt(0); bit >= 0; bit -= 1) {
    const sai = ((crc >> 15) ^ (byte >> bit)) & 1;
    crc = (crc << 1) & 0xffff;
    if (sai) crc ^= 0x1021;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}
export const montarLinha = (corpo) => `${corpo};${verificacao(corpo)}\r\n`;

/** Imita o Arduino com aquisicao/arduino/contador: mesmas linhas, numa porta de rede local no lugar da USB. */
export function criarPlacaUsb({ placa = 'A1B2C3D4', intervaloMs = 500 } = {}) {
  const conexoes = new Set();
  let partida = 1;
  let sequencia = 0;
  let contadores = [0, 0];
  let muda = false;
  let recebidos = 0;
  const linha = () => montarLinha(`IM1;${placa};${partida};${sequencia++};${contadores.join(';')}`);
  const relogio = setInterval(() => {
    const texto = linha();
    if (muda) return;
    // Em dois pedaços, como a USB pode entregar.
    for (const c of conexoes) { c.write(texto.slice(0, 9)); setImmediate(() => { if (!c.destroyed) c.write(texto.slice(9)); }); }
  }, intervaloMs);
  const servidor = createServer((c) => {
    conexoes.add(c);
    c.on('error', () => {});
    c.on('data', (d) => { recebidos += d.length; });
    c.on('close', () => conexoes.delete(c));
  });
  return {
    pulso(entrada = 1) { contadores[entrada - 1] += 1; },
    contador: (entrada = 1) => contadores[entrada - 1],
    /** Queda de energia: a contagem recomeça do zero, com outro número de partida. */
    reiniciar() { partida += 1; sequencia = 0; contadores = [0, 0]; for (const c of conexoes) c.destroy(); },
    silenciar(valor) { muda = valor; },
    puxarCabo() { for (const c of conexoes) c.destroy(); },
    bytesRecebidos: () => recebidos,
    abrir: (porta = 0) => new Promise((ok, falhar) => { servidor.once('error', falhar); servidor.listen(porta, '127.0.0.1', () => ok(servidor.address().port)); }),
    fechar: () => new Promise((ok) => { clearInterval(relogio); for (const c of conexoes) c.destroy(); servidor.close(ok); }),
  };
}
