# Relatórios

Abra http://127.0.0.1:8080/relatorios.

1. Escolha o período: hoje, ontem, semana, mês ou datas à sua escolha, até 400 dias.
2. Escolha o agrupamento: turno, dia, semana ou mês.
3. Se quiser, filtre por máquina, pelo nome exato do turno ou por um limite, como OEE de no mínimo 80%.

Cada máquina tem sua própria seção, na sua unidade. Sacos e folhas nunca são somados. Para comparar as máquinas, use os percentuais.

## Arquivos

| Formato | Conteúdo |
|---|---|
| Excel | Uma planilha de produção e uma de paradas para cada máquina |
| PDF | O relatório como aparece na tela, em A4 deitado |
| CSV da produção / das paradas | Dados simples, no formato do Excel em português |

O PDF usa o Microsoft Edge do próprio Windows, sem internet. Se ele não estiver disponível, use **Imprimir** e escolha "Salvar como PDF".

## Como ler

- Os cálculos são os mesmos do painel e estão em [EFICIENCIA.md](EFICIENCIA.md).
- O total é recalculado a partir das somas. Ele não é a média das linhas.
- A meta de uma semana ou mês é a soma das metas diárias dos dias com turno. Com filtro de turno, é a soma das metas do turno.
- "Meta atingida" considera só os dias que tinham meta cadastrada.
- Na linha "Em andamento", a meta é a do período completo, mas a produção vai só até agora.
- "Tempo parado por motivo" considera só o horário de trabalho. Paradas programadas aparecem na lista, mas não na coluna "Parada".
- Um traço (–) significa indisponível. O motivo está na coluna "Observação".
- O filtro por limite esconde linhas, mas não altera o total.
