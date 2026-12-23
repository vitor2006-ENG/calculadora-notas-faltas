/*
 * O que o bot responde. Funções puras: recebem os dados e devolvem a resposta,
 * sem falar com o Telegram, para poder testar tudo com `npm test`.
 */
import Calculo from '../js/calculo.js';
import Dados from '../js/dados.js';

const { lerNumero, rotulo } = Calculo;
const { br, nota, plural, resumoNotas, resumoFaltas, bonusDe, criarMateria, novoId, hoje } = Dados;
const FUSO = 'America/Sao_Paulo';

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const nomeDe = (m) => esc(m.nome || 'Sem nome');
const emLinhas = (botoes, n) => Array.from({ length: Math.ceil(botoes.length / n) }, (_, i) => botoes.slice(i * n, i * n + n));

export const COMANDOS = [
  ['resumo', 'Notas e faltas de todas as matérias'],
  ['materias', 'Abrir uma matéria'],
  ['nota', 'Lançar uma nota'],
  ['falta', 'Registrar uma falta'],
  ['nova', 'Cadastrar uma matéria'],
  ['desfazer', 'Desfazer a última mudança'],
  ['lembrete', 'Ligar ou desligar o resumo de domingo'],
  ['site', 'Abrir a calculadora no navegador'],
  ['desconectar', 'Encerrar o acesso dos navegadores'],
  ['apagar', 'Apagar todos os meus dados'],
  ['ajuda', 'Ver o que dá para fazer'],
];

export const AJUDA = `<b>O que você pode mandar</b>
/resumo mostra notas e faltas de tudo
/nota e /falta abrem botões para lançar

Também entendo frases curtas:
• <code>cálculo p2 7,5</code> lança a nota
• <code>faltei cálculo</code> registra um dia de falta
• <code>faltei ontem física 2 aulas</code>
• <code>cálculo</code> mostra a matéria

Pesos, fórmulas e regras você ajusta no botão <b>Calculadora</b>.`;

/* ---------- Telas ---------- */
function fraseNotas(estado, m) {
  const { r, numero, frase } = resumoNotas(m, bonusDe(estado, m));
  return ['garantido', 'erro', 'vazio'].includes(r.situacao) ? esc(frase) : `<b>${numero}</b> ${esc(frase)}`;
}

export function telaResumo(estado) {
  if (!estado.materias.length) return telaVazia();
  const linhas = estado.materias.map((m) => {
    const f = resumoFaltas(m);
    const alerta = f.situacao === 'atencao' || f.situacao === 'limite' ? ' ⚠️' : '';
    return `<b>${nomeDe(m)}</b>\nNota: ${esc(resumoNotas(m, bonusDe(estado, m)).curto)}${bonusDe(estado, m) ? ' (com comitê)' : ''}\nFrequência: ${f.curto}${alerta}`;
  });
  return { texto: linhas.join('\n\n'), botoes: [...listaMaterias(estado, 'm')] };
}

const telaVazia = () => ({
  texto: 'Você ainda não cadastrou matérias. Mande <code>/nova Cálculo II</code>, por exemplo. Ela começa com provas 70%, ADOs 20% e PI 10%.',
  botoes: [],
});
const listaMaterias = (estado, acao) => emLinhas(estado.materias.map((m) => ({ t: (m.nome || 'Sem nome').slice(0, 40), d: `${acao}:${m.id}` })), 2);

function telaEscolher(estado, acao, titulo) {
  return estado.materias.length ? { texto: titulo, botoes: listaMaterias(estado, acao) } : telaVazia();
}

