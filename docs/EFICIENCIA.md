# Metas, paradas e eficiência

## Primeiro cadastro

1. Abra http://127.0.0.1:8080/configuracao e entre com a senha `adminSenha`, que está em `config/segredos.json`.
2. Para cada máquina, informe a velocidade ideal, as metas, os turnos e as pausas.

Deixe em branco o que ainda não souber. O indicador que depender desse dado aparece como "Indisponível".

As mudanças valem a partir do turno em andamento. **Turnos encerrados não mudam.**

## Rotina do operador

Em http://127.0.0.1:8080/operador:

- **Parada:** escolha o motivo. Marque "Parada programada" só se ela foi planejada com antecedência.
- **Refugo:** lance a quantidade de unidades com defeito do turno. Se não houve, lance zero.

O operador se identifica pelo nome, sem senha.

## Como os números são calculados

| Indicador | Conta |
|---|---|
| Tempo programado | Turno até agora, desde o primeiro pulso, menos pausas e paradas programadas |
| Disponibilidade | Tempo produzindo ÷ tempo programado |
| Performance | Unidades × ciclo ideal ÷ tempo produzindo |
| Qualidade | (Unidades − refugos) ÷ unidades |
| OEE | Disponibilidade × performance × qualidade |
| Esperado agora | Meta diária × parte já decorrida do tempo programado do dia |

- **Início da medição:** o primeiro pulso do dia de trabalho. Antes dele, a máquina aparece como "Aguardando início", sem contar como parada. Esse tempo fica na coluna "Espera inicial" do relatório, para que um atraso não passe despercebido.
- A espera vale uma vez por dia de trabalho. Turnos emendados contam como um só: a máquina que quebra num turno continua parada no seguinte. Depois do primeiro pulso, toda interrupção é parada.
- Se a máquina passar o dia de trabalho inteiro sem produzir, o OEE fica indisponível, e não zero. A produção zerada e a meta não atingida continuam no relatório.
- Se o sistema for ligado com a máquina já rodando, o período anterior aparece como "Sem dados".
- O painel mostra os indicadores do turno em andamento. Fora de turno, mostra a soma dos turnos iniciados hoje.
- Uma parada começa no último pulso, embora só seja percebida depois do limite de inatividade.
- Interrupções mais curtas que esse limite não pedem motivo.
- Tempo sem comunicação ou com o sistema desligado não é parada nem produção. Se passar de 5% do tempo programado, disponibilidade, performance e OEE ficam indisponíveis. Abaixo disso, sai da conta.
- Performance acima de 105% gera um aviso: provavelmente o ciclo ideal cadastrado está errado.
- A eficiência média é a média simples das máquinas com OEE disponível.
- A meta diária usa a produção do dia, da meia-noite à meia-noite. O turno que passa da meia-noite pertence ao dia em que começa, para o cálculo do OEE.
- Sem turnos cadastrados, "Funcionando" e "Parada" consideram o dia inteiro.

## Administração

- A sessão dura 8 horas e termina se o sistema for reiniciado.
- O código e a unidade de uma máquina não mudam depois do cadastro, para não misturar unidades no histórico.
- Desativar uma máquina a retira dos painéis e interrompe a contagem dela, sem apagar o histórico.
- Toda alteração fica no "Histórico de alterações", no fim da página.
