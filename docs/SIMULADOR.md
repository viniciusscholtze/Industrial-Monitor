# Simulador e contagem

O simulador imita os módulos que receberão os sensores. Seus dados seguem o mesmo caminho dos reais, mas ficam separados deles e identificados como demonstração.

## Uso

1. Execute `Iniciar.cmd` e abra http://127.0.0.1:8080/simulador.
2. Clique em **Ativar simulação** e depois em **Iniciar**, na máquina desejada.
3. Compare "Gerado pelo simulador" com "Contado pelo sistema". Os números podem diferir por um instante, até a próxima leitura.

As velocidades iniciais (60 e 300 pulsos por minuto) são apenas de teste. Elas não representam as máquinas.

| Falha | O que acontece com a contagem |
|---|---|
| Cortar comunicação | Para de atualizar e, ao restaurar, recupera tudo |
| Repetir mensagem / Mensagem atrasada | É ignorada |
| Reiniciar módulo | Continua exata, pois o módulo preservou o contador |
| Reiniciar sem memória | **Perde** o que foi produzido desde a última leitura. Por isso o módulo real deve ter contador retentivo |

**Desativar simulação** para o simulador e faz o sistema recusar qualquer dado de demonstração.

## Prova de contagem

Com o sistema iniciado, este teste derruba cada programa durante a produção e exige contagem idêntica. Leva cerca de um minuto e acrescenta dados de demonstração:

```powershell
.\ferramentas\node\node.exe scripts\testar-contagem.js
```

## Cadastro da fonte de sinal

Cada módulo é um registro da tabela `fontes_sinal`. Ainda não há tela para esse cadastro.

| Campo | Significado |
|---|---|
| `modulo_contador` | Quantidade de valores antes de o contador voltar a zero (65536 em 16 bits) |
| `zera_ao_reiniciar` | 1 se o módulo sempre recomeça do zero ao reiniciar |
| `limite_unidades_minuto` | Maior velocidade fisicamente possível; saltos acima dela não são somados |
| `silencio_segundos` | Tempo sem leituras a partir do qual a produção é marcada como recuperada |

A primeira leitura de um módulo novo serve só de referência: o valor que ele já tinha não é somado.
