const LOTE = 1000;
const INTERVALO_MS = 1000;
const ESPERA_MAXIMA_MS = 30_000;

/**
 * Envia a fila ao InfluxDB. As linhas só saem da fila depois de confirmadas; reenviar é seguro,
 * pois um ponto com a mesma máquina e o mesmo horário substitui o anterior.
 */
export function criarEnvioInflux({ banco, url, organizacao, token, repositorios, registrarEvento, buscar = fetch }) {
  const proximas = banco.prepare('SELECT id, linha FROM fila_influx WHERE origem = ? ORDER BY id LIMIT ?');
  const remover = banco.prepare('DELETE FROM fila_influx WHERE origem = ? AND id <= ?');
  const contar = banco.prepare('SELECT COUNT(*) AS n FROM fila_influx');
  let espera = INTERVALO_MS;
  let temporizador;
  let disponivel = true;
  let atual = null;

  async function enviarLote(origem) {
    const linhas = proximas.all(origem, LOTE);
    if (!linhas.length) return false;
    const endereco = `${url}/api/v2/write?${new URLSearchParams({ org: organizacao, bucket: repositorios[origem], precision: 'ms' })}`;
    const resposta = await buscar(endereco, {
      method: 'POST', headers: { authorization: `Token ${token}` },
      body: linhas.map((l) => l.linha).join('\n'), signal: AbortSignal.timeout(10_000),
    });
    if (!resposta.ok) throw new Error(`InfluxDB respondeu ${resposta.status}: ${(await resposta.text()).slice(0, 200)}`);
    remover.run(origem, linhas.at(-1).id);
    return linhas.length === LOTE;
  }

  async function enviarPendentes() {
    for (const origem of Object.keys(repositorios)) while (await enviarLote(origem));
  }

  async function ciclo() {
    try {
      await enviarPendentes();
      if (!disponivel) registrarEvento('info', 'influxdb', 'Envio restabelecido');
      disponivel = true;
      espera = INTERVALO_MS;
    } catch (erro) {
      if (disponivel) registrarEvento('aviso', 'influxdb', 'Envio interrompido; dados guardados na fila', { erro: erro.message });
      disponivel = false;
      espera = Math.min(espera * 2, ESPERA_MAXIMA_MS);
    }
  }

  const agendar = () => { temporizador = setTimeout(async () => { atual = ciclo(); await atual; if (temporizador) agendar(); }, espera); };
  return {
    enviarPendentes,
    iniciar: agendar,
    pendentes: () => contar.get().n,
    async encerrar() { clearTimeout(temporizador); temporizador = null; await atual; },
  };
}
