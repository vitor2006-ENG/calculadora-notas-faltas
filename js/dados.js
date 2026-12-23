/*
 * Formato dos dados e frases de resumo.
 * Usado pelo site e pelo bot do Telegram, para os dois darem sempre a mesma resposta.
 */
(function (raiz) {
  'use strict';

  const emNode = typeof module !== 'undefined' && module.exports;
  const { arredondarParaCima, truncar, calcularNotas, calcularFaltas } = emNode ? require('./calculo.js') : raiz.Calculo;
  const { normalizar } = emNode ? require('./formula.js') : raiz.Formula;

  const novoId = () => Math.random().toString(36).slice(2, 10).padEnd(8, '0');
  const br = (n) => String(n).replace('.', ',');
  const nota = (n) => br(truncar(n).toFixed(2)).replace(/0$/, '');
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

  /** Data local no formato 2026-12-21. O servidor passa o fuso; o navegador usa o próprio. */
  const hoje = (timeZone, quando = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(quando);

  const REGRA = { notaMaxima: 10, mediaMinima: 6, temExame: false, minimoParaExame: 4, mediaComExame: 5 };

  const criarGrupo = (nome, sigla, peso, notas = [null]) => ({
    id: novoId(), nome, sigla, peso, itens: notas.map((n) => ({ nota: n })),
  });

  const criarMateria = (nome, dados = {}) => ({
    id: novoId(), nome, regra: { ...REGRA }, totalAulas: 80, presencaMinima: 75, aulasPorDia: 2,
    modo: 'pesos', formula: '',
    grupos: [criarGrupo('Provas', 'P', 70, [null, null]), criarGrupo('ADOs', 'ADO', 20, [null, null, null, null]), criarGrupo('Projeto (PI)', 'PI', 10)],
    faltas: [], simulada: null, ...dados,
  });

  const estadoVazio = () => ({ versao: 2, exemplo: false, materias: [], atual: null, bonus: { valor: 1, materia: null } });

  /** Refaz o estado campo a campo, para um backup editado ou antigo não quebrar a tela. */
  function validar(d) {
    if (!d || !Array.isArray(d.materias)) return null;
    const num = (v, padrao, min = 0, max = 1e4) => (typeof v === 'number' && v >= min && v <= max ? v : padrao);
    const texto = (v) => String(v ?? '').slice(0, 80);
    // Mantém os ids válidos: os botões do Telegram continuam apontando para a matéria certa.
    const usados = new Set();
    const idDe = (x) => {
      const id = /^[a-z0-9]{1,12}$/.test(x.id) && !usados.has(x.id) ? x.id : novoId();
      usados.add(id);
      return id;
    };
    const lista = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
    /** Versão 1 guardava uma lista simples de avaliações: cada uma vira um grupo com uma nota. */
    const antigas = (avs) => {
      const total = avs.reduce((s, a) => s + num(a.peso, 1), 0) || 1;
      return avs.map((a) => ({ nome: a.nome, sigla: a.nome, peso: +(num(a.peso, 1) / total * 100).toFixed(2), itens: [{ nota: a.nota }] }));
    };
    const materias = lista(d.materias).slice(0, 60).map((m) => {
      const r = m.regra || {};
      const notaMaxima = num(r.notaMaxima, 10, 1);
      return {
        id: idDe(m), idAntigo: m.id, nome: texto(m.nome),
        regra: {
          notaMaxima, temExame: r.temExame === true,
          mediaMinima: num(r.mediaMinima, notaMaxima * 0.6, 0, notaMaxima),
          minimoParaExame: num(r.minimoParaExame, notaMaxima * 0.4, 0, notaMaxima),
          mediaComExame: num(r.mediaComExame, notaMaxima * 0.5, 0, notaMaxima),
        },
        totalAulas: Math.round(num(m.totalAulas, 80, 1, 1000)),
        presencaMinima: num(m.presencaMinima, 75, 0, 100),
        aulasPorDia: Math.round(num(m.aulasPorDia, 2, 1, 20)),
        modo: m.modo === 'formula' ? 'formula' : 'pesos',
        formula: String(m.formula ?? '').slice(0, 500),
        grupos: (Array.isArray(m.grupos) ? lista(m.grupos) : antigas(lista(m.avaliacoes))).map((g) => ({
          id: idDe(g), nome: texto(g.nome), sigla: normalizar(g.sigla).slice(0, 12) || 'N', peso: num(g.peso, 0),
          itens: lista(g.itens).slice(0, 30).map((i) => ({ nota: num(i.nota, null, 0, notaMaxima) })),
        })),
        faltas: lista(m.faltas).map((f) => ({
          id: idDe(f), data: /^\d{4}-\d\d-\d\d$/.test(f.data) ? f.data : hoje(), aulas: Math.round(num(f.aulas, 1, 1, 1000)),
        })),
        simulada: num(m.simulada, null, 0, notaMaxima),
      };
    });
    const atual = (materias.find((m) => m.idAntigo === d.atual) || materias[0])?.id ?? null;
    const doBonus = materias.find((m) => m.idAntigo === d.bonus?.materia);
    const bonus = { valor: num(d.bonus?.valor, 1, 0, 10), materia: (d.bonus?.materia && doBonus?.id) || null };
    materias.forEach((m) => delete m.idAntigo);
    return { versao: 2, exemplo: d.exemplo === true, materias, atual, bonus };
  }

  /** O ponto do comitê é dado na escala de 0 a 10: em uma matéria de 0 a 100, 1 ponto vale 10. */
  const bonusDe = (estado, m) => (estado.bonus.materia === m.id ? estado.bonus.valor * m.regra.notaMaxima / 10 : 0);

  function resumoNotas(m, bonus = 0) {
    const r = calcularNotas(m, bonus);
    const precisa = r.precisa === null ? '' : br(arredondarParaCima(r.precisa));
    const onde = r.pendentes.length === 1 ? `em ${r.pendentes[0].nome}` : r.pendentes.length <= 3 ? `de média em ${r.pendentes.map((p) => p.nome).join(', ').replace(/, ([^,]*)$/, ' e $1')}` : `de média nas ${r.pendentes.length} notas que faltam`;
    const meta = br(m.regra.mediaMinima);
    const t = {
      erro: ['–', `Corrija a fórmula: ${r.erro}`, 'fórmula com erro'],
      vazio: ['–', 'Adicione uma avaliação com peso para começar.', 'sem notas'],
      garantido: ['0', 'Você já passou, mesmo que zere o que falta.', 'já passou'],
      possivel: [precisa, `é o que você precisa ${onde} para fechar com ${meta}.`, `precisa de ${precisa}`],
      soExame: [precisa, `é o que você precisa ${onde} para chegar ao exame. Não dá mais para passar direto.`, `${precisa} para ir ao exame`],
      aprovado: [nota(r.garantido), 'de média final. Você passou.', 'aprovado'],
      reprovado: [nota(r.garantido), `de média final, abaixo de ${meta}.`, 'reprovado por nota'],
      impossivel: [nota(r.maximo), `é a maior média ainda possível, abaixo de ${meta}.`, 'não alcança a média'],
    };
    if (r.situacao === 'exame') {
      const e = br(arredondarParaCima(r.precisaNoExame));
      t.exame = [e, `é o que você precisa no exame final. Sua média é ${nota(r.garantido)}.`, `exame: precisa de ${e}`];
    }
    const [numero, frase, curto] = t[r.situacao];
    return { r, numero, frase, curto, ruim: ['reprovado', 'impossivel'].includes(r.situacao) };
  }

  function resumoFaltas(m) {
    const f = calcularFaltas(m.totalAulas, m.presencaMinima, m.faltas);
    const dias = Math.floor(Math.max(0, f.restam) / m.aulasPorDia);
    const extra = f.situacao === 'estourou' ? `${plural(-f.restam, 'aula', 'aulas')} acima do limite de ${f.limite}`
      : f.situacao === 'limite' ? 'faltas restantes. Você chegou ao limite.'
        : `${f.restam === 1 ? 'aula' : 'aulas'} que você ainda pode faltar, ou ${plural(dias, 'dia inteiro', 'dias inteiros')}`;
    const curto = f.situacao === 'estourou' ? 'reprovado por falta' : `${plural(f.restam, 'falta restante', 'faltas restantes')}`;
    return { ...f, extra, curto };
  }

  const api = {
    REGRA, novoId, br, nota, plural, hoje, criarGrupo, criarMateria, estadoVazio, validar, bonusDe, resumoNotas, resumoFaltas,
  };
  if (emNode) module.exports = api;
  else raiz.Dados = api;
})(globalThis);
