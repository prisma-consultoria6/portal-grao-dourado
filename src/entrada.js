/* Entrada do portal e ligação com o Supabase.
   Antes do login só este arquivo é baixado. Depois dele, o banco manda apenas as lojas do perfil (Row Level Security)
   e o resto do site (portal, mapa e gráficos) é carregado. */
(() => {
  const DOMINIO = "contas.portalgraodourado.com.br";   // o mesmo do bot; as contas usam só o login, nenhum e-mail é enviado
  const A_CADA = 15000;                                // intervalo, em ms, para buscar novidades
  const $ = s => document.querySelector(s);
  const C = window.CONFIG || {};
  const NOMES = { franquia: "Franquia", franqueado: "Franqueado", consultor: "Consultor" };

  function erro(msg) { $("#e-erro").textContent = msg; $("#e-erro").hidden = !msg; }
  function ocupado(sim) { const b = $("#e-entrar"); b.disabled = sim; b.textContent = sim ? "Entrando..." : "Entrar"; }
  if (!C.url || !C.chave) { erro("O site ainda não foi ligado ao banco. Defina SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY na Vercel e publique de novo."); $("#e-entrar").disabled = true; return; }

  const db = supabase.createClient(C.url, C.chave);
  const ok = async q => { const { data, error } = await q; if (error) throw new Error(/fetch|network/i.test(error.message) ? "Sem conexão com o servidor." : error.message); return data; };
  // O banco devolve até 1.000 linhas por vez.
  async function tudo(montar) {
    const r = [];
    for (let i = 0; ; i += 1000) { const l = await ok(montar().range(i, i + 999)); r.push(...l); if (l.length < 1000) return r; }
  }

  /* ---------------------------------------------------------- Dados em memória */
  const CAMPOS = ["higiene", "atendimento", "produto", "estoque", "fachada", "equipe"];
  const copia = x => JSON.parse(JSON.stringify(x));
  // Compara sem depender da ordem dos campos, que o banco muda.
  const texto = x => JSON.stringify(x, (_, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v);
  let perfil, rede = null, bot = null, problemas = [];
  const auds = new Map(), itens = new Map();   // itens: "tipo|chave" -> linha da tabela gestao
  const chaveDe = (t, c) => t + "|" + c;

  async function buscarRede() { if (perfil.papel !== "franquia") rede = await ok(db.rpc("rede_agregada")); }
  async function buscarBot() {
    bot = (await ok(db.from("bot_execucoes").select("fim,situacao,mensagem").neq("situacao", "rodando").order("id", { ascending: false }).limit(1)))[0] || null;
    if (perfil.papel === "franquia") problemas = await ok(db.from("arquivos_drive").select("nome,erro").not("erro", "is", null).limit(20));
  }
  const buscarAuditorias = desde => tudo(() => { const q = db.from("auditorias").select("*").order("loja").order("mes"); return desde ? q.gte("atualizado_em", desde) : q; });
  const buscarItens = desde => tudo(() => { const q = db.from("gestao").select("*").order("criado_em").order("chave"); return desde ? q.gte("atualizado_em", desde) : q; });
  const guardar = (mapa, linhas, k) => linhas.filter(l => { const a = mapa.get(k(l)); if (a && a.atualizado_em === l.atualizado_em) return false; mapa.set(k(l), l); return true; }).length;

  // Da tabela gestao para o formato que as telas usam, e de volta.
  function montarGestao() {
    const g = { visitas: [], campo: {}, planos: {}, envios: {}, incentivos: [], chat: {} };
    const l = [...itens.values()].filter(x => !x.apagado).sort((a, b) => a.criado_em.localeCompare(b.criado_em));
    l.forEach(({ tipo, chave, loja, dados }) => {
      const d = copia(dados);
      if (tipo === "visita") g.visitas.push({ ...d, id: chave, loja });
      else if (tipo === "campo") g.campo[chave] = { itens: {}, ...d };
      else if (tipo === "plano") g.planos[chave] = { ...d, ...(g.planos[chave] ? { comentarios: g.planos[chave].comentarios } : {}) };
      else if (tipo === "comentario") { const p = g.planos[d.tid] = g.planos[d.tid] || {}; (p.comentarios = p.comentarios || []).push({ id: chave, autor: d.autor, texto: d.texto, quando: d.quando }); }
      else if (tipo === "chat") (g.chat[loja] = g.chat[loja] || []).push({ id: chave, de: d.de, autor: d.autor, texto: d.texto, quando: d.quando });
      else if (tipo === "incentivo") g.incentivos.push({ ...d, id: chave, loja });
      else if (tipo === "envio") g.envios[chave] = d.q;
    });
    return g;
  }
  function desmontar(g) {
    const l = [], novo = x => x.id || (x.id = crypto.randomUUID());
    const por = (tipo, chave, loja, dados) => l.push({ tipo, chave, loja, dados });
    g.visitas.forEach(({ id, loja, ...d }) => por("visita", id, loja, d));
    Object.entries(g.campo).forEach(([k, d]) => por("campo", k, k, d));
    Object.entries(g.planos).forEach(([k, { comentarios = [], ...d }]) => {
      if (Object.keys(d).length) por("plano", k, k.slice(0, 6), d);
      comentarios.forEach(c => por("comentario", novo(c), k.slice(0, 6), { tid: k, autor: c.autor, texto: c.texto, quando: c.quando }));
    });
    Object.entries(g.chat).forEach(([loja, m]) => m.forEach(c => por("chat", novo(c), loja, { de: c.de, autor: c.autor, texto: c.texto, quando: c.quando })));
    g.incentivos.forEach(x => { novo(x); const { id, loja, ...d } = x; por("incentivo", id, loja, d); });
    Object.entries(g.envios).forEach(([k, q]) => por("envio", k, null, { q }));
    return l;
  }

  /* ---------------------------------------------------------- Envio das mudanças */
  let espera = null, fila = Promise.resolve(), enviando = 0, aoMudar = () => {}, avisar = () => {}, ultimaGestao = null;
  function mudancas(g) {
    const agora = desmontar(copia2(g)), vistos = new Set(), r = [];
    agora.forEach(x => {
      const k = chaveDe(x.tipo, x.chave), a = itens.get(k), d = copia(x.dados);
      vistos.add(k);
      const m = a && !a.apagado ? Object.fromEntries(Object.entries(d).filter(([c, v]) => texto(v) !== texto(a.dados[c]))) : d;
      if (!a || a.apagado || Object.keys(m).length) r.push({ ...x, dados: d, m });
    });
    itens.forEach((a, k) => { if (!a.apagado && ["visita", "campo"].includes(a.tipo) && !vistos.has(k)) r.push({ tipo: a.tipo, chave: a.chave, loja: a.loja, dados: a.dados, m: {}, apagado: true }); });
    return r;
  }
  const copia2 = g => { desmontar(g); return g; };   // dá identificador às mensagens novas no próprio objeto da tela
  function enviar(g) {
    ultimaGestao = g;
    clearTimeout(espera);
    espera = setTimeout(despachar, 350);   // junta o que a pessoa digita em um envio só
  }
  function despachar() {
    clearTimeout(espera); espera = null;
    if (!ultimaGestao) return;
    const l = mudancas(ultimaGestao), hora = new Date().toISOString();
    ultimaGestao = null;
    l.forEach(x => {
      const k = chaveDe(x.tipo, x.chave), a = itens.get(k);
      itens.set(k, { tipo: x.tipo, chave: x.chave, loja: x.loja, dados: x.dados, apagado: !!x.apagado, criado_em: a ? a.criado_em : hora, atualizado_em: "enviando" });
      enviando++;
      fila = fila.then(async () => {
        try { const q = await ok(db.rpc("gravar_gestao", { p_tipo: x.tipo, p_chave: x.chave, p_loja: x.loja, p_mudanca: x.m, p_apagado: !!x.apagado })); const i = itens.get(k); if (i) i.atualizado_em = q; }
        catch (e) {
          avisar(`A mudança não foi salva: ${e.message}`);
          try { const tudoDeNovo = await buscarItens(); itens.clear(); guardar(itens, tudoDeNovo, i => chaveDe(i.tipo, i.chave)); if (!espera) aoMudar("gestao"); } catch { /* a próxima busca corrige */ }
        } finally { enviando--; }
      });
    });
  }
  addEventListener("pagehide", despachar);

  /* ---------------------------------------------------------- Novidades: outras pessoas e o bot */
  // Volta 20 segundos para não perder o que foi gravado ao mesmo tempo.
  const desde = m => { const t = [...m.values()].map(x => Date.parse(x.atualizado_em)).filter(Boolean); return new Date((t.length ? Math.max(...t) : 0) - 20000).toISOString(); };
  let buscando = false, ultimoBot = null;
  async function procurar() {
    if (buscando || espera || enviando || document.hidden) return;
    buscando = true;
    try {
      const [a, i] = await Promise.all([buscarAuditorias(desde(auds)), buscarItens(desde(itens)), buscarBot()]);
      if (espera || enviando) return;   // a pessoa mexeu em algo enquanto a busca corria; fica para a próxima
      const na = guardar(auds, a, x => x.loja + "|" + x.mes), ni = guardar(itens, i, x => chaveDe(x.tipo, x.chave));
      const leuAgora = bot && bot.fim !== ultimoBot;
      ultimoBot = bot && bot.fim;
      if (na || leuAgora) await buscarRede();
      if (na) aoMudar("auditorias");
      if (ni) aoMudar("gestao");
      if (leuAgora) aoMudar("bot");
    } catch (e) {
      if (/JWT|expired|Entre no portal/i.test(e.message)) location.reload();
    } finally { buscando = false; }
  }

  /* ---------------------------------------------------------- O que o portal usa */
  const nuvem = {
    perfil: null,
    rede: () => rede,
    auditorias: () => [...auds.values()].map(a => ({ loja: a.loja, mes: a.mes, consultor: a.consultor, notas: CAMPOS.map(c => +a[c]), nota: +a.nota, prioridade: a.prioridade, obs: a.observacoes, registro: a.registrado_em ? Date.parse(a.registrado_em) : 0, origem: a.origem })),
    gestao: montarGestao,
    enviar,
    async registrarAuditoria(a) {
      await ok(db.rpc("registrar_auditoria", { p_loja: a.loja, p_mes: a.mes, p_notas: a.notas, p_prioridade: a.prioridade, p_observacoes: a.obs }));
      const [l] = await ok(db.from("auditorias").select("*").eq("loja", a.loja).eq("mes", a.mes));
      auds.set(l.loja + "|" + l.mes, l);
      buscarRede().catch(() => {});
      return Date.parse(l.registrado_em);
    },
    textoBot() {
      if (!bot) return "O bot ainda não leu o Drive";
      const min = Math.max(0, Math.floor((Date.now() - Date.parse(bot.fim)) / 60000)), q = min < 1 ? "agora" : min < 60 ? `há ${min} min` : `em ${new Date(bot.fim).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`;
      if (bot.situacao === "falhou") return `A última leitura do Drive falhou, ${q}${perfil.papel === "franquia" && bot.mensagem ? `: ${bot.mensagem}` : ""}`;
      const p = problemas[0];
      return `O bot leu o Drive ${q}${p ? `; ${problemas.length === 1 ? "1 arquivo não lido" : `${problemas.length} arquivos não lidos`}: ${p.nome} (${p.erro})` : ""}`;
    },
    aoChegar(fn, toast) { aoMudar = fn; avisar = toast; setInterval(procurar, A_CADA); document.addEventListener("visibilitychange", procurar); },
    async sair() { despachar(); await fila; await db.auth.signOut({ scope: "local" }); location.replace(location.pathname); }
  };

  /* ---------------------------------------------------------- Login */
  const prontos = new Set();
  const script = src => prontos.has(src) ? null : new Promise((certo, errado) => { const s = document.createElement("script"); s.src = src; s.onload = () => { prontos.add(src); certo(); }; s.onerror = () => errado(new Error("Parte do site não carregou. Verifique a conexão e tente de novo.")); document.body.appendChild(s); });
  async function abrir(papelEscolhido) {
    const { data: { user } } = await db.auth.getUser();
    if (!user) throw new Error("Entre de novo.");
    perfil = (await ok(db.from("perfis").select("papel,nome").eq("usuario", user.id)))[0];
    if (!perfil) { await db.auth.signOut({ scope: "local" }); throw new Error("Esta conta ainda não tem perfil no portal."); }
    if (papelEscolhido && papelEscolhido !== perfil.papel) { await db.auth.signOut({ scope: "local" }); throw new Error(`Esta conta entra como ${NOMES[perfil.papel]}.`); }
    const [lojas, ind, a, i] = await Promise.all([tudo(() => db.from("lojas").select("*").order("id")), tudo(() => db.from("indicadores").select("*").order("loja").order("mes")), buscarAuditorias(), buscarItens(), buscarRede(), buscarBot()]);
    if (!lojas.length) { await db.auth.signOut({ scope: "local" }); throw new Error("Nenhuma loja está ligada a esta conta."); }
    guardar(auds, a, x => x.loja + "|" + x.mes);
    guardar(itens, i, x => chaveDe(x.tipo, x.chave));
    ultimoBot = bot && bot.fim;
    nuvem.perfil = { papel: perfil.papel, [perfil.papel]: perfil.nome };
    window.DADOS = { TODAS_LOJAS: lojas, INDICADORES: ind.map(x => [x.loja, x.mes, +x.faturamento, +x.ticket, x.clientes, x.nps]), AUDITORIAS_INICIAIS: [] };
    window.NUVEM = nuvem;
    await Promise.all(["lib/chart.js", "lib/leaflet.js", "lib/jspdf.js", "lib/lucide.js", "mapa.js"].map(script));
    await script("portal.js");
  }
  $("#form-entrada").addEventListener("submit", async e => {
    e.preventDefault();
    const papel = ($("#e-papeis input:checked") || {}).value, login = $("#e-login").value.trim().toLowerCase(), senha = $("#e-senha").value;
    erro(!papel ? "Escolha como você quer entrar." : !login || !senha ? "Preencha o login e a senha." : "");
    if (!papel || !login || !senha) return;
    ocupado(true);
    try {
      const { error } = await db.auth.signInWithPassword({ email: login.includes("@") ? login : `${login}@${DOMINIO}`, password: senha });
      if (error) throw new Error(/invalid login|credentials/i.test(error.message) ? "Login ou senha incorretos." : /rate|too many/i.test(error.message) ? "Muitas tentativas. Espere alguns minutos." : /fetch|network/i.test(error.message) ? "Sem conexão com o servidor." : error.message);
      $("#e-senha").value = "";
      await abrir(papel);
    } catch (x) { erro(x.message); }
    finally { ocupado(false); }
  });
  // Quem já tinha entrado neste navegador vai direto para o portal.
  db.auth.getSession().then(async ({ data }) => {
    if (!data.session) return;
    ocupado(true);
    try { await abrir(); } catch (x) { erro(x.message); } finally { ocupado(false); }
  });
})();
