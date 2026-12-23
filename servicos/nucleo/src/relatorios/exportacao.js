import ExcelJS from 'exceljs';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { ErroDeUso } from '../erros.js';

const executar = promisify(execFile);
const SEGUNDOS_DIA = 86_400;
const FORMATOS = { numero: '#,##0', percentual: '0.0%', duracao: '[h]:mm', data: 'dd/mm/yyyy hh:mm' };
const COLUNAS_PARADAS = [
  { id: 'inicio', titulo: 'Início', tipo: 'data' }, { id: 'fim', titulo: 'Fim', tipo: 'data' },
  { id: 'segundos', titulo: 'Duração no horário de trabalho', tipo: 'duracao' }, { id: 'motivo', titulo: 'Motivo', tipo: 'texto' },
  { id: 'programada', titulo: 'Programada', tipo: 'texto' }, { id: 'observacoes', titulo: 'Observações', tipo: 'texto' },
  { id: 'responsavel', titulo: 'Responsável', tipo: 'texto' },
];
const paraLinhaParada = (p) => ({ ...p, programada: p.programada ? 'Sim' : 'Não' });

export function duracaoTexto(segundos) {
  const minutos = Math.round(segundos / 60);
  return `${Math.floor(minutos / 60)}:${String(minutos % 60).padStart(2, '0')}`;
}

function celulaCsv(valor, tipo) {
  if (valor === null || valor === undefined) return '';
  if (tipo === 'percentual') return `${(valor * 100).toFixed(1).replace('.', ',')}%`;
  if (tipo === 'duracao') return duracaoTexto(valor);
  if (tipo === 'numero') return String(valor).replace('.', ',');
  if (tipo === 'data') return new Date(valor).toLocaleString('pt-BR').replace(',', '');
  // Impede que um texto digitado pelo operador seja executado como fórmula pela planilha.
  const texto = /^[=+\-@\t\r]/.test(valor) ? `'${valor}` : valor;
  return /[;"\r\n]/.test(texto) ? `"${texto.replaceAll('"', '""')}"` : texto;
}

/** CSV no formato do Excel brasileiro: ponto e vírgula, vírgula decimal e acentos preservados. */
export function paraCsv(relatorio, conteudo = 'producao') {
  const colunas = conteudo === 'paradas' ? COLUNAS_PARADAS : relatorio.colunas;
  const linhas = [['Máquina', 'Nome', ...(conteudo === 'paradas' ? [] : ['Unidade']), ...colunas.map((c) => c.titulo)].join(';')];
  for (const m of relatorio.maquinas) {
    const fixas = [m.codigo, m.nome, ...(conteudo === 'paradas' ? [] : [m.unidade])].map((v) => celulaCsv(v, 'texto'));
    for (const l of conteudo === 'paradas' ? m.paradas.map(paraLinhaParada) : m.linhas) {
      linhas.push([...fixas, ...colunas.map((c) => celulaCsv(l[c.id], c.tipo))].join(';'));
    }
  }
  return Buffer.from(`\uFEFF${linhas.join('\r\n')}\r\n`, 'utf8');
}

function valorExcel(valor, tipo) {
  if (valor === null || valor === undefined) return null;
  if (tipo === 'duracao') return valor / SEGUNDOS_DIA;
  if (tipo === 'data') {
    // O Excel não conhece fuso: grava o horário local como se fosse UTC.
    const d = new Date(valor);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60_000);
  }
  return valor;
}

function escreverTabela(planilha, colunas, linhas, total) {
  const cabecalho = planilha.addRow(colunas.map((c) => c.titulo));
  cabecalho.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  cabecalho.alignment = { wrapText: true, vertical: 'middle' };
  cabecalho.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF17212B' } }; });
  for (const l of total ? [...linhas, total] : linhas) {
    const linha = planilha.addRow(colunas.map((c) => valorExcel(l[c.id], c.tipo)));
    colunas.forEach((c, i) => { if (FORMATOS[c.tipo]) linha.getCell(i + 1).numFmt = FORMATOS[c.tipo]; });
    if (l === total) linha.font = { bold: true };
  }
  colunas.forEach((c, i) => { planilha.getColumn(i + 1).width = c.id === 'observacao' || c.id === 'observacoes' ? 50 : c.tipo === 'texto' ? 26 : c.tipo === 'data' ? 18 : 15; });
  return cabecalho.number;
}

export async function paraExcel(relatorio) {
  const livro = new ExcelJS.Workbook();
  livro.creator = 'Industrial Monitor';
  const titulo = `${relatorio.origem === 'demo' ? 'DADOS DE DEMONSTRAÇÃO · ' : ''}Período: ${relatorio.de} a ${relatorio.ate}${relatorio.turno ? ` · Turno: ${relatorio.turno}` : ''}`;
  const criar = (nome, linhaTitulo) => {
    const planilha = livro.addWorksheet(nome);
    planilha.addRow([linhaTitulo]).font = { bold: true, size: 14 };
    planilha.addRow([titulo]);
    planilha.addRow([]);
    return planilha;
  };
  for (const m of relatorio.maquinas) {
    const producao = criar(`${m.codigo} Produção`, `${m.codigo} · ${m.nome} (${m.unidade})`);
    const topo = escreverTabela(producao, relatorio.colunas, m.linhas, m.total);
    producao.views = [{ state: 'frozen', xSplit: 1, ySplit: topo }];
    const paradas = criar(`${m.codigo} Paradas`, `${m.codigo} · ${m.nome}: paradas`);
    const topoParadas = escreverTabela(paradas, COLUNAS_PARADAS, m.paradas.map(paraLinhaParada));
    paradas.views = [{ state: 'frozen', ySplit: topoParadas }];
  }
  return Buffer.from(await livro.xlsx.writeBuffer());
}

const EDGE = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
  .filter(Boolean).map((pasta) => join(pasta, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
let gerandoPdf = false;

/** Imprime a própria tela de relatórios em PDF, com o Edge já instalado no Windows. */
export async function paraPdf(endereco) {
  const edge = EDGE.find(existsSync);
  if (!edge) throw new ErroDeUso('Microsoft Edge não encontrado. Use o botão Imprimir e escolha "Salvar como PDF".');
  if (gerandoPdf) throw new ErroDeUso('Já há um PDF sendo gerado. Aguarde alguns segundos.');
  gerandoPdf = true;
  const pasta = await mkdtemp(join(tmpdir(), 'im-pdf-'));
  try {
    const arquivo = join(pasta, 'relatorio.pdf');
    await executar(edge, ['--headless', '--disable-gpu', '--no-first-run', '--disable-extensions', '--no-pdf-header-footer',
      `--user-data-dir=${join(pasta, 'perfil')}`, '--virtual-time-budget=15000', `--print-to-pdf=${arquivo}`, endereco],
    { windowsHide: true, timeout: 60_000 });
    return await readFile(arquivo);
  } finally {
    gerandoPdf = false;
    // O Edge pode demorar a soltar os arquivos do perfil temporário.
    await rm(pasta, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch((e) => console.error(`PDF temporário: ${e.message}`));
  }
}
