// Bot da Prisma. O Supabase Cron chama esta função a cada 10 minutos. Ela:
//   1. lê a pasta do Drive do grupo (e as subpastas) e acha o que é novo ou mudou;
//   2. grava no Supabase as auditorias em PDF, os indicadores e a base de lojas;
//   3. preenche a planilha do Drive, na aba "Auditorias (bot)", com todas as auditorias do banco.
// Nenhuma chave fica no código. Segredos da função: GOOGLE_CONTA_SERVICO, DRIVE_PASTA_ID, BOT_SEGREDO e, para criar as contas, CONTAS_SENHA.
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { extractText, getDocumentProxy } from "npm:unpdf@3.1.0";
import { strFromU8, unzipSync } from "npm:fflate@0.8.4";

const CRITERIOS: [string, string][] = [["higiene", "Higiene e limpeza"], ["atendimento", "Atendimento"], ["produto", "Padrão de produto"], ["estoque", "Gestão de estoque"], ["fachada", "Fachada e vitrine"], ["equipe", "Uniforme e equipe"]];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const PDF = "application/pdf", DOC = "application/vnd.google-apps.document", PLANILHA = "application/vnd.google-apps.spreadsheet", PASTA = "application/vnd.google-apps.folder", XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const ABA = "Auditorias (bot)";
const POR_VEZ = 20;   // o que passar disso fica para a próxima leitura

class ErroDoArquivo extends Error {}   // o arquivo tem um problema: anota e segue
const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const limpo = (s: unknown) => String(s ?? "").replace(/[<>"`]/g, "").replace(/\s+/g, " ").trim();
const env = (n: string) => { const v = Deno.env.get(n); if (!v) throw new Error(`Falta o segredo ${n} na função bot-drive.`); return v; };

// deno-lint-ignore no-explicit-any
type Banco = any;
function banco(): Banco {
  // Projetos novos trazem as chaves em SUPABASE_SECRET_KEYS; os antigos, em SUPABASE_SERVICE_ROLE_KEY.
  const novas = Deno.env.get("SUPABASE_SECRET_KEYS");
  const chaves = novas ? JSON.parse(novas) : {};
  const chave = chaves.default ?? Object.values(chaves)[0] ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  return createClient(env("SUPABASE_URL"), chave as string, { auth: { persistSession: false, autoRefreshToken: false } });
}
// deno-lint-ignore no-explicit-any
async function ok(q: any) { const { data, error } = await q; if (error) throw new Error(error.message); return data; }

/* ------------------------------------------------------------ Google */
async function tokenGoogle() {
  let c;
  try { c = JSON.parse(env("GOOGLE_CONTA_SERVICO")); } catch (e) { throw new Error(e instanceof SyntaxError ? "GOOGLE_CONTA_SERVICO não é um JSON válido. Cole o arquivo da chave inteiro." : (e as Error).message); }
  const b64 = (x: string | Uint8Array) => btoa(typeof x === "string" ? x : String.fromCharCode(...x)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const agora = Math.floor(Date.now() / 1000);
  const corpo = `${b64(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64(JSON.stringify({ iss: c.client_email, scope: "https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/spreadsheets", aud: "https://oauth2.googleapis.com/token", iat: agora, exp: agora + 3000 }))}`;
  const der = Uint8Array.from(atob(c.private_key.replace(/-----[^-]+-----|\s/g, "")), (x) => x.charCodeAt(0));
  const chave = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const assinatura = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", chave, new TextEncoder().encode(corpo)));
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${corpo}.${b64(assinatura)}` }) });
  const j = await r.json();
  if (!j.access_token) throw new Error(`O Google não aceitou a conta de serviço: ${j.error_description ?? j.error ?? r.status}.`);
  return j.access_token as string;
}
function google(token: string) {
  return async (url: string, o: RequestInit = {}) => {
    const r = await fetch(url, { ...o, headers: { Authorization: `Bearer ${token}`, ...(o.body ? { "Content-Type": "application/json" } : {}) } });
    if (!r.ok) throw new Error(`Google respondeu ${r.status}: ${(await r.text()).replace(/\s+/g, " ").slice(0, 240)}`);
    return r;
  };
}
type Google = ReturnType<typeof google>;
type Arquivo = { id: string; name: string; mimeType: string; modifiedTime: string };

async function listar(g: Google, raiz: string) {
  const achados: Arquivo[] = [], vistas = new Set([raiz]);
  let nivel = [raiz];
  for (let i = 0; i < 4 && nivel.length; i++) {
    const proximas: string[] = [];
    for (const pasta of nivel) {
      let pagina = "";
      do {
        const q = new URLSearchParams({ q: `'${pasta}' in parents and trashed = false`, fields: "nextPageToken,files(id,name,mimeType,modifiedTime)", pageSize: "200", supportsAllDrives: "true", includeItemsFromAllDrives: "true", ...(pagina ? { pageToken: pagina } : {}) });
        const j = await (await g(`https://www.googleapis.com/drive/v3/files?${q}`)).json();
        for (const f of j.files ?? []) {
          if (f.mimeType !== PASTA) achados.push(f);
          else if (!vistas.has(f.id)) { vistas.add(f.id); proximas.push(f.id); }
        }
        pagina = j.nextPageToken ?? "";
      } while (pagina);
    }
    nivel = proximas;
  }
  return achados;
}
const baixar = async (g: Google, f: Arquivo) => new Uint8Array(await (await g(`https://www.googleapis.com/drive/v3/files/${f.id}?alt=media&supportsAllDrives=true`)).arrayBuffer());

