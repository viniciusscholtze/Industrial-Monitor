import { ErroDeUso } from '../erros.js';

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const DIA_MINUTOS = 1440;
const minutos = (hora) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));

/** Início e fim em minutos a partir da meia-noite do dia em que o turno começa. */
function faixa(turno) {
  const inicio = minutos(turno.inicio);
  const fim = minutos(turno.fim);
  return [inicio, fim > inicio ? fim : fim + DIA_MINUTOS];
}

function faixaDaPausa(turno, pausa) {
  const [inicioTurno] = faixa(turno);
  let inicio = minutos(pausa.inicio);
  if (inicio < inicioTurno) inicio += DIA_MINUTOS;
  let fim = minutos(pausa.fim);
  while (fim <= inicio) fim += DIA_MINUTOS;
  return [inicio, fim];
}

/** Turnos que começam entre os dias informados. O turno pertence ao dia em que começa. */
export function ocorrencias(turnos, primeiroDia, ultimoDia) {
  const resultado = [];
  const dia = new Date(primeiroDia.getFullYear(), primeiroDia.getMonth(), primeiroDia.getDate());
  for (; dia <= ultimoDia; dia.setDate(dia.getDate() + 1)) {
    const instante = (min) => new Date(dia.getFullYear(), dia.getMonth(), dia.getDate(), 0, min).getTime();
    for (const turno of turnos) {
      if (!turno.dias.includes(dia.getDay())) continue;
      const [inicio, fim] = faixa(turno);
      resultado.push({
        turno, inicio: instante(inicio), fim: instante(fim),
        pausas: turno.pausas.map((p) => faixaDaPausa(turno, p).map(instante)),
      });
    }
  }
  return resultado.sort((a, b) => a.inicio - b.inicio);
}

/** Confere o cadastro completo de turnos de uma máquina e devolve só os campos conhecidos. */
export function validarTurnos(turnos) {
  if (!Array.isArray(turnos) || turnos.length > 20) throw new ErroDeUso('Lista de turnos inválida');
  const nomeValido = (nome) => typeof nome === 'string' && nome.trim() !== '' && nome.length <= 60;
  const limpos = turnos.map((t) => {
    if (!nomeValido(t?.nome)) throw new ErroDeUso('Informe o nome de cada turno');
    const nome = t.nome.trim();
    if (!HORA.test(t.inicio) || !HORA.test(t.fim)) throw new ErroDeUso(`${nome}: informe o início e o fim`);
    if (!Array.isArray(t.dias) || !t.dias.length || !t.dias.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) {
      throw new ErroDeUso(`${nome}: escolha ao menos um dia da semana`);
    }
    if (!Array.isArray(t.pausas) || t.pausas.length > 20) throw new ErroDeUso(`${nome}: pausas inválidas`);
    const [inicioTurno, fimTurno] = faixa(t);
    const pausas = t.pausas.map((p) => {
      if (!nomeValido(p?.nome) || !HORA.test(p.inicio) || !HORA.test(p.fim)) throw new ErroDeUso(`${nome}: preencha o nome e o horário de cada pausa`);
      const [inicio, fim] = faixaDaPausa(t, p);
      if (inicio < inicioTurno || fim > fimTurno) throw new ErroDeUso(`${nome}: a pausa "${p.nome}" está fora do horário do turno`);
      return { nome: p.nome.trim(), inicio: p.inicio, fim: p.fim };
    });
    return { nome, inicio: t.inicio, fim: t.fim, dias: [...new Set(t.dias)].sort(), pausas };
  });

  // Duas semanas bastam para revelar qualquer sobreposição, inclusive de sábado para domingo.
  const lista = ocorrencias(limpos, new Date(2026, 0, 4), new Date(2026, 0, 17));
  lista.forEach((atual, i) => {
    if (i && atual.inicio < lista[i - 1].fim) throw new ErroDeUso(`Os turnos "${lista[i - 1].turno.nome}" e "${atual.turno.nome}" se sobrepõem`);
  });
  return limpos;
}
