import { ErroDeUso } from './erros.js';

const VALIDADE_ESTADO_MS = 5000;

/** Chave geral da simulação e ponte entre a tela e o simulador. */
export function criarSimulacao({ banco, producao, publicar }) {
  const ler = banco.prepare("SELECT valor FROM configuracoes WHERE chave = 'simulacao_ativa'");
  const gravar = banco.prepare("UPDATE configuracoes SET valor = ? WHERE chave = 'simulacao_ativa'");
  const auditar = banco.prepare(`
    INSERT INTO auditoria (usuario, acao, entidade, valor_anterior, valor_novo) VALUES ('local', 'alterar', 'simulacao_ativa', ?, ?)`);
  let ativa = ler.get().valor === '1';
  let estado = null;
  let recebidoEm = 0;

  const salvar = banco.transaction((nova) => {
    gravar.run(nova ? '1' : '0');
    auditar.run(ativa ? '1' : '0', nova ? '1' : '0');
  });
  const anunciar = () => publicar('im/v1/simulador/controle', { ativa }, { retain: true });

  return {
    ativa: () => ativa,
    anunciar,
    definir(nova) {
      if (typeof nova !== 'boolean') throw new ErroDeUso('Informe ativa como verdadeiro ou falso');
      if (nova !== ativa) salvar(nova);
      ativa = nova;
      anunciar();
    },
    comandar({ maquina, acao, valor }) {
      if (!ativa) throw new ErroDeUso('A simulação está desativada');
      if (typeof maquina !== 'string' || typeof acao !== 'string') throw new ErroDeUso('Informe a máquina e a ação');
      publicar('im/v1/simulador/comando', { maquina, acao, valor });
    },
    atualizarEstado(novo) { estado = novo; recebidoEm = Date.now(); },
    situacao() {
      const disponivel = estado !== null && Date.now() - recebidoEm < VALIDADE_ESTADO_MS;
      if (!disponivel) return { ativa, simuladorDisponivel: false, maquinas: {} };
      return {
        ativa, simuladorDisponivel: true,
        maquinas: Object.fromEntries(Object.entries(estado.maquinas).map(([codigo, m]) => [codigo, {
          ...m, contados: producao.unidadesDaSessao(`sim-${codigo.toLowerCase()}`, estado.sessao),
        }])),
      };
    },
  };
}
