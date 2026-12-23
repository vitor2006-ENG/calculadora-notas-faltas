const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/calculo.js');
const { compilar } = require('../js/formula.js');

const regra = { notaMaxima: 10, mediaMinima: 6, temExame: false, minimoParaExame: 4, mediaComExame: 5 };
const comExame = { ...regra, temExame: true };
// Matéria por pesos: cada par é um grupo [peso, nota] ou [peso, [notas]].
const av = (...pares) => pares.map(([peso, notas], k) => ({ sigla: 'ABCD'[k], peso, itens: [].concat(notas).map((nota) => ({ nota })) }));
const calc = (grupos, regra, bonus) => C.calcularNotas({ modo: 'pesos', grupos, regra }, bonus);
const grupo = (sigla, peso, ...notas) => ({ sigla, peso, itens: notas.map((nota) => ({ nota })) });
const comFormula = (formula, grupos, bonus) => C.calcularNotas({ modo: 'formula', formula, grupos, regra }, bonus);
const conta = (t, v = {}) => compilar(t).avaliar(v);
const perto = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} deveria ser ${b}`);

test('lê números com vírgula, ponto e rejeita texto', () => {
  assert.equal(C.lerNumero('7,5'), 7.5);
  assert.equal(C.lerNumero('7.5'), 7.5);
  assert.equal(C.lerNumero('0'), 0);
  for (const ruim of ['', ' ', 'abc', '-1', '1,2,3', null, NaN]) assert.equal(C.lerNumero(ruim), null);
});

test('calcula a nota necessária com pesos diferentes', () => {
  const r = calc(av([4, 5.5], [2, 8], [4, null]), regra);
  assert.equal(r.situacao, 'possivel');
  perto(r.precisa, 5.5); // (6*10 - 22 - 16) / 4
  perto(r.garantido, 3.8);
  perto(r.parcial, 38 / 6);
});

test('a nota necessária realmente atinge a média', () => {
  for (const n of [1.3, 4.7, 5.9, 8.1]) {
    const lista = av([3, n], [7, null]);
    const r = calc(lista, regra);
    const nota = C.arredondarParaCima(r.precisa);
    assert.ok(r.simular(nota).final >= 6 - 1e-9);
  }
});

test('nota zero conta como nota lançada', () => {
  const r = calc(av([1, 0], [1, null]), regra);
  assert.equal(r.pendentes.length, 1);
  assert.equal(r.situacao, 'impossivel'); // no máximo 5
});

test('passar já garantido', () => {
  assert.equal(calc(av([7, 9], [3, null]), regra).situacao, 'garantido');
});

test('média exata não reprova por ponto flutuante', () => {
  assert.equal(calc(av([0.1, 6], [0.2, 6], [0.7, 6]), regra).situacao, 'aprovado');
});

test('exame final', () => {
  const r = calc(av([1, 4], [1, 5]), comExame);
  assert.equal(r.situacao, 'exame');
  perto(r.precisaNoExame, 5.5);
  assert.equal(calc(av([1, 3.9]), comExame).situacao, 'reprovado');
  assert.equal(calc(av([1, 5]), regra).situacao, 'reprovado');
});

test('só dá para chegar ao exame', () => {
  const r = calc(av([1, 1], [1, null]), comExame);
  assert.equal(r.situacao, 'soExame');
  perto(r.precisa, 7);
});

test('sem avaliações', () => {
  assert.equal(calc([], regra).situacao, 'vazio');
  assert.equal(calc(av([0, 8]), regra).situacao, 'vazio');
});

test('faltas: limite, atenção e estouro', () => {
  assert.equal(C.calcularFaltas(80, 75, []).limite, 20);
  assert.equal(C.calcularFaltas(50, 75, []).limite, 12);
  assert.equal(C.calcularFaltas(80, 75, [{ aulas: 4 }, { aulas: 2 }]).restam, 14);
  assert.equal(C.calcularFaltas(80, 75, [{ aulas: 16 }]).situacao, 'atencao');
  assert.equal(C.calcularFaltas(80, 75, [{ aulas: 20 }]).situacao, 'limite');
  assert.equal(C.calcularFaltas(80, 75, [{ aulas: 21 }]).situacao, 'estourou');
});

test('arredondamentos nunca enganam o aluno', () => {
  assert.equal(C.arredondarParaCima(7.31), 7.4);
  assert.equal(C.arredondarParaCima(7.3), 7.3);
  assert.equal(C.truncar(5.999), 5.99);
  assert.equal(C.truncar(6), 6);
});

test('provas 70, ADOs 20 e PI 10', () => {
  const r = calc([grupo('P', 70, 4.5, null), grupo('ADO', 20, 8, 7, 9, 8), grupo('PI', 10, 8)], regra);
  perto(r.garantido, 0.35 * 4.5 + 0.2 * 8 + 0.8);
  perto(r.precisa, (6 - 3.975) / 0.35);
  assert.deepEqual(r.pendentes.map((p) => p.nome), ['P2']);
});

test('ponto do comitê soma na média e respeita o teto', () => {
  assert.equal(calc(av([1, 5.2]), regra).situacao, 'reprovado');
  assert.equal(calc(av([1, 5.2]), regra, 1).situacao, 'aprovado');
  perto(calc(av([1, 9.5]), regra, 1).garantido, 10);
  perto(calc(av([1, 4], [1, null]), regra, 1).precisa, 6);
});

test('fórmula: contas, precedência, vírgula, porcentagem e funções', () => {
  perto(conta('1 + 2*3'), 7);
  perto(conta('(1 + 2)*3 / 2'), 4.5);
  perto(conta('70%*P + 0,3*ado', { P: 5, ADO: 10 }), 6.5);
  perto(conta('max(P1,P2)', { P1: 3, P2: 8 }), 8);
  perto(conta('média(P1; P2) - 1', { P1: 3, P2: 8 }), 4.5);
  perto(conta('melhores(2; P1; P2; P3)', { P1: 3, P2: 8, P3: 6 }), 7);
});

test('fórmula inválida dá mensagem e não quebra', () => {
  for (const f of ['', '2 +', '(P1', 'P1 P2', '0,7P', 'P1 $ 2', 'foo(P1)', 'P1/0', 'alert(1)', '*P1', 'constructor(1)', 'P9', 'toString', 'melhores(5; P1)']) {
    const r = comFormula(f, [grupo('P', 0, 5, null)]);
    assert.equal(r.situacao, 'erro', f);
    assert.ok(r.erro, f);
  }
});

test('fórmula dá o mesmo resultado que os pesos', () => {
  const g = [grupo('P', 70, 4.5, null), grupo('ADO', 20, 8, null), grupo('PI', 10, 8)];
  perto(comFormula('0,7*P + 0,2*ADO + 0,1*PI', g).precisa, calc(g, regra).precisa);
});

test('fórmula ignora notas que não usa e trata P3 substitutiva', () => {
  const g = [grupo('P', 0, 7, 7, null), grupo('PI', 0, null)];
  assert.equal(comFormula('(P1+P2)/2', g).situacao, 'aprovado');
  assert.equal(comFormula('melhores(2; P1; P2; P3)', g).situacao, 'garantido');
});
