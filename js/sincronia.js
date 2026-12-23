/*
 * Mantém o site e o bot do Telegram com os mesmos dados.
 * Só liga quando a página é aberta pelo Telegram ou pelo link do comando /site.
 * Fora disso (GitHub Pages, arquivo local), não faz nada e tudo fica no navegador.
 */
const Sincronia = (() => {
  const CHAVE = 'notas-e-faltas:sincronia';
  let meta = null; // { chave, rev, sujo }
  let app = null;
  let relogio;
  let ocupado = false;

  const guardar = () => {
    try {
      if (meta) localStorage.setItem(CHAVE, JSON.stringify(meta)); else localStorage.removeItem(CHAVE);
    } catch { /* navegador sem armazenamento */ }
  };

  async function pedir(metodo, caminho, corpo) {
    const r = await fetch(caminho, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(meta ? { Authorization: `Bearer ${meta.chave}` } : {}) },
      body: corpo && JSON.stringify(corpo),
      cache: 'no-store',
    });
    if (r.status === 401) {
      meta = null;
      guardar();
      app.avisar('Conexão encerrada. Abra de novo pelo Telegram.');
      throw new Error('sem acesso');
    }
    if (!r.ok && r.status !== 409) throw new Error(`erro ${r.status}`);
    return { status: r.status, ...(await r.json()) };
  }

  /** Lê a entrada que o Telegram ou o comando /site colocam no endereço. */
  function lerEntrada() {
    const p = new URLSearchParams(location.hash.slice(1));
    const entrada = p.get('tgWebAppData') ? { initData: p.get('tgWebAppData') } : p.get('entrar') ? { codigo: p.get('entrar') } : null;
    if (entrada) history.replaceState(null, '', location.pathname);
    return entrada;
  }

  async function enviar() {
    if (!meta || ocupado || !meta.sujo) return;
    ocupado = true;
    meta.sujo = false;
    try {
      const r = await pedir('PUT', '/api/dados', { dados: app.lerEstado(), rev: meta.rev });
      meta.rev = r.rev;
      if (r.status === 409) {
        meta.sujo = false;
        app.receber(r.dados);
        app.avisar('Havia uma mudança mais nova no Telegram, e ela foi mantida. Confira sua última alteração.');
      } else if (!meta.sujo) app.avisar('Sincronizado com o Telegram.');
    } catch {
      if (meta) { meta.sujo = true; app.avisar('Sem conexão. Vou tentar sincronizar de novo.'); agendar(5000); }
    } finally {
      ocupado = false;
      guardar();
      if (meta?.sujo) agendar(600);
    }
  }
  function agendar(ms) {
    clearTimeout(relogio);
    relogio = setTimeout(enviar, ms);
  }

  async function buscar(entrouAgora = false) {
    if (!meta || ocupado) return;
    if (meta.sujo) { await enviar(); return; }
    try {
      const r = await pedir('GET', '/api/dados');
      if (meta.sujo) return; // a pessoa editou enquanto a resposta vinha
      const local = app.lerEstado();
      if (!r.dados) {
        meta.rev = r.rev;
        if (local.exemplo) app.vazio(); else { meta.sujo = true; await enviar(); }
      } else if (r.rev !== meta.rev || entrouAgora) {
        meta.rev = r.rev;
        app.receber(r.dados, entrouAgora && !local.exemplo && local.materias.length > 0);
      }
      app.avisar('Sincronizado com o Telegram.');
      guardar();
    } catch {
      if (meta) app.avisar('Sem conexão. Mostrando os dados deste aparelho.');
    }
  }

  return {
    marcar() {
      if (!meta) return;
      meta.sujo = true;
      guardar();
      agendar(600);
    },
    async iniciar(opcoes) {
      app = opcoes;
      try { meta = JSON.parse(localStorage.getItem(CHAVE)); } catch { /* sem armazenamento */ }
      const entrada = lerEntrada();
      if (entrada) {
        app.avisar('Conectando ao Telegram…');
        const antes = meta;
        try {
          meta = null;
          const { chave, conta } = await pedir('POST', '/api/entrar', entrada);
          const mesma = antes?.conta === conta;
          meta = { chave, conta, rev: mesma ? antes.rev : -1, sujo: mesma && antes.sujo };
          guardar();
          await buscar(!mesma);
        } catch {
          meta = null;
          app.avisar('Não consegui conectar. Peça um novo link com /site no Telegram.');
        }
      } else if (meta) await buscar();

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') buscar(); else enviar();
      });
      addEventListener('online', () => buscar());
    },
  };
})();
