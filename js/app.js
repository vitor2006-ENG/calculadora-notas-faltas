/* Tela, eventos e armazenamento. As contas ficam em calculo.js. */
{
  const { lerNumero, arredondarParaCima, rotulo } = Calculo;
  const { REGRA, novoId, br, nota, plural, hoje, criarGrupo, criarMateria, estadoVazio, validar, resumoFaltas } = Dados;
  const { normalizar } = Formula;
  const CHAVE = 'notas-e-faltas:v1';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  /** Escreve a conta por pesos como fórmula: 0,7*P + 0,2*ADO + 0,1*PI */
  function formulaDosPesos(m) {
    const gs = m.grupos.filter((g) => g.peso > 0 && g.itens.length);
    const total = gs.reduce((s, g) => s + g.peso, 0);
    return gs.map((g) => `${br(+(g.peso / total).toFixed(4))}*${normalizar(g.sigla)}`).join(' + ');
  }

  function exemplos() {
    const f = (data, aulas) => ({ id: novoId(), data, aulas });
    const materias = [
      criarMateria('Cálculo II', {
        grupos: [criarGrupo('Provas', 'P', 70, [4.5, null]), criarGrupo('ADOs', 'ADO', 20, [8, 7, 9, null]), criarGrupo('Projeto (PI)', 'PI', 10, [8])],
        faltas: [f('2026-08-20', 4), f('2026-09-10', 2), f('2026-10-06', 4), f('2026-11-03', 4)], aulasPorDia: 4,
      }),
      criarMateria('Circuitos Digitais', {
        modo: 'formula', formula: '0,8*melhores(2; P1; P2; P3) + 0,2*ADO',
        grupos: [criarGrupo('Provas', 'P', 80, [8.5, 5, null]), criarGrupo('ADOs', 'ADO', 20, [9, 10, 8])],
        faltas: [f('2026-09-15', 2)],
      }),
      criarMateria('Física II', {
        totalAulas: 60, regra: { ...REGRA, temExame: true },
        grupos: [criarGrupo('Provas', 'P', 80, [4, 5.5]), criarGrupo('ADOs', 'ADO', 20, [7, 6])],
        faltas: [f('2026-08-28', 4), f('2026-10-16', 6)],
      }),
    ];
    return { versao: 2, exemplo: true, materias, atual: materias[0].id, bonus: { valor: 1, materia: materias[2].id } };
  }

  /* ---------- Estado ---------- */
  let estado;
  let anterior = null; // cópia para o botão Desfazer
  let relogio;
  const bonusDe = (m) => Dados.bonusDe(estado, m);
  const resumoNotas = (m) => Dados.resumoNotas(m, bonusDe(m));

  function carregar() {
    try { return validar(JSON.parse(localStorage.getItem(CHAVE))); } catch { return null; }
  }
  function gravarLocal() {
    try { localStorage.setItem(CHAVE, JSON.stringify(estado)); } catch { /* navegador sem armazenamento */ }
  }
  function salvar() {
    gravarLocal();
    Sincronia.marcar();
  }
  const materia = () => estado.materias.find((m) => m.id === estado.atual);

  /** Executa uma mudança que pode ser desfeita. */
  function mudar(mensagem, acao) {
    anterior = JSON.stringify(estado);
    acao();
    salvar();
    desenhar();
    $('toast').firstElementChild.textContent = mensagem;
    $('toast').hidden = false;
    clearTimeout(relogio);
    relogio = setTimeout(() => { $('toast').hidden = true; }, 8000);
  }

  /* ---------- Desenho ---------- */
  function desenharAbas() {
    $('aviso-exemplo').hidden = !estado.exemplo;
    $('materias').innerHTML = estado.materias.map((m) => `
      <button id="aba-${m.id}" data-acao="abrir" data-id="${m.id}" aria-current="${m.id === estado.atual}">
        <b>${esc(m.nome || 'Sem nome')}</b><span>${esc(resumoNotas(m).curto)}${bonusDe(m) ? ' (com comitê)' : ''}</span><span>${resumoFaltas(m).curto}</span>
      </button>`).join('') + '<button class="nova" data-acao="nova">+ Nova matéria</button>';
  }

  /** Atualiza só os resultados, sem recriar os campos, para não perder o cursor. */
  function desenharResultados() {
    desenharAbas();
    const m = materia();
    if (!m) return;
    const { r, numero, frase, ruim } = resumoNotas(m);
    const max = m.regra.notaMaxima;
    const pct = (v) => Math.min(100, Math.max(0, (v / max) * 100));
    const temPendente = r.pendentes.length > 0;
    const padrao = Math.min(max, arredondarParaCima(r.precisa ?? max));
    const simulada = Math.min(max, m.simulada ?? padrao);
    const { semBonus, final: media } = r.simular(simulada);
    const base = r.simular(0).semBonus;
    const f = resumoFaltas(m);

    const parcial = temPendente && r.parcial !== null ? `<small>Média do que já saiu: ${nota(r.parcial)}</small>` : '';
    const porFalta = f.situacao === 'estourou' ? '<small>Atenção: as faltas passaram do limite e reprovam mesmo com nota.</small>' : '';
    $('resultado').innerHTML = `<strong class="num ${ruim ? 'ruim' : ''}">${numero}</strong><p>${esc(frase)}${parcial}${bonusDe(m) && r.situacao !== 'erro' ? `<small>Já inclui +${br(bonusDe(m))} do comitê.</small>` : ''}${porFalta}</p>`;

    const p = pct(media);
    const marcas = Array.from({ length: 21 }, (_, i) => i);
    $('regua').innerHTML = `
      <div class="bandeira num" style="left:${p}%;transform:translateX(-${p}%)">Média final ${nota(media)}</div>
      <div class="barra"><i class="bonus" style="width:${p}%"></i><i class="proj" style="width:${pct(semBonus)}%"></i><i class="feito" style="width:${pct(base)}%"></i>
        ${marcas.slice(1, -1).map((i) => `<em class="${i % 2 ? 'meio' : ''}" style="left:${i * 5}%"></em>`).join('')}</div>
      <div class="meta" style="left:${pct(m.regra.mediaMinima)}%"></div>
      <div class="escala num">${[0, 2, 4, 6, 8, 10].map((i) => `<span style="left:${i * 10}%;transform:translateX(-${i * 10}%)">${br(+(max * i / 10).toFixed(2))}</span>`).join('')}</div>
      <div class="pe num"><span style="--c:var(--azul)">${nota(base)} já garantidos</span>${temPendente ? `<span style="--c:var(--marca)">${nota(semBonus - base)} da simulação</span>` : ''}${media > semBonus ? `<span style="--c:var(--comite)">${nota(media - semBonus)} do comitê</span>` : ''}<span style="--c:var(--vermelho)">${br(m.regra.mediaMinima)} para passar</span></div>`;
    $('regua').hidden = ['vazio', 'erro'].includes(r.situacao);
    $('simular').hidden = !temPendente;
    $('sim').max = max;
    $('sim').value = simulada;
    $('sim-valor').textContent = br(simulada);

    for (const g of m.grupos) {
      const feitas = g.itens.filter((i) => i.nota !== null);
      $(`m-${g.id}`).textContent = feitas.length ? `média ${nota(feitas.reduce((s, i) => s + i.nota, 0) / feitas.length)}` : 'sem notas';
    }
    if (m.modo === 'pesos') {
      const total = +m.grupos.filter((g) => g.itens.length).reduce((s, g) => s + g.peso, 0).toFixed(2);
      $('soma').textContent = total === 100 ? 'Os pesos somam 100%.' : `Os pesos somam ${br(total)}%, e não 100%. A conta fica proporcional.`;
      $('soma').className = total === 100 ? 'dica' : 'dica alerta';
    } else {
      $('formula').setAttribute('aria-invalid', r.situacao === 'erro');
      $('erro-formula').textContent = r.erro || '';
      $('siglas').innerHTML = m.grupos.filter((g) => g.itens.length).flatMap((g) => {
        const s = normalizar(g.sigla);
        return [[s, g.itens.length > 1 ? `média de ${g.nome}` : g.nome], ...(g.itens.length > 1 ? g.itens.map((_, i) => [s + (i + 1), '']) : [])];
      }).map(([s, d]) => `<button data-acao="inserir" data-id="${esc(s)}" title="${esc(d)}">${esc(s)}</button>`).join('');
    }

    $('conta').className = `conta ${['estourou', 'limite', 'atencao'].includes(f.situacao) ? 'alerta' : ''}`;
    $('conta').innerHTML = `<b class="num">${Math.max(0, f.restam)}</b> ${f.extra}`;
    const total = Math.max(f.limite, f.usadas);
    $('caixas').hidden = total > 150;
    $('caixas').setAttribute('aria-label', `${f.usadas} de ${f.limite} faltas usadas`);
    $('caixas').innerHTML = total > 150 ? '' : Array.from({ length: total }, (_, i) => `<i class="${i < f.usadas ? 'f' : ''}"></i>`).join('');
  }

  function desenhar() {
    const m = materia();
    if (!m) {
      desenharAbas();
      $('detalhe').innerHTML = `<div class="vazio"><h2>Cadastre sua primeira matéria</h2>
        <p>Informe as provas, os pesos e a carga de aulas. O resto é calculado para você.</p>
        <button class="cheio" data-acao="nova">Nova matéria</button></div>`;
      return;
    }
    const doComite = estado.materias.find((x) => x.id === estado.bonus.materia);
    const regrasAbertas = $('regras')?.open;
    const campo = (id, rotulo, valor) => `<label for="${id}">${rotulo}<input id="${id}" data-regra="${id}" inputmode="decimal" value="${br(valor)}"></label>`;
    $('detalhe').innerHTML = `
      <div class="cabeca"><input id="nome" value="${esc(m.nome)}" maxlength="80" placeholder="Nome da matéria" aria-label="Nome da matéria">
        <button data-acao="excluir-materia">Excluir</button></div>
      <div id="resultado" class="resultado" aria-live="polite"></div>
      <div id="regua" class="regua"></div>
      <div id="simular" class="simular"><label for="sim">E se eu tirar, no que falta:</label>
        <input id="sim" type="range" min="0" step="0.1"><output id="sim-valor" class="num" for="sim"></output></div>

      <label class="check comite" for="comite"><input id="comite" type="checkbox" ${estado.bonus.materia === m.id ? 'checked' : ''}>
        <span>Usar meu ponto do comitê nesta matéria (+${br(estado.bonus.valor)} na média)${doComite && doComite !== m ? `<small>Hoje ele está em ${esc(doComite.nome)}. Ao marcar, ele vem para cá.</small>` : ''}</span></label>

      <div class="colunas">
        <section><h2>Avaliações</h2>
          <fieldset class="modo"><legend>Como o professor calcula a média</legend>
            <label><input type="radio" name="modo" id="modo-pesos" value="pesos" ${m.modo === 'pesos' ? 'checked' : ''}><span>Por pesos</span></label>
            <label><input type="radio" name="modo" id="modo-formula" value="formula" ${m.modo === 'formula' ? 'checked' : ''}><span>Por fórmula</span></label>
          </fieldset>
          ${m.modo === 'pesos' ? `<div class="modelos">
            <button data-acao="modelo" data-id="70">Com PI: 70/20/10</button><button data-acao="modelo" data-id="80">Sem PI: 80/20</button></div>
            <p id="soma"></p>` : `
            <label for="formula">Média =<input id="formula" class="formula" maxlength="500" spellcheck="false" autocomplete="off" value="${esc(m.formula)}"></label>
            <p id="erro-formula" class="erro" role="alert"></p>
            <div id="siglas" class="siglas" aria-label="Inserir na fórmula"></div>
            <details class="ajuda" id="ajuda"><summary>Exemplos de fórmula</summary><ul>
              <li><code>0,3*P1 + 0,4*P2 + 0,2*ADO + 0,1*PI</code>P1 e P2 com pesos diferentes</li>
              <li><code>70%*melhores(2; P1; P2; P3) + 20%*ADO + 10%*PI</code>P3 substitui a pior prova</li>
              <li><code>(P1 + 2*P2) / 3 * 0,8 + ADO * 0,2</code>P2 vale o dobro</li>
              </ul><p>ADO sozinho é a média de todas as ADOs. Também dá para usar max, min, media e soma.</p></details>`}
          ${m.grupos.map((g) => `<div class="grupo" data-grupo="${g.id}">
            <div class="lin ${m.modo}">
              <label for="n-${g.id}">Tipo<input id="n-${g.id}" data-campo="nome" value="${esc(g.nome)}" maxlength="80"></label>
              <label for="s-${g.id}">Sigla<input id="s-${g.id}" data-campo="sigla" value="${esc(g.sigla)}" maxlength="12"></label>
              ${m.modo === 'pesos' ? `<label for="p-${g.id}">Peso %<input id="p-${g.id}" data-campo="peso" inputmode="decimal" value="${br(g.peso)}"></label>` : ''}
              <button class="x" data-acao="excluir-grupo" data-id="${g.id}" aria-label="Excluir ${esc(g.nome)}">×</button></div>
            <div class="quantos"><span>Quantidade</span>
              <button id="menos-${g.id}" data-acao="menos" data-id="${g.id}" ${g.itens.length < 2 ? 'disabled' : ''} aria-label="Diminuir ${esc(g.nome)}">−</button><b class="num">${g.itens.length}</b>
              <button id="mais-${g.id}" data-acao="mais" data-id="${g.id}" ${g.itens.length >= 30 ? 'disabled' : ''} aria-label="Aumentar ${esc(g.nome)}">+</button>
              <span id="m-${g.id}" class="media num"></span></div>
            <div class="notas">${g.itens.map((item, i) => `<label for="v-${g.id}-${i}"><span>${esc(rotulo(g, i))}</span>
              <input id="v-${g.id}-${i}" data-campo="nota" data-i="${i}" inputmode="decimal" autocomplete="off" value="${item.nota === null ? '' : br(item.nota)}" placeholder="falta"></label>`).join('')}</div>
          </div>`).join('')}
          <p id="erro" class="erro" role="alert"></p>
          <button class="mais" data-acao="novo-grupo">+ Outro tipo de avaliação</button>
        </section>

        <section><h2>Faltas</h2>
          <p id="conta"></p><div id="caixas" class="caixas" role="img"></div>
          <form id="lancar" class="lancar">
            <label for="qtd">Aulas<input id="qtd" inputmode="numeric" value="${m.aulasPorDia}"></label>
            <label for="data">Data (vazio = hoje)<input id="data" type="date"></label>
            <button class="cheio">Faltei</button></form>
          <p id="erro-falta" class="erro" role="alert"></p>
          <ul class="registros">${[...m.faltas].sort((a, b) => b.data.localeCompare(a.data)).map((f) => `
            <li><span class="num">${f.data.split('-').reverse().join('/')} · ${plural(f.aulas, 'aula', 'aulas')}</span>
            <button class="x" data-acao="excluir-falta" data-id="${f.id}" aria-label="Excluir falta">×</button></li>`).join('')}</ul>
        </section>
      </div>

      <details id="regras" ${regrasAbertas ? 'open' : ''}><summary>Regras da faculdade para esta matéria</summary>
        <div class="regras">
          ${campo('notaMaxima', 'Nota máxima', m.regra.notaMaxima)}
          ${campo('mediaMinima', 'Média para passar', m.regra.mediaMinima)}
          ${campo('totalAulas', 'Aulas no semestre', m.totalAulas)}
          ${campo('presencaMinima', 'Presença mínima (%)', m.presencaMinima)}
          ${campo('aulasPorDia', 'Aulas por dia', m.aulasPorDia)}
          ${campo('valorBonus', 'Pontos do comitê (escala 0 a 10)', estado.bonus.valor)}
          <label class="check" for="temExame"><input id="temExame" type="checkbox" ${m.regra.temExame ? 'checked' : ''}>Tem exame final</label>
          ${m.regra.temExame ? campo('minimoParaExame', 'Média mínima para fazer o exame', m.regra.minimoParaExame) + campo('mediaComExame', 'Média exigida após o exame', m.regra.mediaComExame) : ''}
        </div>
        <p id="erro-regra" class="erro" role="alert"></p>
        <p class="nota-regra">Confira os valores no plano de ensino. Com exame, a conta usada é (média + exame) ÷ 2.</p>
      </details>`;
    desenharResultados();
  }

  /* ---------- Eventos ---------- */
  const LIMITES = { notaMaxima: [1, 1000], totalAulas: [1, 1000], presencaMinima: [0, 100], aulasPorDia: [1, 20], valorBonus: [0, 10] };

  function editarRegra(alvo, m) {
    const chave = alvo.dataset.regra;
    const [min, max] = LIMITES[chave] || [0, m.regra.notaMaxima];
    const inteiro = ['totalAulas', 'aulasPorDia'].includes(chave);
    const v = lerNumero(alvo.value);
    let erro = '';
    if (v === null || v < min || v > max || (inteiro && !Number.isInteger(v))) {
      erro = `Use um número ${inteiro ? 'inteiro ' : ''}entre ${min} e ${br(max)}.`;
    }
    alvo.setAttribute('aria-invalid', Boolean(erro));
    $('erro-regra').textContent = erro;
    if (erro) return;
    if (chave === 'notaMaxima') {
      // Converte médias e notas na mesma proporção: 6 de 10 vira 60 de 100.
      const fator = v / m.regra.notaMaxima;
      for (const k of ['mediaMinima', 'minimoParaExame', 'mediaComExame']) {
        m.regra[k] = +(m.regra[k] * fator).toFixed(2);
      }
      for (const i of m.grupos.flatMap((g) => g.itens)) if (i.nota !== null) i.nota = +(i.nota * fator).toFixed(2);
      m.simulada = null;
    }
    if (chave === 'valorBonus') { estado.bonus.valor = v; m.simulada = null; return; }
    if (chave in m.regra) m.regra[chave] = v; else m[chave] = v;
    if (chave === 'aulasPorDia') $('qtd').value = v;
  }

  function editarGrupo(alvo, m) {
    const g = m.grupos.find((x) => x.id === alvo.closest('[data-grupo]').dataset.grupo);
    const campo = alvo.dataset.campo;
    if (campo === 'nome') { g.nome = alvo.value; return; }
    if (campo === 'sigla') {
      const s = normalizar(alvo.value);
      const ruim = !/^[A-Z]/.test(s);
      alvo.setAttribute('aria-invalid', ruim);
      $('erro').textContent = ruim ? 'A sigla precisa começar com uma letra.' : '';
      if (ruim) return;
      g.sigla = s;
      g.itens.forEach((_, i) => { $(`v-${g.id}-${i}`).previousElementSibling.textContent = rotulo(g, i); });
      return;
    }
    const v = lerNumero(alvo.value);
    const vazio = campo === 'nota' && alvo.value.trim() === '';
    const max = campo === 'nota' ? m.regra.notaMaxima : 100;
    const invalido = !vazio && (v === null || v > max);
    alvo.setAttribute('aria-invalid', invalido);
    $('erro').textContent = invalido ? `${campo === 'nota' ? 'A nota' : 'O peso'} vai de 0 a ${br(max)}.` : '';
    if (invalido) return;
    if (campo === 'nota') g.itens[Number(alvo.dataset.i)].nota = vazio ? null : v;
    else g.peso = v;
    m.simulada = null;
  }

  $('detalhe').addEventListener('input', (e) => {
    const m = materia();
    const alvo = e.target;
    if (['qtd', 'data', 'temExame', 'comite'].includes(alvo.id) || alvo.name === 'modo') return;
    if (alvo.id === 'nome') m.nome = alvo.value;
    else if (alvo.id === 'sim') m.simulada = Number(alvo.value);
    // Mudar a escala letra a letra ("1", "10") bagunçaria as médias: espera sair do campo.
    else if (alvo.id === 'notaMaxima') return;
    else if (alvo.dataset.regra) editarRegra(alvo, m);
    else if (alvo.dataset.campo) editarGrupo(alvo, m);
    else if (alvo.id === 'formula') { m.formula = alvo.value; m.simulada = null; }
    salvar();
    desenharResultados();
  });

  $('detalhe').addEventListener('change', (e) => {
    const m = materia();
    if (e.target.name === 'modo') {
      m.modo = e.target.value;
      if (m.modo === 'formula' && !m.formula.trim()) m.formula = formulaDosPesos(m);
      m.simulada = null;
      salvar(); desenhar(); $(`modo-${m.modo}`).focus();
    }
    if (e.target.id === 'comite') {
      const { checked } = e.target;
      mudar(checked ? `Ponto do comitê em ${m.nome}` : 'Ponto do comitê retirado', () => {
        for (const x of estado.materias) if (x === m || x.id === estado.bonus.materia) x.simulada = null;
        estado.bonus.materia = checked ? m.id : null;
      });
      $('comite').focus();
    }
    if (e.target.id === 'valorBonus') desenhar();
    if (e.target.id === 'temExame') { m.regra.temExame = e.target.checked; salvar(); desenhar(); $('temExame').focus(); }
    if (e.target.id === 'notaMaxima') {
      editarRegra(e.target, m);
      if (e.target.getAttribute('aria-invalid') === 'true') return;
      salvar();
      desenhar();
    }
  });

  $('detalhe').addEventListener('submit', (e) => {
    e.preventDefault();
    const aulas = lerNumero($('qtd').value);
    if (!Number.isInteger(aulas) || aulas < 1 || aulas > 1000) {
      $('erro-falta').textContent = 'Informe quantas aulas você perdeu.';
      return;
    }
    const data = $('data').value || hoje();
    mudar(`${plural(aulas, 'falta lançada', 'faltas lançadas')}`, () => materia().faltas.push({ id: novoId(), data, aulas }));
  });

  const ACOES = {
    abrir(id) { estado.atual = id; salvar(); desenhar(); $(`aba-${id}`).focus(); },
    nova() {
      const m = criarMateria('Nova matéria');
      mudar('Matéria criada', () => { estado.materias.push(m); estado.atual = m.id; });
      $('nome').focus(); $('nome').select();
    },
    'excluir-materia'() {
      mudar(`${materia().nome || 'Matéria'} excluída`, () => {
        if (estado.bonus.materia === estado.atual) estado.bonus.materia = null;
        estado.materias = estado.materias.filter((m) => m.id !== estado.atual);
        estado.atual = estado.materias[0]?.id ?? null;
        if (!estado.materias.length) estado.exemplo = false;
      });
    },
    'novo-grupo'() {
      const g = criarGrupo('Outra', 'T', 0);
      mudar('Tipo de avaliação criado', () => { materia().grupos.push(g); materia().simulada = null; });
      $(`n-${g.id}`).select();
    },
    'excluir-grupo'(id) { mudar('Tipo de avaliação excluído', () => { const m = materia(); m.grupos = m.grupos.filter((g) => g.id !== id); m.simulada = null; }); },
    mais(id) {
      mudar('Nota adicionada', () => { materia().simulada = null; materia().grupos.find((g) => g.id === id).itens.push({ nota: null }); });
      $(`mais-${id}`).focus();
    },
    menos(id) {
      mudar('Última nota removida', () => { materia().simulada = null; materia().grupos.find((g) => g.id === id).itens.pop(); });
      $(`menos-${id}`).focus();
    },
    /** 70: provas 70, ADO 20, PI 10. 80: provas 80, ADO 20. Mantém as notas já lançadas. */
    modelo(provas) {
      mudar('Pesos atualizados', () => {
        const m = materia();
        const pesos = provas === '70' ? [['Provas', 'P', 70, [null, null]], ['ADOs', 'ADO', 20, [null, null, null, null]], ['Projeto (PI)', 'PI', 10, [null]]]
          : [['Provas', 'P', 80, [null, null]], ['ADOs', 'ADO', 20, [null, null, null, null]]];
        for (const g of m.grupos) g.peso = 0;
        for (const [nome, sigla, peso, notas] of pesos) {
          const g = m.grupos.find((x) => x.sigla === sigla);
          if (g) g.peso = peso; else m.grupos.push(criarGrupo(nome, sigla, peso, notas));
        }
        // Some o que ficou sem peso e sem nota; o que tem nota continua na tela.
        m.grupos = m.grupos.filter((g) => g.peso || g.itens.some((i) => i.nota !== null));
        m.simulada = null;
      });
    },
    inserir(sigla) {
      const c = $('formula');
      c.setRangeText(sigla, c.selectionStart, c.selectionEnd, 'end');
      c.focus();
      c.dispatchEvent(new Event('input', { bubbles: true }));
    },
    'excluir-falta'(id) { mudar('Falta excluída', () => { const m = materia(); m.faltas = m.faltas.filter((f) => f.id !== id); }); },
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-acao]');
    if (b) ACOES[b.dataset.acao](b.dataset.id);
  });

  $('limpar').addEventListener('click', () => mudar('Exemplos removidos', () => {
    estado = estadoVazio();
  }));
  $('desfazer').addEventListener('click', () => {
    if (!anterior) return;
    estado = JSON.parse(anterior);
    anterior = null;
    $('toast').hidden = true;
    salvar();
    desenhar();
  });

  $('abrir-backup').addEventListener('click', () => {
    $('texto-backup').value = JSON.stringify(estado, null, 1);
    $('msg-backup').textContent = '';
    $('backup').showModal();
  });
  $('fechar').addEventListener('click', () => $('backup').close());
  $('copiar').addEventListener('click', async () => {
    $('texto-backup').select();
    try {
      await navigator.clipboard.writeText($('texto-backup').value);
      $('msg-backup').textContent = 'Copiado.';
    } catch { $('msg-backup').textContent = 'Texto selecionado. Use Ctrl+C para copiar.'; }
  });
  $('restaurar').addEventListener('click', () => {
    let novo = null;
    try { novo = validar(JSON.parse($('texto-backup').value)); } catch { /* tratado abaixo */ }
    if (!novo) { $('msg-backup').textContent = 'Esse texto não é um backup válido.'; return; }
    $('backup').close();
    mudar('Backup restaurado', () => { estado = novo; });
  });

  /* ---------- Início ---------- */
  function iniciar(salvo) {
    estado = carregar() || validar(salvo) || exemplos();
    desenhar();
    Sincronia.iniciar({
      lerEstado: () => estado,
      vazio: () => { estado = estadoVazio(); gravarLocal(); desenhar(); },
      receber(dados, podeDesfazer) {
        const novo = validar(dados);
        if (!novo) return;
        // Continua na matéria que estava aberta nesta tela.
        if (novo.materias.some((m) => m.id === estado.atual)) novo.atual = estado.atual;
        const trocar = () => { estado = novo; };
        if (podeDesfazer) { mudar('Dados do Telegram carregados', trocar); return; }
        trocar();
        anterior = null;
        $('toast').hidden = true;
        gravarLocal();
        desenhar();
      },
      avisar(texto) { $('sincronia').textContent = texto; $('sincronia').hidden = !texto; },
    });
  }
  // window.claude só existe na versão publicada no Claude; no GitHub Pages é ignorado.
  const hot = window.claude?.hot;
  hot?.snapshot?.(() => estado);
  if (hot?.ready) hot.ready(iniciar); else iniciar(hot?.data);
}
