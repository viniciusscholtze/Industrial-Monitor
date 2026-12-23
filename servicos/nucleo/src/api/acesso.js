import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { ErroDeUso } from '../erros.js';

const DURACAO_MS = 8 * 3_600_000;
const TENTATIVAS = 5;
const BLOQUEIO_MS = 60_000;
const NOME_COOKIE = 'im_sessao';
const resumo = (texto) => createHash('sha256').update(texto).digest();

/** Sessões do administrador, guardadas só na memória: reiniciar o núcleo exige entrar de novo. */
export function criarAcesso({ senha, agora = () => Date.now() }) {
  const sessoes = new Map();
  let erros = 0;
  let bloqueadoAte = 0;
  const chaveDe = (req) => (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${NOME_COOKIE}=`))?.slice(NOME_COOKIE.length + 1);
  const cookie = (valor, segundos) => `${NOME_COOKIE}=${valor}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${segundos}`;

  return {
    autorizado(req) {
      const chave = chaveDe(req);
      if ((sessoes.get(chave) ?? 0) > agora()) return true;
      sessoes.delete(chave);
      return false;
    },
    entrar(informada) {
      if (agora() < bloqueadoAte) throw new ErroDeUso('Muitas tentativas. Aguarde um minuto.');
      if (typeof informada !== 'string' || !timingSafeEqual(resumo(informada), resumo(senha))) {
        erros += 1;
        if (erros >= TENTATIVAS) { bloqueadoAte = agora() + BLOQUEIO_MS; erros = 0; }
        throw new ErroDeUso('Senha incorreta');
      }
      erros = 0;
      const chave = randomBytes(32).toString('base64url');
      sessoes.set(chave, agora() + DURACAO_MS);
      return cookie(chave, DURACAO_MS / 1000);
    },
    sair(req) {
      sessoes.delete(chaveDe(req));
      return cookie('', 0);
    },
  };
}
