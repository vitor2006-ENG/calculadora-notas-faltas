/*
 * Interpretador das fórmulas dos professores, por exemplo:
 *   0,7*P + 0,2*ADO + 0,1*PI
 *   70%*melhores(2; P1; P2; P3) + 20%*ADO + 10%*PI
 * Não usa eval: só aceita números, siglas, contas e as funções abaixo.
 */
(function (raiz) {
  'use strict';

  const soma = (v) => v.reduce((s, n) => s + n, 0);
  const FUNCOES = {
    MAX: (v) => Math.max(...v),
    MIN: (v) => Math.min(...v),
    SOMA: soma,
    MEDIA: (v) => soma(v) / v.length,
    // melhores(2; P1; P2; P3): média das 2 maiores notas
    MELHORES: ([n, ...v]) => {
      if (!Number.isInteger(n) || n < 1 || n > v.length) throw new Error('Em melhores(), o primeiro número é quantas notas contam.');
      return soma(v.sort((a, b) => b - a).slice(0, n)) / n;
    },
  };

  /** "Média", "média" e "MEDIA" são a mesma sigla. */
  function normalizar(s) {
    return String(s ?? '').normalize('NFD').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  }

  function separar(texto) {
    const limpo = texto.normalize('NFC').replace(/[×]/g, '*').replace(/[÷]/g, '/').replace(/[−–]/g, '-');
    // Vírgula entre dígitos é decimal; nos outros casos separa argumentos.
    const re = /\s*(?:(\d+(?:[.,]\d+)?)|(\p{L}[\p{L}\d]*)|([-+*/()%;,]))/uy;
    const partes = [];
    let i = 0;
    while (i < limpo.trimEnd().length) {
      re.lastIndex = i;
      const m = re.exec(limpo);
      if (!m) throw new Error(`Não entendi "${limpo.slice(i).trim()[0]}" na fórmula.`);
      if (m[1]) partes.push({ tipo: 'num', valor: Number(m[1].replace(',', '.')) });
      else if (m[2]) partes.push({ tipo: 'nome', valor: normalizar(m[2]), original: m[2] });
      else partes.push({ tipo: m[3] === ',' ? ';' : m[3] });
      i = re.lastIndex;
    }
    return partes;
  }

  /** Devolve { variaveis, avaliar(valores) }. Lança Error com mensagem para o usuário. */
  function compilar(texto) {
    if (String(texto).length > 500) throw new Error('A fórmula é longa demais.');
    const partes = separar(String(texto));
    if (!partes.length) throw new Error('Escreva a fórmula.');
    const variaveis = new Set();
    let pos = 0;
    const ver = () => partes[pos]?.tipo;
    const aceitar = (tipo) => (ver() === tipo ? partes[pos++] : null);

    function expressao() {
      let a = termo();
      while (ver() === '+' || ver() === '-') {
        const op = partes[pos++].tipo; const e = a; const d = termo();
        a = op === '+' ? (v) => e(v) + d(v) : (v) => e(v) - d(v);
      }
      return a;
    }
    function termo() {
      let a = fator();
      while (ver() === '*' || ver() === '/') {
        const op = partes[pos++].tipo; const e = a; const d = fator();
        a = op === '*' ? (v) => e(v) * d(v) : (v) => e(v) / d(v);
      }
      return a;
    }
    function fator() {
      if (aceitar('-')) { const f = fator(); return (v) => -f(v); }
      let a = basico();
      while (aceitar('%')) { const e = a; a = (v) => e(v) / 100; }
      return a;
    }
    function basico() {
      const n = aceitar('num');
      if (n) return () => n.valor;
      if (aceitar('(')) {
        const e = expressao();
        if (!aceitar(')')) throw new Error('Falta fechar um parêntese.');
        return e;
      }
      const nome = aceitar('nome');
      if (!nome) throw new Error(pos >= partes.length ? 'A fórmula está incompleta.' : `Há um "${ver()}" fora do lugar.`);
      if (aceitar('(')) {
        const f = Object.hasOwn(FUNCOES, nome.valor) && FUNCOES[nome.valor];
        if (!f) throw new Error(`A função "${nome.original}" não existe.`);
        const args = [expressao()];
        while (aceitar(';')) args.push(expressao());
        if (!aceitar(')')) throw new Error('Falta fechar um parêntese.');
        return (v) => f(args.map((a) => a(v)));
      }
      variaveis.add(nome.valor);
      return (v) => v[nome.valor];
    }

    const raizExp = expressao();
    if (pos < partes.length) {
      throw new Error(['num', 'nome', '('].includes(ver()) ? 'Falta um sinal entre dois valores. Use * para multiplicar.' : `Há um "${ver()}" fora do lugar.`);
    }
    return {
      variaveis: [...variaveis],
      avaliar(valores) {
        const r = raizExp(valores);
        if (!Number.isFinite(r)) throw new Error('A fórmula não dá um número. Veja se há divisão por zero.');
        return r;
      },
    };
  }

  const api = { compilar, normalizar };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.Formula = api;
})(globalThis);
