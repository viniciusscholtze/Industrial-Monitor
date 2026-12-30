# Mostrar na televisão

A tela http://127.0.0.1:8080/tv mostra cada máquina com letras grandes: situação, produção de hoje, meta, última hora, último minuto e OEE. Ela se atualiza a cada 5 segundos e não tem nenhum comando.

Se o sistema parar de responder, uma faixa vermelha aparece e os números ficam apagados, para um número velho não parecer atual.

## Televisão ligada ao notebook por cabo HDMI

É o jeito mais simples e não muda nada na segurança.

1. Ligue o cabo e aperte `Windows + P`. Escolha **Estender**.
2. Abra a tela **Televisão**, arraste a janela para a TV e clique em **Tela cheia**.

Para sair da tela cheia, aperte `Esc`.

Para demonstrar com dados do simulador, abra http://127.0.0.1:8080/tv?origem=demo. Uma faixa amarela avisa que são simulados.

## Televisão em outro lugar, pela rede

Esta opção vem **desligada**. Ligada, qualquer pessoa na mesma rede pode ver a tela da TV, sem senha. Ela não alcança o resto do sistema: configuração, sensores, operador, relatórios e painel continuam só neste computador. Use apenas na rede interna da empresa, nunca numa rede de visitantes.

1. Em `config/padrao.json`, troque `"tvNaRede": null` por `"tvNaRede": 8090`.
2. Execute `Parar.cmd` e depois `Iniciar.cmd`.
3. Se o Windows perguntar sobre o firewall, permita **somente em redes privadas**. A rede do computador precisa estar marcada como privada em Configurações → Rede e Internet.
4. Execute `Verificar.cmd`. Ele mostra o endereço, como `http://192.168.0.20:8090/tv`.
5. Abra esse endereço no navegador da TV.

O navegador de algumas TVs é antigo e pode não mostrar a página. Nesse caso, use o HDMI ou um aparelho ligado à TV que tenha navegador atual.

Se o endereço mudar de um dia para o outro, peça a quem cuida da rede um endereço fixo para o notebook.

Para desligar, volte a `null` e reinicie o sistema.
