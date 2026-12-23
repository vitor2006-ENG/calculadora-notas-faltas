/*
 * Servidor na Cloudflare: entrega o site, recebe as mensagens do Telegram
 * e guarda os dados. Cada pessoa tem um Durable Object próprio, separado dos outros.
 */
import { DurableObject } from 'cloudflare:workers';
import Dados from '../js/dados.js';
import { AJUDA, COMANDOS, responderBotao, responderTexto, telaResumo } from './conversa.mjs';

const TAMANHO_MAXIMO = 400_000;
const DIA = 86_400;

/* ---------- Assinaturas ---------- */
const cod = new TextEncoder();
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
async function hmac(chave, texto) {
  const k = await crypto.subtle.importKey('raw', typeof chave === 'string' ? cod.encode(chave) : chave, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', k, cod.encode(texto));
}
function iguais(a, b) {
  const x = cod.encode(a); const y = cod.encode(b);
  return x.length === y.length && crypto.subtle.timingSafeEqual(x, y);
}

/** Acesso assinado: "tipo.pessoa.versao.validade.assinatura". */
async function assinar(env, tipo, id, versao, segundos) {
  const corpo = `${tipo}.${id}.${versao}.${Math.floor(Date.now() / 1000) + segundos}`;
  return `${corpo}.${hex(await hmac(env.TELEGRAM_TOKEN, `acesso:${corpo}`))}`;
}
async function conferir(env, tipo, acesso) {
  const partes = String(acesso ?? '').split('.');
  if (partes.length !== 5 || partes[0] !== tipo) return null;
  const corpo = partes.slice(0, 4).join('.');
  if (!iguais(partes[4], hex(await hmac(env.TELEGRAM_TOKEN, `acesso:${corpo}`)))) return null;
  if (Number(partes[3]) < Date.now() / 1000) return null;
  return { id: partes[1], versao: Number(partes[2]) };
}

/** Confere se a abertura do site veio mesmo do Telegram, como manda a documentação de Mini Apps. */
async function conferirInitData(env, initData) {
  const p = new URLSearchParams(initData);
  const hash = p.get('hash') ?? '';
  p.delete('hash');
  const texto = [...p].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const segredo = await hmac('WebAppData', env.TELEGRAM_TOKEN);
  if (!iguais(hash, hex(await hmac(segredo, texto)))) return null;
  if (Date.now() / 1000 - Number(p.get('auth_date')) > DIA) return null;
  try { return String(JSON.parse(p.get('user')).id); } catch { return null; }
}

/* ---------- Telegram ---------- */
async function telegram(env, metodo, corpo) {
  const r = await fetch(`${env.TELEGRAM_API || 'https://api.telegram.org'}/bot${env.TELEGRAM_TOKEN}/${metodo}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
  });
  const j = await r.json().catch(() => ({ ok: false, description: `HTTP ${r.status}` }));
  if (!j.ok && !/not modified/.test(j.description)) console.error(metodo, j.description);
  return j;
}
const teclado = (botoes) => ({ inline_keyboard: botoes.map((l) => l.map((b) => ({ text: b.t, ...(b.url ? { url: b.url } : { callback_data: b.d }) }))) });

/** Próximo domingo às 18h de Brasília (21h UTC). */
export function proximoDomingo(agora = Date.now()) {
  const d = new Date(agora);
  d.setUTCHours(21, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + ((7 - d.getUTCDay()) % 7));
  if (d.getTime() <= agora) d.setUTCDate(d.getUTCDate() + 7);
  return d.getTime();
}

/* ---------- Dados de uma pessoa ---------- */
export class Estudante extends DurableObject {
  async ler() {
    const g = await this.ctx.storage.get(['dados', 'rev', 'versao']);
    return { dados: g.get('dados') ?? null, rev: g.get('rev') ?? 0, versao: g.get('versao') ?? 1 };
  }

  async gravar(dados, rev) {
    const atual = await this.ler();
    if (atual.dados && rev !== atual.rev) return { conflito: true, dados: atual.dados, rev: atual.rev };
    await this.ctx.storage.put({ dados, rev: atual.rev + 1 });
    return { rev: atual.rev + 1 };
  }

  async mensagem(update, origem) {
    // O Telegram repete a entrega quando não recebe resposta: cada mensagem vale uma vez.
    const ultima = (await this.ctx.storage.get('ultima')) ?? 0;
    if (update.update_id <= ultima) return;
    await this.ctx.storage.put('ultima', update.update_id);

    const botao = update.callback_query;
    const chat = botao ? botao.message.chat.id : update.message.chat.id;
    const texto = botao ? botao.data : update.message.text ?? '';
    await this.ctx.storage.put('chat', chat);

    const r = await this.responder(chat, texto, Boolean(botao), origem);
    const corpo = { chat_id: chat, text: r.texto, parse_mode: 'HTML', reply_markup: teclado(r.botoes) };
    if (botao) {
      await telegram(this.env, 'answerCallbackQuery', { callback_query_id: botao.id });
      await telegram(this.env, 'editMessageText', { ...corpo, message_id: botao.message.message_id });
    } else await telegram(this.env, 'sendMessage', corpo);
  }

  async responder(chat, texto, ehBotao, origem) {
    const { dados, rev, versao } = await this.ler();
    const comando = ehBotao ? null : /^\/(\w+)/.exec(texto)?.[1].toLowerCase();

    if (comando === 'desfazer' || (ehBotao && texto === 'u')) {
      const antes = await this.ctx.storage.get('anterior');
      if (!antes || antes.rev !== rev) return { texto: 'Não há mudança recente do Telegram para desfazer.', botoes: [] };
      await this.ctx.storage.put({ dados: antes.dados, rev: rev + 1 });
      await this.ctx.storage.delete('anterior');
      return { texto: 'Desfeito.', botoes: [[{ t: 'Ver resumo', d: 'r' }]] };
    }
    if (comando === 'site') {
      const codigo = await assinar(this.env, 'codigo', chat, versao, 600);
      return { texto: 'Este link abre a calculadora com os seus dados. Ele vale por 10 minutos. Não compartilhe.', botoes: [[{ t: 'Abrir no navegador', url: `${origem}/#entrar=${codigo}` }]] };
    }
    if (comando === 'desconectar') {
      await this.ctx.storage.put('versao', versao + 1);
      return { texto: 'Pronto. Os navegadores conectados perderam o acesso. Seus dados continuam aqui.', botoes: [] };
    }
    if (comando === 'lembrete') {
      if (await this.ctx.storage.getAlarm()) {
        await this.ctx.storage.deleteAlarm();
        return { texto: 'Resumo de domingo desligado.', botoes: [] };
      }
      await this.ctx.storage.setAlarm(proximoDomingo());
      return { texto: 'Resumo ligado. Vou mandar todo domingo às 18h. Para desligar, mande /lembrete de novo.', botoes: [] };
    }
    if (comando === 'apagar') {
      return { texto: 'Apagar todas as matérias, notas e faltas guardadas no bot? Isso não pode ser desfeito.', botoes: [[{ t: 'Sim, apagar tudo', d: 'apagar' }, { t: 'Cancelar', d: 'r' }]] };
    }
    if (ehBotao && texto === 'apagar') {
      const ultima = await this.ctx.storage.get('ultima');
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      // Mantém só o necessário para recusar acessos antigos e mensagens repetidas.
      await this.ctx.storage.put({ ultima, versao: versao + 1, rev: rev + 1 });
      return { texto: 'Tudo apagado.', botoes: [] };
    }

    const estado = Dados.validar(dados) ?? Dados.estadoVazio();
    const pendente = (await this.ctx.storage.get('pendente')) ?? null;
    const r = ehBotao ? responderBotao(estado, texto) : texto ? responderTexto(estado, pendente, texto) : { texto: AJUDA, botoes: [] };
    if (r.pendente) await this.ctx.storage.put('pendente', r.pendente);
    else if (pendente) await this.ctx.storage.delete('pendente');
    if (r.mudou) {
      estado.exemplo = false;
      await this.ctx.storage.put({ dados: estado, rev: rev + 1, anterior: { dados: dados ?? Dados.estadoVazio(), rev: rev + 1 } });
    }
    return r;
  }

  async alarm() {
    const chat = await this.ctx.storage.get('chat');
    const { dados } = await this.ler();
    const estado = Dados.validar(dados);
    if (chat && estado?.materias.length) {
      const t = telaResumo(estado);
      const r = await telegram(this.env, 'sendMessage', { chat_id: chat, text: `Seu resumo da semana\n\n${t.texto}`, parse_mode: 'HTML', reply_markup: teclado(t.botoes) });
      if (r.error_code === 403) return; // a pessoa bloqueou o bot
    }
    await this.ctx.storage.setAlarm(proximoDomingo());
  }
}