function telaMateria(estado, m, topo = '') {
  const { r } = resumoNotas(m, bonusDe(estado, m));
  const f = resumoFaltas(m);
  const bonus = bonusDe(estado, m);
  const notas = m.grupos.map((g) => g.itens.map((x, i) => `${esc(rotulo(g, i))}: ${x.nota === null ? 'falta' : br(x.nota)}`).join(' · ')).join('\n');
  const presenca = Math.max(0, Math.floor((m.totalAulas - f.usadas) / m.totalAulas * 1000 + 1e-6) / 10);
  const partes = [
    topo,
    `<b>${nomeDe(m)}</b>`,
    [fraseNotas(estado, m),
      r.pendentes.length && r.parcial !== null ? `Média do que já saiu: ${nota(r.parcial)}` : '',
      bonus && r.situacao !== 'erro' ? `Já inclui +${br(bonus)} do comitê.` : ''].filter(Boolean).join('\n'),
    notas,
    `<b>Frequência: ${br(presenca)}%</b>, se você não faltar mais (mínimo ${br(m.presencaMinima)}%)\n${f.usadas} de ${f.limite} faltas usadas. ${
      f.situacao === 'estourou' ? `⚠️ ${f.extra}.` : f.situacao === 'limite' ? '⚠️ Você chegou ao limite.' : `${f.situacao === 'atencao' ? '⚠️ ' : ''}Ainda pode faltar ${plural(f.restam, 'aula', 'aulas')}.`}`,
  ];
  return {
    texto: partes.filter(Boolean).join('\n\n'),
    botoes: [
      [{ t: 'Lançar nota', d: `n:${m.id}` }, { t: `Faltei hoje (${plural(m.aulasPorDia, 'aula', 'aulas')})`, d: `f:${m.id}` }],
      [{ t: bonus ? 'Tirar ponto do comitê' : 'Usar ponto do comitê', d: `c:${m.id}` }, { t: 'Todas as matérias', d: 'r' }],
    ],
  };
}

function telaNotas(m) {
  const botoes = m.grupos.flatMap((g) => g.itens.map((x, i) => ({ t: `${rotulo(g, i)}: ${x.nota === null ? 'falta' : br(x.nota)}`, d: `i:${m.id}:${g.id}:${i}` })));
  return { texto: `Qual nota de <b>${nomeDe(m)}</b>?`, botoes: [...emLinhas(botoes, 3), [{ t: 'Voltar', d: `m:${m.id}` }]] };
}

/* ---------- Entender frases ---------- */
const ROMANOS = { i: '1', ii: '2', iii: '3', iv: '4', v: '5', vi: '6' };
const palavras = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9.,]+/g, ' ').trim().split(' ').map((p) => p.replace(/^[.,]+|[.,]+$/g, '')).filter(Boolean);
const IGNORAR = new Set(['em', 'de', 'da', 'do', 'na', 'no', 'a', 'o', 'e', 'nota', 'tirei', 'hoje', 'ontem', 'aula', 'aulas', 'foi', 'fiquei', 'com']);

/** "calc 2" encontra "Cálculo II". Um nome igual ganha de um nome parecido. */
export function acharMaterias(estado, busca) {
  const alvo = busca.filter((p) => !IGNORAR.has(p)).map((p) => ROMANOS[p] || p);
  if (!alvo.length) return [];
  const partes = (m) => palavras(m.nome).map((p) => ROMANOS[p] || p);
  const achadas = estado.materias.filter((m) => alvo.every((a) => partes(m).some((p) => p.startsWith(a))));
  const exatas = achadas.filter((m) => partes(m).filter((p) => !IGNORAR.has(p)).join(' ') === alvo.join(' '));
  return exatas.length ? exatas : achadas;
}

function lerFalta(estado, texto) {
  let resto = texto.replace(/^\s*(faltei|faltar|faltas?)\s*/i, '');
  let aulas = null;
  resto = resto.replace(/(\d+)\s*aulas?/i, (_, n) => { aulas = Number(n); return ' '; });
  const ontem = /\bontem\b/i.test(resto);
  let busca = palavras(resto);
  let achadas = acharMaterias(estado, busca);
  if (!achadas.length && aulas === null && /^\d+$/.test(busca.at(-1) ?? '')) {
    aulas = Number(busca.at(-1));
    busca = busca.slice(0, -1);
    achadas = acharMaterias(estado, busca);
  }
  return { achadas, aulas, ontem, vazio: !busca.some((p) => !IGNORAR.has(p)) };
}

