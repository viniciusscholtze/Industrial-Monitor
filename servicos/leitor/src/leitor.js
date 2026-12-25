import { criarClienteModbus, lerContador } from './clienteModbus.js';

/** Lê os sensores cadastrados e entrega o contador acumulado de cada um. Não conta nem interpreta produção. */
export function criarLeitor({ sessao, publicar, assinar, placasUsb = null, intervaloMs = 1000, agora = () => new Date() }) {
  let fontes = [];
  let configuracao = '';
  const clientes = new Map();
  const situacao = new Map();
  let sequencia = 0;
  let temporizador = null;

  /** origem: identificação da leitura, quando o próprio módulo a fornece. */
  function entregar({ fonte, maquina }, contador, funcionando, origem = { inicializacao: sessao, sequencia: sequencia++, horario: agora() }) {
    situacao.set(fonte, { erro: null });
    publicar(`im/v1/real/${maquina}/bruto`, { fonte, ...origem, contador, funcionando, horario: origem.horario.toISOString() });
  }
  const falhar = ({ fonte }, erro) => situacao.set(fonte, { erro: erro.message });

  async function lerModbus(f) {
    const { endereco, porta, unidade, tabela, registrador, formato, ligada } = f.conexao;
    const cliente = clientes.get(`${endereco}:${porta}`);
    // As duas palavras de 32 bits vêm no mesmo pedido; lidas separadas, poderiam ser de instantes diferentes.
    const contador = lerContador(await cliente.ler(unidade, tabela, registrador, formato === 'uint16' ? 1 : 2), formato);
    const funcionando = ligada ? ((await cliente.ler(unidade, ligada.tabela, ligada.posicao, 1))[0] & 1) === (ligada.invertido ? 0 : 1) : null;
    if (fontes.includes(f)) entregar(f, contador, funcionando);
  }

  async function lerPlacas() {
    if (!placasUsb) return;
    const porUsb = fontes.filter((f) => f.protocolo === 'usb');
    try { await placasUsb.preparar(porUsb.map((f) => f.conexao.porta)); } catch (erro) { for (const f of porUsb) falhar(f, new Error(`falha ao procurar as portas USB (${erro.message})`)); return; }
    for (const f of porUsb.filter((x) => fontes.includes(x))) {
      try {
        const leitura = placasUsb.ler(f.conexao);
        // A placa identifica cada linha: a mesma leitura não é entregue duas vezes.
        const chave = leitura && `${leitura.inicializacao}/${leitura.sequencia}`;
        if (!leitura || chave === f.entregue) continue;
        f.entregue = chave;
        const { contador, ...origem } = leitura;
        entregar(f, contador, null, origem);
      } catch (erro) { falhar(f, erro); }
    }
  }

  /** Lê todos os módulos uma vez. Um módulo lento ou desligado não atrasa os outros. */
  async function lerTodos() {
    await Promise.all([lerPlacas(), ...fontes.filter((f) => f.protocolo === 'modbus').map(async (f) => {
      if (f.ocupada) return;
      f.ocupada = true;
      try { await lerModbus(f); } catch (erro) { if (fontes.includes(f)) falhar(f, erro); } finally { f.ocupada = false; }
    })]);
  }

  const valorDe = (mensagem, caminho) => caminho.split('.').reduce((v, chave) => (v !== null && typeof v === 'object' && Object.hasOwn(v, chave) ? v[chave] : undefined), mensagem);
  const paraNumero = (v) => (typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : v);
  function paraLigada(v) {
    if (typeof v === 'boolean') return v;
    if (v === 1 || v === '1') return true;
    if (v === 0 || v === '0') return false;
    throw new Error('o campo de máquina ligada não é verdadeiro ou falso');
  }

  return {
    configurar(lista) {
      const nova = JSON.stringify(lista);
      if (nova === configuracao) return;
      configuracao = nova;
      for (const c of clientes.values()) c.encerrar();
      clientes.clear();
      situacao.clear();
      fontes = lista.map((f) => ({ ...f, ocupada: false }));
      for (const { protocolo, conexao: { endereco, porta, topico } } of fontes) {
        if (protocolo === 'mqtt') assinar(topico);
        else if (protocolo === 'modbus' && !clientes.has(`${endereco}:${porta}`)) clientes.set(`${endereco}:${porta}`, criarClienteModbus({ endereco, porta }));
      }
    },
    lerTodos,
    /** Mensagem publicada por um módulo MQTT, no formato próprio dele. */
    receber(topico, corpo) {
      for (const f of fontes.filter((x) => x.protocolo === 'mqtt' && x.conexao.topico === topico)) {
        try {
          const { campoContador, campoLigada } = f.conexao;
          let mensagem;
          try { mensagem = JSON.parse(corpo); } catch { throw new Error('a mensagem do módulo não é JSON nem número'); }
          const contador = paraNumero(campoContador ? valorDe(mensagem, campoContador) : mensagem);
          if (!Number.isSafeInteger(contador) || contador < 0) throw new Error(campoContador ? `o campo "${campoContador}" não traz um contador` : 'a mensagem não é um contador');
          entregar(f, contador, campoLigada ? paraLigada(valorDe(mensagem, campoLigada)) : null);
        } catch (erro) { falhar(f, erro); }
      }
    },
    estado: () => ({ fontes: Object.fromEntries(situacao), portas: placasUsb?.portas() ?? [] }),
    iniciar() { temporizador = setInterval(lerTodos, intervaloMs); },
    encerrar() { clearInterval(temporizador); for (const c of clientes.values()) c.encerrar(); placasUsb?.encerrar(); },
  };
}
