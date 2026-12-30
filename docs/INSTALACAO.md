# Instalação

## 1. Programas

| Programa | Versão | Destino |
|---|---|---|
| [Node.js (zip x64)](https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip) | 24.24.0 | `ferramentas\node\node.exe` |
| [InfluxDB (zip)](https://dl.influxdata.com/influxdb/releases/influxdb2-2.10.3-windows_amd64.zip) | 2.10.3 | `ferramentas\influxdb\influxd.exe` |
| [Grafana OSS (zip)](https://dl.grafana.com/oss/release/grafana-13.4.1.windows-amd64.zip) | 13.4.1 | `ferramentas\grafana\bin\grafana.exe` |
| [Mosquitto (instalador)](https://mosquitto.org/files/binary/win64/mosquitto-2.1.4-install-windows-x64.exe) | 2.1.4 | `C:\Program Files\mosquitto` |

O instalador do Mosquitto pede permissão de administrador e cria um serviço do Windows que ocupa a porta 1883 sem a nossa configuração de senha. Remova esse serviço em um PowerShell aberto como administrador:

```powershell
Stop-Service mosquitto; sc.exe delete mosquitto
```

O Industrial Monitor inicia o Mosquitto por conta própria, com senha.

## 2. Pacotes

Na pasta do projeto, com internet:

```powershell
$env:PATH = "$PWD\ferramentas\node;$env:PATH"; npm.cmd ci
```

## 3. Configuração

1. Execute `Configurar.cmd`.
2. Execute `Iniciar.cmd`.
3. Execute `Verificar.cmd`. O resultado esperado é "Tudo funcionando."

`Configurar.cmd` pode ser repetido sem apagar dados. Execute-o também depois de atualizar o projeto. Depois disso, a internet não é necessária.

## 4. Abrir junto com o Windows

Execute `AtivarInicioAutomatico.cmd` uma vez. Para voltar atrás, execute `DesativarInicioAutomatico.cmd`.

- O sistema inicia quando a pessoa **entra no Windows**, com uma janela minimizada, e abre o painel no navegador em cerca de um minuto. O registro fica em `dados/registros/partida.log`.
- Se o computador pedir senha, nada inicia antes de ela ser digitada.
- O computador não pode entrar em suspensão durante a produção. Veja como prepará-lo no [Manual](MANUAL.md).
- A máquina aparece como "Aguardando início" até o primeiro pulso do dia. Veja [EFICIENCIA.md](EFICIENCIA.md).

O atalho guarda a pasta do projeto. Se ela mudar de lugar, ative de novo.

## Endereços e senhas

| Programa | Endereço | Usuário | Senha em `config/segredos.json` |
|---|---|---|---|
| Grafana | http://127.0.0.1:3010 | admin | `grafanaSenha` |
| Node-RED | http://127.0.0.1:1880 | admin | `nodeRedSenha` |
| InfluxDB | http://127.0.0.1:8086 | admin | `influxSenha` |
| Configuração e sensores | http://127.0.0.1:8080/configuracao | não pede | `adminSenha` |
| Operador, relatórios e simulador | http://127.0.0.1:8080 | não exige | não exige |
| Núcleo | http://127.0.0.1:8080/api/saude | não exige | não exige |

Os programas só aceitam acesso deste computador. A única exceção, desligada de fábrica, é a [tela da televisão](TELEVISAO.md). Não compartilhe nem apague `config/segredos.json`: sem ele, perde-se o acesso administrativo ao InfluxDB.

As portas são definidas em `config/padrao.json`. Execute `Configurar.cmd` depois de alterá-las.

## Solução de problemas

| Mensagem | O que fazer |
|---|---|
| "programa não instalado" | Confira o destino do programa na tabela acima |
| "a porta ... está em uso" | Feche o outro programa ou mude a porta |
| "não respondeu a tempo" | Feche programas para liberar memória e tente de novo. A primeira abertura do Grafana é mais lenta |

Os registros ficam em `dados/registros`; os do Mosquitto, em `dados/mosquitto/mosquitto.log`. Os dados ficam em `dados` e são copiados todo dia: veja [Cópias de segurança](COPIAS.md).

## Testes

```powershell
$env:PATH = "$PWD\ferramentas\node;$env:PATH"; npm.cmd test
```
