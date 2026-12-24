import { validarLeitura } from '../dominio/leitura.js';

const INTERVALO_REPETICAO_MS = 60_000;

/** Encaminha cada mensagem ao destino. Uma mensagem ruim é registrada e nunca derruba o núcleo. */
export function criarReceptor({ producao, simulacao, sensores, registrarEvento, agora = () => Date.now() }) {
  const ultimosAvisos = new Map();
  function recusar(topico, motivo) {
    const chave = `${topico}|${motivo}`;
    if (agora() - (ultimosAvisos.get(chave) ?? -Infinity) < INTERVALO_REPETICAO_MS) return;
    if (ultimosAvisos.size > 500) ultimosAvisos.clear();
    ultimosAvisos.set(chave, agora());
    registrarEvento('aviso', 'mensageria', `Mensagem recusada: ${motivo}`, { topico });
  }

  return function receber(topico, corpo) {
    try {
      const mensagem = JSON.parse(corpo);
      if (topico === 'im/v1/simulador/estado') return simulacao.atualizarEstado(mensagem);
      if (topico === 'im/v1/aquisicao/leitor') return sensores.atualizarLeitor(mensagem);
      if (topico === 'im/v1/aquisicao/erro') return recusar(String(mensagem.topico).slice(0, 100), String(mensagem.motivo).slice(0, 200));
      const [, origem, maquina] = topico.match(/^im\/v1\/(real|demo)\/([\w-]+)\/leitura$/) ?? [];
      if (!origem) return undefined;
      if (origem === 'demo' && !simulacao.ativa()) return undefined;
      const leitura = validarLeitura(mensagem);
      if (origem === 'real' && !sensores.observar(leitura)) return undefined;
      producao.registrarLeitura(origem, maquina, leitura);
    } catch (erro) {
      try { recusar(topico, erro.message); } catch { /* o banco pode ser a própria falha */ }
      console.error(`${new Date().toISOString()} ${topico}: ${erro.message}`);
    }
    return undefined;
  };
}
