/** Faz uma cópia de segurança do banco oficial e do histórico, com o sistema ligado ou parado. */
import { caminho, config, lerSegredos } from './lib/ambiente.js';
import { exportarHistorico } from './lib/historico.js';
import { iniciarServico, pararServico, processoDe } from './lib/processos.js';
import { descreverServicos } from './lib/servicos.js';
import { criarCopia, descartarAntigas, duplicarCopia } from '../servicos/manutencao/src/copias.js';

const automatica = process.argv.includes('--automatica');
const pasta = caminho('dados', 'copias');
const externa = config.copiaExterna;
const influxdb = descreverServicos(lerSegredos()).find((s) => s.nome === 'influxdb');
// Na cópia automática o InfluxDB não é ligado aqui: se estiver parado, é porque o sistema está sendo encerrado.
const ligarInflux = !automatica && !await processoDe(influxdb);
const problemas = [];
try {
  if (ligarInflux) await iniciarServico(influxdb);
  const copia = await criarCopia({ arquivoBanco: caminho('dados', 'sqlite', 'industrial-monitor.db'), pasta, exportarHistorico });
  console.log(`Cópia feita e conferida: dados/copias/${copia.nome}`);
  if (copia.semHistorico) problemas.push(`o histórico dos gráficos não foi copiado: ${copia.semHistorico}`);
  if (externa) {
    try {
      await duplicarCopia(pasta, copia.nome, externa);
      descartarAntigas(externa);
      console.log(`Segunda cópia em ${externa}`);
    } catch (erro) { problemas.push(`a segunda cópia não foi feita: ${erro.message}`); }
  }
  descartarAntigas(pasta);
} catch (erro) { problemas.push(erro.message); } finally { if (ligarInflux) await pararServico(influxdb); }
for (const p of problemas) console.error(`FALHA: ${p}`);
process.exitCode = problemas.length ? 1 : 0;
