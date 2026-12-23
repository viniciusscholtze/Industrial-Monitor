/** Operações com listas de intervalos [início, fim), em milissegundos. */

export function unir(intervalos) {
  const resultado = [];
  for (const [inicio, fim] of intervalos.filter(([i, f]) => f > i).sort((a, b) => a[0] - b[0])) {
    const ultimo = resultado.at(-1);
    if (ultimo && inicio <= ultimo[1]) ultimo[1] = Math.max(ultimo[1], fim);
    else resultado.push([inicio, fim]);
  }
  return resultado;
}

export function cruzar(a, b) {
  const partes = [];
  for (const [i1, f1] of unir(a)) {
    for (const [i2, f2] of unir(b)) partes.push([Math.max(i1, i2), Math.min(f1, f2)]);
  }
  return unir(partes);
}

export function subtrair(base, retirar) {
  let restante = unir(base);
  for (const [inicio, fim] of unir(retirar)) {
    restante = restante.flatMap(([i, f]) => [[i, Math.min(f, inicio)], [Math.max(i, fim), f]]).filter(([i, f]) => f > i);
  }
  return restante;
}

export const duracao = (intervalos) => unir(intervalos).reduce((soma, [i, f]) => soma + f - i, 0);
