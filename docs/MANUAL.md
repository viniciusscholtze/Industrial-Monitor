# Manual do dia a dia

Para quem usa e cuida do sistema. A instalação está em [INSTALACAO.md](INSTALACAO.md).

## Preparar o computador, uma vez

| O quê | Como |
|---|---|
| Abrir junto com o Windows | Execute `AtivarInicioAutomatico.cmd` |
| Não parar ao fechar a tampa | Painel de Controle → Opções de Energia → **Escolher a função do fechamento da tampa** → coluna "Conectado" → **Nada a fazer** → Salvar |
| Não suspender sozinho | Configurações → Sistema → Energia e bateria → **na tomada, suspender: Nunca** |
| Atualizações fora do expediente | Configurações → Windows Update → Opções avançadas → **Horário ativo**, cobrindo os turnos |
| Segunda cópia dos dados | Pendrive ou disco externo: veja [COPIAS.md](COPIAS.md) |

Deixe o computador **sempre na tomada**. Na bateria, ele suspende e o monitoramento para.

## Todo dia

1. Ligue o computador e entre no Windows. O painel abre sozinho; se o computador estiver ocupado, pode levar alguns minutos.
2. Confira se cada máquina aparece como "Aguardando início". A medição começa no primeiro pulso.
3. Durante o turno, registre motivos de parada e refugos em http://127.0.0.1:8080/operador.
4. Antes de desligar o computador, execute `Parar.cmd`.

Fechar o navegador não interrompe a contagem.

## Toda semana

Execute `Verificar.cmd`.

- **OK**: funcionando.
- **FALHA**: algo não funciona. Veja a tabela abaixo.
- **AVISO**: funciona, mas há um risco, como disco cheio, suspensão ligada ou programas que caíram e foram religados.

## Todo mês

- Compare a contagem do sistema com uma contagem manual, em http://127.0.0.1:8080/sensores.
- Limpe a poeira de papel do sensor e confira se ele e o cabo estão firmes, com a máquina desligada e bloqueada.
- Confira se a segunda cópia dos dados está sendo feita.

## O sistema se recupera sozinho

Um programa chamado **vigia** confere os outros a cada 15 segundos. Se um cair, ele o religa. Se um travar, ele o reinicia em alguns minutos; a espera evita derrubar um programa que só está lento. Tudo fica anotado em `dados/registros/vigia.log`.

Com o contador do Arduino ou do módulo ligado, o que a máquina produziu nesse intervalo é somado quando o programa volta.

O vigia não resolve computador desligado, suspenso ou sem ninguém no Windows, cabo solto, nem sensor desalinhado. Se um programa cair muitas vezes, a causa precisa ser investigada: em geral é falta de memória ou de disco.

## Quando algo dá errado

| O que aparece | O que fazer |
|---|---|
| A página não abre | Execute `Iniciar.cmd` e espere terminar |
| "Sem comunicação" | Confira a alimentação da placa ou do módulo e o cabo até o computador. Depois, a tela de sensores |
| Máquina rodando e contagem parada | Confira o alinhamento e a luz do sensor |
| Contagem diferente da manual | Faça uma conferência em [Sensores](SENSORES.md) antes de confiar no número |
| Indicador "Indisponível" | Falta cadastro ou houve tempo demais sem dados. Veja [EFICIENCIA.md](EFICIENCIA.md) |
| Gráficos vazios, mas contagem correta | O Grafana ou o InfluxDB está voltando. Espere 5 minutos e execute `Verificar.cmd` |
| Pouco espaço em disco | Apague arquivos pessoais. **Não apague nada dentro da pasta `dados`** |
| Nada disso resolve | Execute `Parar.cmd`, depois `Iniciar.cmd`. Se continuar, guarde a pasta `dados/registros` para análise |

## Atualizar o sistema

1. Execute `FazerCopia.cmd`.
2. Execute `Parar.cmd`.
3. Troque os arquivos do projeto, sem mexer em `dados`, `ferramentas` e `config/segredos.json`.
4. Execute `Configurar.cmd`, `Iniciar.cmd` e `Verificar.cmd`.

## Cuidados

- O sistema só lê sinais. Ele não liga, desliga nem protege a máquina, e **não substitui nenhum dispositivo de segurança**.
- Não compartilhe `config/segredos.json`: ele contém as senhas.
