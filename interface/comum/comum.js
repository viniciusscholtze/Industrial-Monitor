/* Funções usadas por todas as telas. */
const numero = new Intl.NumberFormat('pt-BR');
const $ = (seletor, pai = document) => pai.querySelector(seletor);

/** Cria um elemento. Textos entram sempre como texto, nunca como HTML. */
function criar(etiqueta, atributos = {}, ...filhos) {
  const elemento = document.createElement(etiqueta);
  for (const [nome, valor] of Object.entries(atributos)) {
    if (nome.startsWith('on')) elemento.addEventListener(nome.slice(2), valor);
    else if (nome in elemento && nome !== 'list') elemento[nome] = valor;
    else elemento.setAttribute(nome, valor);
  }
  elemento.append(...filhos.filter((f) => f !== null && f !== undefined));
  return elemento;
}

function avisar(texto, ok = false) {
  $('#aviso').textContent = texto;
  $('#aviso').className = ok ? 'ok' : '';
}

async function chamar(rota, corpo) {
  const r = await fetch(rota, corpo && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  const dados = await r.json();
  if (!r.ok) throw Object.assign(new Error(dados.erro), { codigo: r.status });
  return dados;
}

/** Executa uma ação do usuário e mostra o resultado na própria tela. */
async function tentar(acao, sucesso) {
  try { await acao(); if (sucesso) avisar(sucesso, true); return true; } catch (e) { avisar(e.message); return false; }
}

const dataHora = (valor) => new Date(valor).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
function duracaoTexto(segundos) {
  const min = Math.round(segundos / 60);
  if (min < 1) return 'menos de 1 min';
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}

/** Liga o formulário de senha (#entrada, #conteudo, #sair) à tela. Devolve como buscar dados que exigem senha. */
function comSenha(carregar) {
  const mostrar = (dentro) => { $('#entrada').hidden = dentro; $('#conteudo').hidden = !dentro; $('#sair').hidden = !dentro; };
  $('#entrada').addEventListener('submit', (e) => {
    e.preventDefault();
    const { senha } = e.target;
    tentar(async () => { await chamar('/api/entrar', { senha: senha.value }); senha.value = ''; avisar(''); await carregar(); });
  });
  $('#sair').addEventListener('click', () => tentar(async () => { await chamar('/api/sair', {}); await carregar(); }));
  /** Devolve null, já com o pedido de senha na tela, se a pessoa ainda não entrou. */
  return async (rota) => {
    try {
      const dados = await chamar(rota);
      mostrar(true);
      return dados;
    } catch (erro) {
      if (erro.codigo !== 401) throw erro;
      if ($('#entrada').hidden) { mostrar(false); $('#entrada').senha.focus(); }
      return null;
    }
  };
}

(function montarMenu() {
  if ('semMenu' in document.body.dataset) return;
  const itens = [['/', 'Início'], ['/painel', 'Painel'], ['/tv', 'Televisão'], ['/operador', 'Operador'], ['/relatorios', 'Relatórios'], ['/configuracao', 'Configuração'], ['/sensores', 'Sensores'], ['/simulador', 'Simulador']];
  document.body.prepend(criar('nav', { ariaLabel: 'Menu principal' }, criar('strong', {}, 'Industrial Monitor'),
    ...itens.map(([href, texto]) => {
      const link = criar('a', { href }, texto);
      if (href === location.pathname) link.setAttribute('aria-current', 'page');
      return link;
    })));
}());
