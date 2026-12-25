import { ErroDeUso } from '../erros.js';

/** Quantidade de valores do contador em cada formato, antes de voltar a zero. */
const FORMATOS = { uint16: 65536, uint32: 4294967296, uint32_invertido: 4294967296 };
const TOPICO = /^im\/modulos\/[\w./-]{1,80}$/;
const CAMPO = /^[^\s.]{1,60}(\.[^\s.]{1,60}){0,5}$/;

/** Só endereços da rede local: o leitor nunca deve procurar um módulo na internet. */
function enderecoLocal(valor) {
  const partes = typeof valor === 'string' && /^\d{1,3}(\.\d{1,3}){3}$/.test(valor.trim()) ? valor.trim().split('.').map(Number) : null;
  if (!partes || partes.some((p) => p > 255)) throw new ErroDeUso('Endereço do módulo: use o formato 192.168.0.50');
  const [a, b] = partes;
  if (!(a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254))) {
    throw new ErroDeUso('Endereço do módulo: só são aceitos endereços da rede local');
  }
  return partes.join('.');
}
function inteiro(valor, nome, minimo, maximo) {
  if (!Number.isInteger(valor) || valor < minimo || valor > maximo) throw new ErroDeUso(`${nome}: informe um número inteiro de ${minimo} a ${maximo}`);
  return valor;
}
function escolha(valor, nome, opcoes) {
  if (!opcoes.includes(valor)) throw new ErroDeUso(`${nome}: opção inválida`);
  return valor;
}
function campo(valor, nome) {
  if (typeof valor !== 'string' || !CAMPO.test(valor.trim())) throw new ErroDeUso(`${nome}: use o nome do campo na mensagem, como "contador" ou "dados.contador"`);
  return valor.trim();
}

const PROTOCOLOS = {
  modbus: (c) => ({
    endereco: enderecoLocal(c.endereco), porta: inteiro(c.porta, 'Porta', 1, 65535), unidade: inteiro(c.unidade, 'Identificação do módulo', 0, 255),
    tabela: escolha(c.tabela, 'Tipo de registrador', ['retencao', 'entrada']), registrador: inteiro(c.registrador, 'Registrador', 0, 65535),
    formato: escolha(c.formato, 'Formato do contador', Object.keys(FORMATOS)),
    ligada: c.ligada ? {
      tabela: escolha(c.ligada.tabela, 'Sinal de máquina ligada', ['entrada_digital', 'bobina']),
      posicao: inteiro(c.ligada.posicao, 'Posição do sinal de máquina ligada', 0, 65535), invertido: c.ligada.invertido === true,
    } : null,
  }),
  mqtt: (c) => {
    if (typeof c.topico !== 'string' || !TOPICO.test(c.topico.trim())) throw new ErroDeUso('Tópico: comece com im/modulos/ e use letras sem acento, números, ponto, hífen e barra');
    return {
      topico: c.topico.trim(), campoContador: c.campoContador ? campo(c.campoContador, 'Campo do contador') : null,
      campoLigada: c.campoLigada ? campo(c.campoLigada, 'Campo de máquina ligada') : null,
      modulo: c.modulo === null || c.modulo === undefined ? null : inteiro(c.modulo, 'Valores do contador', 2, Number.MAX_SAFE_INTEGER),
    };
  },
  // porta null: usar a única placa Arduino ligada, em qualquer entrada USB do computador.
  usb: (c) => {
    if (c.porta && (typeof c.porta !== 'string' || !/^COM\d{1,3}$/i.test(c.porta))) throw new ErroDeUso('Porta USB: opção inválida');
    return { porta: c.porta ? c.porta.toUpperCase() : null, entrada: inteiro(c.entrada, 'Entrada da placa', 1, 2) };
  },
};

/** Confere os dados de ligação e devolve só os campos conhecidos, mais o comportamento do contador. */
export function validarConexao(protocolo, dados) {
  if (!Object.hasOwn(PROTOCOLOS, protocolo ?? '')) throw new ErroDeUso('Escolha Arduino por USB, Modbus TCP ou MQTT');
  if (dados === null || typeof dados !== 'object') throw new ErroDeUso('Informe os dados de ligação');
  const conexao = PROTOCOLOS[protocolo](dados);
  const moduloContador = { modbus: FORMATOS[conexao.formato], mqtt: conexao.modulo, usb: FORMATOS.uint32 }[protocolo];
  // A placa Arduino recomeça do zero ao ligar e informa cada partida, então o que contou desde então é somado inteiro.
  return { conexao, moduloContador, zeraAoReiniciar: protocolo === 'usb' };
}
