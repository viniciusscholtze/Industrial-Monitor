import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';

const PAGINAS = { '/': 'simulador/index.html' };
const LIMITE_CORPO = 10_000;
const ENDERECOS_LOCAIS = new Set(['127.0.0.1', 'localhost']);

class ErroHttp extends Error {
  constructor(codigo, mensagem) { super(mensagem); this.codigo = codigo; }
}

/** API local do núcleo e páginas da tela. */
export function criarServidor({ rotas, atalhos = {}, pastaInterface, chaveInterna, aoEncerrar }) {
  return createServer(async (req, res) => {
    const responder = (codigo, corpo, tipo = 'application/json; charset=utf-8') => {
      res.writeHead(codigo, {
        'content-type': tipo, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
      });
      res.end(tipo.startsWith('application/json') ? JSON.stringify(corpo) : corpo);
    };
    try {
      conferirOrigem(req);
      const { pathname, searchParams } = new URL(req.url, 'http://local');
      const chave = `${req.method} ${pathname}`;
      if (chave === 'POST /interno/encerrar') {
        if (req.headers['x-chave-interna'] !== chaveInterna) throw new ErroHttp(403, 'Acesso negado');
        responder(202, { situacao: 'encerrando' });
        return void aoEncerrar();
      }
      if (req.method === 'GET' && Object.hasOwn(PAGINAS, pathname)) {
        return responder(200, await readFile(join(pastaInterface, PAGINAS[pathname])), 'text/html; charset=utf-8');
      }
      if (req.method === 'GET' && Object.hasOwn(atalhos, pathname)) {
        res.writeHead(302, { location: atalhos[pathname] });
        return void res.end();
      }
      if (!Object.hasOwn(rotas, chave)) throw new ErroHttp(404, 'Endereço não encontrado');
      const corpo = req.method === 'POST' ? await lerJson(req) : null;
      return responder(200, rotas[chave]({ corpo, parametros: searchParams }) ?? { situacao: 'ok' });
    } catch (erro) {
      if (erro instanceof ErroHttp) return responder(erro.codigo, { erro: erro.message });
      if (erro instanceof TypeError) return responder(400, { erro: erro.message });
      console.error(erro);
      return responder(500, { erro: 'Falha interna' });
    }
  });
}

/** Impede que outro site aberto no navegador envie comandos a este computador. */
function conferirOrigem(req) {
  const nome = (req.headers.host ?? '').replace(/:\d+$/, '');
  if (!ENDERECOS_LOCAIS.has(nome)) throw new ErroHttp(403, 'Acesso negado');
  if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) throw new ErroHttp(403, 'Acesso negado');
}

async function lerJson(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new ErroHttp(415, 'Envie os dados em JSON');
  const partes = [];
  let tamanho = 0;
  for await (const parte of req) {
    tamanho += parte.length;
    if (tamanho > LIMITE_CORPO) throw new ErroHttp(413, 'Dados grandes demais');
    partes.push(parte);
  }
  let corpo;
  try { corpo = JSON.parse(Buffer.concat(partes).toString('utf8')); } catch { throw new ErroHttp(400, 'JSON inválido'); }
  if (corpo === null || typeof corpo !== 'object') throw new ErroHttp(400, 'JSON inválido');
  return corpo;
}
