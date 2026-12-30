# Industrial Monitor

Monitoramento local de produção e eficiência de máquinas industriais. O sistema apenas lê sinais; ele não controla as máquinas.

**Situação:** Etapa 6 em andamento. O sistema está pronto para receber sensores por Arduino USB, Modbus TCP ou MQTT e foi testado com equipamentos simulados. **Nenhum sensor real foi ligado ainda.** Da Etapa 7, já funcionam a cópia de segurança diária, a recuperação dos dados e o vigia, que religa programas que caírem.

Depois de iniciar, abra no navegador:

| Tela | Endereço |
|---|---|
| Painel das máquinas | http://127.0.0.1:8080/painel |
| Televisão | http://127.0.0.1:8080/tv |
| Painel de demonstração | http://127.0.0.1:8080/painel-demo |
| Paradas e refugos | http://127.0.0.1:8080/operador |
| Relatórios | http://127.0.0.1:8080/relatorios |
| Configuração | http://127.0.0.1:8080/configuracao |
| Sensores | http://127.0.0.1:8080/sensores |
| Simulador | http://127.0.0.1:8080/simulador |

| Arquivo | O que faz |
|---|---|
| `Configurar.cmd` | Prepara senhas e bancos. Execute uma vez, após a instalação. |
| `Iniciar.cmd` | Inicia todos os programas. |
| `Parar.cmd` | Encerra todos os programas. |
| `AtivarInicioAutomatico.cmd` | Faz o sistema abrir junto com o Windows. `DesativarInicioAutomatico.cmd` desfaz. |
| `Verificar.cmd` | Testa a comunicação, avisa sobre riscos no computador e mostra o consumo de memória. |

- [Manual do dia a dia](docs/MANUAL.md)
- [Instalação e solução de problemas](docs/INSTALACAO.md)
- [Painéis](docs/PAINEIS.md)
- [Mostrar na televisão](docs/TELEVISAO.md)
- [Metas, paradas e eficiência](docs/EFICIENCIA.md)
- [Relatórios](docs/RELATORIOS.md)
- [Arduino por USB: peças, ligação e programa](docs/ARDUINO.md)
- [Cópias de segurança e recuperação](docs/COPIAS.md)
- [Sensores: compra, ligação e conferência](docs/SENSORES.md)
- [Simulador e contagem](docs/SIMULADOR.md)
- [Planejamento técnico](docs/PLANEJAMENTO.md)

## Autoria

Projeto de Vinicius Scholtze, desenvolvido com o uso de ferramentas de inteligência artificial.
