const IGNORADAS = new Set(['', 'result', 'table', '_time', '_value', '_field', '_measurement']);
const protegerNome = (v) => v.replace(/([,\s])/g, '\\$1');
const protegerChave = (v) => v.replace(/([,=\s])/g, '\\$1');

function separar(linha) {
  if (!linha.includes('"')) return linha.split(',');
  const campos = [];
  let campo = '';
  let aspas = false;
  for (let i = 0; i < linha.length; i += 1) {
    const c = linha[i];
    if (aspas && c === '"' && linha[i + 1] === '"') { campo += '"'; i += 1; } else if (c === '"') aspas = !aspas;
    else if (c === ',' && !aspas) { campos.push(campo); campo = ''; } else campo += c;
  }
  if (aspas) throw new Error('o histórico tem um texto que não pode ser copiado');
  return [...campos, campo];
}

function valorDe(tipo, valor) {
  switch (tipo) {
    case 'long': return `${valor}i`;
    case 'unsignedLong': return `${valor}u`;
    case 'double': case 'boolean': return valor;
    case 'string': return `"${valor.replace(/(["\\])/g, '\\$1')}"`;
    default: throw new Error(`o histórico tem um tipo de dado desconhecido (${tipo})`);
  }
}

/** Nanossegundos desde 1970, sem arredondar. */
function instanteDe(texto) {
  const [, segundos, fracao = ''] = /^(.+?)(?:\.(\d{1,9}))?Z$/.exec(texto);
  return `${Date.parse(`${segundos}Z`) / 1000}${fracao.padEnd(9, '0')}`;
}

/** Converte a resposta de uma consulta (CSV com anotações de tipo) para o formato de gravação do InfluxDB. */
export async function* converterCsv(linhasCsv) {
  let tipos = null;
  let colunas = null;
  for await (const linha of linhasCsv) {
    if (!linha) { tipos = null; colunas = null; continue; }
    const campos = separar(linha);
    if (campos[0] === '#datatype') { tipos = campos; colunas = null; continue; }
    if (!tipos) throw new Error(`resposta inesperada do InfluxDB: ${linha.slice(0, 200)}`);
    if (!colunas) {
      const posicao = (nome) => campos.indexOf(nome);
      // Uma falha no meio da consulta chega como uma tabela de erro, com resposta 200.
      if (posicao('error') >= 0) { colunas = { erro: posicao('error') }; continue; }
      colunas = {
        tempo: posicao('_time'), valor: posicao('_value'), campo: posicao('_field'), medicao: posicao('_measurement'),
        etiquetas: campos.map((nome, i) => [nome, i]).filter(([nome]) => !IGNORADAS.has(nome)).sort(([a], [b]) => (a < b ? -1 : 1)),
      };
      continue;
    }
    if (colunas.erro !== undefined) throw new Error(`o InfluxDB interrompeu a consulta: ${campos[colunas.erro]}`);
    const etiquetas = colunas.etiquetas.filter(([, i]) => campos[i] !== '').map(([nome, i]) => `,${protegerChave(nome)}=${protegerChave(campos[i])}`).join('');
    yield `${protegerNome(campos[colunas.medicao])}${etiquetas} ${protegerChave(campos[colunas.campo])}=${valorDe(tipos[colunas.valor], campos[colunas.valor])} ${instanteDe(campos[colunas.tempo])}`;
  }
}
