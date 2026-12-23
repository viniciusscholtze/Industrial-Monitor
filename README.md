# Industrial Monitor

Monitoramento local de produção e eficiência de máquinas industriais. O sistema apenas lê sinais; ele não controla as máquinas.

**Situação:** Etapa 4 concluída. O sistema conta a produção simulada das duas máquinas e acompanha metas, paradas, refugos e eficiência. Relatórios e a ligação com sensores reais ainda serão desenvolvidos.

Depois de iniciar, abra no navegador:

| Tela | Endereço |
|---|---|
| Painel das máquinas | http://127.0.0.1:8080/painel |
| Painel de demonstração | http://127.0.0.1:8080/painel-demo |
| Paradas e refugos | http://127.0.0.1:8080/operador |
| Configuração | http://127.0.0.1:8080/configuracao |
| Simulador | http://127.0.0.1:8080/simulador |

| Arquivo | O que faz |
|---|---|
| `Configurar.cmd` | Prepara senhas e bancos. Execute uma vez, após a instalação. |
| `Iniciar.cmd` | Inicia todos os programas. |
| `Parar.cmd` | Encerra todos os programas. |
| `Verificar.cmd` | Testa a comunicação e mostra o consumo de memória. |

- [Instalação e solução de problemas](docs/INSTALACAO.md)
- [Painéis](docs/PAINEIS.md)
- [Metas, paradas e eficiência](docs/EFICIENCIA.md)
- [Simulador e contagem](docs/SIMULADOR.md)
- [Planejamento técnico](docs/PLANEJAMENTO.md)

## Autoria

Projeto de Vinicius Scholtze, desenvolvido com o uso de ferramentas de inteligência artificial.
