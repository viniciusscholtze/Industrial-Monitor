# Industrial Monitor: planejamento técnico

Versão 1, de 23/12/2026. **Situação: planejamento aprovado; Etapas 1 a 5 concluídas; Etapa 5 aguardando validação.**

## 1. Viabilidade

O projeto é viável com ferramentas gratuitas, processamento local e sem internet no uso diário. A internet só é necessária para baixar os instaladores.

Quatro pontos do pedido precisam de ajuste:

| Ponto | Problema | Proposta |
|---|---|---|
| Cadastros, metas, motivos de parada, refugos e auditoria | O InfluxDB guarda séries temporais. Ele não tem transações nem relações entre registros, necessárias para esses dados e para um contador sem duplicidade. | Acrescentar o **SQLite**, um banco em arquivo, gratuito e sem servidor. |
| Telas em que o operador digita dados | O Grafana é uma ferramenta de visualização, não de formulários. | Criar uma **tela web própria** para operador, administração e relatórios. O Grafana fica com os painéis. |
| "Registrar os pulsos recebidos" | Uma mensagem por pulso perde contagem se a rede falhar e gera volume desnecessário. | O módulo conta e o sistema lê o **contador acumulado**, por exemplo a cada segundo. Cada pulso continua valendo exatamente uma unidade. |
| Versão do InfluxDB | O InfluxDB 3 Core limita as consultas, por padrão, a cerca de 72 horas de dados. A documentação apresenta a consulta histórica como recurso da edição Enterprise. | Usar o **InfluxDB 2.10.3**, sem essa limitação. |

### Computador verificado

| Item | Encontrado | Avaliação |
|---|---|---|
| Sistema | Windows 11 Home, 64 bits | Atende |
| Processador | Intel i5-10210U | Atende |
| Memória | 7,8 GB, com só 0,6 GB livre na verificação | **Apertado.** Feche programas durante os testes. 16 GB é o recomendado para uso definitivo. |
| Disco C: | 19 GB livres | Suficiente para desenvolver. Libere espaço antes do uso contínuo. |
| Node.js | 26.13.0 | Será mantido. O projeto usará uma cópia própria do Node 24. |
| Portas necessárias | Livres | Atende |

O computador tem bateria, portanto parece ser um notebook. Ele serve para desenvolver. Na fábrica, prefira um computador dedicado, ligado o tempo todo, com nobreak e suspensão desativada.

### O que o software não consegue garantir sozinho

- **Contagem com o computador desligado:** só é recuperada se o módulo continuar energizado e contando.
- **Queda de energia no módulo:** exige um módulo com contador retentivo, que guarda o valor sem energia.
- **Horário da produção recuperada:** o total é recuperado, mas não o minuto exato de cada unidade, a menos que o módulo grave histórico com horário.
- **Pulso que o sensor não gerou, ou gerou em dobro:** depende da instalação e da calibração.

## 2. Arquitetura

```text
 Sensores ──> Módulo de aquisição ──┐
                                    │ MQTT ou Modbus TCP
 Simulador (módulo virtual) ────────┤ MQTT
                                    v
                    Mosquitto (MQTT) <──> Node-RED
                           │              lê, valida e padroniza
                           v
                    NÚCLEO (Node.js)
              contagem, estados, paradas, OEE
                    │               │
                    v               v
                 SQLite          InfluxDB
          fonte oficial da    histórico para
          contagem/cadastros  os gráficos
                    │               │
                    v               v
              Tela própria       Grafana
              operador, admin    painéis
              e relatórios
```

Decisões principais:

1. **O SQLite é a fonte oficial da contagem.** O InfluxDB recebe uma cópia para gráficos e pode ser reconstruído a partir das leituras ainda guardadas e dos totais por minuto.
2. **O simulador imita um módulo físico.** Ele percorre o mesmo caminho dos dados reais, de modo que trocar para o sensor não altera contagem nem painéis.
3. **O OEE é calculado em um só lugar, no núcleo.** Assim, Grafana, tela própria e relatórios mostram o mesmo número.
4. **Cada parte é um processo separado.** Se o Grafana, a tela ou o InfluxDB parar, a contagem continua.

## 3. Tecnologias e compatibilidade

