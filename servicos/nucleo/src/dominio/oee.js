import { PARADOS } from './estado.js';
import { cruzar, duracao, subtrair } from './intervalos.js';

/** Acima desta parte do tempo programado sem dados, o indicador fica indisponível. */
const LIMITE_SEM_DADOS = 0.05;
/** Margem para o arredondamento dos tempos, relevante em turnos recém-iniciados. */
const LIMITE_PERFORMANCE = 1.05;

const disponivel = (valor) => ({ valor, motivo: null });
const indisponivel = (motivo) => ({ valor: null, motivo });

/**
 * Calcula disponibilidade, performance, qualidade e OEE de um ou mais turnos.
 *
 * janela: {
 *   nome, periodo: [início da medição, fim até agora], espera: [[i, f]] antes do primeiro pulso, pausas: [[i, f]], paradasProgramadas: [[i, f]],
 *   eventos: [{ estado, inicio, fim }], unidades, refugos (null se não lançado), cicloIdeal (segundos ou null)
 * }
 */
export function calcularIndicadores(janelas) {
  const soma = { programado: 0, funcionando: 0, parado: 0, semDados: 0, espera: 0, funcionandoTotal: 0, unidades: 0, refugos: 0, tempoIdeal: 0 };
  for (const j of janelas) {
    const programado = subtrair([j.periodo], [...j.pausas, ...j.paradasProgramadas]);
    const tempo = (filtro, base) => duracao(cruzar(base, j.eventos.filter((e) => filtro(e.estado)).map((e) => [e.inicio, e.fim])));
    const funcionando = tempo((e) => e === 'produzindo', programado);
    const parado = tempo((e) => PARADOS.has(e), programado);
    soma.programado += duracao(programado);
    soma.espera += duracao(subtrair(j.espera ?? [], [...j.pausas, ...j.paradasProgramadas]));
    soma.funcionando += funcionando;
    soma.parado += parado;
    soma.semDados += duracao(programado) - funcionando - parado;
    // Quem produz durante a pausa soma unidades e também tempo; senão a performance ficaria inflada.
    soma.funcionandoTotal += tempo((e) => e === 'produzindo', [j.periodo]);
    soma.unidades += j.unidades;
    soma.refugos += j.refugos ?? 0;
    soma.tempoIdeal += j.unidades * (j.cicloIdeal ?? 0) * 1000;
  }

  const faltaCiclo = janelas.some((j) => j.cicloIdeal === null);
  const semRefugo = janelas.find((j) => j.unidades > 0 && j.refugos === null);
  const motivoGeral = !janelas.length ? 'Nenhum turno cadastrado para hoje até agora'
    : soma.programado === 0 && soma.espera > 0 ? 'A máquina ainda não começou a produzir'
    : soma.programado === 0 ? 'Ainda não há tempo programado'
      : soma.semDados / soma.programado > LIMITE_SEM_DADOS ? `Faltam dados de ${Math.round(soma.semDados / 60_000)} min do tempo programado`
        : null;

  const disponibilidade = motivoGeral ? indisponivel(motivoGeral) : disponivel(soma.funcionando / (soma.programado - soma.semDados));
  const performance = motivoGeral ? indisponivel(motivoGeral)
    : faltaCiclo ? indisponivel('Cadastre o tempo de ciclo ideal')
      : soma.funcionandoTotal === 0 ? indisponivel('A máquina ainda não produziu')
        : disponivel(soma.tempoIdeal / soma.funcionandoTotal);
  const qualidade = !janelas.length ? indisponivel(motivoGeral)
    : soma.unidades === 0 ? indisponivel('A máquina ainda não produziu')
      : semRefugo ? indisponivel(`Lance o refugo do turno ${semRefugo.nome}, mesmo que seja zero`)
        : disponivel((soma.unidades - soma.refugos) / soma.unidades);
  const falta = [disponibilidade, performance, qualidade].find((i) => i.valor === null);
  const oee = falta ? indisponivel(falta.motivo) : disponivel(disponibilidade.valor * performance.valor * qualidade.valor);

  return {
    disponibilidade, performance, qualidade, oee,
    alerta: performance.valor > LIMITE_PERFORMANCE ? 'Performance acima de 100%: confira o tempo de ciclo ideal' : null,
    unidades: soma.unidades, refugos: soma.refugos,
    segundos: Object.fromEntries(['programado', 'funcionando', 'parado', 'semDados', 'espera'].map((k) => [k, Math.round(soma[k] / 1000)])),
  };
}
