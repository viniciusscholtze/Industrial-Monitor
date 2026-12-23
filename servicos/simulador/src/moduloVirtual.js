export const LIMITE_PULSOS_MINUTO = 6000;
const MODULO_CONTADOR = 65536;

const inteiroEntre = (valor, minimo, maximo, nome) => {
  if (!Number.isInteger(valor) || valor < minimo || valor > maximo) {
    throw new Error(`${nome} deve ser um número inteiro entre ${minimo} e ${maximo}`);
  }
  return valor;
};

/**
 * Imita um módulo de aquisição: conta pulsos por conta própria e informa o contador acumulado.
 * Não conhece MQTT nem relógio; quem chama fornece o instante atual em milissegundos.
 */
export function criarModuloVirtual({ fonte, sessao, pulsosPorMinuto, agora }) {
  let reinicios = 0;
  let sequencia = 0;
  let contador = 0;
  let gerados = 0;
  let fracao = 0;
  let produzindo = false;
  let ligada = true;
  let comunicando = true;
  let ultimoInstante = agora;
  let ciclo = null;
  let enviadas = [];
  let repetirProxima = false;
  let atrasarProxima = false;

  function avancar(instante) {
    while (ciclo && ciclo.proximaTroca <= instante) {
      gerar(ciclo.proximaTroca);
      produzindo = !produzindo;
      ciclo.proximaTroca += (produzindo ? ciclo.produzirSegundos : ciclo.pararSegundos) * 1000;
    }
    gerar(instante);
  }

  function gerar(instante) {
    const decorrido = Math.max(0, instante - ultimoInstante);
    ultimoInstante = Math.max(ultimoInstante, instante);
    if (!produzindo) return;
    fracao += (decorrido * pulsosPorMinuto) / 60_000;
    const novos = Math.floor(fracao + 1e-9);
    fracao = Math.max(0, fracao - novos);
    gerados += novos;
    contador = (contador + novos) % MODULO_CONTADOR;
  }

  const acoes = {
    iniciar() { ciclo = null; ligada = true; produzindo = true; },
    // Parada, mas ainda energizada: o sensor de corrente continuaria acusando a máquina ligada.
    parar() { ciclo = null; produzindo = false; },
    desligar() { acoes.parar(); ligada = false; },
    velocidade(valor) { pulsosPorMinuto = inteiroEntre(valor, 1, LIMITE_PULSOS_MINUTO, 'A velocidade'); },
    ciclo(valor, instante) {
      const produzirSegundos = inteiroEntre(valor?.produzirSegundos, 1, 86_400, 'O tempo de produção');
      const pararSegundos = inteiroEntre(valor?.pararSegundos, 1, 86_400, 'O tempo de parada');
      ligada = true;
      produzindo = true;
      ciclo = { produzirSegundos, pararSegundos, proximaTroca: instante + produzirSegundos * 1000 };
    },
    cortarComunicacao() { comunicando = false; },
    restaurarComunicacao() { comunicando = true; },
    repetirMensagem() { repetirProxima = true; },
    atrasarMensagem() { atrasarProxima = true; },
    reiniciarModulo() { reinicios += 1; sequencia = 0; enviadas = []; },
    // Imita um módulo sem memória: o que não foi lido antes do reinício se perde.
    reiniciarSemMemoria() { acoes.reiniciarModulo(); contador = 0; },
  };

  return {
    executar(acao, valor, instante) {
      if (!Object.hasOwn(acoes, acao)) throw new Error(`Ação desconhecida: ${acao}`);
      avancar(instante);
      acoes[acao](valor, instante);
    },

    /** Mensagens a enviar neste instante, incluindo as defeituosas pedidas nas falhas simuladas. */
    ler(instante) {
      avancar(instante);
      if (!comunicando) return [];
      const leitura = {
        fonte, inicializacao: `${sessao}-${reinicios}`, sequencia, contador,
        funcionando: ligada, horario: new Date(instante).toISOString(),
      };
      sequencia += 1;
      const mensagens = [leitura];
      if (repetirProxima) mensagens.push(leitura);
      if (atrasarProxima && enviadas.length) mensagens.push(enviadas[0]);
      repetirProxima = false;
      atrasarProxima = false;
      enviadas = [...enviadas, leitura].slice(-5);
      return mensagens;
    },

    estado: () => ({
      ligada, produzindo, comunicando, pulsosPorMinuto, gerados,
      ciclo: ciclo && { produzirSegundos: ciclo.produzirSegundos, pararSegundos: ciclo.pararSegundos },
    }),
  };
}
