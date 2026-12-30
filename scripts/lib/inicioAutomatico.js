/** Atalho na pasta Inicializar do usuário, que abre o sistema junto com o Windows. */
import { execFileSync } from 'node:child_process';
import { caminho, RAIZ } from './ambiente.js';

const powershell = (comando) => execFileSync('powershell', ['-NoProfile', '-Command', `$ErrorActionPreference = 'Stop'
  $atalho = Join-Path ([Environment]::GetFolderPath('Startup')) 'Industrial Monitor.lnk'
  ${comando}`], {
  windowsHide: true, encoding: 'utf8',
  env: {
    ...process.env, IM_RAIZ: RAIZ, IM_NODE: caminho('ferramentas', 'node', 'node.exe'),
    IM_ARGUMENTOS: `"${caminho('scripts', 'gerenciar.js')}" iniciar --automatico`,
  },
}).trim();

// 7: janela minimizada. Ela se fecha sozinha quando tudo está de pé.
export const ativarInicio = () => powershell(`$a = (New-Object -ComObject WScript.Shell).CreateShortcut($atalho)
  $a.TargetPath = $env:IM_NODE; $a.Arguments = $env:IM_ARGUMENTOS; $a.WorkingDirectory = $env:IM_RAIZ
  $a.WindowStyle = 7; $a.Description = 'Inicia o Industrial Monitor'; $a.Save()`);
export const desativarInicio = () => powershell('if (Test-Path $atalho) { Remove-Item $atalho }');
export const inicioAtivo = () => powershell('Test-Path $atalho') === 'True';
