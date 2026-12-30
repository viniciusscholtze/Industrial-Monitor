import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { ErroDeUso } from '../erros.js';

/** Resposta de uma rota que devolve um arquivo para baixar. */
export class Arquivo {
  constructor(nome, tipo, conteudo) { Object.assign(this, { nome, tipo, conteudo }); }
}

const HTML = 'text/html; charset=utf-8';
const ARQUIVOS = {
  '/': ['inicio/index.html', HTML],
  '/tv': ['tv/index.html', HTML],
  '/simulador': ['simulador/index.html', HTML],
  '/operador': ['operador/index.html', HTML],
  '/configuracao': ['configuracao/index.html', HTML],
  '/sensores': ['sensores/index.html', HTML],
  '/relatorios': ['relatorios/index.html', HTML],
  '/comum/estilo.css': ['comum/estilo.css', 'text/css; charset=utf-8'],
  '/comum/comum.js': ['comum/comum.js', 'text/javascript; charset=utf-8'],
};
const LIMITE_CORPO = 100_000;
const ENDERECOS_LOCAIS = new Set(['127.0.0.1', 'localhost']);

class ErroHttp extends Error {
  constructor(codigo, mensagem) { super(mensagem); this.codigo = codigo; }
}

/** API local do núcleo e páginas da tela. rotasAdmin só atendem quem entrou com a senha. */
export function criarServidor({ rotas, rotasAdmin = {}, atalhos = {}, acesso, pastaInterface, chaveInterna, aoEncerrar }) {
  return createServer(async (req, res) => {
    const responder = (codigo, corpo, tipo = 'application/json; charset=utf-8', extras = {}) => {
      res.writeHead(codigo, {
        'content-type': tipo, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', ...extras,
      });
      res.end(tipo.startsWith('application/json') ? JSON.stringify(corpo) : corpo);
    };
    const responderCookie = (cookie) => responder(200, { situacao: 'ok' }, undefined, { 'set-cookie': cookie });
    try {
      conferirOrigem(req);
      const { pathname, searchParams } = new URL(req.url, 'http://local');
      const chave = `${req.method} ${pathname}`;
      if (chave === 'POST /interno/encerrar') {
        if (req.headers['x-chave-interna'] !== chaveInterna) throw new ErroHttp(403, 'Acesso negado');
        responder(202, { situacao: 'encerrando' });
        return void aoEncerrar();
      }
      if (req.method === 'GET' && Object.hasOwn(ARQUIVOS, pathname)) {
        const [arquivo, tipo] = ARQUIVOS[pathname];
        return responder(200, await readFile(join(pastaInterface, arquivo)), tipo);
      }
      if (req.method === 'GET' && Object.hasOwn(atalhos, pathname)) {
        res.writeHead(302, { location: atalhos[pathname] });
        return void res.end();
      }
      const corpo = req.method === 'POST' ? await lerJson(req) : null;
      if (chave === 'POST /api/entrar') return responderCookie(acesso.entrar(corpo.senha));
      if (chave === 'POST /api/sair') return responderCookie(acesso.sair(req));
      const admin = Object.hasOwn(rotasAdmin, chave);
      if (admin && !acesso.autorizado(req)) throw new ErroHttp(401, 'Entre com a senha de administrador');
      if (!admin && !Object.hasOwn(rotas, chave)) throw new ErroHttp(404, 'Endereço não encontrado');
      const rota = admin ? rotasAdmin[chave] : rotas[chave];
      const resultado = await rota({ corpo, parametros: searchParams });
      if (resultado instanceof Arquivo) {
        return responder(200, resultado.conteudo, resultado.tipo, { 'content-disposition': `attachment; filename="${resultado.nome}"` });
      }
      return responder(200, resultado ?? { situacao: 'ok' });
    } catch (erro) {
      if (erro instanceof ErroHttp) return responder(erro.codigo, { erro: erro.message });
      if (erro instanceof ErroDeUso) return responder(400, { erro: erro.message });
      console.error(erro);
      return responder(500, { erro: 'Falha interna' });
    }
  });
}

/** Impede que outro site aberto no navegador envie comandos a este computador. */
function conferirOrigem(req) {
  const nome = (req.headers.host ?? '').replace(/:\d+$/, '');
  if (!ENDERECOS_LOCAIS.has(nome)) throw new ErroHttp(403, 'Acesso negado');
  if (req.headers['sec-fetch-site'] === 'cross-site' && req.headers['sec-fetch-mode'] !== 'navigate') throw new ErroHttp(403, 'Acesso negado');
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
