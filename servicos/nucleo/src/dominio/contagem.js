const FOLGA_SEGUNDOS = 2;
const PROXIMO_DO_LIMITE = 0.9;

/**
 * Decide quantas unidades uma leitura do contador acumulado acrescenta.
 *
 * anterior: última leitura aceita da fonte, ou null.
 * fonte: { moduloContador, zeraAoReiniciar, limiteUnidadesMinuto, silencioSegundos }
 *
 * Situações: referencia, normal, recuperada, repetida, suspeita.
 * Uma leitura suspeita não é somada nem vira referência. Se o aumento for verdadeiro, ele será
 * aceito numa das próximas leituras, quando o tempo decorrido o tornar possível.
 */
export function avaliarLeitura(anterior, leitura, fonte) {
  if (!anterior) return { situacao: 'referencia', incremento: 0 };

  const mesmaInicializacao = leitura.inicializacao === anterior.inicializacao;
  if (mesmaInicializacao && leitura.sequencia <= anterior.sequencia) return { situacao: 'repetida', incremento: 0 };

  const { incremento, aviso } = calcularIncremento(anterior, leitura, fonte, mesmaInicializacao);
  const segundos = Math.max(0, (leitura.horario - anterior.horario) / 1000);

  if (fonte.limiteUnidadesMinuto !== null) {
    const maximo = Math.ceil((fonte.limiteUnidadesMinuto / 60) * (segundos + FOLGA_SEGUNDOS));
    if (incremento > maximo) {
      return {
        situacao: 'suspeita', incremento: 0,
        aviso: `Aumento de ${incremento} unidades em ${segundos.toFixed(1)} s, acima do possível (${maximo})`,
      };
    }
  }
  const recuperada = incremento > 0 && segundos > fonte.silencioSegundos;
  return { situacao: recuperada ? 'recuperada' : 'normal', incremento, aviso };
}

function calcularIncremento(anterior, leitura, fonte, mesmaInicializacao) {
  if (!mesmaInicializacao && fonte.zeraAoReiniciar) {
    return { incremento: leitura.contador, aviso: 'O módulo reiniciou e recomeçou a contagem do zero' };
  }
  if (leitura.contador >= anterior.contador) return { incremento: leitura.contador - anterior.contador };

  const modulo = fonte.moduloContador;
  if (modulo !== null && anterior.contador >= modulo * PROXIMO_DO_LIMITE) {
    return { incremento: modulo - anterior.contador + leitura.contador };
  }
  return {
    incremento: leitura.contador,
    aviso: `O contador do módulo voltou de ${anterior.contador} para ${leitura.contador}. O que foi produzido entre a última leitura e o reinício não pode ser recuperado`,
  };
}
