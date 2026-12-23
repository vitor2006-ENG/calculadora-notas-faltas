import test from 'node:test';
import assert from 'node:assert/strict';
import Dados from '../js/dados.js';
import { COMANDOS, responderBotao, responderTexto } from '../telegram/conversa.mjs';

const AGORA = Date.UTC(2026, 11, 22, 1, 30); // 21/12 às 22h30 em Brasília
function base() {
  const e = Dados.estadoVazio();
  e.materias = ['Cálculo II', 'Física II', 'Circuitos Digitais'].map((n) => Dados.criarMateria(n));
  e.materias[2].grupos = [Dados.criarGrupo('Laboratório', 'LAB', 100)];
  return e;
}
const manda = (e, t, p = null) => responderTexto(e, p, t, AGORA);

test('lança nota por frase', () => {
  for (const t of ['cálculo p2 7,5', 'P2 calculo 2 7.5', 'tirei 7,5'.replace('tirei', 'tirei na p2 de cálculo II'), '/nota calc p2 7,5']) {
    const e = base();
    const r = manda(e, t);
    assert.equal(r.mudou, true, t);
    assert.equal(e.materias[0].grupos[0].itens[1].nota, 7.5, t);
  }
});

test('ado com espaço e sigla que só existe em uma matéria', () => {
  const e = base();
  manda(e, 'física ado 3 9');
  assert.equal(e.materias[1].grupos[1].itens[2].nota, 9);
  manda(e, 'lab 8');
  assert.equal(e.materias[2].grupos[0].itens[0].nota, 8);
});

test('não adivinha quando há dúvida', () => {
  const e = base();
  const antes = JSON.stringify(e);
  for (const t of ['p2 7', 'cálculo p2 11', 'cálculo p9 7', 'faltei química', 'faltei 2', 'oi', '7', 'ii']) assert.ok(!manda(e, t).mudou, t);
  assert.equal(JSON.stringify(e), antes);
});

test('faltas por frase usam a data de Brasília', () => {
  const e = base();
  manda(e, 'faltei cálculo');
  manda(e, 'faltei ontem física 3 aulas');
  manda(e, 'faltei circuitos 4');
  manda(e, 'faltei cálculo 2');
  assert.deepEqual(e.materias[0].faltas.map((f) => [f.data, f.aulas]), [['2026-12-21', 2], ['2026-12-21', 2]]);
  assert.deepEqual(e.materias[1].faltas.map((f) => [f.data, f.aulas]), [['2026-12-20', 3]]);
  assert.equal(e.materias[2].faltas[0].aulas, 4);
});

test('botões: escolher nota, digitar e apagar', () => {
  const e = base();
  const m = e.materias[0];
  const botao = responderBotao(e, `n:${m.id}`).botoes[0][0];
  const pergunta = responderBotao(e, botao.d);
  assert.equal(manda(e, '12', pergunta.pendente).pendente, pergunta.pendente);
  assert.ok(manda(e, '6', pergunta.pendente).mudou);
  assert.equal(m.grupos[0].itens[0].nota, 6);
  assert.ok(manda(e, 'apagar', pergunta.pendente).mudou);
  assert.equal(m.grupos[0].itens[0].nota, null);
});

test('comitê vale em uma matéria por vez', () => {
  const e = base();
  responderBotao(e, `c:${e.materias[0].id}`);
  assert.match(responderBotao(e, `c:${e.materias[1].id}`).texto, /Antes estava em Cálculo II/);
  assert.equal(e.bonus.materia, e.materias[1].id);
});

test('nomes não injetam HTML e botões cabem no limite do Telegram', () => {
  const e = base();
  manda(e, '/nova <b>&"x');
  const m = e.materias[3];
  const telas = [manda(e, '/resumo'), manda(e, '/materias'), responderBotao(e, `m:${m.id}`), responderBotao(e, `n:${m.id}`)];
  for (const t of telas) {
    assert.ok(!t.texto.includes('<b>&"x'));
    for (const b of t.botoes.flat()) assert.ok(Buffer.byteLength(b.d) <= 64);
  }
  for (const [c, d] of COMANDOS) assert.ok(/^[a-z]{1,32}$/.test(c) && d.length <= 256);
});

test('validar mantém ids, para os botões antigos continuarem funcionando', () => {
  const e = base();
  assert.deepEqual(Dados.validar(JSON.parse(JSON.stringify(e))).materias.map((m) => m.id), e.materias.map((m) => m.id));
  e.materias[1].id = e.materias[0].id;
  const ids = Dados.validar(e).materias.map((m) => m.id);
  assert.equal(new Set(ids).size, 3);
});