function lerNota(estado, texto) {
  const siglas = new Set(estado.materias.flatMap((m) => m.grupos.map((g) => g.sigla.toLowerCase())));
  let p = palavras(texto).filter((x) => !IGNORAR.has(x));
  const valor = lerNumero(p.at(-1));
  if (valor === null) return null;
  p = p.slice(0, -1);
  // "ado 3" vira "ado3"
  for (let k = 0; k < p.length - 1; k++) if (siglas.has(p[k]) && /^\d+$/.test(p[k + 1])) p.splice(k, 2, p[k] + p[k + 1]);
  const opcoes = [];
  p.forEach((sigla, k) => {
    const busca = p.filter((_, j) => j !== k);
    const materias = busca.length ? acharMaterias(estado, busca) : estado.materias;
    for (const m of materias) for (const g of m.grupos) g.itens.forEach((_, i) => {
      if (rotulo(g, i).toLowerCase() === sigla) opcoes.push({ m, g, i });
    });
  });
  return opcoes.length ? { valor, opcoes } : null;
}

/* ---------- Mudanças ---------- */
const DESFAZER = { t: 'Desfazer', d: 'u' };
const comDesfazer = (tela) => ({ ...tela, botoes: [[DESFAZER], ...tela.botoes] });

function gravarNota(estado, { m, g, i }, valor) {
  if (valor !== null && valor > m.regra.notaMaxima) return { texto: `A nota de ${nomeDe(m)} vai de 0 a ${br(m.regra.notaMaxima)}. Mande de novo.`, botoes: [], manter: true };
  g.itens[i].nota = valor;
  m.simulada = null;
  const topo = valor === null ? `${esc(rotulo(g, i))} apagada.` : `Anotei: ${esc(rotulo(g, i))} = ${br(valor)}.`;
  return { ...comDesfazer(telaMateria(estado, m, topo)), mudou: true };
}

function gravarFalta(estado, m, aulas, ontem, agora) {
  const n = aulas ?? m.aulasPorDia;
  if (n < 1 || n > 50) return { texto: 'Quantas aulas? Use um número de 1 a 50.', botoes: [] };
  const data = hoje(FUSO, new Date(agora - (ontem ? 864e5 : 0)));
  m.faltas.push({ id: novoId(), data, aulas: n });
  const quando = data.split('-').reverse().slice(0, 2).join('/');
  return { ...comDesfazer(telaMateria(estado, m, `Anotei ${plural(n, 'falta', 'faltas')} em ${quando}.`)), mudou: true };
}

function criar(estado, nome) {
  if (estado.materias.length >= 60) return { texto: 'Você chegou ao limite de 60 matérias.', botoes: [] };
  const m = criarMateria(nome.trim().slice(0, 80));
  estado.materias.push(m);
  estado.atual ??= m.id;
  return { ...comDesfazer(telaMateria(estado, m, 'Matéria criada. Ajuste pesos, quantidade de aulas e fórmula no botão Calculadora.')), mudou: true };
}

/* ---------- Entrada ---------- */
/**
 * estado é alterado no lugar quando a resposta traz mudou: true.
 * Devolve { texto, botoes, mudou?, manter?, pendente? }.
 */