/* ------------------------------------------------------------ Auditorias */
export function lerAuditoria(texto: string) {
  const t = texto.replace(/\s+/g, " ");
  const pega = (re: RegExp, campo: string) => { const m = t.match(re); if (!m) throw new ErroDoArquivo(`Não achei "${campo}" no relatório.`); return m; };
  const loja = pega(/Loja:\s*(GD-\d{3})/i, "Loja")[1].toUpperCase();
  const [, mesNome, ano] = pega(/M[êe]s de refer[êe]ncia:\s*([a-zç]+)\s*\/\s*(20\d{2})/i, "Mês de referência");
  const n = MESES.findIndex((m) => semAcento(m) === semAcento(mesNome));
  if (n < 0) throw new ErroDoArquivo(`Mês de referência desconhecido: ${mesNome}.`);
  const consultor = limpo(pega(/Consultor:\s*(.+?)\s*Crit[ée]rios avaliados/i, "Consultor")[1]);
  const numero = (s: string, campo: string) => { const v = Number(s.replace(",", ".")); if (!(v >= 0 && v <= 10)) throw new ErroDoArquivo(`${campo}: nota fora de 0 a 10.`); return Math.round(v * 10) / 10; };
  const quadro = t.slice(t.search(/Crit[ée]rios avaliados/i)).replace(/\(0 a 10\)/i, "");
  const notas = Object.fromEntries(CRITERIOS.map(([c, nome]) => {
    const m = quadro.match(new RegExp(nome + "\\s*:?\\s*(\\d{1,2}(?:[.,]\\d+)?)", "i"));
    if (!m) throw new ErroDoArquivo(`Não achei a nota de "${nome}".`);
    return [c, numero(m[1], nome)];
  }));
  const nota = numero(pega(/Nota final:\s*(\d{1,2}(?:[.,]\d+)?)/i, "Nota final")[1], "Nota final");
  const obs = (t.match(/Observa[çc][õo]es do consultor\s*(.*?)\s*(?:Documento fict[íi]cio|$)/i)?.[1] ?? "").replace(/(^|\s)-\s+/g, "$1");
  return { loja, mes: `${ano}-${String(n + 1).padStart(2, "0")}`, consultor, ...notas, nota, prioridade: nota < 6 ? "Alta" : nota < 7.5 ? "Média" : "Baixa", observacoes: limpo(obs).slice(0, 5000) } as Record<string, string | number>;
}
async function gravarAuditoria(db: Banco, a: Record<string, string | number>, f: Arquivo, lojas: Set<string>) {
  if (!lojas.has(a.loja as string)) throw new ErroDoArquivo(`A loja ${a.loja} não está na base.`);
  const [antes] = await ok(db.from("auditorias").select("*").eq("loja", a.loja).eq("mes", a.mes));
  // Só conta como novidade se algo mudou: subir de novo o mesmo relatório não gera aviso.
  if (antes && Object.entries(a).every(([k, v]) => String(antes[k]) === String(v))) {
    if (antes.arquivo_id !== f.id) await ok(db.from("auditorias").update({ arquivo_id: f.id }).eq("loja", a.loja).eq("mes", a.mes));
    return false;
  }
  const quando = new Date().toISOString();
  await ok(db.from("auditorias").upsert({ ...a, origem: "bot", arquivo_id: f.id, registrado_em: quando, atualizado_em: quando }));
  return true;
}

