/** Liga ou desliga a abertura do sistema junto com o Windows, por um atalho na pasta Inicializar do usuário. */
import { execFileSync } from 'node:child_process';
import { caminho, RAIZ } from './lib/ambiente.js';

const powershell = (comando) => execFileSync('powershell', ['-NoProfile', '-Command', `$ErrorActionPreference = 'Stop'
  $atalho = Join-Path ([Environment]::GetFolderPath('Startup')) 'Industrial Monitor.lnk'
  ${comando}`], {
  windowsHide: true, encoding: 'utf8',
  env: {
    ...process.env, IM_RAIZ: RAIZ, IM_NODE: caminho('ferramentas', 'node', 'node.exe'),
    IM_ARGUMENTOS: `"${caminho('scripts', 'gerenciar.js')}" iniciar --automatico`,
  },
}).trim();

const acoes = {
  ativar() {
    // 7: janela minimizada. Ela se fecha sozinha quando tudo está de pé.
    powershell(`$a = (New-Object -ComObject WScript.Shell).CreateShortcut($atalho)
      $a.TargetPath = $env:IM_NODE; $a.Arguments = $env:IM_ARGUMENTOS; $a.WorkingDirectory = $env:IM_RAIZ
      $a.WindowStyle = 7; $a.Description = 'Inicia o Industrial Monitor'; $a.Save()`);
    acoes.estado();
  },
  desativar() {
    powershell('if (Test-Path $atalho) { Remove-Item $atalho }');
    acoes.estado();
  },
  estado() {
    const ativo = powershell('Test-Path $atalho') === 'True';
    console.log(ativo ? 'Início automático LIGADO: o sistema abrirá quando você entrar no Windows.' : 'Início automático DESLIGADO.');
  },
};

const acao = process.argv[2] ?? 'estado';
if (Object.hasOwn(acoes, acao)) acoes[acao]();
else {
  console.error('Use: ativar | desativar | estado');
  process.exitCode = 1;
}