| Ferramenta | Versão | Função | Compatibilidade | Download |
|---|---|---|---|---|
| Node.js | 24.24.0 | Executa Node-RED, núcleo e simulador | Versão recomendada pelo Node-RED, com suporte até 30/04/2028 | 38 MB |
| Node-RED | 5.0.12 | Aquisição | Exige Node 22.9 ou superior | via npm |
| Mosquitto | 2.1.4 | Mensagens MQTT | Instalador para Windows 64 bits | 27 MB |
| InfluxDB OSS | 2.10.3 | Séries temporais | Binário para Windows 64 bits | 55 MB |
| Grafana OSS | 13.4.1 | Painéis | Aceita InfluxDB 2.x com a linguagem Flux | 505 MB |
| better-sqlite3 | 13.2.0 | Acesso ao SQLite | Exige Node 22 ou superior | via npm |
| ExcelJS | 4.4.0 | Exportação para Excel | Compatível com o Node 24 | via npm |

- As combinações acima foram conferidas nos requisitos publicados. **O funcionamento em conjunto será testado na etapa 1.**
- O Modbus TCP é lido por um programa próprio, `servicos/leitor`, e não pelo node-red-contrib-modbus: ele só contém funções de leitura, é configurado pela tela e dispensa um pacote que baixa dependências de fora do npm. As leituras continuam passando pelo Node-RED.
- O Arduino por USB é a opção de menor custo. Cada linha traz a identificação da placa, o número da partida e uma verificação de erro: a contagem recomeça do zero quando a placa reinicia, e o sistema soma o que veio depois sem repetir. O computador nunca escreve na placa.
- Serviços do Windows (WinSW) foram dispensados: exigiriam administrador e mais um download. O início junto com o Windows e um vigia próprio, que religa o que cair, cumprem o papel. A diferença é que alguém precisa entrar no Windows.
- As versões ficarão fixas, sem atualização automática.
- O InfluxDB 2 ainda recebe correções, mas o fabricante já concentra os novos recursos na versão 3, e o Flux está em modo de manutenção. Como a contagem oficial fica no SQLite, uma troca futura não a colocaria em risco.
- O Docker não será usado: aumentaria o consumo de memória em um computador já limitado.
- O PDF será gerado localmente pelo Microsoft Edge, a validar na etapa 5.

## 4. Estrutura de diretórios

```text
Monitoramento industrial/
├── docs/                  instalação, operação, configuração e manutenção
├── config/                modelos de configuração, sem senhas
├── servicos/
│   ├── nucleo/
│   │   ├── src/
│   │   │   ├── dominio/         contagem, estados, paradas, OEE, turnos
│   │   │   ├── armazenamento/   SQLite, migrações, envio ao InfluxDB
│   │   │   ├── mensageria/      recepção MQTT
│   │   │   ├── api/             rotas usadas pela tela
│   │   │   └── relatorios/      CSV, Excel, PDF
│   │   └── testes/
│   └── simulador/         módulo virtual e seus testes
├── aquisicao/node-red/    fluxos de entrada
├── interface/             tela do operador e administração
├── paineis/grafana/       painéis e fonte de dados versionados
├── scripts/               instalar, iniciar, parar, backup, restaurar
├── ferramentas/           programas baixados (fora do Git)
└── dados/                 bancos, registros e backups (fora do Git)
```

Na instalação definitiva, o sistema ficará em `C:\IndustrialMonitor`, fora da Área de Trabalho.

## 5. Modelo de dados

### SQLite: contagem oficial e cadastros

| Tabela | Conteúdo principal |
|---|---|
| `maquinas` | código, nome, descrição, tipo, unidade, status de monitoramento, ativa |
| `fontes_sinal` | máquina, origem (`real` ou `demo`), protocolo, endereço, parâmetros, limites do contador |
| `leituras` | fonte, identificação da inicialização do módulo, sequência, contador, incremento, horários, qualidade |
| `contadores` | última leitura aceita e total acumulado por máquina e origem |
| `producao_minuto` | máquina, minuto, unidades, segundos em cada estado, origem |
| `eventos_estado` | máquina, estado, início, fim, origem |
| `paradas` | máquina, início, fim, motivo, programada ou não, observações, operador |
| `motivos_parada` | as oito categorias pedidas, editáveis |
| `turnos`, `pausas_programadas`, `calendario` | horários de trabalho, intervalos e feriados |
| `parametros_producao` | metas e ciclo ideal, com **início e fim de vigência** |
| `refugos` | máquina, turno, quantidade, motivo, responsável, horário |
| `fila_influx` | dados ainda não enviados ao InfluxDB |
| `auditoria` | quem alterou, quando, valor anterior e novo valor |
| `eventos_sistema` | erros, falhas de comunicação, reinicializações e backups |

- `leituras` terá uma restrição de unicidade por fonte, inicialização e sequência, para que uma mensagem repetida não conte duas vezes.
- Alterar uma meta cria uma nova vigência. O histórico continua usando a meta da época.
- Velocidade ideal e tempo de ciclo ideal são a mesma informação. O sistema guardará um valor e calculará o outro.
- Horários serão gravados em UTC e exibidos no horário de Brasília.

