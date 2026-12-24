# Painéis

| Painel | Endereço | Conteúdo |
|---|---|---|
| Visão geral | http://127.0.0.1:8080/painel | Situação e produção de hoje, atualizadas a cada 5 segundos |
| Metas e eficiência | Botão no topo da visão geral | Disponibilidade, performance, qualidade, OEE, metas e o motivo de um indicador faltar |
| Histórico | Botão no topo da visão geral | Produção por hora, dia, semana ou mês, no período escolhido |
| Demonstração | http://127.0.0.1:8080/painel-demo | Os mesmos painéis com dados do simulador e faixa amarela |

A consulta não exige senha e só funciona neste computador. Para ver o menu do Grafana, aperte `Esc`.

## Situações

| Situação | Significado |
|---|---|
| Produzindo | Houve pulso dentro do intervalo de inatividade |
| Ligada sem produzir | O sensor de corrente indica máquina ligada, mas não há pulsos |
| Sem produção | Não há pulsos, e não há sensor de corrente para saber se está ligada |
| Desligada | O sensor de corrente indica máquina desligada |
| Sem comunicação | O módulo parou de responder; não significa que a máquina parou |
| Sem sensor instalado | Nenhum módulo cadastrado para a máquina |
| Aguardando início | O sistema está pronto e a máquina ainda não deu o primeiro pulso do dia de trabalho; não conta como parada |

O intervalo de inatividade começa em 60 segundos, apenas como ponto de partida. O valor de cada máquina será definido na calibração.

## Leitura dos números

- **Último minuto** e **última hora** consideram os últimos 60 segundos e 60 minutos.
- Sacos e folhas nunca são somados.
- **Recuperadas:** unidades contadas depois de um período sem comunicação. O total está certo, mas o horário exato da produção é desconhecido.
- No histórico, o primeiro e o último período podem estar incompletos, conforme o intervalo escolhido. A semana começa na segunda-feira.

## Manutenção

Os painéis são gerados a partir de `paineis/modelos.js`; mudanças feitas na tela do Grafana não são salvas. Depois de alterar o modelo:

```powershell
.\ferramentas\node\node.exe paineis\gerar.js
```

| Conferência, com o sistema iniciado | Comando |
|---|---|
| Todas as consultas dos painéis | `.\ferramentas\node\node.exe paineis\conferir.js` |
| Limites de dia, semana e mês | `.\ferramentas\node\node.exe scripts\testar-calendario.js` |