/* ---------- Rotas ---------- */
const json = (corpo, status = 200) => Response.json(corpo, { status, headers: { 'Cache-Control': 'no-store' } });
const estudante = (env, id) => env.ESTUDANTE.get(env.ESTUDANTE.idFromName(String(id)));

async function lerCorpo(req) {
  if (Number(req.headers.get('Content-Length')) > TAMANHO_MAXIMO) return null;
  const texto = await req.text();
  if (texto.length > TAMANHO_MAXIMO) return null;
  try { return JSON.parse(texto); } catch { return null; }
}

async function api(req, env, caminho) {
  if (caminho === '/api/entrar' && req.method === 'POST') {
    const corpo = await lerCorpo(req);
    let id = null;
    if (corpo?.initData) id = await conferirInitData(env, String(corpo.initData));
    else if (corpo?.codigo) {
      const c = await conferir(env, 'codigo', corpo.codigo);
      if (c && (await estudante(env, c.id).ler()).versao === c.versao) id = c.id;
    }
    if (!id) return json({ erro: 'acesso inválido' }, 401);
    const { versao } = await estudante(env, id).ler();
    return json({ chave: await assinar(env, 'sessao', id, versao, 90 * DIA), conta: id });
  }

  if (caminho === '/api/dados') {
    const s = await conferir(env, 'sessao', req.headers.get('Authorization')?.replace(/^Bearer /, ''));
    if (!s) return json({ erro: 'sem acesso' }, 401);
    const pessoa = estudante(env, s.id);
    const atual = await pessoa.ler();
    if (atual.versao !== s.versao) return json({ erro: 'sem acesso' }, 401);
    if (req.method === 'GET') return json({ dados: atual.dados, rev: atual.rev });
    if (req.method === 'PUT') {
      const corpo = await lerCorpo(req);
      const dados = Dados.validar(corpo?.dados);
      if (!dados) return json({ erro: 'dados inválidos' }, 400);
      const r = await pessoa.gravar(dados, corpo.rev);
      return r.conflito ? json({ dados: r.dados, rev: r.rev }, 409) : json(r);
    }
  }
  return json({ erro: 'não encontrado' }, 404);
}

