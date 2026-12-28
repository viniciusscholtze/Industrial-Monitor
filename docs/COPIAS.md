# Cópias de segurança

O sistema copia seus dados **uma vez por dia**, 5 minutos depois de iniciar, sem parar a contagem. Se falhar, avisa na página inicial e tenta de novo a cada hora.

Cada cópia fica em `dados/copias` e contém o banco oficial (produção, cadastros, turnos, paradas e refugos) e o histórico real dos gráficos. Ela só é considerada pronta depois de conferida. Os dados de demonstração dos gráficos não são copiados.

| Guardado | Por quanto tempo |
|---|---|
| Banco oficial | 30 dias, e sempre as 5 últimas cópias |
| Histórico dos gráficos | Só nas 3 cópias mais recentes, para economizar disco |

## Segunda cópia, em outro disco

**Uma cópia no mesmo disco não protege contra defeito ou roubo do computador.** Para ter outra num pendrive ou disco externo:

1. Crie uma pasta nele, como `E:\CopiasMonitor`.
2. Em `config/padrao.json`, troque `"copiaExterna": null` por `"copiaExterna": "E:/CopiasMonitor"`, com barras normais.
3. Execute `FazerCopia.cmd` para testar.

Se o pendrive não estiver ligado, a cópia principal é feita do mesmo jeito e a página inicial avisa.

## Fazer uma cópia agora

Execute `FazerCopia.cmd`. Funciona com o sistema ligado ou parado.

## Recuperar os dados

1. Execute `RestaurarCopia.cmd`.
2. Escolha o número da cópia. A lista mostra a data e o total de cada máquina.
3. Digite `RESTAURAR` para confirmar.

O programa confere a cópia antes de mexer em qualquer coisa, guarda os dados atuais em outra cópia, troca os dados e religa o que estava ligado. Para desfazer, restaure a cópia marcada como "feita antes de uma restauração".

O que foi registrado depois da cópia não volta: cadastros, paradas e refugos precisam ser refeitos. As unidades produzidas nesse intervalo podem ser recuperadas pelo contador do módulo ou da placa, se ele não tiver sido zerado, mas sem o horário exato.

## Computador novo

Instale o sistema conforme [INSTALACAO.md](INSTALACAO.md), copie a pasta da cópia para `dados/copias` e execute `RestaurarCopia.cmd`. As senhas não fazem parte da cópia: a instalação nova cria outras.

## Se algo der errado

| Mensagem | O que fazer |
|---|---|
| "há menos de 500 MB livres no disco" | Libere espaço. O sistema avisa na página inicial quando restam menos de 2 GB |
| "não está acessível" | Ligue o pendrive ou corrija a pasta em `copiaExterna` |
| "está danificado" | Escolha outra cópia |
| "o InfluxDB não está em execução" | O banco oficial foi copiado; só faltou o histórico dos gráficos. O sistema tentará de novo |

Se o banco atual estiver danificado a ponto de não poder ser copiado, seus arquivos ficam em `dados/sqlite` com o final `.substituido`, para uma eventual análise.
