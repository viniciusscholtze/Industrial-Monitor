import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { join } from 'node:path';

const VALIDADE_MS = 2000;
const PAGINA = {
  '/': ['tv/index.html', 'text/html; charset=utf-8'],
  '/tv': ['tv/index.html', 'text/html; charset=utf-8'],
  '/comum/estilo.css': ['comum/estilo.css', 'text/css; charset=utf-8'],
  '/comum/comum.js': ['comum/comum.js', 'text/javascript; charset=utf-8'],
};
/** Endereços internos. Os de VPN e os da internet ficam de fora. */
export const REDE_LOCAL = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

/**
 * Tela da televisão para outros aparelhos da rede. É um servidor à parte, que só conhece a página e os números
 * dela: comandos, configuração e relatórios não existem aqui.
 */
export function criarTelaNaRede({ pastaInterface, lerProducao, agora = Date.now }) {
  let pronta = { validade: -Infinity, corpo: null };
  // Várias telas ao mesmo tempo não aumentam o trabalho de quem conta a produção.
  const producao = () => {
    if (agora() >= pronta.validade) pronta = { corpo: JSON.stringify(lerProducao()), validade: agora() + VALIDADE_MS };
    return pronta.corpo;
  };
  return createServer(async (req, res) => {
    const responder = (codigo, corpo, tipo = 'text/plain; charset=utf-8') => {
      res.writeHead(codigo, { 'content-type': tipo, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY' });
      res.end(corpo);
    };
    try {
      const nome = (req.headers.host ?? '').replace(/:\d+$/, '');
      // Por nome, um site de fora poderia se passar por este endereço no navegador de alguém da rede.
      if (!isIP(nome) || !REDE_LOCAL.test((req.socket.remoteAddress ?? '').replace(/^::ffff:/, ''))) return responder(403, 'Acesso negado');
      if (req.method !== 'GET') return responder(405, 'Somente consulta');
      const caminho = req.url.split('?')[0];
      if (caminho === '/api/producao') return responder(200, producao(), 'application/json; charset=utf-8');
      if (!Object.hasOwn(PAGINA, caminho)) return responder(404, 'Endereço não encontrado');
      const [arquivo, tipo] = PAGINA[caminho];
      return responder(200, await readFile(join(pastaInterface, arquivo)), tipo);
    } catch (erro) {
      console.error(erro);
      return responder(500, 'Falha interna');
    }
  });
}
