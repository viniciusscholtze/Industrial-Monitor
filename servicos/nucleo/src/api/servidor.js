import { createServer } from 'node:http';

/** API local do núcleo. A tela do operador será acrescentada nas próximas etapas. */
export function criarServidor({ repositorios, mqttConectado, chaveInterna, aoEncerrar }) {
  const rotas = {
    'GET /api/saude': () => ({ situacao: 'ok', mqtt: mqttConectado() ? 'conectado' : 'desconectado' }),
    'GET /api/maquinas': () => repositorios.listarMaquinas(),
  };

  return createServer((req, res) => {
    const responder = (codigo, corpo) => {
      res.writeHead(codigo, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(corpo));
    };
    const chave = `${req.method} ${req.url.split('?')[0]}`;
    try {
      if (chave === 'POST /interno/encerrar') {
        if (req.headers['x-chave-interna'] !== chaveInterna) return responder(403, { erro: 'Acesso negado' });
        responder(202, { situacao: 'encerrando' });
        return void aoEncerrar();
      }
      const rota = rotas[chave];
      return rota ? responder(200, rota()) : responder(404, { erro: 'Endereço não encontrado' });
    } catch (erro) {
      console.error(erro);
      return responder(500, { erro: 'Falha interna' });
    }
  });
}