export function responderTexto(estado, pendente, texto, agora = Date.now()) {
  const [, comando, argumento] = /^\/(\w+)(?:@\w+)?\s*([\s\S]*)$/.exec(texto) || [];
  if (comando) {
    switch (comando.toLowerCase()) {
      case 'start': return { texto: `Oi! Eu guardo suas notas e faltas e digo quanto falta para passar.\n\n${AJUDA}`, botoes: estado.materias.length ? [[{ t: 'Ver resumo', d: 'r' }]] : [[{ t: 'Cadastrar matéria', d: 'nova' }]] };
      case 'resumo': return telaResumo(estado);
      case 'materias': return telaEscolher(estado, 'm', 'Qual matéria?');
      case 'nota': return argumento ? responderTexto(estado, null, argumento, agora) : telaEscolher(estado, 'n', 'Lançar nota em qual matéria?');
      case 'falta': return argumento ? responderTexto(estado, null, `faltei ${argumento}`, agora) : telaEscolher(estado, 'f', 'Faltou em qual matéria hoje?');
      case 'nova': return argumento.trim() ? criar(estado, argumento) : { texto: 'Qual é o nome da matéria?', botoes: [], pendente: { tipo: 'nova' } };
      default: return { texto: AJUDA, botoes: [] };
    }
  }

  if (pendente?.tipo === 'nova') return criar(estado, texto);
  if (pendente?.tipo === 'nota') {
    const alvo = acharItem(estado, pendente);
    const valor = lerNumero(texto);
    const apagar = /^\s*apagar\s*$/i.test(texto);
    if (alvo && (valor !== null || apagar)) {
      const r = gravarNota(estado, alvo, apagar ? null : valor);
      return r.manter ? { ...r, pendente } : r;
    }
  }

  if (/^\s*falt/i.test(texto)) {
    const { achadas, aulas, ontem, vazio } = lerFalta(estado, texto);
    if (achadas.length === 1) return gravarFalta(estado, achadas[0], aulas, ontem, agora);
    if (vazio && !ontem && aulas === null) return telaEscolher(estado, 'f', 'Faltou em qual matéria hoje?');
    return { texto: achadas.length ? 'Encontrei mais de uma matéria. Mande o nome completo.' : 'Não achei essa matéria. Veja os nomes em /materias.', botoes: [] };
  }

  const lida = lerNota(estado, texto);
  if (lida?.opcoes.length === 1) return gravarNota(estado, lida.opcoes[0], lida.valor);
  if (lida) return { texto: 'Isso serve para mais de uma matéria. Mande junto o nome, como <code>cálculo p2 7,5</code>.', botoes: [] };

  const achadas = acharMaterias(estado, palavras(texto));
  if (achadas.length === 1) return telaMateria(estado, achadas[0]);
  if (achadas.length > 1) return { texto: 'Qual delas?', botoes: listaMaterias({ materias: achadas }, 'm') };
  return { texto: `Não entendi.\n\n${AJUDA}`, botoes: [] };
}

function acharItem(estado, { m: idM, g: idG, i }) {
  const m = estado.materias.find((x) => x.id === idM);
  const g = m?.grupos.find((x) => x.id === idG);
  return g?.itens[i] ? { m, g, i } : null;
}

export function responderBotao(estado, dados, agora = Date.now()) {
  const [acao, idM, idG, i] = dados.split(':');
  if (acao === 'r') return telaResumo(estado);
  if (acao === 'nova') return { texto: 'Qual é o nome da matéria?', botoes: [], pendente: { tipo: 'nova' } };
  const m = estado.materias.find((x) => x.id === idM);
  if (!m) return { texto: 'Essa matéria não existe mais. Veja a lista em /materias.', botoes: [] };
  switch (acao) {
    case 'm': return telaMateria(estado, m);
    case 'n': return telaNotas(m);
    case 'f': return gravarFalta(estado, m, null, false, agora);
    case 'c': {
      const tirar = estado.bonus.materia === m.id;
      const antes = estado.materias.find((x) => x.id === estado.bonus.materia);
      estado.bonus.materia = tirar ? null : m.id;
      m.simulada = null;
      if (antes) antes.simulada = null;
      const topo = tirar ? 'Ponto do comitê retirado.' : `Ponto do comitê usado aqui${antes ? `. Antes estava em ${nomeDe(antes)}` : ''}.`;
      return { ...comDesfazer(telaMateria(estado, m, topo)), mudou: true };
    }
    case 'i': {
      const alvo = acharItem(estado, { m: idM, g: idG, i: Number(i) });
      if (!alvo) return { texto: 'Essa nota não existe mais.', botoes: [] };
      return {
        texto: `Quanto você tirou em <b>${esc(rotulo(alvo.g, alvo.i))}</b> de ${nomeDe(m)}? Mande só o número, como 7,5.${alvo.g.itens[alvo.i].nota === null ? '' : ' Para remover, mande <code>apagar</code>.'}`,
        botoes: [[{ t: 'Voltar', d: `n:${m.id}` }]],
        pendente: { tipo: 'nota', m: idM, g: idG, i: Number(i) },
      };
    }
    default: return { texto: AJUDA, botoes: [] };
  }
}