### InfluxDB: histórico para gráficos

| Medição | Etiquetas | Campos |
|---|---|---|
| `producao` | máquina, unidade | incremento, acumulado, unidades por minuto |
| `producao_minuto` | máquina, unidade | unidades, recuperadas (total de cada minuto) |
| `situacao` | máquina, unidade | estado, hoje, último minuto, última hora, total |
| `indicadores` | máquina, turno | disponibilidade, performance, qualidade, OEE, percentual da meta |

Dados reais e simulados ficarão em **repositórios separados**, `producao_real` e `producao_demo`.

Retenção: o SQLite guarda as leituras detalhadas por 7 dias e os totais, inclusive por minuto, sem prazo. O InfluxDB guarda o detalhe sem prazo.

## 6. Comunicação e regras

### Mensagem padronizada

O módulo publica em `im/v1/<origem>/<maquina>/bruto`. O Node-RED padroniza e entrega ao núcleo em `im/v1/<origem>/<maquina>/leitura`:

```json
{
  "fonte": "sim-m01",
  "inicializacao": "a81f",
  "sequencia": 1532,
  "contador": 48210,
  "funcionando": true,
  "horario": "2026-12-23T14:05:10.000Z"
}
```

Módulos Modbus normalmente não fornecem `inicializacao` e `sequencia`. O Node-RED criará esses campos, e a proteção principal será a comparação do contador acumulado.

### Contagem

| Situação | Tratamento |
|---|---|
| Primeira leitura da fonte | Define o ponto de partida, sem somar o valor já existente no módulo |
| Contador aumentou | Soma a diferença |
| Mensagem repetida ou antiga | Ignora |
| Mensagem perdida | A próxima leitura já traz o total e corrige a diferença |
| Contador voltou ao limite | Trata como virada, conforme o limite configurado do módulo |
| Módulo reiniciou do zero | Abre nova sequência, preserva o acumulado e registra o evento |
| Salto acima do limite configurado | Não soma, registra um aviso e reavalia nas leituras seguintes. Se o aumento for verdadeiro, ele é aceito assim que o tempo decorrido o tornar possível |
| Volta após falha de comunicação | Soma a diferença e marca o período como "produção recuperada" |

A leitura, o novo total e a fila do InfluxDB são gravados **em uma única transação**: ou tudo é salvo, ou nada é.

### Estados da máquina

| Estado | Condição | Cor |
|---|---|---|
| Produzindo | Há pulsos dentro do intervalo configurado | Verde |
| Ligada sem produzir | Há corrente, mas não há pulsos | Amarelo |
| Parada | O tempo sem produção passou do limite configurado | Vermelho |
| Desligada | Sem corrente detectável | Cinza |
| Sem comunicação | Não chegam leituras | Roxo |

- Sem comunicação **não** é o mesmo que parada. Esse período aparece como desconhecido.
- Sem sensor de corrente, a tela informará que o estado foi deduzido apenas pelos pulsos.
- Os estados terão também texto e ícone, sem depender apenas da cor.

### OEE

- **Tempo programado:** duração do turno menos pausas e paradas programadas.
- **Performance acima de 100%:** será mostrada com um alerta para revisar o ciclo ideal, sem cortar o valor.
- **Qualidade:** fica indisponível até alguém confirmar o refugo do turno, mesmo que seja zero. Isso evita supor 100%.
- **Dados ausentes:** o indicador aparece como "Indisponível", com o motivo.
- **Eficiência do card:** será o OEE.
- **Eficiência média:** média simples do OEE das máquinas que o têm disponível, informando quantas entraram na conta.
- **Turno que passa da meia-noite:** pertence ao dia em que começou.
- **Sacos e folhas:** nunca são somados. A "produção acumulada do dia" será exibida por unidade.

## 7. Simulador

- Velocidade em pulsos por minuto, escolhida por você para cada máquina.
- Comandos de iniciar, parar, retomar e mudar a velocidade.
- Falhas simuladas: queda de comunicação, mensagem repetida, fora de ordem, reinício do módulo e virada do contador.
- Faixa "DADOS DE DEMONSTRAÇÃO" na tela própria e nos painéis.
- Chave geral para desativar. Desligado, o núcleo também recusa mensagens com origem `demo`.
- As velocidades iniciais serão apenas valores de teste, identificados assim e nunca usados como metas.

## 8. Segurança e recuperação

