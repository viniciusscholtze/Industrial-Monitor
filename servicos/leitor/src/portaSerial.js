import { createConnection } from 'node:net';
import { SerialPort } from 'serialport';

const VELOCIDADE = 115200;

/** Portas USB do computador. */
export const portasDoComputador = {
  listar: () => SerialPort.list(),
  abrir: (caminho) => new Promise((ok, falhar) => {
    const porta = new SerialPort({ path: caminho, baudRate: VELOCIDADE, autoOpen: false });
    porta.open((erro) => {
      if (erro) return falhar(erro);
      // A Leonardo só envia quando o computador sinaliza que está ouvindo.
      return porta.set({ dtr: true, rts: true }, (falha) => { if (falha) { porta.destroy(); falhar(falha); } else ok(porta); });
    });
  }),
};

/** Placa simulada numa porta de rede local. Usada só na instalação de teste. */
export const placaDeTeste = (portaRede) => ({
  listar: async () => [{ path: 'COM99', friendlyName: 'Placa simulada (COM99)', vendorId: '2341' }],
  abrir: () => new Promise((ok, falhar) => {
    const conexao = createConnection({ host: '127.0.0.1', port: portaRede });
    conexao.once('error', falhar);
    conexao.once('connect', () => { conexao.off('error', falhar); ok(conexao); });
  }),
});
