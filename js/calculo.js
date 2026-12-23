/*
 * Regras de cálculo de notas e faltas.
 * Só funções puras: nada aqui mexe na tela, por isso dá para testar tudo com `npm test`.
 */
(function (raiz) {
  'use strict';

  const { compilar, normalizar } = typeof module !== 'undefined' && module.exports ? require('./formula.js') : raiz.Formula;

  // Folga para erros de ponto flutuante (0.1 + 0.2 !== 0.3).
  const EPS = 1e-9;

  /** Converte "7,5", "7.5" ou 7.5 em número. Devolve null se estiver vazio ou inválido. */
  function lerNumero(valor) {
    if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
    const texto = String(valor ?? '').trim().replace(',', '.');
    if (!/^\d+(\.\d*)?$|^\.\d+$/.test(texto)) return null;
    return Number(texto);
  }

  /** Arredonda para cima: a nota exibida sempre é suficiente para atingir a meta. */
  function arredondarParaCima(n, casas = 1) {
    const f = 10 ** casas;
    return Math.ceil(n * f - 1e-6) / f;
  }

  /** Corta as casas extras: 5,999 aparece como 5,99 e nunca como 6. */
  function truncar(n, casas = 2) {
    const f = 10 ** casas;
    return Math.floor(n * f + 1e-6) / f;
  }

  /** Nota necessária no exame. Regra usada: (média + exame) / 2 >= mediaComExame. */
  function notaNoExame(media, regra) {
    return Math.max(0, 2 * regra.mediaComExame - media);
  }

  function podeFazerExame(media, regra) {
    return regra.temExame &&
      media >= regra.minimoParaExame - EPS &&
      notaNoExame(media, regra) <= regra.notaMaxima + EPS;
  }

  /** Nome de cada nota: P1, P2... ou só PI quando o grupo tem uma única nota. */
  function rotulo(grupo, i) {
    return grupo.itens.length > 1 ? `${grupo.sigla}${i + 1}` : grupo.sigla;
  }

  /**
   * Prepara a conta da média de uma matéria.
   * materia: { modo: 'pesos' | 'formula', formula, grupos: [{ sigla, peso, itens: [{ nota }] }], regra }
   * Devolve media(x): a média, sem bônus, se toda nota pendente fosse x.
   */
  function prepararMedia(materia) {
    const grupos = materia.grupos.filter((g) => g.itens.length);
    const mediaDoGrupo = (g, x) => g.itens.reduce((s, i) => s + (i.nota ?? x), 0) / g.itens.length;
    const pendentesDe = (usa) => grupos.flatMap((g) => g.itens
      .map((item, i) => ({ nome: rotulo(g, i), nota: item.nota, usado: usa(g, i) }))
      .filter((p) => p.usado && p.nota === null));

    if (materia.modo === 'formula') {
      const f = compilar(materia.formula);
      const siglas = grupos.map((g) => normalizar(g.sigla));
      const repetida = siglas.find((n, i) => siglas.indexOf(n) !== i);
      if (repetida) throw new Error(`A sigla ${repetida} está em dois grupos.`);
      const valores = (x) => {
        const v = Object.create(null);
        grupos.forEach((g, k) => g.itens.forEach((item, i) => { v[siglas[k] + (i + 1)] = item.nota ?? x; }));
        grupos.forEach((g, k) => { v[siglas[k]] = mediaDoGrupo(g, x); });
        return v;
      };
      const existentes = valores(0);
      const falta = f.variaveis.find((n) => !(n in existentes));
      if (falta) throw new Error(`${falta} não existe nas suas notas. Confira a sigla e a quantidade.`);
      const usa = (g, i) => {
        const n = normalizar(g.sigla);
        return f.variaveis.includes(n) || f.variaveis.includes(n + (i + 1));
      };
      return { media: (x) => f.avaliar(valores(x)), pendentes: pendentesDe(usa), parcial: null };
    }

    const comPeso = grupos.filter((g) => g.peso > 0);
    const total = comPeso.reduce((s, g) => s + g.peso, 0);
    if (!total) return null;
    let pontos = 0;
    let pesoFeito = 0;
    for (const g of comPeso) {
      for (const item of g.itens) {
        if (item.nota === null) continue;
        pontos += item.nota * g.peso / g.itens.length;
        pesoFeito += g.peso / g.itens.length;
      }
    }
    return {
      media: (x) => comPeso.reduce((s, g) => s + mediaDoGrupo(g, x) * g.peso, 0) / total,
      pendentes: pendentesDe((g) => g.peso > 0),
      parcial: pesoFeito ? pontos / pesoFeito : null,
    };
  }

  /** Menor nota de 0 a max que atinge o alvo. Funciona com qualquer fórmula. */
  function menorNota(final, alvo, max) {
    const PASSOS = 1000;
    for (let i = 0; i <= PASSOS; i++) {
      if (final(max * i / PASSOS) < alvo - EPS) continue;
      if (i === 0) return 0;
      let baixo = max * (i - 1) / PASSOS;
      let alto = max * i / PASSOS;
      for (let k = 0; k < 40; k++) {
        const meio = (baixo + alto) / 2;
        if (final(meio) >= alvo - EPS) alto = meio; else baixo = meio;
      }
      return alto;
    }
    return null;
  }

  /**
   * bonus: pontos somados à média final (ponto do comitê), sem passar da nota máxima.
   *
   * situacao:
   *   erro       fórmula inválida (ver erro)
   *   vazio      sem avaliações com peso
   *   garantido  já passou, mesmo tirando zero no que falta
   *   possivel   ainda dá para passar direto
   *   soExame    não passa mais direto, mas ainda pode chegar ao exame
   *   aprovado / exame / reprovado   todas as notas já saíram
   *   impossivel nem com nota máxima no que falta
   */
  function calcularNotas(materia, bonus = 0) {
    const { regra } = materia;
    const max = regra.notaMaxima;
    const base = { pendentes: [], garantido: 0, maximo: 0, parcial: null, precisa: null, precisaNoExame: null, simular: () => ({ semBonus: 0, final: 0 }) };
    try {
      const conta = prepararMedia(materia);
      if (!conta) return { ...base, situacao: 'vazio' };
      const semBonus = (x) => Math.min(max, Math.max(0, conta.media(x)));
      const final = (x) => Math.min(max, semBonus(x) + bonus);
      const garantido = final(0);
      const maximo = final(max);
      const r = {
        ...base, garantido, maximo, pendentes: conta.pendentes, parcial: conta.parcial,
        simular: (x) => ({ semBonus: semBonus(x), final: final(x) }),
      };
      const passou = garantido >= regra.mediaMinima - EPS;

      if (!conta.pendentes.length) {
        if (passou) return { ...r, situacao: 'aprovado' };
        if (podeFazerExame(garantido, regra)) {
          return { ...r, situacao: 'exame', precisaNoExame: notaNoExame(garantido, regra) };
        }
        return { ...r, situacao: 'reprovado' };
      }
      if (passou) return { ...r, situacao: 'garantido', precisa: 0 };

      const direto = menorNota(final, regra.mediaMinima, max);
      if (direto !== null) return { ...r, situacao: 'possivel', precisa: direto };
      if (podeFazerExame(maximo, regra)) {
        // Precisa atingir o mínimo do exame e uma média que ainda permita passar nele.
        const alvo = Math.max(regra.minimoParaExame, 2 * regra.mediaComExame - max);
        return { ...r, situacao: 'soExame', precisa: menorNota(final, alvo, max) };
      }
      return { ...r, situacao: 'impossivel' };
    } catch (e) {
      return { ...base, situacao: 'erro', erro: e.message };
    }
  }

  /** O limite é arredondado para baixo: 25% de 50 aulas são 12 faltas, não 13. */
  function calcularFaltas(totalAulas, presencaMinima, registros) {
    const usadas = registros.reduce((s, f) => s + f.aulas, 0);
    const limite = Math.max(0, Math.floor(totalAulas * (100 - presencaMinima) / 100 + EPS));
    const restam = limite - usadas;
    let situacao = 'tranquilo';
    if (restam < 0) situacao = 'estourou';
    else if (restam === 0) situacao = 'limite';
    else if (restam <= limite * 0.25) situacao = 'atencao';
    return { usadas, limite, restam, situacao };
  }

  const api = {
    lerNumero, arredondarParaCima, truncar,
    rotulo, calcularNotas, calcularFaltas,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.Calculo = api;
})(globalThis);