- Acesso apenas pelo próprio computador. Pela rede, só a [tela da televisão](TELEVISAO.md) pode ser liberada: é somente leitura, sem senha e vem desligada.
- Perfis de operador e administrador.
- Senhas geradas na instalação e guardadas fora do Git.
- Backup diário do SQLite e do InfluxDB, com verificação e cópia opcional em outro disco. Backup no mesmo disco não protege contra defeito do disco.
- Restauração testada, não apenas documentada.
- O sistema **apenas lê sinais**. Não haverá comandos de escrita para as máquinas.

## 9. Etapas e critérios de aceite

| Etapa | Entrega | Só avança quando |
|---|---|---|
| 1. Estrutura | Ferramentas, pastas, Git, scripts de iniciar e parar, banco inicial com as duas máquinas | Todos os programas iniciam, comunicam-se sem internet e o consumo de memória foi medido |
| 2. Simulador | Módulo virtual, aquisição, contagem e armazenamento | O total confere exatamente após repetições, quedas, reinícios e encerramento forçado |
| 3. Monitoramento | Painel com as duas máquinas, tempo real e histórico | O painel confere com o SQLite, e desligar o Grafana não interrompe a contagem |
| 4. Eficiência | Turnos, metas, paradas, refugos, OEE e administração | Os cálculos conferem com exemplos feitos à mão, incluindo dados ausentes |
| 5. Relatórios | Diário, semanal e mensal em CSV, Excel e PDF | Os totais são iguais aos do painel |
| 6. Integração física | Modbus ou MQTT, sensores e calibração | A contagem confere com uma contagem manual, dentro do critério que você definir |
| 7. Finalização | Início automático, vigia, backup, restauração e manuais | O sistema volta sozinho após reiniciar o computador, e um backup é restaurado com sucesso |

Cada etapa terminará com testes automatizados, uma demonstração e a sua validação.

## 10. Instalação no Windows 11

**Etapa 1:** cerca de 625 MB em downloads (Node.js, InfluxDB, Grafana e Mosquitto), além dos pacotes npm.

| Programa | Origem | Forma de instalação |
|---|---|---|
| Node.js 24.24.0 | nodejs.org | Portátil, dentro do projeto |
| InfluxDB 2.10.3 | dl.influxdata.com | Portátil, dentro do projeto |
| Grafana OSS 13.4.1 | dl.grafana.com | Portátil, dentro do projeto |
| Mosquitto 2.1.4 | mosquitto.org | Instalador, pode pedir permissão de administrador |

O Node.js 26 já instalado não será alterado.

| Porta local | Uso |
|---|---|
| 1880 | Node-RED |
| 1883 | Mosquitto |
| 3010 | Grafana |
| 8080 | Tela própria |
| 8086 | InfluxDB |

**Etapa 7:** início automático com vigia. Suspensão, tampa e horário de atualização do Windows são ajustados pela pessoa responsável, conforme o [Manual](MANUAL.md); `Verificar.cmd` avisa sobre suspensão e tampa.

## 11. Informações necessárias mais adiante

Nada disto impede as etapas 1 e 2.

**Antes da etapa 4:**
- Horários dos turnos, pausas e dias de trabalho
- Ciclo ideal ou velocidade ideal de cada máquina
- Metas
- Tempo sem pulsos que caracteriza uma parada

**Antes de comprar os sensores, com o eletricista:**
- Velocidade máxima de cada máquina, em unidades por minuto
- Duração mínima do pulso e espaço entre unidades
- Ponto de instalação em que cada unidade gera um único pulso
- Tensão disponível e tipo de saída do sensor
- Corrente do motor em vazio e em produção
- Distância até o computador e existência de rede no local

**O que exigir do módulo de aquisição:**
- Contador por hardware, de preferência de 32 bits
- Contador retentivo, que preserve o valor sem energia
- Frequência de entrada acima da velocidade máxima medida, com folga
- Entradas isoladas e compatíveis com o sensor
- Modbus TCP ou MQTT
- De preferência, memória interna com data e hora

## Fontes

- [Node-RED: versões do Node.js](https://nodered.org/docs/faq/node-versions)
- [Node.js: calendário de versões](https://github.com/nodejs/Release)
- [InfluxDB: versões publicadas](https://github.com/influxdata/influxdb/releases)
- [InfluxDB 3 Core: limites de consulta](https://docs.influxdata.com/influxdb3/core/reference/config-options/)
- [InfluxDB 2: instalação](https://docs.influxdata.com/influxdb/v2/install/)
- [Futuro da linguagem Flux](https://docs.influxdata.com/flux/v0/future-of-flux/)
- [Grafana: fonte de dados InfluxDB](https://grafana.com/docs/grafana/v13.3/datasources/influxdb/)
- [Mosquitto: downloads](https://mosquitto.org/download/)