/* ------------------------------------------------------------ Planilhas */
type Linha = (string | number | null)[];
export function lerXlsx(bytes: Uint8Array): Linha[] {
  const z = unzipSync(bytes), txt = (n: string) => z[n] ? strFromU8(z[n]) : "";
  const desfaz = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, c) => String.fromCodePoint(+c)).replace(/&#x([0-9a-f]+);/gi, (_, c) => String.fromCodePoint(parseInt(c, 16))).replace(/&amp;/g, "&");
  const textos = (s: string) => desfaz([...s.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => m[1]).join(""));
  const comuns = [...txt("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textos(m[1]));
  const aba = Object.keys(z).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => +a.match(/\d+/)![0] - +b.match(/\d+/)![0])[0];
  return [...txt(aba).matchAll(/<row[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map((r) => {
    const l: Linha = [];
    for (const c of (r[1] ?? "").matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const col = [...c[1]].reduce((s, x) => s * 26 + x.charCodeAt(0) - 64, 0) - 1, tipo = c[2].match(/t="(\w+)"/)?.[1], v = c[3]?.match(/<v>([^<]*)<\/v>/)?.[1];
      l[col] = tipo === "inlineStr" ? textos(c[3]) : v == null ? null : tipo === "s" ? comuns[+v] : tipo === "str" ? desfaz(v) : Number(v);
    }
    return Array.from(l, (x) => x ?? null);
  });
}
async function linhasDe(g: Google, f: Arquivo): Promise<Linha[]> {
  if (f.mimeType === XLSX) return lerXlsx(await baixar(g, f));
  const p = await (await g(`https://sheets.googleapis.com/v4/spreadsheets/${f.id}?fields=sheets.properties(title,index)`)).json();
  const aba = p.sheets.map((s: { properties: { title: string } }) => s.properties.title).find((x: string) => x !== ABA);
  const v = await (await g(`https://sheets.googleapis.com/v4/spreadsheets/${f.id}/values/${encodeURIComponent(`'${aba.replace(/'/g, "''")}'`)}?valueRenderOption=UNFORMATTED_VALUE`)).json();
  return v.values ?? [];
}
function comoTabela(linhas: Linha[], colunas: Record<string, RegExp>) {
  const i = linhas.findIndex((l) => l.some((c) => /id da loja/.test(semAcento(String(c ?? "")))));
  if (i < 0) throw new ErroDoArquivo('Não achei a coluna "ID da loja".');
  const cab = linhas[i].map((c) => semAcento(String(c ?? "")));
  const pos = Object.entries(colunas).map(([k, re]) => { const p = cab.findIndex((c) => re.test(c)); if (p < 0) throw new ErroDoArquivo(`Não achei a coluna de ${k}.`); return [k, p] as const; });
  return linhas.slice(i + 1).filter((l) => /^GD-\d{3}$/i.test(String(l[cab.findIndex((c) => /id da loja/.test(c))] ?? "").trim())).map((l) => Object.fromEntries(pos.map(([k, p]) => [k, l[p]])));
}
// Aceita número puro ou texto em formato brasileiro ("R$ 144.889,50").
const num = (v: unknown) => { if (typeof v === "number") return v; const s = String(v ?? "").replace(/[^\d,.-]/g, ""); const n = s === "" ? NaN : Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s); if (Number.isNaN(n)) throw new ErroDoArquivo(`Número inválido: "${v}".`); return n; };
const mesDe = (v: unknown) => {
  if (typeof v === "number") return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 7);   // data do Excel ou do Sheets
  const s = String(v ?? "").trim(), m = s.match(/^(20\d{2})-(\d{2})/) ?? s.match(/^(\d{2})\/(20\d{2})$/)?.map((x, i, t) => [x, t[2], t[1]][i]);
  if (!m) throw new ErroDoArquivo(`Mês inválido: "${s}".`);
  return `${m[1]}-${m[2]}`;
};
async function gravarIndicadores(db: Banco, linhas: Linha[], lojas: Set<string>) {
  const novos = comoTabela(linhas, { loja: /id da loja/, mes: /^mes/, faturamento: /faturamento/, ticket: /ticket/, clientes: /clientes/, nps: /nps/ })
    .map((l) => ({ loja: String(l.loja).trim().toUpperCase(), mes: mesDe(l.mes), faturamento: num(l.faturamento), ticket: Math.round(num(l.ticket) * 100) / 100, clientes: Math.round(num(l.clientes)), nps: Math.round(num(l.nps)) }))
    .filter((l) => lojas.has(l.loja));
  const antes = new Map((await ok(db.from("indicadores").select("*").limit(10000))).map((x: Record<string, unknown>) => [`${x.loja}|${x.mes}`, x]));
  const mudou = novos.filter((x) => { const a = antes.get(`${x.loja}|${x.mes}`) as Record<string, unknown> | undefined; return !a || Object.entries(x).some(([k, v]) => String(typeof v === "number" ? Number(a[k]) : a[k]) !== String(v)); });
  if (mudou.length) await ok(db.from("indicadores").upsert(mudou));
  return mudou.length;
}
async function gravarLojas(db: Banco, linhas: Linha[], lojas: Set<string>) {
  const l = comoTabela(linhas, { id: /id da loja/, nome: /bairro|nome/, franqueado: /franqueado/, formato: /formato/, consultor: /consultor/, situacao: /status|situacao/ })
    .map((x) => ({ id: String(x.id).trim().toUpperCase(), nome: limpo(x.nome), franqueado: limpo(x.franqueado), formato: limpo(x.formato).replace("de rua", "de Rua"), consultor: limpo(x.consultor), reforma: semAcento(String(x.situacao ?? "")) !== "ativa" }));
  // Loja nova precisa de ponto no mapa do site, então não entra sozinha.
  const antes = new Map((await ok(db.from("lojas").select("*"))).map((x: Record<string, unknown>) => [x.id, x]));
  const mudou = l.filter((x) => lojas.has(x.id) && Object.entries(x).some(([k, v]) => (antes.get(x.id) as Record<string, unknown>)[k] !== v));
  if (mudou.length) await ok(db.from("lojas").upsert(mudou));
  return mudou.length;
}

/* ------------------------------------------------------------ Preenche a planilha do Drive */
async function preencherPlanilha(db: Banco, g: Google, arquivos: Arquivo[]) {
  // A planilha de saída é a Planilha Google da pasta com "Auditorias" no nome.
  const alvo = arquivos.find((f) => f.mimeType === PLANILHA && /auditorias/.test(semAcento(f.name)));
  if (!alvo) return "Crie na pasta uma Planilha Google com \"Auditorias\" no nome para o bot preencher.";
  const [auds, lojas] = await Promise.all([ok(db.from("auditorias").select("*").order("mes", { ascending: false }).order("loja").limit(5000)), ok(db.from("lojas").select("*"))]);
  const L = new Map(lojas.map((l: { id: string }) => [l.id, l])), origem: Record<string, string> = { base: "Base inicial", bot: "PDF no Drive", portal: "Portal" };
  const hora = (s: string | null) => s ? new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
  // deno-lint-ignore no-explicit-any
  const linhas = auds.map((a: any) => { const l = L.get(a.loja) as any; return [a.loja, l.nome, l.franqueado, a.mes, a.consultor, ...CRITERIOS.map(([c]) => Number(a[c])), Number(a.nota), a.nota >= 7.5 ? "Conforme" : a.nota >= 6 ? "Atenção" : "Crítico", a.prioridade, a.observacoes, origem[a.origem], hora(a.registrado_em)]; });
  const valores = [["ID da loja", "Loja", "Franqueado", "Mês", "Consultor", ...CRITERIOS.map((c) => c[1]), "Nota final", "Status", "Prioridade", "Observações", "Origem", "Registrada em"], ...linhas];
  const resumo = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(alvo.id + JSON.stringify(valores))));
  const marca = [...resumo].map((x) => x.toString(16).padStart(2, "0")).join("");
  if (await ok(db.rpc("bot_estado", { p_chave: "planilha" })) === marca) return null;   // nada mudou desde a última escrita

  const base = `https://sheets.googleapis.com/v4/spreadsheets/${alvo.id}`, post = (u: string, c: unknown, method = "POST") => g(base + u, { method, body: JSON.stringify(c) });
  const abas = (await (await g(`${base}?fields=sheets.properties(title)`)).json()).sheets.map((s: { properties: { title: string } }) => s.properties.title);
  if (!abas.includes(ABA)) await post(":batchUpdate", { requests: [{ addSheet: { properties: { title: ABA, gridProperties: { frozenRowCount: 1 } } } }] });
  const faixa = encodeURIComponent(`'${ABA}'`);
  await post(`/values/${faixa}:clear`, {});
  await post(`/values/${encodeURIComponent(`'${ABA}'!A1`)}?valueInputOption=RAW`, { values: valores }, "PUT");
  await ok(db.rpc("bot_estado", { p_chave: "planilha", p_valor: marca }));
  return null;
}