/** Liga o bot a este endereço. Pode ser aberto de novo sem problema. */
async function configurar(env, origem) {
  const eu = await telegram(env, 'getMe', {});
  if (!eu.ok) return pagina('O Telegram recusou o token. Rode de novo: npx wrangler secret put TELEGRAM_TOKEN');
  const passos = [
    await telegram(env, 'setWebhook', { url: `${origem}/telegram`, secret_token: hex(await hmac(env.TELEGRAM_TOKEN, 'webhook')), allowed_updates: ['message', 'callback_query'] }),
    await telegram(env, 'setMyCommands', { commands: COMANDOS.map(([command, description]) => ({ command, description })) }),
    await telegram(env, 'setChatMenuButton', { menu_button: { type: 'web_app', text: 'Calculadora', web_app: { url: `${origem}/` } } }),
  ];
  const erro = passos.find((p) => !p.ok);
  if (erro) return pagina(`O Telegram recusou a configuração: ${erro.description}`);
  return pagina(`Tudo pronto. Abra o Telegram, procure @${eu.result.username} e mande /start.`);
}
const pagina = (texto) => new Response(
  `<!DOCTYPE html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Configurar bot</title><body style="font:20px/1.5 system-ui;max-width:32em;margin:15vh auto;padding:0 20px"><p>${texto.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`)}</p>`,
  { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
);

export default {
  async fetch(req, env) {
    const { pathname, origin } = new URL(req.url);
    if (!env.TELEGRAM_TOKEN && ['/telegram', '/configurar'].includes(pathname)) {
      return pagina('Falta o token do bot. Rode: npx wrangler secret put TELEGRAM_TOKEN');
    }
    if (pathname === '/configurar') return configurar(env, origin);
    if (pathname === '/telegram' && req.method === 'POST') {
      if (!iguais(req.headers.get('X-Telegram-Bot-Api-Secret-Token') ?? '', hex(await hmac(env.TELEGRAM_TOKEN, 'webhook')))) return new Response('não', { status: 403 });
      const update = await req.json();
      const chat = (update.message ?? update.callback_query?.message)?.chat;
      if (chat?.type === 'private') {
        try { await estudante(env, chat.id).mensagem(update, origin); } catch (e) { console.error(e); }
      }
      return new Response('ok');
    }
    if (pathname.startsWith('/api/')) return env.TELEGRAM_TOKEN ? api(req, env, pathname) : json({ erro: 'sem token' }, 503);
    return env.ASSETS.fetch(req);
  },
};
