import { ErroDeUso } from '../erros.js';

const DIA_MS = 86_400_000;
const DIAS_VISIVEIS = 7;

/** Liga os endereços da API às operações do sistema. */
export function criarRotas({ mqttConectado, influx, listarMaquinas, acompanhamento, simulacao, cadastro, indicadores, ocorrenciasOperador }) {
  const origemDe = (valor) => {
    const origem = valor ?? 'real';
    if (!['real', 'demo'].includes(origem)) throw new ErroDeUso('origem deve ser real ou demo');
    return origem;
  };
  const desde = () => new Date(Date.now() - DIAS_VISIVEIS * DIA_MS);
  const turnosDa = (codigo, origem) => indicadores.turnosRecentes(cadastro.exigirMaquina(codigo).id, origem, DIAS_VISIVEIS);

  return {
    rotas: {
      'GET /api/saude': () => ({ situacao: 'ok', mqtt: mqttConectado() ? 'conectado' : 'desconectado', filaInflux: influx.pendentes() }),
      'GET /api/maquinas': listarMaquinas,
      'GET /api/producao': ({ parametros }) => acompanhamento.painel(origemDe(parametros.get('origem'))),
      'GET /api/simulacao': simulacao.situacao,
      'POST /api/simulacao': ({ corpo }) => simulacao.definir(corpo.ativa),
      'POST /api/simulacao/comando': ({ corpo }) => simulacao.comandar(corpo),
      'GET /api/motivos': ocorrenciasOperador.motivos,
      'GET /api/paradas': ({ parametros }) => ocorrenciasOperador.paradas(origemDe(parametros.get('origem')), desde()),
      'POST /api/paradas/classificar': ({ corpo }) => ocorrenciasOperador.classificarParada(corpo),
      'GET /api/turnos': ({ parametros }) => turnosDa(parametros.get('maquina'), origemDe(parametros.get('origem'))),
      'GET /api/refugos': ({ parametros }) => ocorrenciasOperador.refugos(origemDe(parametros.get('origem')), desde()),
      'POST /api/refugos': ({ corpo }) => {
        const origem = origemDe(corpo.origem);
        const janela = turnosDa(corpo.maquina, origem).find((t) => t.inicio === corpo.turnoInicio);
        if (!janela) throw new ErroDeUso('Escolha o turno');
        ocorrenciasOperador.lancarRefugo({ ...corpo, origem, janela, maquinaId: cadastro.exigirMaquina(corpo.maquina).id });
      },
      'POST /api/refugos/cancelar': ({ corpo }) => ocorrenciasOperador.cancelarRefugo(corpo),
    },
    rotasAdmin: {
      'GET /api/configuracao': () => cadastro.configuracao(),
      'GET /api/auditoria': cadastro.auditoria,
      'POST /api/configuracao/maquina': ({ corpo }) => cadastro.salvarMaquina(corpo, 'administrador'),
      'POST /api/configuracao/turnos': ({ corpo }) => cadastro.salvarTurnos(corpo.maquina, corpo.turnos, 'administrador'),
      'POST /api/configuracao/parametros': ({ corpo }) => cadastro.salvarParametros(corpo.maquina, corpo.parametros, 'administrador'),
    },
  };
}