/* ------------------------------------------------------------ Uma leitura do Drive */
async function lerDrive(db: Banco) {
  const { id } = await ok(db.from("bot_execucoes").insert({}).select("id").single());
  let lidos = 0, novidades = 0;
  const avisos: string[] = [];
  const fechar = (situacao: string) => ok(db.from("bot_execucoes").update({ fim: new Date().toISOString(), situacao, lidos, novidades, mensagem: avisos.join(" ").slice(0, 1000) || null }).eq("id", id));
  try {
    const g = google(await tokenGoogle()), arquivos = await listar(g, env("DRIVE_PASTA_ID").replace(/^.*\/folders\//, "").replace(/[?/].*$/, ""));
    const lojas = new Set<string>((await ok(db.from("lojas").select("id"))).map((l: { id: string }) => l.id));
    const vistos = new Map((await ok(db.from("arquivos_drive").select("id,modificado").limit(10000))).map((a: { id: string; modificado: string }) => [a.id, Date.parse(a.modificado)]));
    const interessa = (f: Arquivo) => {
      const n = semAcento(f.name);
      if ((f.mimeType === PDF || f.mimeType === DOC) && /^aud_/.test(n)) return "auditoria";
      if (f.mimeType === XLSX || f.mimeType === PLANILHA) return /indicadores/.test(n) ? "indicadores" : /base.*lojas/.test(n) ? "lojas" : null;
      return null;
    };
    // Do mais antigo para o mais novo: se houver dois relatórios da mesma loja e mês, vale o último.
    const fila = arquivos.filter((f) => interessa(f) && vistos.get(f.id) !== Date.parse(f.modifiedTime)).sort((a, b) => a.modifiedTime.localeCompare(b.modifiedTime));
    for (const f of fila.slice(0, POR_VEZ)) {
      const tipo = interessa(f);
      let resultado = "", erro: string | null = null;
      try {
        if (tipo === "auditoria") {
          const texto = f.mimeType === DOC ? await (await g(`https://www.googleapis.com/drive/v3/files/${f.id}/export?mimeType=text/plain`)).text()
            : await (async () => { const b = await baixar(g, f); try { return (await extractText(await getDocumentProxy(b), { mergePages: true })).text; } catch { throw new ErroDoArquivo("Não consegui abrir o PDF."); } })();
          const a = lerAuditoria(texto), nova = await gravarAuditoria(db, a, f, lojas);
          resultado = `${a.loja}, ${a.mes}, nota ${a.nota}${nova ? "" : " (sem mudança)"}`;
          if (nova) novidades++;
        } else {
          const linhas = await linhasDe(g, f), n = tipo === "indicadores" ? await gravarIndicadores(db, linhas, lojas) : await gravarLojas(db, linhas, lojas);
          resultado = `${n} linhas atualizadas`;
          novidades += n;
        }
      } catch (e) {
        if (!(e instanceof ErroDoArquivo)) throw e;   // falha de rede ou do banco: tenta de novo na próxima leitura
        resultado = "não lido"; erro = e.message;
        avisos.push(`${f.name}: ${e.message}`);
      }
      await ok(db.from("arquivos_drive").upsert({ id: f.id, nome: f.name, modificado: f.modifiedTime, resultado, erro, lido_em: new Date().toISOString() }));
      lidos++;
    }
    // Arquivo com problema que saiu da pasta deixa de aparecer no aviso da franquia.
    const naPasta = new Set(arquivos.map((f) => f.id));
    for (const a of await ok(db.from("arquivos_drive").select("id").not("erro", "is", null))) if (!naPasta.has(a.id)) await ok(db.from("arquivos_drive").delete().eq("id", a.id));
    if (fila.length > POR_VEZ) avisos.push(`Faltam ${fila.length - POR_VEZ} arquivos para a próxima leitura.`);
    const p = await preencherPlanilha(db, g, arquivos);
    if (p) avisos.push(p);
    await fechar("ok");
    return { situacao: "ok", arquivos: arquivos.length, lidos, novidades, avisos };
  } catch (e) {
    avisos.push((e as Error).message);
    await fechar("falhou");
    throw e;
  }
}

/* ------------------------------------------------------------ Cria as contas de acesso (uma vez) */
const DOMINIO = "contas.portalgraodourado.com.br";   // o mesmo de src/entrada.js; nenhum e-mail é enviado
export const loginDe = (nome: string) => semAcento(nome).replace(/[^a-z ]/g, "").replace(/ +/g, ".");
async function criarContas(db: Banco) {
  const senha = env("CONTAS_SENHA");
  if (senha.length < 8) throw new Error("CONTAS_SENHA precisa de pelo menos 8 caracteres.");
  const lojas = await ok(db.from("lojas").select("franqueado,consultor")), unicos = (k: string) => [...new Set<string>(lojas.map((l: Record<string, string>) => l[k]))];
  const pessoas = [{ papel: "franquia", nome: "Grão Dourado e Prisma", login: "franquia" }, ...unicos("franqueado").map((nome) => ({ papel: "franqueado", nome, login: loginDe(nome) })), ...unicos("consultor").map((nome) => ({ papel: "consultor", nome, login: loginDe(nome) }))];
  const contas = new Map<string, string>();
  for (let page = 1; ; page++) { const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 }); if (error) throw new Error(error.message); data.users.forEach((u: { email: string; id: string }) => contas.set(u.email, u.id)); if (data.users.length < 200) break; }
  let criadas = 0;
  for (const p of pessoas) {
    const email = `${p.login}@${DOMINIO}`;
    let id = contas.get(email);
    if (!id) { const { data, error } = await db.auth.admin.createUser({ email, password: senha, email_confirm: true }); if (error) throw new Error(`${p.login}: ${error.message}`); id = data.user.id; criadas++; }
    await ok(db.from("perfis").upsert({ usuario: id, papel: p.papel, nome: p.nome }));
  }
  return { criadas, total: pessoas.length, logins: pessoas.map((p) => p.login) };
}

/* ------------------------------------------------------------ Entrada da função */
const iguais = (a: string, b: string) => { const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b); let d = x.length ^ y.length; for (let i = 0; i < x.length; i++) d |= x[i] ^ (y[i % y.length] ?? 0); return d === 0; };
export async function atender(req: Request) {
  const responder = (c: unknown, status = 200) => new Response(JSON.stringify(c), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });
  const segredo = Deno.env.get("BOT_SEGREDO") ?? "";
  if (segredo.length < 16) return responder({ erro: "Defina o segredo BOT_SEGREDO, com 16 caracteres ou mais." }, 500);
  if (req.method !== "POST" || !iguais(req.headers.get("x-bot-segredo") ?? "", segredo)) return responder({ erro: "Não autorizado." }, 401);
  const { acao = "ler_drive" } = await req.json().catch(() => ({}));
  try {
    const db = banco();
    if (acao === "criar_contas") return responder(await criarContas(db));
    if (acao === "ler_drive") return responder(await lerDrive(db));
    return responder({ erro: "Ação desconhecida." }, 400);
  } catch (e) {
    console.error(e);
    return responder({ erro: (e as Error).message }, 500);
  }
}
if (!Deno.env.get("BOT_TESTE")) Deno.serve(atender);
