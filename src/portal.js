/* ============================================================
   1. DADOS INICIAIS
   ============================================================ */
const CRITERIOS = ["Higiene e limpeza", "Atendimento", "Padrão de produto", "Gestão de estoque", "Fachada e vitrine", "Uniforme e equipe"];
const CARGOS = {
  "Rita Campos": "Consultora de Operações", "Marcos Lima": "Consultor de Operações", "Juliana Sá": "Consultora de Operações",
  "Pedro Araújo": "Consultor de Operações", "Lúcia Fernandes": "Consultora de Operações", "André Pires": "Consultor de Operações"
};
const CONSULTORES = Object.keys(CARGOS);

// Chegam do banco depois do login, só com as lojas do perfil (veja entrada.js)
const { TODAS_LOJAS, INDICADORES, AUDITORIAS_INICIAIS } = window.DADOS;

// Contornos e pontos do mapa: mapa.js

const PDF_ORIGINAL = {};   // no ar, todo relatório é montado a partir do banco

// Versão no ar: window.NUVEM liga o portal ao Supabase. No arquivo único ela não existe e tudo fica no navegador.
const NUVEM = window.NUVEM || null;
// Meses com indicadores na rede. No ar, vêm das médias prontas: a loja em reforma parou antes das outras.
const MESES_IND = NUVEM && NUVEM.rede() ? Object.entries(NUVEM.rede().meses).filter(([, v]) => v.fat != null).map(([m]) => m).sort() : [...new Set(INDICADORES.map(i => i[1]))].sort();
// Mês em aberto: o seguinte ao último com indicadores.
const MES_NOVA_VISTORIA = (u => u.slice(5) === "12" ? `${+u.slice(0, 4) + 1}-01` : `${u.slice(0, 5)}${String(+u.slice(5) + 1).padStart(2, "0")}`)(MESES_IND.at(-1));
const CHAVE = "prisma-portal-consultor-v2";
const CHAVE_PERFIL = "prisma-portal-perfil";

/* ============================================================
   2. UTILITÁRIOS
   ============================================================ */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const semAcento = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const media = a => a.reduce((x, y) => x + y, 0) / a.length;
const arred1 = v => Math.round((v + Number.EPSILON) * 10) / 10;

const fDec = (v, d = 1) => v.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
const fSinal = (v, d = 1) => v.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d, signDisplay: "exceptZero" });
const fReais = (v, d = 0) => "R$ " + fDec(v, d);
const fPct = v => fSinal(v) + "%";

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const mesNome = m => MESES[+m.slice(5) - 1];
const mesCurto = m => mesNome(m) + "/" + m.slice(2, 4);
const mesLongo = m => { const n = mesNome(m); return n[0].toUpperCase() + n.slice(1) + "/" + m.slice(0, 4); };

const statusDe = n => n >= 7.5 ? "Conforme" : n >= 6 ? "Atenção" : "Crítico";
const ESTILO = {
  "Conforme": { selo: "bg-ok-bg text-ok", texto: "text-ok", cor: "#1B7A4B", icone: "circle-check" },
  "Atenção": { selo: "bg-warn-bg text-warn", texto: "text-warn", cor: "#E5A823", icone: "triangle-alert" },
  "Crítico": { selo: "bg-bad-bg text-bad", texto: "text-bad", cor: "#C2362B", icone: "octagon-alert" }
};
const selo = s => `<span class="selo ${ESTILO[s].selo}"><i data-lucide="${ESTILO[s].icone}" class="ic-s"></i>${s}</span>`;
const corNota = n => n >= 7.5 ? "#2B5C9E" : n >= 6 ? "#E5A823" : "#C2362B";
const notaDosCriterios = notas => Math.round(notas.reduce((s, n) => s + Math.round(n * 10), 0) / 6) / 10;
const icones = () => { if (window.lucide) lucide.createIcons(); };
const loja = id => TODAS_LOJAS.find(l => l.id === id);
const carteiraDe = nome => TODAS_LOJAS.filter(l => l.consultor === nome);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const rotuloLoja = id => id + " " + loja(id).nome;

/* ============================================================
   3. ESTADO E PERSISTÊNCIA
   ============================================================ */
let todasAuditorias = [];   // tudo o que está salvo, de todos os consultores
let auditorias = [];        // só as do perfil aberto: é o que as telas leem
let LOJAS = [];             // lojas que o perfil aberto pode ver
let perfil = null;           // nome do consultor, quando a visão é a dele
let novaId = null;

const idDe = a => a.loja + "|" + a.mes;
const copiaInicial = () => AUDITORIAS_INICIAIS.map(a => ({ ...a, notas: [...a.notas], registro: 0 }));

function carregar() {
  if (NUVEM) { todasAuditorias = NUVEM.auditorias(); return; }
  try {
    const d = JSON.parse(localStorage.getItem(CHAVE));
    const ok = Array.isArray(d) && d.length && d.every(a => loja(a.loja) && /^\d{4}-\d{2}$/.test(a.mes) && Array.isArray(a.notas) && a.notas.length === 6 && typeof a.nota === "number");
    // As auditorias da base vêm sempre do arquivo, para valer qualquer correção nos dados; do navegador, só as registradas no portal.
    const doPortal = ok ? d.filter(a => a.registro) : [], novas = new Set(doPortal.map(idDe));
    todasAuditorias = [...copiaInicial().filter(a => !novas.has(idDe(a))), ...doPortal];
  } catch (e) { todasAuditorias = copiaInicial(); }
}
const daCarteira = a => LOJAS.some(l => l.id === a.loja);
function salvar() {
  todasAuditorias = [...todasAuditorias.filter(a => !daCarteira(a)), ...auditorias];
  if (NUVEM) return;   // no ar, cada auditoria é gravada no banco em submeter()
  try { localStorage.setItem(CHAVE, JSON.stringify(todasAuditorias)); }
  catch (e) { $("#rodape-salvo").textContent = "Este navegador bloqueou o armazenamento local: as vistorias somem ao fechar a página."; }
}

/* ============================================================
   4. CÁLCULOS
   ============================================================ */
const auditoriasDe = id => auditorias.filter(a => a.loja === id).sort((a, b) => a.mes.localeCompare(b.mes));
const ultima = id => auditoriasDe(id).at(-1);
const penultima = id => auditoriasDe(id).at(-2);

// Quedas seguidas: conta, a partir da última vistoria para trás, quantas vezes a nota caiu sem interrupção.
function quedas(id) {
  const s = auditoriasDe(id);
  let n = 0;
  for (let i = s.length - 1; i > 0 && s[i].nota < s[i - 1].nota; i--) n++;
  const seq = s.slice(s.length - 1 - n);
  return { id, n, seq, variacao: arred1(seq.at(-1).nota - seq[0].nota) };
}

let MES_IND = MESES_IND.at(-1);   // último mês fechado; a visão da rede troca por um mês anterior quando a pessoa escolhe
// Loja em dia: tem vistoria no último mês fechado ou depois. Loja parada (em reforma) fica fora das médias e alertas atuais.
const emDia = () => LOJAS.filter(l => ultima(l.id).mes >= MES_IND);
const mesAnterior = m => MESES_IND[MESES_IND.indexOf(m) - 1];

// Indicadores de uma loja, ou da carteira somada quando id = "".
function indicador(id, mes) {
  const l = INDICADORES.filter(i => i[1] === mes && (id ? i[0] === id : LOJAS.some(x => x.id === i[0])));
  if (!l.length) return null;
  const fat = l.reduce((s, i) => s + i[2], 0), cli = l.reduce((s, i) => s + i[4], 0);
  return { fat, ticket: id ? l[0][3] : fat / cli, nps: media(l.map(i => i[5])) };
}
const temDado = (id, mes) => INDICADORES.some(i => i[0] === id && i[1] === mes);
const ultimoMes = id => id ? MESES_IND.filter(m => m <= MES_IND && temDado(id, m)).at(-1) : MES_IND;
// Variação sobre o mês anterior. Na carteira, compara só as lojas com dados nos dois meses.
function mom(id, mes) {
  const ant = mesAnterior(mes);
  if (!ant) return null;
  const ids = (id ? [id] : LOJAS.map(l => l.id)).filter(x => temDado(x, mes) && temDado(x, ant));
  if (!ids.length) return null;
  const soma = m => ids.reduce((s, x) => s + indicador(x, m).fat, 0);
  return (soma(mes) / soma(ant) - 1) * 100;
}
// Nota em um mês. No mês ainda aberto, loja sem vistoria entra com a última nota conhecida.
function notaEm(id, mes) {
  if (id) { const a = auditorias.find(x => x.loja === id && x.mes === mes); return a ? a.nota : null; }
  const v = LOJAS.map(l => notaEm(l.id, mes) ?? (mes > MES_IND && ultima(l.id).mes >= MES_IND ? ultima(l.id).nota : null)).filter(x => x != null);
  return v.length ? media(v) : null;
}
const mesesNota = () => [...new Set([...MESES_IND, ...auditorias.map(a => a.mes)])].sort();

const KPIS = {
  fat: { nome: "Faturamento (R$)", curto: "Faturamento", f: v => fReais(v), eixo: v => v === 0 ? "R$ 0" : v >= 1e6 ? "R$ " + fDec(v / 1e6, v % 1e6 ? 1 : 0) + " mi" : "R$ " + fDec(v / 1000, 0) + " mil", valor: (id, m) => indicador(id, m)?.fat ?? null },
  mom: { nome: "Crescimento MoM (%)", curto: "Crescimento MoM", f: fPct, eixo: v => fDec(v, 0) + "%", valor: mom },
  nota: { nome: "Nota de Auditoria", curto: "Nota de auditoria", f: v => fDec(v), eixo: v => fDec(v, 1), valor: notaEm },
  ticket: { nome: "Ticket Médio (R$)", curto: "Ticket médio", f: v => fReais(v, 2), eixo: v => fReais(v, 0), valor: (id, m) => indicador(id, m)?.ticket ?? null },
  nps: { nome: "NPS", curto: "NPS", f: v => fDec(v, 0), eixo: v => fDec(v, 0), valor: (id, m) => indicador(id, m)?.nps ?? null }
};

/* ============================================================
   5. ABA 1: ÚLTIMAS AUDITORIAS
   ============================================================ */
function renderResumo() {
  const ult = emDia().map(l => ultima(l.id)), paradas = LOJAS.length - ult.length;
  const c = { "Conforme": 0, "Atenção": 0, "Crítico": 0 };
  ult.forEach(a => c[statusDe(a.nota)]++);
  const geral = media(ult.map(a => a.nota));
  const faixa = Object.entries(c).filter(([, n]) => n).map(([s, n]) =>
    `<span class="h-3 first:rounded-l-full last:rounded-r-full" style="flex:${n};background:${ESTILO[s].cor}"></span>`).join("");
  $("#resumo").innerHTML = `
    <div class="p-4 sm:px-6 sm:py-5 border-r border-line">
      <p class="text-sm text-mute">Lojas na carteira</p>
      <p class="text-4xl font-bold text-navy-900 mt-1">${LOJAS.length}</p>
      ${paradas ? `<p class="text-sm text-mute mt-1">${paradas} em reforma</p>` : ""}
    </div>
    <div class="p-4 sm:px-6 sm:py-5 lg:border-r border-line">
      <p class="text-sm text-mute">Nota média geral</p>
      <p class="text-4xl font-bold text-navy-900 mt-1">${fDec(geral)}<span class="text-lg font-medium text-mute"> de 10</span></p>
    </div>
    <div class="col-span-2 lg:col-span-1 p-4 sm:px-6 sm:py-5 border-t lg:border-t-0 border-line">
      <div class="flex flex-wrap justify-between gap-x-6 gap-y-1">
        <p><span class="text-2xl font-bold text-ok">${c["Conforme"]}</span> <span class="text-[15px]">${c["Conforme"] === 1 ? "loja conforme" : "lojas conformes"}</span></p>
        <p><span class="text-2xl font-bold text-bad">${c["Atenção"] + c["Crítico"]}</span> <span class="text-[15px]">em atenção ou crítico</span></p>
      </div>
      <div class="flex gap-0.5 mt-2" aria-hidden="true">${faixa}</div>
      <p class="text-sm text-mute mt-2">${c["Conforme"]} Conforme, ${c["Atenção"]} Atenção, ${c["Crítico"]} Crítico${paradas ? ". Loja em reforma não entra na conta" : ""}</p>
    </div>`;
}

function variacaoTexto(d, unidade = "", casas = 1) {
  if (unidade === " pts" && Math.abs(d) === 1) unidade = " pt";
  if (d === 0) return `<span class="inline-flex items-center gap-1 text-mute"><i data-lucide="minus" class="ic-s"></i>estável</span>`;
  return `<span class="inline-flex items-center gap-1 font-semibold ${d > 0 ? "text-ok" : "text-bad"}"><i data-lucide="${d > 0 ? "arrow-up" : "arrow-down"}" class="ic-s"></i>${fSinal(d, casas)}${unidade}</span>`;
}

function cartao(l) {
  const a = ultima(l.id), ant = penultima(l.id), st = statusDe(a.nota), q = quedas(l.id).n;
  const oficial = a.nota !== notaDosCriterios(a.notas);
  return `<article class="painel p-5 flex flex-col" data-card="${l.id}" style="scroll-margin-top:calc(var(--topo, 64px) + 16px)">
    <div class="flex items-start justify-between gap-4">
      <div class="min-w-0">
        <p class="text-sm font-medium text-gold-600">${l.id}</p>
        <h2 class="text-xl font-bold text-navy-900 leading-tight">${esc(l.nome)}</h2>
        <p class="text-[15px] mt-1.5">${esc(l.franqueado)}</p>
        <p class="text-sm text-mute">${l.formato}, ${mesLongo(a.mes)}</p>
      </div>
      <div class="text-right shrink-0">
        <p class="text-5xl font-bold leading-none ${ESTILO[st].texto}" style="font-stretch:110%">${fDec(a.nota)}</p>
        <div class="mt-2">${selo(st)}</div>
      </div>
    </div>
    ${l.reforma ? `<p class="mt-3 text-sm flex items-center gap-1.5 font-medium text-warn"><i data-lucide="hammer" class="ic-s"></i>Em reforma${a.mes < MES_IND ? `, sem vistoria desde ${mesNome(a.mes)}` : ""}</p>` : ""}
    <p class="mt-3 text-sm flex flex-wrap gap-x-2 text-mute">${ant ? variacaoTexto(arred1(a.nota - ant.nota)) + `<span>em relação a ${mesNome(ant.mes)}${q >= 2 ? `, ${q}ª queda seguida` : ""}</span>` : "Primeira vistoria"}</p>
    <ul class="mt-4 space-y-2">${CRITERIOS.map((c, i) => `
      <li class="grid grid-cols-[132px_1fr_32px] items-center gap-3 text-sm">
        <span>${c}</span>
        <span class="h-2 rounded-full bg-navy-100 overflow-hidden"><span class="block h-full rounded-full" style="width:${a.notas[i] * 10}%;background:${corNota(a.notas[i])}"></span></span>
        <span class="num text-right font-semibold">${fDec(a.notas[i])}</span>
      </li>`).join("")}
    </ul>
    ${oficial ? `<p class="mt-3 text-[13px] text-mute">Nota final conforme o relatório em PDF. A média simples dos critérios é ${fDec(notaDosCriterios(a.notas))}.</p>` : ""}
    <div class="mt-4 rounded-md bg-ice px-3.5 py-3 grow">
      <p class="text-sm font-semibold flex justify-between gap-2">Observações e plano de ação<span class="font-medium text-mute whitespace-nowrap">Prioridade ${a.prioridade.toLowerCase()}</span></p>
      <p class="text-[15px] leading-relaxed mt-1 break-words">${esc(a.obs)}</p>
    </div>
    <dl class="mt-4 text-sm grid grid-cols-[auto_1fr] gap-x-4 gap-y-1"><dt class="text-mute">Próxima visita</dt><dd class="text-right font-semibold">${textoProxima(l.id)}</dd><dt class="text-mute">Última visita</dt><dd class="text-right font-semibold">${fDia(ultimaVisita(l.id))}</dd><dt class="text-mute">Plano de ação resolvido</dt><dd class="text-right font-semibold">${textoPlano(l.id)}</dd></dl>
    <h3 class="text-sm font-semibold mt-4 pt-3 border-t border-line mb-2">Últimas atualizações</h3>${listaAtualizacoes(l.id)}
    <div class="mt-3 flex flex-wrap justify-between text-sm -ml-2.5">
      <button data-plano="${l.id}" class="${btnLeve}"><i data-lucide="list-checks" class="ic-s"></i>Ver plano</button>
      <button data-vistoriar="${l.id}" class="inline-flex items-center gap-1.5 h-9 px-2 -mr-2 rounded-md font-semibold text-navy-700 hover:bg-navy-100"><i data-lucide="clipboard-pen" class="ic-s"></i>Nova vistoria</button>
    </div>
  </article>`;
}

function renderCards() {
  const b = semAcento($("#f-busca").value.trim()), s = $("#f-status").value, f = $("#f-formato").value;
  const lista = LOJAS.filter(l =>
    (!b || semAcento(`${l.id} ${l.nome} ${l.franqueado}`).includes(b)) &&
    (!s || statusDe(ultima(l.id).nota) === s) && (!f || l.formato === f));
  $("#f-limpar").hidden = !(b || s || f);
  $("#f-contagem").textContent = lista.length === LOJAS.length ? `${LOJAS.length} lojas` : `${lista.length} de ${LOJAS.length} lojas`;
  $("#cards").innerHTML = lista.length ? lista.map(cartao).join("")
    : `<div class="painel p-8 text-center md:col-span-2 xl:col-span-3"><p class="font-semibold">Nenhuma loja com esses filtros</p><p class="text-mute mt-1">Mude a busca ou limpe os filtros para ver a carteira completa.</p></div>`;
  icones();
}

/* ============================================================
   6. ABA 2: FORMULÁRIO
   ============================================================ */
const form = { notas: [0, 0, 0, 0, 0, 0] };
let recemSalva = null;

// Última vistoria anterior ao mês escolhido: base de comparação do formulário.
const baseForm = () => auditoriasDe($("#v-loja").value).filter(a => a.mes < $("#v-mes").value).at(-1);

// O que cada prioridade quer dizer. Mesma régua do status: 7,5 conforme, 6,0 atenção.
const PRIORIDADES = {
  Baixa: { regra: "nota 7,5 ou mais", texto: "ajustes de rotina; a loja está conforme e o ponto é conferido na próxima visita.", ex: "Ex.: contar o estoque no fim do dia; responsável: gerente; conferir na próxima visita" },
  Média: { regra: "nota de 6,0 a 7,4", texto: "a loja está em atenção; o franqueado envia o plano de ação em até 15 dias.", ex: "Ex.: porções fora do padrão; usar a balança em todos os preparos; responsável: padeiro; prazo: 15 dias" },
  Alta: { regra: "nota abaixo de 6,0 ou risco ao cliente", texto: "a loja está crítica; o problema pede ação imediata e visita de retorno.", ex: "Ex.: área de preparo sem limpeza; refazer o checklist hoje; responsável: gerente; visita de retorno em 7 dias" }
};
const prioridadeSugerida = n => n < 6 ? "Alta" : n < 7.5 ? "Média" : "Baixa";
function ajudaPrioridade() {
  const p = $("input[name=prioridade]:checked").value, P = PRIORIDADES[p], n = notaDosCriterios(form.notas), sug = prioridadeSugerida(n);
  $("#v-prio-ajuda").innerHTML = `<b>${p}</b> (${P.regra}): ${P.texto}${p !== sug ? ` <span class="text-warn font-medium">Pela nota prevista, ${fDec(n)}, a sugestão é ${sug.toLowerCase()}.</span>` : ""}`;
  $("#v-obs").placeholder = P.ex;
}
function montarForm() {
  $("#v-mes").innerHTML = [MES_NOVA_VISTORIA, ...[...MESES_IND].reverse()].map(m => `<option value="${m}">${mesLongo(m)}</option>`).join("");
  $("#v-prioridade").innerHTML = ["Baixa", "Média", "Alta"].map(p => `
    <label class="cursor-pointer"><input type="radio" name="prioridade" value="${p}" class="peer sr-only" ${p === "Média" ? "checked" : ""}>
    <span class="inline-flex items-center h-10 px-5 rounded-md border border-[#8A99AE] bg-white text-[15px] font-medium peer-checked:bg-navy-900 peer-checked:text-white peer-checked:border-navy-900 peer-focus-visible:outline-3 peer-focus-visible:outline-gold-500 peer-focus-visible:outline-offset-2">${p}</span></label>`).join("");
  $("#v-prioridade").addEventListener("change", ajudaPrioridade);
  $("#v-criterios").innerHTML = CRITERIOS.map((c, i) => `
    <div data-crit="${i}">
      <div class="flex items-center justify-between gap-3">
        <label for="c-${i}" class="text-[15px] font-medium">${c}</label>
        <input id="n-${i}" type="text" inputmode="decimal" aria-label="Nota de ${c}" class="num w-16 h-9 rounded-md border border-[#8A99AE] text-center font-semibold">
      </div>
      <div class="slider mt-1"><span class="marca"></span><input id="c-${i}" type="range" min="0" max="10" step="0.1"></div>
      <p class="text-[13px] text-mute h-5" data-dif></p>
    </div>`).join("");
  CRITERIOS.forEach((_, i) => {
    $(`#c-${i}`).addEventListener("input", e => definirNota(i, +e.target.value));
    const n = $(`#n-${i}`);
    n.addEventListener("input", () => {
      const v = parseFloat(n.value.replace(",", "."));
      if (!isNaN(v) && v >= 0 && v <= 10) definirNota(i, v, true);
    });
    n.addEventListener("blur", () => {
      const v = parseFloat(n.value.replace(",", "."));
      definirNota(i, isNaN(v) ? form.notas[i] : Math.min(10, Math.max(0, v)));
    });
    n.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); n.blur(); } });
  });
}

// Lojas em funcionamento ainda sem vistoria no mês aberto, a partir da loja atual.
function pendentes(atual) {
  const i = LOJAS.findIndex(l => l.id === atual) + 1;
  return [...LOJAS.slice(i), ...LOJAS.slice(0, i)].filter(l => !l.reforma && !auditorias.some(a => a.loja === l.id && a.mes === MES_NOVA_VISTORIA));
}

function iniciarForm(id) {
  $("#v-loja").value = id || (pendentes()[0] || LOJAS[0]).id;
  recemSalva = null;
  $("#v-mes").value = MES_NOVA_VISTORIA;
  $("#v-obs").value = "";
  $("#v-obs-erro").hidden = true;
  $('input[name=prioridade][value="Média"]').checked = true;
  carregarBase();
}
function carregarBase() {
  const existente = auditorias.find(a => a.loja === $("#v-loja").value && a.mes === $("#v-mes").value);
  const b = existente || baseForm();
  form.notas = b ? [...b.notas] : [7, 7, 7, 7, 7, 7];
  form.notas.forEach((v, i) => { $(`#c-${i}`).value = v; $(`#n-${i}`).value = fDec(v); });
  renderPrevia();
  renderHistorico();
}
function definirNota(i, v, digitando) {
  form.notas[i] = arred1(v);
  $(`#c-${i}`).value = form.notas[i];
  if (!digitando) $(`#n-${i}`).value = fDec(form.notas[i]);
  renderPrevia();
}

function renderPrevia() {
  const b = baseForm(), nota = notaDosCriterios(form.notas), st = statusDe(nota);
  form.notas.forEach((v, i) => {
    const cx = $(`[data-crit="${i}"]`), sl = cx.querySelector(".slider"), m = cx.querySelector(".marca");
    sl.style.setProperty("--p", `calc(${v / 10} * (100% - 22px) + 11px)`);
    sl.style.setProperty("--cor", corNota(v));
    $(`#c-${i}`).setAttribute("aria-valuetext", fDec(v));
    m.hidden = !b;
    if (b) m.style.setProperty("--ant", b.notas[i] / 10);
    const d = b ? arred1(v - b.notas[i]) : 0;
    cx.querySelector("[data-dif]").textContent = !b ? "" : d === 0 ? `Igual a ${mesNome(b.mes)}` : `${fSinal(d)} em relação a ${mesNome(b.mes)} (${fDec(b.notas[i])})`;
  });
  $("#p-nota").textContent = fDec(nota);
  $("#p-status").innerHTML = selo(st);
  const min = Math.min(...form.notas), fraco = CRITERIOS.filter((_, i) => form.notas[i] === min);
  const linha = (t, v) => `<div class="flex justify-between gap-4"><dt class="text-navy-200">${t}</dt><dd class="font-semibold text-right">${v}</dd></div>`;
  $("#p-detalhe").innerHTML =
    (b ? linha(`Nota de ${mesCurto(b.mes)}`, fDec(b.nota)) + linha("Variação", fSinal(arred1(nota - b.nota))) : "") +
    linha("Critério mais baixo", fraco.length > 2 ? `${fraco.length} critérios (${fDec(min)})` : `${fraco.join(" e ")} (${fDec(min)})`);
  const ex = auditorias.find(a => a.loja === $("#v-loja").value && a.mes === $("#v-mes").value);
  const aviso = $("#v-aviso");
  const salva = ex && idDe(ex) === recemSalva;
  aviso.hidden = !ex || salva;
  $("#h-aviso").hidden = !salva;
  if (salva) {
    const prox = pendentes(ex.loja)[0];
    $("#h-aviso").innerHTML = `<i data-lucide="circle-check" class="ic"></i><span class="grow basis-60">${mesLongo(ex.mes)} registrada com nota ${fDec(ex.nota)}.</span>` +
      (prox ? `<button type="button" data-vistoriar="${prox.id}" class="botao-claro h-10 text-sm">Vistoriar ${rotuloLoja(prox.id)}</button>` : `<span>Todas as lojas em funcionamento já têm vistoria em ${mesLongo(MES_NOVA_VISTORIA)}.</span>`);
  } else if (ex) {
    aviso.className = "mt-4 flex gap-2 rounded-md bg-warn-bg text-warn px-3 py-2.5 text-sm font-medium";
    aviso.innerHTML = `<i data-lucide="triangle-alert" class="ic"></i><span>${rotuloLoja(ex.loja)} já tem vistoria em ${mesLongo(ex.mes)}, com nota ${fDec(ex.nota)}. Ao submeter, a nova substitui a anterior.</span>`;
  }
  const ativas = LOJAS.filter(l => !l.reforma).length;
  ajudaPrioridade();
  $("#v-progresso").textContent = `Registro em nome de ${perfil}. ${ativas - pendentes().length} de ${ativas} lojas em funcionamento já vistoriadas em ${mesLongo(MES_NOVA_VISTORIA)}.`;
  icones();
}

async function submeter(e) {
  e.preventDefault();
  const obs = $("#v-obs").value.trim();
  $("#v-obs-erro").hidden = !!obs;
  $("#v-obs").setAttribute("aria-invalid", String(!obs));
  if (!obs) { $("#v-obs").focus(); return; }
  const a = {
    loja: $("#v-loja").value, mes: $("#v-mes").value, consultor: perfil,
    notas: [...form.notas], nota: notaDosCriterios(form.notas),
    prioridade: $("input[name=prioridade]:checked").value, obs, registro: Date.now(), origem: "portal"
  };
  if (NUVEM) {
    const b = e.submitter || $("#form button:not([type=button])");
    if (b) b.disabled = true;
    try { a.registro = await NUVEM.registrarAuditoria(a); }
    catch (erro) { toast(`A vistoria não foi salva: ${erro.message} O texto continua aqui; tente de novo.`); return; }
    finally { if (b) b.disabled = false; }
  }
  auditorias = auditorias.filter(x => idDe(x) !== idDe(a));
  auditorias.push(a);
  salvar();
  const vis = visitasAbertas(a.loja)[0];
  if (vis && vis.data <= hojeISO()) { vis.feita = hojeISO(); salvarGestao(); }
  novaId = recemSalva = idDe(a);
  $("#v-obs").value = "";
  renderTudo();
  carregarBase();
  novaId = null;
  const topo = $("#bloco-historico").getBoundingClientRect().top + scrollY - $("header").offsetHeight - 16;
  scrollTo({ top: topo, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  const ehUltima = idDe(ultima(a.loja)) === idDe(a);
  toast(`Vistoria registrada: ${rotuloLoja(a.loja)}, ${mesLongo(a.mes)}, nota ${fDec(a.nota)}.`, ehUltima ? { texto: "Ver card", acao: () => verCard(a.loja) } : null);
}

function verCard(id) {
  ["#f-busca", "#f-status", "#f-formato"].forEach(s => $(s).value = "");
  renderCards();
  abrirAba("auditorias");
  const c = $(`[data-card="${id}"]`);
  c.scrollIntoView({ block: "start" });
  destacar(c);
}
function abrirVistoria(id) {
  iniciarForm(id);
  abrirAba("conferencia");
  $("#form-titulo").focus({ preventScroll: true });
}

/* ============================================================
   7. ABA 2: VISTORIAS ANTERIORES DA LOJA E CSV
   ============================================================ */
const COLUNAS = ["Data/Mês", "Loja", "Franqueado", "Consultor", ...CRITERIOS, "Nota final", "Status", "Pontos de atenção / Plano de ação"];

function renderHistorico() {
  const id = $("#v-loja").value, l = auditoriasDe(id).reverse();
  const faixa = n => n < 6 ? "ruim" : n < 7.5 ? "baixa" : "";
  $("#h-titulo").textContent = `Vistorias anteriores de ${rotuloLoja(id)}`;
  $("#h-contagem").textContent = `${plural(l.length, "vistoria", "vistorias")}. Franqueado: ${loja(id).franqueado}`;
  $("#h-head").innerHTML = `<tr><th scope="col" style="min-width:96px">Mês</th>${CRITERIOS.map(c => `<th scope="col" style="min-width:84px;text-align:right">${c}</th>`).join("")}<th scope="col" style="min-width:60px;text-align:right">Nota final</th><th scope="col">Status</th><th scope="col" style="min-width:300px">Pontos de atenção e plano de ação</th></tr>`;
  $("#h-body").innerHTML = l.map(a => `
    <tr class="${idDe(a) === novaId ? "nova" : ""}">
      <td class="font-semibold whitespace-nowrap">${mesLongo(a.mes)}</td>
      ${a.notas.map(n => `<td class="num text-right ${faixa(n)}">${fDec(n)}</td>`).join("")}
      <td class="num text-right font-bold">${fDec(a.nota)}</td>
      <td>${selo(statusDe(a.nota))}</td>
      <td class="break-words"><span class="font-semibold">Prioridade ${a.prioridade.toLowerCase()}.</span> ${esc(a.obs)}</td>
    </tr>`).join("");
  icones();
}

function exportarCSV() {
  const l = [...auditorias].sort((x, y) => y.mes.localeCompare(x.mes) || x.loja.localeCompare(y.loja));
  const cab = [...COLUNAS.slice(0, -1), "Prioridade", COLUNAS.at(-1)];
  baixarCSV([cab, ...l.map(a => [mesLongo(a.mes), rotuloLoja(a.loja), loja(a.loja).franqueado, a.consultor, ...a.notas.map(n => fDec(n)), fDec(a.nota), statusDe(a.nota), a.prioridade, a.obs])],
    `prisma_vistorias_${semAcento(perfil).replace(/ /g, "_")}.csv`, plural(l.length, "vistoria exportada", "vistorias exportadas"));
}

/* ============================================================
   8. ABA 3: KPIs E GRÁFICOS
   ============================================================ */
const filtro = { loja: "", kpi: "fat" };
const COR = { azul: "#2B5C9E", claro: "#AFC0D8", dourado: "#C4861A", vermelho: "#C2362B", cinza: "#6B7A90", tinta: "#0F1E33", mudo: "#52627A", grade: "#E3E9F1" };
const graficos = {};

// Toda troca de filtro destrói a instância anterior antes de criar outra no mesmo canvas.
function desenhar(canvasId, config) {
  if (!window.Chart) return;
  if (graficos[canvasId]) { graficos[canvasId].destroy(); delete graficos[canvasId]; }
  const cv = document.getElementById(canvasId);
  const solto = Chart.getChart(cv);
  if (solto) solto.destroy();
  graficos[canvasId] = new Chart(cv, config);
}

// Texto com contorno branco, para continuar legível sobre linhas.
function halo(ctx, texto, x, y) {
  ctx.save();
  ctx.setLineDash([]); ctx.lineJoin = "round"; ctx.lineWidth = 5; ctx.strokeStyle = "#fff";
  ctx.strokeText(texto, x, y);
  ctx.restore();
  ctx.fillText(texto, x, y);
}
// Procura, acima ou abaixo da linha de referência, o trecho mais distante das séries.
function vagaLivre(ch, y, larg) {
  const a = ch.chartArea, series = ch.data.datasets.map((_, i) => ch.getDatasetMeta(i).data.filter(p => !p.skip));
  const alturaEm = (pts, x) => {
    for (let i = 1; i < pts.length; i++) if (x <= pts[i].x) { const p = pts[i - 1], q = pts[i]; return p.y + (q.y - p.y) * (x - p.x) / (q.x - p.x); }
    return pts.at(-1).y;
  };
  let melhor = { d: -1 };
  for (let k = 0; k <= 12; k++) for (const dy of [-12, 12]) {
    const x = a.left + 6 + (a.right - a.left - larg - 12) * k / 12;
    let d = Infinity;
    for (const s of series) for (let j = 0; s.length && j <= 6; j++) d = Math.min(d, Math.abs(alturaEm(s, x + larg * j / 6) - (y + dy)));
    if (d > melhor.d + 1) melhor = { d, x, y: y + dy };
  }
  return melhor;
}
// Linha de referência tracejada com nome e valor.
const linhaRef = {
  id: "linhaRef",
  afterDatasetsDraw(ch, _, o) {
    if (o.valor == null) return;
    const { ctx, chartArea: a } = ch, vert = o.eixo === "x", p = ch.scales[o.eixo].getPixelForValue(o.valor);
    ctx.save();
    ctx.strokeStyle = COR.mudo; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]);
    ctx.beginPath();
    if (vert) { ctx.moveTo(p, a.top); ctx.lineTo(p, a.bottom); } else { ctx.moveTo(a.left, p); ctx.lineTo(a.right, p); }
    ctx.stroke();
    ctx.font = `600 12px ${Chart.defaults.font.family}`; ctx.fillStyle = COR.mudo;
    if (vert) {
      const w = ctx.measureText(o.texto).width / 2;
      ctx.textAlign = "center";
      ctx.fillText(o.texto, Math.min(ch.width - w - 2, Math.max(w + 2, p)), a.top - 8);
    } else {
      const v = vagaLivre(ch, p, ctx.measureText(o.texto).width);
      ctx.textAlign = "left"; ctx.textBaseline = "middle";
      halo(ctx, o.texto, v.x, v.y);
    }
    ctx.restore();
  }
};
// Rótulo de valor na ponta das barras ou nos pontos indicados.
const rotulos = {
  id: "rotulos",
  afterDatasetsDraw(ch, _, o) {
    if (!o.serie) return;
    const { ctx } = ch;
    ctx.save();
    ctx.font = `600 12px ${Chart.defaults.font.family}`; ctx.fillStyle = COR.tinta;
    Object.entries(o.serie).forEach(([ds, f]) => {
      const d = ch.data.datasets[ds].data;
      const vertical = ch.options.indexAxis !== "y" && ch.getDatasetMeta(ds).type === "bar", passo = (ch.chartArea.right - ch.chartArea.left) / d.length;
      const aperta = vertical && d.some((v, i) => v != null && ctx.measureText(f(v, i)).width + 6 > passo), fim = d.findLastIndex(x => x != null);
      ch.getDatasetMeta(ds).data.forEach((el, i) => {
        if (d[i] == null || (aperta && i !== fim)) return;
        const t = f(d[i], i); if (!t) return;
        if (ch.options.indexAxis === "y") {
          const neg = d[i] < 0;
          ctx.textAlign = neg ? "right" : "left"; ctx.textBaseline = "middle";
          halo(ctx, t, el.x + (neg ? -6 : 6), el.y);
        } else {
          ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
          const barraNeg = ch.getDatasetMeta(ds).type === "bar" && d[i] < 0;
          const w = ctx.measureText(t).width / 2;
          halo(ctx, t, Math.min(el.x, ch.width - w - 2), el.y + (barraNeg ? 16 : -10));
        }
      });
    });
    ctx.restore();
  }
};

function padroesGrafico() {
  if (!window.Chart) return;
  Chart.register(linhaRef, rotulos);
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.font.size = 13;
  Chart.defaults.color = COR.mudo;
  Chart.defaults.maintainAspectRatio = false;
  Chart.defaults.animation = false; // troca de filtro imediata, com os rótulos sempre no lugar certo
  Object.assign(Chart.defaults.plugins.tooltip, { backgroundColor: "#081830", padding: 12, cornerRadius: 6, boxPadding: 5, usePointStyle: true, titleFont: { size: 13, weight: 600 }, bodyFont: { size: 13 } });
  Object.assign(Chart.defaults.plugins.legend, { position: "top", align: "start" });
  Object.assign(Chart.defaults.plugins.legend.labels, { usePointStyle: true, boxHeight: 8, color: COR.tinta, padding: 16 });
}

function cardKpi(titulo, valor, detalhe, extra = "") {
  return `<div class="painel p-5"><p class="text-sm text-mute">${titulo}</p>
    <p class="text-[32px] leading-tight font-bold text-navy-900 mt-1">${valor}</p>
    <div class="text-sm text-mute mt-1.5 flex flex-wrap items-center gap-x-2">${detalhe}</div>${extra}</div>`;
}

function renderCardsKpi() {
  const id = filtro.loja, M = ultimoMes(id), at = indicador(id, M), an = indicador(id, mesAnterior(M)), mAnt = mesCurto(mesAnterior(M));
  const ativas = emDia();
  const comMom = LOJAS.filter(l => mom(l.id, MES_IND) != null), cresceu = comMom.filter(l => mom(l.id, MES_IND) > 0).length;
  let nota, dNota, refNota, txtQueda, detQueda;
  if (id) {
    const u = ultima(id), p = penultima(id), q = quedas(id);
    nota = u.nota; dNota = p ? arred1(u.nota - p.nota) : 0; refNota = p ? `ante ${mesCurto(p.mes)}` : "";
    txtQueda = q.n === 0 ? "Sem queda" : `${q.n} ${q.n === 1 ? "mês" : "meses"}`;
    detQueda = q.n === 0 ? "A última nota não caiu" : `${fDec(q.seq[0].nota)} em ${mesNome(q.seq[0].mes)}, ${fDec(q.seq.at(-1).nota)} em ${mesNome(q.seq.at(-1).mes)}`;
  } else {
    const u = ativas.map(l => ultima(l.id)), p = ativas.map(l => penultima(l.id)).filter(Boolean);
    nota = media(u.map(a => a.nota)); dNota = arred1(media(u.map(a => a.nota)) - media(p.map(a => a.nota)));
    const mesmos = new Set(p.map(a => a.mes)).size === 1;
    refNota = mesmos ? `ante ${mesCurto(p[0].mes)}` : "ante a vistoria anterior de cada loja";
    const q = ativas.map(l => quedas(l.id));
    txtQueda = `${q.filter(x => x.n >= 2).length} de ${ativas.length} lojas`;
    detQueda = "com 2 ou mais quedas seguidas";
  }
  const alerta = id ? quedas(id).n >= 2 : ativas.some(l => quedas(l.id).n >= 2);
  const par = (t, v, d) => `<div><p class="text-sm text-mute">${t}</p><p class="text-2xl font-bold text-navy-900 mt-1">${v}</p><p class="text-sm mt-1.5">${d}</p></div>`;
  $("#k-cards").innerHTML =
    cardKpi(`Faturamento em ${mesCurto(M)}`, fReais(at.fat), `${variacaoTexto(arred1(mom(id, M)), "%")}<span>ante ${mAnt}</span>`, id ? "" : `<p class="text-sm text-mute mt-1">${cresceu} de ${comMom.length} lojas cresceram</p>`) +
    cardKpi(id ? "Nota de auditoria" : "Nota média de auditoria", `${fDec(nota)}`, `${variacaoTexto(dNota)}<span>${refNota}</span>`, `<div class="mt-2">${selo(statusDe(arred1(nota)))}</div>`) +
    `<div class="rounded-lg border p-5 ${alerta ? "bg-bad-bg border-[#EBB5AF]" : "bg-white border-line"}"><p class="text-sm ${alerta ? "text-ink" : "text-mute"} flex items-center justify-between gap-2">Meses consecutivos de queda na nota<i data-lucide="trending-down" class="ic ${alerta ? "text-bad" : "text-mute"}"></i></p>
      <p class="text-[32px] leading-tight font-bold mt-1 ${alerta ? "text-bad" : "text-navy-900"}">${txtQueda}</p><p class="text-sm mt-1.5 ${alerta ? "text-ink" : "text-mute"}">${detQueda}</p></div>` +
    `<div class="painel p-5 grid grid-cols-2 gap-4">${par("Ticket médio", fReais(at.ticket, 2), variacaoTexto(Math.round((at.ticket - an.ticket) * 100) / 100, "", 2))}${par("NPS", fDec(at.nps, 0), variacaoTexto(Math.round(at.nps - an.nps), " pts", 0))}</div>`;
}

function renderEvolucao() {
  const id = filtro.loja, k = filtro.kpi, K = KPIS[k];
  const meses = k === "nota" ? mesesNota().filter(m => !id || MESES_IND.includes(m) || notaEm(id, m) != null) : MESES_IND;
  const nome = id ? rotuloLoja(id) : "Carteira";
  const txt = x => x == null ? "sem dados" : K.f(x);
  const faltas = LOJAS.filter(l => !temDado(l.id, MES_IND));
  const avisoFalta = !id && faltas.length ? `. ${faltas.map(l => `${rotuloLoja(l.id)}, em reforma, só tem dados até ${mesNome(ultimoMes(l.id))}`).join("; ")}` : "";
  const dados = meses.map(m => K.valor(id, m));
  const serieCarteira = meses.map(m => K.valor("", m));
  const rot = meses.map(mesCurto);
  const base = { x: { grid: { display: false }, border: { color: COR.grade }, ticks: { color: COR.mudo } } };
  const yPad = { grid: { color: COR.grade }, border: { display: false }, ticks: { callback: K.eixo, maxTicksLimit: 6, includeBounds: false } };
  const dica = { callbacks: { label: c => ` ${c.dataset.label}: ${c.dataset.fmt(c.raw)}` } };
  const linha = (label, d, cor, extra = {}) => ({ type: "line", label, data: d, fmt: K.f, borderColor: cor, backgroundColor: cor, borderWidth: 2, pointRadius: 4.5, pointHoverRadius: 7, pointBorderColor: "#fff", pointBorderWidth: 2, pointStyle: "circle", tension: 0, spanGaps: true, ...extra });
  let cfg, sub, tabela;

  if (k === "fat") {
    const m = meses.map(x => mom(id, x)), v = m.filter(x => x != null);
    const maxF = Math.max(...dados), lo = Math.min(...v), hi = Math.max(...v), span = Math.max(hi - lo, 4);
    // A linha de MoM ocupa a faixa superior do gráfico; as barras, a inferior. Assim não se cruzam.
    cfg = {
      data: { labels: rot, datasets: [
        { ...linha("Crescimento MoM (%)", m, COR.dourado), fmt: fPct, yAxisID: "y1", order: 0 },
        { type: "bar", label: "Faturamento (R$)", data: dados, fmt: K.f, backgroundColor: COR.azul, borderRadius: { topLeft: 4, topRight: 4 }, maxBarThickness: 44, yAxisID: "y", order: 1, pointStyle: "rect" }] },
      options: { interaction: { mode: "index", intersect: false }, scales: { ...base,
        y: { ...yPad, min: 0, max: maxF * 1.6, grid: { color: c => c.tick.value > maxF * 1.15 ? "transparent" : COR.grade }, afterBuildTicks: ax => { const p = [1, 2, 2.5, 5, 10].map(x => x * 10 ** Math.floor(Math.log10(maxF / 3))).find(x => maxF / x <= 4.5); ax.ticks = []; for (let t = 0; t <= maxF * 1.1; t += p) ax.ticks.push({ value: t }); } },
        y1: { display: false, min: lo - span * (0.72 / 0.18), max: hi + span * (0.10 / 0.18) } },
        plugins: { tooltip: dica, rotulos: { serie: { 0: fPct } } } }
    };
    sub = `${nome}: barras em reais, linha com a variação sobre o mês anterior${avisoFalta}${avisoFalta ? " e sai da comparação depois disso" : ""}`;
    tabela = [["Faturamento", dados.map(txt)], ["Crescimento MoM", m.map(x => x == null ? "sem base" : fPct(x))]];
  } else if (k === "mom") {
    const ds = [{ type: "bar", label: nome, data: dados, fmt: K.f, backgroundColor: dados.map(x => x < 0 ? COR.vermelho : COR.azul), borderRadius: 4, maxBarThickness: 44, order: 1, pointStyle: "rect" }];
    if (id) ds.unshift(linha("Carteira", serieCarteira, COR.cinza, { order: 0 }));
    const todos = [...dados, ...(id ? serieCarteira : [])].filter(x => x != null), folga = (Math.max(0, ...todos) - Math.min(0, ...todos)) * .15;
    cfg = { data: { labels: rot, datasets: ds }, options: { interaction: { mode: "index", intersect: false }, scales: { ...base, y: { ...yPad, suggestedMin: Math.min(0, ...todos) - folga, suggestedMax: Math.max(0, ...todos) + folga } }, plugins: { legend: { display: !!id }, tooltip: dica, rotulos: { serie: { [id ? 1 : 0]: fPct } } } } };
    sub = `${nome}: azul para alta, vermelho para queda. Junho não tem mês anterior na base${avisoFalta}`;
    tabela = [[nome, dados.map(x => x == null ? "sem base" : K.f(x))]];
    if (id) tabela.push(["Carteira", serieCarteira.map(x => x == null ? "sem base" : K.f(x))]);
  } else {
    const ds = [linha(nome, dados, COR.azul, { order: 0 })];
    if (id) ds.push(linha("Média da carteira", serieCarteira, COR.claro, { order: 1 }));
    const todos = [...dados, ...(id ? serieCarteira : [])].filter(x => x != null);
    const folga = { nota: 1, ticket: 3, nps: 8 }[k];
    let mi = Math.floor(Math.min(...todos, k === "nota" ? 7.5 : Infinity) - folga), ma = Math.ceil(Math.max(...todos, k === "nota" ? 7.5 : -Infinity) + folga);
    if (k === "nota") ma = Math.min(10, ma);
    const ult = dados.findLastIndex(x => x != null);
    cfg = { data: { labels: rot, datasets: ds }, options: { layout: { padding: { right: 22, top: k === "nota" && ma === 10 ? 14 : 4 } }, interaction: { mode: "index", intersect: false }, scales: { ...base, y: { ...yPad, min: mi, max: ma } },
      plugins: { legend: { display: !!id }, tooltip: dica, rotulos: { serie: { 0: (v, i) => i === ult ? K.f(v) : "" } }, linhaRef: k === "nota" ? { eixo: "y", valor: 7.5, texto: "Conforme a partir de 7,5" } : {} } } };
    sub = { nota: id ? `${nome} comparada à média da carteira` : "Média das notas das lojas da carteira", ticket: id ? `${nome} comparada à média da carteira` : "Faturamento total dividido pelo total de clientes atendidos", nps: id ? `${nome} comparada à média da carteira` : "Média simples do NPS das lojas" }[k] + avisoFalta;
    if (k === "nota" && !id) {
      const at = emDia(), n = m => at.filter(l => notaEm(l.id, m) != null).length;
      const inc = meses.filter(m => m > MES_IND && n(m) < at.length);
      if (inc.length) sub += ". " + inc.map(m => `Em ${mesNome(m)}, ${n(m)} de ${at.length} lojas ${n(m) === 1 ? "já tem" : "já têm"} vistoria; as demais entram com a última nota`).join(". ");
    }
    tabela = [[nome, dados.map(x => x == null ? "sem vistoria" : K.f(x))]];
    if (id) tabela.push(["Média da carteira", serieCarteira.map(txt)]);
  }
  $("#g1-titulo").textContent = `${K.curto} mês a mês, ${mesCurto(meses[0])} a ${mesCurto(meses.at(-1))}`;
  $("#g1-sub").textContent = sub + ".";
  $("#g-evolucao").setAttribute("aria-label", `Gráfico: ${K.curto} mês a mês, ${nome}. Os valores estão na tabela abaixo.`);
  $("#g1-tabela").innerHTML = `<table class="w-full num"><thead><tr class="text-left text-mute"><th class="py-1.5 pr-4 font-medium"></th>${rot.map(r => `<th class="py-1.5 pr-4 font-medium text-right">${r}</th>`).join("")}</tr></thead><tbody>${tabela.map(([n, v]) => `<tr class="border-t border-line"><th class="py-2 pr-4 text-left font-semibold whitespace-nowrap">${esc(n)}</th>${v.map(x => `<td class="py-2 pr-4 text-right whitespace-nowrap">${x}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  desenhar("g-evolucao", cfg);
}

function renderComparativo() {
  const id = filtro.loja, k = filtro.kpi, K = KPIS[k];
  const val = l => k === "nota" ? ultima(l).nota : K.valor(l, MES_IND);
  const itens = (k === "nota" ? emDia() : LOJAS).map(l => ({ id: l.id, v: val(l.id) })).filter(i => i.v != null).sort((a, b) => b.v - a.v);
  const med = k === "fat" ? media(itens.map(i => i.v)) : k === "nota" ? media(itens.map(i => i.v)) : K.valor("", MES_IND);
  const quando = k === "nota" ? "última vistoria" : mesCurto(MES_IND);
  $("#g3-titulo").textContent = `Comparativo entre lojas, ${quando}`;
  let sub = `${K.curto}. A linha tracejada é a média da carteira.`;
  const presente = itens.some(i => i.id === id);
  if (id && !presente) sub = `${K.curto}. ${rotuloLoja(id)} está em reforma e não tem dados recentes para comparar.`;
  if (presente) {
    const v = val(id), pos = itens.findIndex(i => i.id === id) + 1;
    const d = k === "fat" || k === "ticket" ? arred1((v / med - 1) * 100) : k === "nps" ? Math.round(v) - Math.round(med) : arred1(arred1(v) - arred1(med));
    const un = k === "fat" || k === "ticket" ? "%" : k === "mom" ? " ponto percentual" : k === "nps" ? " ponto" : " ponto";
    const ad = Math.abs(d), qt = fDec(ad, k === "nps" ? 0 : 1) + (un === "%" ? "%" : ad >= 2 ? un.replace("ponto percentual", "pontos percentuais").replace(/ponto$/, "pontos") : un);
    sub = `${K.curto}. ${rotuloLoja(id)} está em ${pos}º lugar, ${d === 0 ? "na média da carteira" : `${qt} ${d > 0 ? "acima" : "abaixo"} da média`}.`;
  }
  $("#g3-sub").textContent = sub;
  $("#g-comparativo").setAttribute("aria-label", `Gráfico de barras: ${itens.map(i => `${rotuloLoja(i.id)} ${K.f(i.v)}`).join("; ")}. Média da carteira ${K.f(med)}.`);
  const min = Math.min(0, ...itens.map(i => i.v)), max = Math.max(0, ...itens.map(i => i.v)), amp = max - min;
  desenhar("g-comparativo", {
    type: "bar",
    data: { labels: itens.map(i => [i.id, loja(i.id).nome.replace(" (Niterói)", "")]), datasets: [{ label: K.curto, data: itens.map(i => i.v), backgroundColor: itens.map(i => { const foco = !presente || i.id === id; return i.v < 0 ? (foco ? COR.vermelho : "#E6B3AE") : foco ? COR.azul : COR.claro; }), borderRadius: 4, maxBarThickness: 24 }] },
    options: { indexAxis: "y", layout: { padding: { top: 22 } }, interaction: { mode: "nearest", axis: "y", intersect: false },
      scales: { x: { min: min < 0 ? min - amp * .22 : 0, max: max + amp * (k === "fat" ? .3 : .22), grid: { display: false }, border: { display: false }, ticks: { display: false } },
        y: { grid: { display: false }, border: { display: false }, ticks: { color: COR.tinta, autoSkip: false } } },
      plugins: { legend: { display: false }, rotulos: { serie: { 0: v => K.f(v) } }, linhaRef: { eixo: "x", valor: med, texto: `Média ${K.f(med)}` },
        tooltip: { callbacks: { title: c => rotuloLoja(itens[c[0].dataIndex].id), label: c => ` ${K.curto}: ${K.f(c.raw)}`, afterLabel: () => ` Média da carteira: ${K.f(med)}` } } } }
  });
}

function renderRadar() {
  const id = filtro.loja;
  const l = emDia().map(x => quedas(x.id)).filter(q => q.n >= 2).sort((a, b) => b.n - a.n || a.variacao - b.variacao);
  const esta = l.some(q => q.id === id);
  $("#g2-sub").textContent = "Lojas com 2 ou mais meses seguidos de queda na sua carteira." + (id ? (esta ? ` ${rotuloLoja(id)} está no alerta.` : ` ${rotuloLoja(id)} não está no alerta.`) : "");
  $("#g2-corpo").hidden = !l.length;
  $("#g2-vazio").hidden = !!l.length;
  if (!l.length) { if (graficos["g-quedas"]) { graficos["g-quedas"].destroy(); delete graficos["g-quedas"]; } return; }
  $("#g2-caixa").style.height = 50 + l.length * 62 + "px";
  $("#g-quedas").setAttribute("aria-label", "Gráfico de barras: " + l.map(q => `${rotuloLoja(q.id)}, ${q.n} meses seguidos de queda`).join("; "));
  desenhar("g-quedas", {
    type: "bar",
    data: { labels: l.map(q => [q.id, loja(q.id).nome.replace(" (Niterói)", "")]), datasets: [{ label: "Meses seguidos de queda", data: l.map(q => q.n), backgroundColor: l.map(q => esta && q.id !== id ? "#E6B3AE" : COR.vermelho), borderRadius: 4, maxBarThickness: 24 }] },
    options: { indexAxis: "y", layout: { padding: { right: 70 } }, interaction: { mode: "nearest", axis: "y", intersect: false },
      scales: { x: { min: 0, max: Math.max(...l.map(q => q.n)), grid: { color: COR.grade }, border: { display: false }, ticks: { stepSize: 1 }, title: { display: true, text: "Meses seguidos de queda" } }, y: { grid: { display: false }, border: { display: false }, ticks: { color: COR.tinta, autoSkip: false } } },
      plugins: { legend: { display: false }, rotulos: { serie: { 0: v => `${v} meses` } }, tooltip: { callbacks: { title: c => rotuloLoja(l[c[0].dataIndex].id), label: c => ` ${c.raw} meses seguidos`, afterLabel: c => ` Variação acumulada: ${fSinal(l[c.dataIndex].variacao)}` } } } }
  });
  $("#g2-tabela").innerHTML = `<table class="w-full text-[15px]"><thead class="hidden md:table-header-group"><tr class="text-left text-sm text-mute"><th class="pb-2 pr-4 pl-1 font-medium">Loja</th><th class="pb-2 pr-4 font-medium">Sequência de notas</th><th class="pb-2 pr-4 font-medium">Variação</th><th class="pb-2 font-medium"><span class="sr-only">Ação</span></th></tr></thead><tbody>${l.map(q => `
    <tr class="block py-3 md:py-0 md:table-row border-t border-line ${q.id === id ? "bg-bad-bg" : ""}">
      <td class="block md:table-cell py-1 md:py-3 pr-4 pl-1"><span class="block font-semibold whitespace-nowrap">${rotuloLoja(q.id)}</span><span class="text-sm text-mute">${esc(loja(q.id).franqueado)}</span></td>
      <td class="block md:table-cell py-1 md:py-3 pr-4 pl-1 md:pl-0"><ol class="flex flex-wrap items-center gap-1.5 num">${q.seq.map((a, i) => `${i ? '<li aria-hidden="true" class="text-mute">→</li>' : ""}<li class="text-center leading-tight"><span class="block text-xs text-mute">${mesNome(a.mes)}</span><span class="font-semibold">${fDec(a.nota)}</span></li>`).join("")}</ol></td>
      <td class="block md:table-cell py-1 md:py-3 pr-4 pl-1 md:pl-0 font-bold text-bad num whitespace-nowrap">${fSinal(q.variacao)}<span class="md:hidden font-normal text-mute"> no acumulado</span></td>
      <td class="block md:table-cell py-1 md:py-3 pl-1 md:pl-0 md:text-right"><button data-vistoriar="${q.id}" class="botao-claro h-10 text-sm whitespace-nowrap"><i data-lucide="clipboard-pen" class="ic-s"></i>Abrir conferência</button></td>
    </tr>`).join("")}</tbody></table>`;
}

function renderKpis() {
  $("#k-contexto").textContent = `${filtro.loja ? rotuloLoja(filtro.loja) : `Carteira de ${perfil}`}. Faturamento, ticket e NPS até ${mesLongo(ultimoMes(filtro.loja))}; notas até a última vistoria.`;
  $$("#k-kpis button").forEach(b => b.setAttribute("aria-pressed", b.dataset.kpi === filtro.kpi));
  renderCardsKpi();
  if (!$("#sec-kpis").hidden) { renderEvolucao(); renderComparativo(); renderRadar(); }
  icones();
}

/* ============================================================
   9. REDE, PARTICIPAÇÃO E ALERTAS
   ============================================================ */
// Regra do alerta. Para mudar o critério da rede inteira, basta alterar estes dois números.
const NOTA_ALERTA = 7;      // nota abaixo disso entra em alerta
const QUEDAS_ALERTA = 2;    // ou esta quantidade de meses seguidos de queda

// Calcula algo olhando a rede inteira, sem liberar as outras lojas para a tela de quem está usando.
function naRede(fn) {
  const L = LOJAS, A = auditorias;
  LOJAS = TODAS_LOJAS;
  auditorias = [...todasAuditorias.filter(a => !L.some(l => l.id === a.loja)), ...A];
  try { return fn(); } finally { LOJAS = L; auditorias = A; }
}
// No ar, o franqueado e o consultor não recebem os dados das outras lojas: o banco manda só as médias prontas.
const prontos = () => NUVEM && sessao.papel !== "franquia" ? NUVEM.rede() : null;
const doMes = m => prontos().meses[m] || {};
const totalRede = m => prontos() ? doMes(m).fat : INDICADORES.filter(i => i[1] === m).reduce((s, i) => s + i[2], 0);
const participacao = (id, m) => { const i = indicador(id, m); return i ? i.fat / totalRede(m) * 100 : null; };
const notaRedeAtual = () => prontos() ? prontos().atual.nota : naRede(() => media(emDia().map(l => ultima(l.id).nota)));

function alerta(id) {
  const u = ultima(id);
  if (u.mes < MES_IND) return null;
  const q = quedas(id).n, baixa = u.nota < NOTA_ALERTA, caindo = q >= QUEDAS_ALERTA;
  return baixa || caindo ? { id, q, baixa, caindo, nota: u.nota, grupo: baixa ? 0 : 1 } : null;
}
// Ordem de urgência: primeiro as de nota baixa, da pior para a melhor; depois as que só estão em queda, da maior sequência para a menor.
const lojasEmAlerta = () => LOJAS.map(l => alerta(l.id)).filter(Boolean)
  .sort((a, b) => a.grupo - b.grupo || (a.grupo ? b.q - a.q : 0) || a.nota - b.nota);
const motivos = a => [a.baixa && `Nota ${fDec(a.nota)}`, a.q >= QUEDAS_ALERTA && `${a.q} quedas seguidas`].filter(Boolean)
  .map(t => `<span class="selo bg-bad-bg text-bad">${t}</span>`).join(" ");
const regraTexto = `nota abaixo de ${NOTA_ALERTA} ou ${QUEDAS_ALERTA} ou mais meses seguidos de queda`;

const tabela = (cab, linhas, extra = "") => `<table class="lista w-full ${extra}"><thead><tr>${cab.map(([t, dir]) => `<th scope="col" class="${dir ? "dir" : ""}">${t}</th>`).join("")}</tr></thead><tbody>${linhas.join("")}</tbody></table>`;
const pctOuTraco = v => v == null ? `<span class="text-mute">sem dados</span>` : variacaoTexto(arred1(v), "%");
const botaoPdf = (a, texto = "Abrir PDF") => `<button data-pdf="${idDe(a)}" class="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-md font-semibold text-sm text-navy-700 hover:bg-navy-100 whitespace-nowrap"><i data-lucide="file-text" class="ic-s"></i>${texto}</button>`;

/* ============================================================
   10. RELATÓRIOS E CHEGADA DE ARQUIVOS
   ============================================================ */
const nomeArquivo = a => `AUD_${a.mes}_${a.loja}_${loja(a.loja).nome.normalize("NFD").replace(/[̀-ͯ()]/g, "").trim().replace(/ +/g, "_")}.pdf`;
const MESES_LONGOS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

// Partes comuns ao PDF e ao documento, no modelo dos relatórios da Prisma.
const RODAPE = "Documento fictício criado para a Dinâmica de Sites da Fábrica de Consultores (UFRJ Consulting Club).";
const statusRelatorio = a => statusDe(a.nota) === "Conforme" ? "Conforme" : "Plano de ação necessário";
const frasesObs = a => a.obs.split(/(?<=[.!?])\s+|\n+/).filter(Boolean);
const fichaRelatorio = a => { const l = loja(a.loja); return [["Loja:", `${l.id} | ${l.nome}`], ["Franqueado:", l.franqueado], ["Mês de referência:", `${MESES_LONGOS[+a.mes.slice(5) - 1]}/${a.mes.slice(0, 4)}`], ["Formato:", l.formato], ["Consultor:", a.consultor]]; };

// Usa o PDF original quando ele existe; para as demais auditorias, monta um relatório no mesmo modelo.
function pdfDe(a) {
  const orig = PDF_ORIGINAL[idDe(a)];
  if (orig && !a.registro) return new Blob([Uint8Array.from(atob(orig), c => c.charCodeAt(0))], { type: "application/pdf" });
  if (!window.jspdf) return null;
  const d = new jspdf.jsPDF({ unit: "pt", format: "a4" }), l = loja(a.loja), x = 40;
  const t = (s, px, y, tam = 11, peso = "normal", cor = [0, 0, 0], align = "left") => { d.setFont("helvetica", peso); d.setFontSize(tam); d.setTextColor(...cor); d.text(s, px, y, { align }); };
  d.setFillColor(31, 41, 55); d.rect(0, 0, 596, 90, "F");
  t("Prisma Consultoria", x, 50, 18, "bold", [255, 255, 255]);
  t("Relatório de Auditoria Mensal | Rede Grão Dourado", x, 70, 11, "normal", [255, 255, 255]);
  fichaRelatorio(a)
    .forEach(([r, v], i) => { t(r, x, 130 + i * 20, 11, "bold"); t(v, 170, 130 + i * 20); });
  t("Critérios avaliados (0 a 10)", x, 245, 12, "bold");
  CRITERIOS.forEach((c, i) => {
    const y = 267 + i * 20, n = a.notas[i];
    t(c, 50, y); t(n.toFixed(1), 330, y, 11, "normal", [0, 0, 0], "right");
    d.setFillColor(229, 231, 235); d.rect(345, y - 8, 180, 10, "F");
    d.setFillColor(...(n < NOTA_ALERTA ? [220, 38, 38] : [37, 99, 235])); d.rect(345, y - 8, 18 * n, 10, "F");
  });
  t(`Nota final: ${a.nota.toFixed(1)}`, x, 397, 14, "bold"); t(`Status: ${statusRelatorio(a)}`, 220, 397);
  t("Observações do consultor", x, 432, 12, "bold");
  let y = 450;
  d.setFont("helvetica", "normal"); d.setFontSize(10);
  frasesObs(a).forEach(f => d.splitTextToSize("- " + f, 480).forEach(s => {
    if (y > 780) { d.addPage(); y = 50; }
    t(s, 50, y, 10); y += 15;
  }));
  t(RODAPE, x, 812, 8, "italic", [128, 128, 128]);
  d.setProperties({ title: nomeArquivo(a) });
  return d.output("blob");
}
/* Documento para o Google Docs: um .docx, o formato que o próprio Google Docs abre e baixa. É montado aqui, sem servidor. */
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = b => { let c = 0xFFFFFFFF; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zipar(arquivos) {
  const partes = [], indice = []; let pos = 0;
  const num = campos => { const v = new DataView(new ArrayBuffer(campos.reduce((s, [, t]) => s + t, 0))); let i = 0; campos.forEach(([n, t]) => { t === 2 ? v.setUint16(i, n, true) : v.setUint32(i, n, true); i += t; }); return new Uint8Array(v.buffer); };
  Object.entries(arquivos).forEach(([nome, c]) => {
    const n = new TextEncoder().encode(nome), b = typeof c === "string" ? new TextEncoder().encode(c) : c;
    const comum = [[20, 2], [0x800, 2], [0, 2], [0, 2], [0x5C21, 2], [crc32(b), 4], [b.length, 4], [b.length, 4], [n.length, 2], [0, 2]];
    const local = num([[0x04034B50, 4], ...comum]);
    partes.push(local, n, b);
    indice.push(num([[0x02014B50, 4], [20, 2], ...comum, [0, 2], [0, 2], [0, 2], [0, 4], [pos, 4]]), n);
    pos += local.length + n.length + b.length;
  });
  const q = indice.length / 2, tam = indice.reduce((s, x) => s + x.length, 0);
  return [...partes, ...indice, num([[0x06054B50, 4], [0, 2], [0, 2], [q, 2], [q, 2], [tam, 4], [pos, 4], [0, 2]])];
}
function barraPng(nota) {
  const c = document.createElement("canvas"); c.width = 720; c.height = 40;
  const x = c.getContext("2d");
  x.fillStyle = "#E5E7EB"; x.fillRect(0, 0, 720, 40);
  x.fillStyle = nota < NOTA_ALERTA ? "#DC2626" : "#2563EB"; x.fillRect(0, 0, 72 * nota, 40);
  return Uint8Array.from(atob(c.toDataURL("image/png").split(",")[1]), k => k.charCodeAt(0));
}
function docxDe(a) {
  const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', OOX = "http://schemas.openxmlformats.org/", W = `xmlns:w="${OOX}wordprocessingml/2006/main"`, pt = v => Math.round(v * 20);
  const limpo = s => esc(String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, ""));
  const tx = (s, { n, i, tam = 11, cor = "000000" } = {}) => `<w:r><w:rPr>${n ? "<w:b/>" : ""}${i ? "<w:i/>" : ""}<w:color w:val="${cor}"/><w:sz w:val="${tam * 2}"/><w:szCs w:val="${tam * 2}"/></w:rPr><w:t xml:space="preserve">${limpo(s)}</w:t></w:r>`;
  const tab = "<w:r><w:tab/></w:r>";
  // esq, antes e altura em pontos; tabs: posição a partir da borda da página
  const par = (c, { esq = 40, antes = 0, altura = 20, tabs = [], pend = 0, titulo = 0 } = {}) => `<w:p><w:pPr>${titulo ? `<w:pStyle w:val="Heading${titulo}"/>` : ""}${tabs.length ? `<w:tabs>${tabs.map(([p, t = "left"]) => `<w:tab w:val="${t}" w:pos="${pt(p)}"/>`).join("")}</w:tabs>` : ""}<w:spacing w:before="${pt(antes)}" w:after="0" w:line="${pt(altura)}" w:lineRule="${pend ? "atLeast" : "exact"}"/><w:ind w:left="${pt(esq + pend)}" w:right="800"${pend ? ` w:hanging="${pt(pend)}"` : ""}/></w:pPr>${c}</w:p>`;
  const img = (k, nota) => `<w:r><w:rPr><w:position w:val="-4"/></w:rPr><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="2286000" cy="127000"/><wp:docPr id="${k + 1}" name="Barra ${k + 1}" descr="${CRITERIOS[k]}: ${nota.toFixed(1)} de 10"/><a:graphic><a:graphicData uri="${OOX}drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${k + 1}" name="barra${k + 1}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId${k + 10}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2286000" cy="127000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  const faixa = `<w:tbl><w:tblPr><w:tblW w:w="11906" w:type="dxa"/><w:tblInd w:w="0" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="11906"/></w:tblGrid><w:tr><w:trPr><w:trHeight w:val="1800" w:hRule="exact"/></w:trPr><w:tc><w:tcPr><w:tcW w:w="11906" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="1F2937"/></w:tcPr>${par(tx("Prisma Consultoria", { n: 1, tam: 18, cor: "FFFFFF" }), { antes: 32, altura: 24, titulo: 1 })}${par(tx("Relatório de Auditoria Mensal | Rede Grão Dourado", { cor: "FFFFFF" }), { altura: 18 })}</w:tc></w:tr></w:tbl>`;
  const corpo = faixa
    + fichaRelatorio(a).map(([r, v], i) => par(tx(r, { n: 1 }) + tab + tx(v), { antes: i ? 0 : 26, tabs: [[170]] })).join("")
    + par(tx("Critérios avaliados (0 a 10)", { n: 1, tam: 12 }), { antes: 15, titulo: 2 })
    + CRITERIOS.map((c, k) => par(tx(c) + tab + tx(a.notas[k].toFixed(1)) + tab + img(k, a.notas[k]), { esq: 50, antes: k ? 0 : 2, tabs: [[330, "right"], [345]] })).join("")
    + par(tx(`Nota final: ${a.nota.toFixed(1)}`, { n: 1, tam: 14 }) + tab + tx(`Status: ${statusRelatorio(a)}`), { antes: 10, tabs: [[220]] })
    + par(tx("Observações do consultor", { n: 1, tam: 12 }), { antes: 15, titulo: 2 })
    + frasesObs(a).map(f => par(tx("- " + f, { tam: 10 }), { esq: 50, pend: 6, altura: 15 })).join("");
  const rel = (id, tipo, alvo) => `<Relationship Id="${id}" Type="${OOX}officeDocument/2006/relationships/${tipo}" Target="${alvo}"/>`, RELS = c => `${XML}<Relationships xmlns="${OOX}package/2006/relationships">${c}</Relationships>`;
  const CT = "application/vnd.openxmlformats-officedocument.wordprocessingml.";
  const arq = {
    "[Content_Types].xml": `${XML}<Types xmlns="${OOX}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="${CT}document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${CT}styles+xml"/><Override PartName="/word/footer1.xml" ContentType="${CT}footer+xml"/></Types>`,
    "_rels/.rels": RELS(rel("rId1", "officeDocument", "word/document.xml")),
    "word/document.xml": `${XML}<w:document ${W} xmlns:r="${OOX}officeDocument/2006/relationships" xmlns:wp="${OOX}drawingml/2006/wordprocessingDrawing" xmlns:a="${OOX}drawingml/2006/main" xmlns:pic="${OOX}drawingml/2006/picture"><w:body>${corpo}<w:sectPr><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="0" w:right="0" w:bottom="1000" w:left="0" w:header="0" w:footer="520" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    "word/_rels/document.xml.rels": RELS(rel("rId1", "styles", "styles.xml") + rel("rId2", "footer", "footer1.xml") + CRITERIOS.map((_, k) => rel(`rId${k + 10}`, "image", `media/barra${k + 1}.png`)).join("")),
    "word/footer1.xml": `${XML}<w:ftr ${W}>${par(tx(RODAPE, { i: 1, tam: 8, cor: "808080" }), { altura: 12 })}</w:ftr>`,
    "word/styles.xml": `${XML}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial" w:cs="Arial"/><w:sz w:val="22"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${[1, 2].map(n => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:outlineLvl w:val="${n - 1}"/></w:pPr></w:style>`).join("")}</w:styles>`
  };
  // Observação muito longa: as páginas seguintes ganham um cabeçalho vazio, que faz a margem de cima.
  if (frasesObs(a).reduce((s, f) => s + Math.ceil(f.length / 95), 0) > 20) {
    arq["[Content_Types].xml"] = arq["[Content_Types].xml"].replace("</Types>", `<Override PartName="/word/header1.xml" ContentType="${CT}header+xml"/></Types>`);
    arq["word/_rels/document.xml.rels"] = arq["word/_rels/document.xml.rels"].replace("</Relationships>", rel("rId3", "header", "header1.xml") + "</Relationships>");
    arq["word/document.xml"] = arq["word/document.xml"].replace("<w:sectPr>", '<w:sectPr><w:headerReference w:type="default" r:id="rId3"/>').replace('w:gutter="0"/>', 'w:gutter="0"/><w:titlePg/>').replace('<w:footerReference w:type="default" r:id="rId2"/>', '<w:footerReference w:type="default" r:id="rId2"/><w:footerReference w:type="first" r:id="rId2"/>');
    arq["word/header1.xml"] = `${XML}<w:hdr ${W}>${par("", { altura: 40 })}</w:hdr>`;
  }
  CRITERIOS.forEach((_, k) => { arq[`word/media/barra${k + 1}.png`] = barraPng(a.notas[k]); });
  return new Blob(zipar(arq), { type: CT + "document" });
}
// Sempre a última auditoria da loja, mesmo com um mês antigo escolhido na visão da franquia. Só enxerga as lojas do perfil.
const maisRecente = id => (semCorte || auditorias).filter(a => a.loja === id).sort((x, y) => x.mes.localeCompare(y.mes)).at(-1);
const botaoDocs = (id, escuro) => `<button type="button" data-docs="${id}" class="${escuro ? "botao-claro" : "botao-azul"} w-full"><i data-lucide="file-down" class="ic"></i>Baixar em Google Docs</button>
  <p class="text-[13px] mt-1.5 ${escuro ? "text-navy-200" : "text-mute"}">Relatório mais recente, ${mesLongo(maisRecente(id).mes)}. O arquivo .docx abre no Google Docs.</p>`;
function baixarDocs(id) {
  const a = maisRecente(id);
  if (!a) return;
  marcarVista(a);
  const nome = nomeArquivo(a).replace(/pdf$/, "docx"), url = URL.createObjectURL(docxDe(a)), k = document.createElement("a");
  k.href = url; k.download = nome;
  document.body.appendChild(k); k.click(); k.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast(`${nome} baixado. Envie ao Google Drive e abra com Google Docs.`);
}
function abrirPdf(chave) {
  const a = auditorias.find(x => idDe(x) === chave);   // procura só no que o perfil pode ver
  if (!a) return;
  marcarVista(a);
  abrirBlob(pdfDe(a), nomeArquivo(a));
}
function abrirBlob(b, nome) {
  if (!b) { toast("O gerador de PDF não carregou. Verifique a conexão com a internet e recarregue a página."); return; }
  const url = URL.createObjectURL(b);
  if (!window.open(url, "_blank")) {
    const k = document.createElement("a");
    k.href = url; k.download = nome;
    document.body.appendChild(k); k.click(); k.remove();
    toast(`${nome} baixado, porque este navegador bloqueou a nova aba.`);
  }
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}

function quandoChegou(a) {
  if (!a.registro) return mesLongo(a.mes);
  const min = Math.floor((Date.now() - a.registro) / 60000);
  const via = a.origem === "bot" ? "pelo bot" : "pelo consultor";
  return `${min < 1 ? "agora" : min < 60 ? `há ${min} min` : new Date(a.registro).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}, ${via}`;
}
function renderChegou() {
  if (NUVEM) $("#bot-estado").innerHTML = `<i data-lucide="bot" class="ic text-gold-600"></i>${esc(NUVEM.textoBot())}`;
  const l = [...auditorias].sort((x, y) => (y.registro || 0) - (x.registro || 0) || y.mes.localeCompare(x.mes) || x.loja.localeCompare(y.loja)).slice(0, 4);
  const env = sessao.papel === "franquia" ? [] : Object.entries(gestao.envios).sort((a, b) => b[1] - a[1]).slice(0, 1);
  $("#chegou-lista").innerHTML = env.map(([m, q]) => `<li class="shrink-0"><button data-resumo="${m}" class="text-left rounded-md px-3 py-2 leading-tight border bg-white border-gold-500 hover:border-gold-600"><span class="block text-sm font-semibold">Resumo de ${textoPeriodo(m)}</span><span class="block text-[13px] text-mute mt-0.5">${new Date(q).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}, pela franquia</span></button></li>`).join("") + l.map(a => `<li class="shrink-0"><button data-pdf="${idDe(a)}" class="text-left rounded-md px-3 py-2 leading-tight border hover:border-gold-500 ${a.registro ? "bg-white border-gold-500" : "bg-white/60 border-transparent"} ${idDe(a) === novaId ? "cartao-novo" : ""}" aria-label="Abrir ${nomeArquivo(a)}">
    <span class="block text-sm font-semibold">${rotuloLoja(a.loja)}, nota ${fDec(a.nota)}</span>
    <span class="block text-[13px] text-mute mt-0.5">${quandoChegou(a)}</span></button></li>`).join("");
}

const PLANOS = [
  ["Limpeza da área de preparo abaixo do padrão. Retomar o checklist de abertura e fechamento.", "Retomar o checklist de limpeza na abertura e no fechamento"],
  ["Fila acima do esperado no horário de pico. Reforçar o caixa entre 7h e 10h.", "Repassar o roteiro de atendimento e reforçar o caixa no pico"],
  ["Variação no ponto dos pães entre fornadas. Conferir a ficha técnica e calibrar o forno.", "Conferir a ficha técnica e o ponto dos pães a cada fornada"],
  ["Divergência entre o estoque físico e o sistema. Fazer contagem semanal dos itens de maior giro.", "Contar toda semana os itens de maior giro"],
  ["Vitrine com reposição irregular. Completar a exposição antes dos horários de pico.", "Completar a vitrine antes dos horários de pico"],
  ["Uniformes incompletos em parte da equipe. Solicitar reposição ao franqueado.", "Repor os uniformes que faltam e revisar a escala"]
];

// Ponto de encaixe do bot real: no site final, esta função recebe a linha nova do Supabase.
function receberAuditoria(a) {
  auditorias = [...auditorias.filter(x => idDe(x) !== idDe(a)), a];
  salvar();
  novaId = idDe(a);
  renderTudo();
  novaId = null;
}
function simularBot() {
  rede.mes = null;
  let fila = pendentes();
  if (sessao.papel === "franqueado") fila = [...fila.filter(l => l.id === sessao.loja), ...fila.filter(l => l.id !== sessao.loja)];
  if (sessao.papel === "franquia") { const al = lojasEmAlerta().map(a => a.id); fila.sort((a, b) => (al.indexOf(a.id) + 1 || 99) - (al.indexOf(b.id) + 1 || 99)); }
  const l = fila[0];
  if (!l) { toast(LOJAS.every(x => x.reforma) ? "Loja em reforma não recebe auditoria." : `Todas as lojas desta visão já têm auditoria de ${mesLongo(MES_NOVA_VISTORIA)}.`); return; }
  const u = ultima(l.id), semente = +l.id.slice(3);
  const notas = u.notas.map((n, i) => Math.min(10, Math.max(0, arred1(n + [0.4, -0.3, 0.7, -0.5, 0.2, -0.2, 0.5][(semente + i * 3) % 7]))));
  const nota = notaDosCriterios(notas);
  receberAuditoria({ loja: l.id, mes: MES_NOVA_VISTORIA, consultor: l.consultor, notas, nota, prioridade: nota < 6 ? "Alta" : nota < 7.5 ? "Média" : "Baixa", obs: PLANOS[notas.indexOf(Math.min(...notas))][0], registro: Date.now(), origem: "bot" });
  scrollTo({ top: 0, behavior: "auto" });
  toast(`Simulação: ${nomeArquivo({ loja: l.id, mes: MES_NOVA_VISTORIA })} chegou ao portal.`);
}

/* Auditorias já vistas pelo franqueado e itens do plano de ação marcados */
const CHAVE_EXTRAS = "prisma-portal-extras-v1";
let extras = { vistas: {}, feitos: {} };
function carregarExtras() { try { const e = JSON.parse(localStorage.getItem(CHAVE_EXTRAS)); if (e && e.vistas && e.feitos) extras = e; } catch (e) { /* começa vazio */ } }
function salvarExtras() { try { localStorage.setItem(CHAVE_EXTRAS, JSON.stringify(extras)); } catch (e) { /* vale só até fechar a página */ } }
const chaveVista = a => idDe(a) + "@" + a.registro;
const naoVistas = () => auditorias.filter(a => a.registro && !extras.vistas[chaveVista(a)]).sort((a, b) => b.registro - a.registro);
function marcarVista(a) {
  if (sessao.papel !== "franqueado" || !a.registro) return;
  extras.vistas[chaveVista(a)] = 1;
  salvarExtras();
  renderAviso();
}

/* ============================================================
   10B. VISITAS, PLANOS DE AÇÃO E CONVERSAS
   ============================================================ */
const CHAVE_GESTAO = "prisma-portal-gestao-v1";
const isoDe = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const hojeISO = () => isoDe(new Date());
const dataDe = iso => new Date(iso + "T12:00:00");
const diaMais = (iso, n) => { const d = dataDe(iso); d.setDate(d.getDate() + n); return isoDe(d); };
const diasEntre = (a, b) => Math.round((dataDe(b) - dataDe(a)) / 864e5);
const fDia = iso => `${iso.slice(8)}/${iso.slice(5, 7)}`;
const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const diaSemana = iso => SEMANA[dataDe(iso).getDay()];
const fQuando = iso => { const n = diasEntre(hojeISO(), iso); return n === 0 ? "hoje" : n === 1 ? "amanhã" : `${diaSemana(iso)}, ${fDia(iso)}`; };
const semente = s => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7);
const agora = () => new Date().toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

// A base não traz o dia de cada auditoria. Nas iniciais, o dia é fictício (entre 18 e 27 do mês).
function dataAuditoria(a) {
  if (a.registro) return isoDe(new Date(a.registro));
  const iso = `${a.mes}-${18 + semente(idDe(a)) % 9}`, d = dataDe(iso).getDay();
  return d === 6 ? diaMais(iso, -1) : d === 0 ? diaMais(iso, 1) : iso;
}

function visitasIniciais() {
  const dias = ["2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22", "2026-12-23"], horas = ["09:00", "14:00", "10:00", "15:00", "09:30", "11:00"];
  return CONSULTORES.flatMap(c => carteiraDe(c).filter(l => !l.reforma)
    .map(l => ({ l, n: AUDITORIAS_INICIAIS.find(a => a.loja === l.id && a.mes === "2026-11").nota })).sort((x, y) => x.n - y.n)
    .map(({ l, n }, i) => ({ id: "ini-" + l.id, loja: l.id, data: dias[i], hora: horas[i], motivo: n < 7 ? "Conferir o plano de ação" : n < 7.5 ? "Visita de acompanhamento" : "Auditoria de dezembro", feita: null, aceite: i < 3 })));
}
const gestaoInicial = () => ({
  visitas: visitasIniciais(), campo: {}, planos: {}, envios: {}, incentivos: [],
  chat: { "GD-007": [
    { de: "consultor", autor: "Rita Campos", texto: "Camila, a nota subiu 0,5 em novembro. O estoque ainda é o ponto mais fraco. Como está a contagem semanal?", quando: "14/12, 18:20" },
    { de: "franqueado", autor: "Camila Duarte", texto: "Começamos a contar toda segunda. Posso mostrar a planilha na próxima visita?", quando: "15/12, 08:10" }] }
});
let gestao = NUVEM ? null : gestaoInicial();
function carregarGestao() {
  if (NUVEM) { gestao = NUVEM.gestao(); return; }
  try {
    const g = JSON.parse(localStorage.getItem(CHAVE_GESTAO));
    if (g && Array.isArray(g.visitas) && ["campo", "planos", "envios", "chat"].every(k => g[k] && typeof g[k] === "object")) gestao = g;
  } catch (e) { /* usa os dados iniciais */ }
}
function salvarGestao() { if (NUVEM) { NUVEM.enviar(gestao); return true; } try { localStorage.setItem(CHAVE_GESTAO, JSON.stringify(gestao)); return true; } catch (e) { return false; } }

/* Visitas */
const visitasAbertas = id => gestao.visitas.filter(v => v.loja === id && !v.feita && !v.cancelada).sort((a, b) => (a.data + a.hora).localeCompare(b.data + b.hora));
// Toda visita marcada ou remarcada espera o aceite do franqueado. Só a confirmada abre a visita de campo.
const confirmada = v => v.aceite !== false;
const visitaConfirmada = id => visitasAbertas(id).find(confirmada);
const proximaVisita = id => visitasAbertas(id).find(v => v.data >= hojeISO());
const ultimaVisita = id => [dataAuditoria(ultima(id)), ...gestao.visitas.filter(v => v.loja === id && v.feita).map(v => v.feita)].sort().at(-1);
const textoProxima = id => { const v = proximaVisita(id); return v ? `${fDia(v.data)}, ${v.hora}${confirmada(v) ? "" : " (a confirmar)"}` : loja(id).reforma ? "em reforma" : "não marcada"; };

/* Planos: cada critério com nota abaixo do alerta vira uma tarefa com responsável, prazo, fotos e comentários */
const RESPONSAVEIS = ["Equipe de limpeza", "Gerente da loja", "Padeiro responsável", "Estoquista", "Gerente da loja", "Franqueado"];
function tarefasDe(a) {
  const base = dataAuditoria(a), hoje = hojeISO();
  return a.notas.map((nota, k) => ({ nota, k })).filter(x => x.nota < NOTA_ALERTA).sort((x, y) => x.nota - y.nota).map(({ nota, k }) => {
    const tid = `${chaveVista(a)}#${k}`, s = semente(tid), g = gestao.planos[tid] || {}, prazo = diaMais(base, [15, 18, 22, 27][s % 4]);
    // Andamento inicial fictício; o que a pessoa marcar prevalece.
    const ini = a.registro ? null : a.mes < "2026-11" ? diaMais(prazo, s % 9 === 0 ? 3 : -(s % 5)) : s % 5 < 3 ? diaMais(base, 4 + s % 9) : null;
    const feito = g.feito !== undefined ? g.feito : ini;
    return { tid, k, nota, loja: a.loja, texto: PLANOS[k][1], prazo, feito, base, responsavel: g.responsavel || RESPONSAVEIS[k], fotos: g.fotos || [], comentarios: g.comentarios || [], revisada: !!g.revisada, marcada: !!g.marcada, atrasada: !feito && prazo < hoje, noPrazo: !!feito && feito <= prazo };
  });
}
const planoDe = id => tarefasDe(ultima(id));
function andamento(t) {
  const feitas = t.filter(x => x.feito).length;
  return { total: t.length, feitas, atrasadas: t.filter(x => x.atrasada).length, noPrazo: t.filter(x => x.noPrazo).length, pct: t.length ? Math.round(feitas / t.length * 100) : null };
}
const textoPlano = id => { const p = andamento(planoDe(id)); return p.total ? `${p.pct}% (${p.feitas} de ${p.total})` : "nada pendente"; };
function mudarTarefa(tid, m) { gestao.planos[tid] = { ...(gestao.planos[tid] || {}), ...m }; return salvarGestao(); }

// Redesenha sem perder o que a pessoa está digitando.
function preservar(el, fn) {
  const r = {}, foco = document.activeElement && el.contains(document.activeElement) ? document.activeElement.dataset.rascunho : null;
  el.querySelectorAll("[data-rascunho]").forEach(i => { r[i.dataset.rascunho] = i.value; });
  fn();
  el.querySelectorAll("[data-rascunho]").forEach(i => { if (r[i.dataset.rascunho] && !i.value) i.value = r[i.dataset.rascunho]; if (foco && i.dataset.rascunho === foco) i.focus({ preventScroll: true }); });
}

const comentariosAbertos = new Set();
const btnLeve = "inline-flex items-center gap-1.5 h-9 px-2.5 rounded-md font-semibold text-sm text-navy-700 hover:bg-navy-100 whitespace-nowrap cursor-pointer";
function htmlTarefa(t, papel) {
  const dono = papel === "franqueado", atraso = t.feito ? diasEntre(t.prazo, t.feito) : 0;
  const prazo = t.feito ? `<span class="text-ok font-medium">Concluída em ${fDia(t.feito)}${atraso > 0 ? `, ${plural(atraso, "dia", "dias")} depois do prazo` : ""}</span>`
    : t.atrasada ? `<span class="text-bad font-semibold">Atrasada, era para ${fDia(t.prazo)}</span>` : `<span>Prazo ${fDia(t.prazo)}</span>`;
  const ab = comentariosAbertos.has(t.tid);
  return `<li class="py-4" data-tarefa="${t.tid}">
    <div class="flex gap-3">
      ${dono ? `<input type="checkbox" class="size-5 mt-0.5 shrink-0 accent-navy-900 cursor-pointer" data-feito="${t.tid}" ${t.feito ? "checked" : ""} aria-label="Concluir: ${t.texto}">`
        : `<i data-lucide="${t.feito ? "circle-check" : t.atrasada ? "circle-alert" : "circle"}" class="ic mt-0.5 ${t.feito ? "text-ok" : t.atrasada ? "text-bad" : "text-mute"}"></i>`}
      <div class="grow min-w-0">
        <p class="font-medium leading-snug ${t.feito ? "line-through text-mute" : ""}">${t.texto}</p>
        <p class="text-sm mt-1 flex flex-wrap gap-x-4 gap-y-1"><span class="text-mute">${CRITERIOS[t.k]}, nota ${fDec(t.nota)}</span>${prazo}${t.revisada ? `<span class="text-ok font-medium">Aprovada pelo consultor</span>` : t.feito && t.marcada ? `<span class="text-mute">Aguardando o consultor</span>` : ""}</p>
        ${dono ? `<label class="mt-2 flex items-center gap-2 text-sm text-mute">Responsável<input type="text" maxlength="40" class="h-8 w-52 max-w-full rounded border border-line px-2 text-ink" data-responsavel="${t.tid}" value="${esc(t.responsavel)}"></label>` : `<p class="text-sm text-mute mt-1">Responsável: ${esc(t.responsavel)}</p>`}
        ${t.fotos.length ? `<div class="flex flex-wrap gap-2 mt-2.5">${t.fotos.map((f, i) => `<button type="button" data-ver-foto="${t.tid}" data-n="${i}" class="rounded-md overflow-hidden border border-line"><img src="${/^data:image\/jpeg;base64,[\w+/=]+$/.test(f) ? f : ""}" alt="Foto ${i + 1} da tarefa" class="size-16 object-cover"></button>`).join("")}</div>` : ""}
        <div class="flex flex-wrap items-center mt-1.5 -ml-2.5">
          ${dono ? `<label class="${btnLeve} focus-within:outline-3 focus-within:outline-gold-500"><i data-lucide="camera" class="ic-s"></i>Anexar foto<input type="file" accept="image/*" multiple class="sr-only" data-foto="${t.tid}"></label>` : ""}
          <button type="button" class="${btnLeve}" data-comentarios="${t.tid}" aria-expanded="${ab}"><i data-lucide="message-square" class="ic-s"></i>${t.comentarios.length ? plural(t.comentarios.length, "comentário", "comentários") : "Comentar"}</button>
          ${!dono && t.feito && t.marcada && !t.revisada ? `<button type="button" class="${btnLeve}" data-aprovar="${t.tid}"><i data-lucide="check" class="ic-s"></i>Aprovar</button>` : ""}
          ${!dono && t.feito ? `<button type="button" class="${btnLeve}" data-reabrir="${t.tid}"><i data-lucide="rotate-ccw" class="ic-s"></i>Reabrir</button>` : ""}
        </div>
        ${ab ? `<div class="mt-2 rounded-md bg-ice p-3">${t.comentarios.map(c => `<p class="text-sm mb-2"><span class="font-semibold">${esc(c.autor)}</span> <span class="text-mute">${esc(c.quando)}</span><span class="block break-words">${esc(c.texto)}</span></p>`).join("")}
          <form data-comentar="${t.tid}" class="flex gap-2"><input type="text" maxlength="300" class="campo h-10 min-w-0" data-rascunho="c-${t.tid}" placeholder="Escreva um comentário" aria-label="Comentário"><button class="botao-azul h-10 px-3">Enviar</button></form></div>` : ""}
      </div>
    </div></li>`;
}
// Abertas primeiro; concluídas no fim, da mais antiga para a mais recente (a que acabou de ser marcada vai para o último lugar).
const ordemTarefas = t => [...t.filter(x => !x.feito), ...t.filter(x => x.feito).sort((x, y) => x.feito.localeCompare(y.feito))];
function renderPlano(el, id, papel) {
  const a = ultima(id), t = tarefasDe(a), p = andamento(t);
  preservar(el, () => {
    el.innerHTML = `<div class="flex flex-wrap items-start justify-between gap-2"><div><h2 class="subtitulo">Plano de ação${papel === "consultor" ? `, ${rotuloLoja(id)}` : ""}</h2><p class="text-sm text-mute mt-0.5">${t.length ? `Critérios com nota abaixo de ${NOTA_ALERTA} na auditoria de ${mesLongo(a.mes)}.` : `Gerado a partir de ${mesLongo(a.mes)}.`}</p></div>
      ${t.length ? `<p class="font-semibold">${p.feitas} de ${p.total} ${p.total === 1 ? "concluída" : "concluídas"}${p.atrasadas ? `<span class="text-bad">, ${plural(p.atrasadas, "atrasada", "atrasadas")}</span>` : ""}</p>` : ""}</div>` +
      (t.length ? `<div class="h-2 rounded-full bg-navy-100 mt-3" role="progressbar" aria-label="Tarefas concluídas" aria-valuenow="${p.pct}" aria-valuemin="0" aria-valuemax="100"><div class="h-2 rounded-full bg-ok" style="width:${p.pct}%"></div></div><ul class="mt-2 divide-y divide-line">${ordemTarefas(t).map(x => htmlTarefa(x, papel)).join("")}</ul>`
        : `<p class="mt-4 rounded-md bg-ok-bg text-ok px-4 py-3 font-medium">Nenhum critério abaixo de ${NOTA_ALERTA}; mantenha a rotina atual.</p>`);
  });
  icones();
}
let planoAberto = null;
function atualizarPlanos() {
  if (planoAberto && $("#dlg-plano").open) renderPlano($("#dlg-plano-corpo"), planoAberto, "consultor");
  if (sessao.papel === "franqueado") renderLoja(); else if (sessao.papel === "consultor") { renderCarteira(); renderCards(); icones(); }
}
function abrirPlano(id) { planoAberto = id; renderPlano($("#dlg-plano-corpo"), id, "consultor"); $("#dlg-plano").showModal(); $("#dlg-plano").scrollTop = 0; }

// Reduz a foto antes de guardar, para caber no navegador.
const reduzirFoto = arq => new Promise((ok, erro) => {
  const url = URL.createObjectURL(arq), im = new Image();
  im.onload = () => {
    const f = Math.min(1, 900 / Math.max(im.width, im.height)), c = document.createElement("canvas");
    c.width = Math.round(im.width * f); c.height = Math.round(im.height * f);
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    ok(c.toDataURL("image/jpeg", 0.7));
  };
  im.onerror = () => { URL.revokeObjectURL(url); erro(); };
  im.src = url;
});
async function anexarFotos(tid, arquivos) {
  const atuais = (gestao.planos[tid] || {}).fotos || [], vagas = 4 - atuais.length;
  if (vagas <= 0) { toast("Cada tarefa aceita até 4 fotos. Remova uma para anexar outra."); return; }
  const novas = [];
  for (const f of [...arquivos].slice(0, vagas)) { try { novas.push(await reduzirFoto(f)); } catch (e) { toast(`Não foi possível ler ${f.name}. Use uma imagem JPG ou PNG.`); } }
  if (!novas.length) return;
  if (!mudarTarefa(tid, { fotos: [...atuais, ...novas] })) {
    mudarTarefa(tid, { fotos: atuais });
    toast("O armazenamento deste navegador está cheio. Remova fotos antigas para anexar novas.");
  }
  atualizarPlanos();
}

/* Conversas */
function renderChat(el, id, de) {
  const m = gestao.chat[id] || [], l = loja(id), outro = de === "franqueado" ? l.consultor : l.franqueado;
  preservar(el, () => {
    el.innerHTML = `<div class="space-y-3 max-h-80 overflow-y-auto pr-1" data-mensagens tabindex="0" role="log" aria-label="Conversa com ${outro}">${m.length ? m.map(x => `<div class="${x.de === de ? "ml-8" : "mr-8"}"><p class="text-[13px] text-mute ${x.de === de ? "text-right" : ""}">${x.de === de ? "Você" : esc(x.autor)}, ${esc(x.quando)}</p><p class="mt-0.5 rounded-lg px-3.5 py-2.5 text-[15px] leading-snug break-words ${x.de === de ? "bg-navy-900 text-white" : "bg-ice"}">${esc(x.texto)}</p></div>`).join("")
      : `<p class="text-mute text-[15px]">Nenhuma mensagem ainda. Escreva para ${outro}.</p>`}</div>
      <form data-chat="${id}" data-de="${de}" class="mt-4 flex gap-2"><input type="text" maxlength="500" class="campo min-w-0" data-rascunho="chat-${id}" placeholder="Escreva uma mensagem" aria-label="Mensagem para ${outro}"><button class="botao-azul">Enviar</button></form>`;
  });
  const c = el.querySelector("[data-mensagens]");
  c.scrollTop = c.scrollHeight;
}
const semResposta = id => { const m = (gestao.chat[id] || []).at(-1); return m && m.de === "franqueado" ? m : null; };

/* Últimas atualizações de uma loja, para os cards */
function atualizacoes(id) {
  const a = ultima(id), t = tarefasDe(a);
  return [
    { d: dataAuditoria(a), i: "clipboard-check", t: `Auditoria de ${mesLongo(a.mes)}: nota ${fDec(a.nota)}` },
    ...t.filter(x => x.feito).map(x => ({ d: x.feito, i: "check", t: `Tarefa concluída: ${x.texto.toLowerCase()}` })),
    ...t.filter(x => x.atrasada).map(x => ({ d: x.prazo, i: "circle-alert", t: `Prazo vencido: ${x.texto.toLowerCase()}`, ruim: 1 })),
    ...gestao.visitas.filter(v => v.loja === id && v.feita).map(v => ({ d: v.feita, i: "map-pin-check", t: "Visita de campo concluída" }))
  ].filter(x => x.d <= hojeISO()).sort((x, y) => y.d.localeCompare(x.d)).slice(0, 4);
}
const listaAtualizacoes = id => `<ul class="space-y-2">${atualizacoes(id).map(x => `<li class="flex gap-2.5 text-sm leading-snug"><i data-lucide="${x.i}" class="ic-s mt-0.5 ${x.ruim ? "text-bad" : "text-navy-700"}"></i><span class="grow">${esc(x.t)}</span><span class="text-mute whitespace-nowrap">${fDia(x.d)}</span></li>`).join("")}</ul>`;

/* ============================================================
   10C. MAPA INTERATIVO
   ============================================================ */
const VISTAS = { "Rede inteira": [[-23.05, -43.62], [-22.79, -43.02]], "Zona Sul e Centro": [[-22.998, -43.27], [-22.898, -43.155]], "Niterói": [[-22.985, -43.125], [-22.885, -43.03]] };
const mapas = {};
const CINZA = "#8A99AE";
const linhaResumo = (t, v) => `<dt>${t}</dt><dd>${v}</dd>`;

// Desenha ou atualiza um mapa. Os contornos vêm no arquivo; nenhum serviço externo de mapas é usado.
// o: lojas, cor(id), texto(id), resumo(id), clique(id), sel, vista (nome em VISTAS), sempreTexto
function desenharMapa(elId, o) {
  const el = document.getElementById(elId);
  if (!window.L) { el.innerHTML = `<p class="p-6 text-mute">O mapa não carregou. Verifique a conexão com a internet e recarregue a página.</p>`; return; }
  let m = mapas[elId];
  if (!m) {
    const map = L.map(el, { zoomSnap: 0.25, scrollWheelZoom: false, zoomControl: false, minZoom: 9, maxZoom: 16, maxBounds: [[-23.35, -44.1], [-22.5, -42.7]] });
    L.control.zoom({ zoomInTitle: "Aproximar", zoomOutTitle: "Afastar" }).addTo(map);
    map.attributionControl.setPrefix(false).addAttribution("Bairros: Prefeitura do Rio (ODbL). Municípios: Click That Hood");
    L.geoJSON(CONTORNOS, { interactive: false, style: f => f.properties.n === "Niterói" ? { color: "#A9B8CC", weight: 1, fillColor: "#FFFFFF", fillOpacity: 1 } : { color: "#CBD6E3", weight: 1, fillColor: "#F1F4F8", fillOpacity: 1 } }).addTo(map);
    const bairros = L.geoJSON(BAIRROS, { interactive: false }).addTo(map), calor = L.layerGroup().addTo(map), pins = L.layerGroup().addTo(map);
    [["Niterói", -22.938, -43.075], ["Baía de Guanabara", -22.848, -43.15], ["Floresta da Tijuca", -22.957, -43.29], ["Oceano Atlântico", -23.04, -43.28]].forEach(([n, a, b]) => L.marker([a, b], { interactive: false, keyboard: false, icon: L.divIcon({ className: "nome-mapa", html: n, iconSize: [150, 18] }) }).addTo(map));
    m = mapas[elId] = { map, bairros, calor, pins, marcas: {}, livre: false };
    m.enquadrar = () => {
      if (m.livre) return;
      if (m.o.vista) map.fitBounds(VISTAS[m.o.vista], { animate: false });
      else map.fitBounds(L.latLngBounds(m.o.lojas.map(i => COORD[i])), { animate: false, maxZoom: 13, paddingTopLeft: [60, 80], paddingBottomRight: [60, 40] });
    };
    map.on("dragstart", () => { m.livre = true; });
    el.querySelector(".leaflet-control-zoom").addEventListener("click", () => { m.livre = true; });
    map.on("zoomend", () => el.classList.toggle("perto", m.o.sempreTexto || map.getZoom() >= 12.25));
    map.on("resize", () => m.enquadrar());
    // Empurra o resumo para dentro do mapa quando ele passaria da borda.
    map.on("tooltipopen", ev => {
      const ajustar = () => {
        const b = ev.tooltip.getElement();
        if (!b) return;
        b.style.marginTop = "0";
        const x = b.getBoundingClientRect(), c = el.getBoundingClientRect();
        if (x.bottom > c.bottom - 8 || x.top < c.top + 8) b.style.marginTop = Math.max(Math.min(0, c.bottom - 8 - x.bottom), c.top + 8 - x.top) + "px";
      };
      ajustar();
      requestAnimationFrame(ajustar);
    });
    map.on("focus", () => map.scrollWheelZoom.enable());
    map.on("blur", () => map.scrollWheelZoom.disable());
  }
  const chave = (o.vista || "") + o.lojas.join();
  const mudou = m.chave !== chave;
  m.o = o; m.chave = chave;
  m.map.invalidateSize({ animate: false });
  if (mudou) m.livre = false;
  if (mudou || !m.pronto) { m.enquadrar(); m.pronto = true; }
  el.classList.toggle("perto", o.sempreTexto || m.map.getZoom() >= 12.25);
  m.bairros.setStyle(f => o.lojas.includes(f.properties.l) ? { color: "#7F92AD", weight: 1, fillColor: o.cor(f.properties.l), fillOpacity: 0.34 } : { color: "#D3DCE7", weight: 0.7, fillColor: "#FFFFFF", fillOpacity: 1 });
  m.calor.clearLayers(); m.pins.clearLayers(); m.marcas = {};
  const noRio = new Set(BAIRROS.features.map(f => f.properties.l));
  o.lojas.forEach(id => {
    const cor = o.cor(id), claro = cor === ESTILO["Atenção"].cor || cor === "#E9EDF2";
    if (!noRio.has(id)) L.circle(COORD[id], { radius: 900, interactive: false, stroke: false, fillColor: cor, fillOpacity: 0.34 }).addTo(m.calor);
    const ic = L.divIcon({ className: "", iconSize: [0, 0], html: `<span class="pino ${o.sel === id ? "sel" : ""}" data-pino="${id}"><svg viewBox="0 0 38 50" aria-hidden="true"><path d="M19 48.5C19 48.5 36 30 36 18.5A17 17 0 1 0 2 18.5C2 30 19 48.5 19 48.5Z" fill="${cor}" stroke="#fff" stroke-width="2"/></svg><b style="color:${claro ? "#2B1C00" : "#fff"}">${o.texto(id)}</b></span>` });
    const mk = L.marker(COORD[id], { icon: ic, title: "", zIndexOffset: o.sel === id ? 1000 : 0 }).addTo(m.pins);
    mk.bindTooltip(() => o.resumo(id), { direction: "auto", className: "resumo", opacity: 1, offset: [o.sempreTexto ? 16 : 12, o.sempreTexto ? -24 : -16] });
    mk.on("click", () => { mk.closeTooltip(); m.map.scrollWheelZoom.disable(); m.o.clique(id); });
    const e = mk.getElement();
    e.setAttribute("role", "button");
    e.setAttribute("aria-label", `${rotuloLoja(id)}, abrir o card`);
    e.addEventListener("keydown", ev => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); m.o.clique(id); } });
    m.marcas[id] = mk;
  });
}
const corStatus = id => ultima(id).mes < MES_IND ? CINZA : ESTILO[statusDe(ultima(id).nota)].cor;
function destacar(el) { el.classList.remove("cartao-novo"); void el.offsetWidth; el.classList.add("cartao-novo"); }

/* ============================================================
   11. FRANQUIA
   ============================================================ */
const rede = { sel: null, ordem: "nota", desc: true, todosAlertas: false, todoRanking: false, mes: null, modo: "nota", vista: "Rede inteira",
  ordemAlerta: "urgencia", descAlerta: true, motivoAlerta: "", consultorAlerta: "", resumoDe: null, resumoAte: null };

// Mostra a rede como ela estava no fechamento de um mês: some com tudo o que veio depois.
let semCorte = null;   // auditorias do perfil antes do corte por mês
function noMes(M, fn) {
  const A = auditorias, T = todasAuditorias, m = MES_IND, s = semCorte;
  semCorte = s || A;
  auditorias = A.filter(a => a.mes <= M); todasAuditorias = T.filter(a => a.mes <= M); MES_IND = M;
  try { return fn(); } finally { auditorias = A; todasAuditorias = T; MES_IND = m; semCorte = s; }
}
const naVisao = fn => rede.mes && rede.mes !== "todos" ? noMes(rede.mes, fn) : fn();
const variacaoNota = id => { const a = ultima(id), p = penultima(id); return p && a.mes >= MES_IND ? arred1(a.nota - p.nota) : null; };
const posicao = id => emDia().some(l => l.id === id) ? 1 + emDia().filter(l => ultima(l.id).nota > ultima(id).nota).length : null;
const semBase = t => `<span class="text-mute">${t}</span>`;

function renderRede() {
  naVisao(renderRedeMes);
  // Os gráficos mostram sempre o período inteiro.
  const parada = LOJAS.filter(l => l.reforma), dez = LOJAS.filter(l => ultima(l.id).mes > MES_IND).length, meses = mesesNota();
  $("#rf-sub").textContent = parada.map(l => `${rotuloLoja(l.id)}, em reforma, só tem dados até ${mesNome(ultimoMes(l.id))}`).join("; ") + ".";
  $("#rn-sub").textContent = dez ? `Em ${mesNome(MES_NOVA_VISTORIA)}, lojas ainda sem auditoria entram com a última nota.` : "Média simples das notas de cada mês.";
  if (!$("#sec-rede").hidden) renderMapaRede();
  if (!$("#sec-evolucao").hidden) {
    colunas("g-rede-fat", MESES_IND.map(mesCurto), MESES_IND.map(m => indicador("", m).fat), "Faturamento da rede");
    linhas("g-rede-nota", meses.map(mesCurto), [{ nome: "Nota média da rede", d: meses.map(m => notaEm("", m)), cor: COR.azul }]);
  }
}
function renderRedeMes() {
  const M = MES_IND, P = mesAnterior(M), at = indicador("", M), an = P ? indicador("", P) : null, ativas = emDia(), com = ativas.filter(l => penultima(l.id));
  const nota = media(ativas.map(l => ultima(l.id).nota)), antes = com.length ? media(com.map(l => penultima(l.id).nota)) : null;
  const al = lojasEmAlerta(), dez = LOJAS.filter(l => ultima(l.id).mes > M).length, p = andamento(ativas.flatMap(l => planoDe(l.id)));
  if (!rede.sel) rede.sel = al[0] ? al[0].id : LOJAS[0].id;
  $("#r-mes").value = rede.mes || "";
  $("#r-sub").textContent = rede.mes === "todos" ? `Histórico de ${mesLongo(MESES_IND[0])} a ${mesLongo(MESES_IND.at(-1))}, somando todos os meses.` : rede.mes ? `A rede como fechou em ${mesLongo(M)}: ${ativas.length} lojas com auditoria.` : `32 lojas e 18 franqueados no Rio e em Niterói. Vendas de ${mesLongo(M)} e última nota de cada loja${dez ? `, com ${plural(dez, "auditoria", "auditorias")} de ${mesLongo(MES_NOVA_VISTORIA)}` : ""}.`;
  const primeiro = semBase("Primeiro mês da base");
  $("#r-numeros").innerHTML =
    cardKpi("Nota média da rede", fDec(nota), antes == null ? primeiro : `${variacaoTexto(arred1(arred1(nota) - arred1(antes)))}<span>ante a auditoria anterior</span>`) +
    cardKpi(`Faturamento em ${mesCurto(M)}`, fReais(at.fat), P ? `${variacaoTexto(arred1(mom("", M)), "%")}<span>ante ${mesCurto(P)}</span>` : primeiro) +
    cardKpi("NPS médio", fDec(at.nps, 0), P ? `${variacaoTexto(Math.round(at.nps) - Math.round(an.nps), " pts", 0)}<span>ante ${mesCurto(P)}</span>` : primeiro) +
    cardKpi("Planos de ação", p.total ? `${p.pct}%` : "Sem tarefas", p.total ? `<span>${p.feitas} de ${p.total} tarefas concluídas, ${p.noPrazo} no prazo</span>${p.atrasadas ? `<span class="font-semibold text-bad">${plural(p.atrasadas, "atrasada", "atrasadas")}</span>` : ""}` : "") +
    `<div class="rounded-lg border p-5 bg-bad-bg border-[#EBB5AF]"><p class="text-sm flex justify-between">Lojas em alerta<i data-lucide="siren" class="ic text-bad"></i></p><p class="text-[32px] leading-tight font-bold text-bad mt-1">${al.length} de ${ativas.length}</p><p class="text-sm mt-1.5">${al.filter(a => a.baixa).length} com nota abaixo de ${NOTA_ALERTA}, ${al.filter(a => a.caindo).length} em queda seguida</p></div>`;
  renderSelo();
  renderEnvio();
  renderAlertas(al);
  renderRanking();
  renderFormatos();
  renderResumoLoja();
}

/* Mapa da rede */
const COR_VAR = v => v == null ? CINZA : v >= 0.3 ? ESTILO["Conforme"].cor : v <= -0.3 ? ESTILO["Crítico"].cor : "#E9EDF2";
function renderMapaRede() {
  naVisao(() => {
    const nota = rede.modo === "nota", ativas = emDia();
    const dados = Object.fromEntries(LOJAS.map(l => { const a = ultima(l.id), v = variacaoNota(l.id), pos = posicao(l.id); return [l.id, { cor: nota ? corStatus(l.id) : COR_VAR(v), texto: nota ? fDec(a.nota) : v == null ? "?" : fSinal(v),
      resumo: `<p class="font-bold text-base">${rotuloLoja(l.id)}</p><dl>${linhaResumo("Franqueado", esc(l.franqueado))}${linhaResumo("Pontuação atual", `${fDec(a.nota)} <span class="${ESTILO[statusDe(a.nota)].texto}">${statusDe(a.nota)}</span>`)}${linhaResumo("Ranking", pos ? `${pos}º de ${ativas.length}` : "fora, em reforma")}${nota ? "" : linhaResumo("Variação no mês", v == null ? "sem base" : fSinal(v))}</dl>` }]; }));
    desenharMapa("mapa", { lojas: LOJAS.map(l => l.id), cor: i => dados[i].cor, texto: i => dados[i].texto, resumo: i => dados[i].resumo, clique: i => selecionarLoja(i, "card"), sel: rede.sel, vista: rede.vista });
    const leg = (cor, t) => `<span class="inline-flex items-center gap-2"><span class="size-3 rounded-full border border-black/10" style="background:${cor}"></span>${t}</span>`;
    const n = f => ativas.filter(l => f(l.id)).length, st = s => n(i => statusDe(ultima(i).nota) === s), fora = LOJAS.length - ativas.length;
    $("#m-legenda").innerHTML = (nota
      ? leg(ESTILO["Conforme"].cor, `Conforme, 7,5 ou mais (${st("Conforme")})`) + leg(ESTILO["Atenção"].cor, `Atenção, 6,0 a 7,4 (${st("Atenção")})`) + leg(ESTILO["Crítico"].cor, `Crítico, abaixo de 6,0 (${st("Crítico")})`)
      : MES_IND === MESES_IND[0] ? leg(CINZA, "Junho é o primeiro mês da base, sem comparação")
      : leg(ESTILO["Conforme"].cor, `Subiu 0,3 ou mais (${n(i => variacaoNota(i) >= 0.3)})`) + leg("#E9EDF2", `Quase igual (${n(i => Math.abs(variacaoNota(i)) < 0.3)})`) + leg(ESTILO["Crítico"].cor, `Caiu 0,3 ou mais (${n(i => variacaoNota(i) <= -0.3)})`)) + (fora && (nota || MES_IND !== MESES_IND[0]) ? leg(CINZA, `Em reforma (${fora})`) : "");
    $$("#m-modo [data-modo]").forEach(b => b.setAttribute("aria-pressed", b.dataset.modo === rede.modo));
    $$("#m-vistas [data-vista]").forEach(b => b.setAttribute("aria-pressed", b.dataset.vista === rede.vista));
  });
}

function renderResumoLoja() {
  const id = rede.sel, l = loja(id), a = ultima(id), M = ultimoMes(id), i = indicador(id, M), st = statusDe(a.nota), al = alerta(id), c = mom(id, M), pos = posicao(id);
  const li = (t, v) => `<div class="flex justify-between gap-4 py-1.5 border-b border-line"><dt class="text-mute">${t}</dt><dd class="font-semibold text-right">${v}</dd></div>`;
  $("#m-resumo").innerHTML = `
    <div class="flex items-start justify-between gap-3">
      <div><p class="text-sm font-medium text-gold-600">${id}</p><h3 class="text-xl font-bold text-navy-900 leading-tight" tabindex="-1" id="m-resumo-t">${esc(l.nome)}</h3><p class="text-sm text-mute mt-1">${l.formato}, nota de ${mesLongo(a.mes)}</p></div>
      <p class="text-5xl font-bold leading-none ${ESTILO[st].texto}">${fDec(a.nota)}</p>
    </div>
    <div class="mt-3 flex flex-wrap gap-1.5">${selo(st)}${l.reforma ? `<span class="selo bg-ice text-ink">Em reforma</span>` : ""}${al && al.q >= QUEDAS_ALERTA ? `<span class="selo bg-bad-bg text-bad">${al.q} quedas seguidas</span>` : ""}</div>
    <dl class="mt-4 text-[15px] border-t border-line">
      ${li("Ranking", pos ? `${pos}º de ${emDia().length}` : "fora, em reforma")}
      ${li(`Faturamento em ${mesCurto(M)}`, fReais(i.fat))}
      ${li("Crescimento m/m", pctOuTraco(c))}
      ${li("Participação na rede", fDec(participacao(id, M)) + "%")}
      ${li("Plano de ação", textoPlano(id))}
      ${li("Próxima visita", textoProxima(id))}
      ${li("Franqueado", esc(l.franqueado))}
      ${li("Consultor", esc(l.consultor))}
    </dl>
    <h4 class="font-semibold mt-4 mb-2">Últimas atualizações</h4>${listaAtualizacoes(id)}
    <div class="mt-4 pt-4 border-t border-line">${botaoDocs(id)}<div class="mt-1 -ml-2.5">${botaoPdf(a, `Abrir PDF de ${mesLongo(a.mes)}`)}</div></div>`;
  icones();
}
// destino: "card" leva ao card da loja; "mapa" mostra a loja no mapa.
function selecionarLoja(id, destino) {
  rede.sel = id;
  if ($("#sec-rede").hidden) abrirAba("rede");
  naVisao(renderResumoLoja);
  renderMapaRede();
  const card = $("#m-resumo");
  if (destino === "mapa" && mapas.mapa) {
    mapas.mapa.livre = true;
    mapas.mapa.map.setView(COORD[id], Math.max(mapas.mapa.map.getZoom(), 13), { animate: false });
    $("#mapa").scrollIntoView({ block: "center" });
  } else {
    const r = card.getBoundingClientRect();
    if (r.top < 60 || r.top > innerHeight * 0.6) card.scrollIntoView({ block: "start" });
  }
  destacar(card);
  $("#m-resumo-t").focus({ preventScroll: true });
}

/* Selo de evolução */
function verdeSeguido(id) { const s = auditoriasDe(id); let n = 0; for (let i = s.length - 1; i >= 0 && s[i].nota >= 7.5; i--) n++; return n; }
function destaques() {
  const at = emDia().map(l => l.id), melhor = (v, f) => { const x = at.map(i => ({ i, v: v(i) })).filter(y => y.v != null), m = x.length ? f(...x.map(y => y.v)) : null; return { v: m, l: x.filter(y => y.v === m).map(y => y.i).sort((a, b) => ultima(b).nota - ultima(a).nota) }; };
  return {
    subiu: melhor(variacaoNota, Math.max), verde: melhor(verdeSeguido, Math.max), nps: melhor(i => indicador(i, MES_IND)?.nps ?? null, Math.max),
    plano: melhor(i => { const t = planoDe(i); return t.length && t.every(x => x.feito) ? Math.max(...t.map(x => diasEntre(x.base, x.feito))) : null; }, Math.min)
  };
}
const nomes = l => l.length <= 2 ? l.map(i => loja(i).nome).join(" e ") : `${loja(l[0]).nome} e mais ${l.length - 1}`;
function renderSelo() {
  const d = destaques(), s = d.subiu.v > 0 ? d.subiu.l[0] : null, li = (t, v) => `<div class="flex justify-between gap-4"><dt class="text-navy-200">${t}</dt><dd class="font-semibold text-right">${v}</dd></div>`;
  $("#r-selo").innerHTML = `<h2 class="font-bold text-lg flex items-center gap-2.5"><i data-lucide="award" class="text-gold-400" style="width:24px;height:24px"></i>Selo de evolução, ${mesLongo(MES_IND)}</h2>
    ${s ? `<p class="text-navy-200 mt-4">Loja que mais subiu desde a auditoria anterior</p><p class="text-3xl font-bold mt-1" style="font-stretch:110%">${rotuloLoja(s)}</p><p class="text-gold-400 font-semibold mt-1.5">De ${fDec(penultima(s).nota)} para ${fDec(ultima(s).nota)}, ${fSinal(d.subiu.v)}</p><button type="button" class="botao mt-4 bg-gold-400 text-navy-950 hover:bg-[#F0C06A]" data-incentivar="${s}"><i data-lucide="party-popper" class="ic"></i>Parabenizar a loja</button>` : `<p class="text-navy-200 mt-4">${penultima(LOJAS[0].id) ? "Nenhuma loja subiu neste mês." : "Junho é o primeiro mês da base, sem comparação."}</p>`}
    <dl class="mt-5 pt-4 border-t border-navy-800 space-y-2 text-[15px]">
      ${li("Mais meses seguidos no verde", d.verde.v ? `${nomes(d.verde.l)}, ${plural(d.verde.v, "mês", "meses")}` : "nenhuma")}
      ${li("Plano de ação mais rápido", d.plano.v != null ? `${nomes(d.plano.l)}, ${plural(d.plano.v, "dia", "dias")}` : "nenhum concluído ainda")}
      ${li("Melhor NPS", `${nomes(d.nps.l)}, ${fDec(d.nps.v, 0)}`)}
    </dl><p class="text-sm text-navy-200 mt-5">O selo aparece no portal do franqueado e no resumo.</p>`;
}

/* Incentivo à loja destaque */
let lojaIncentivo = null;
function abrirIncentivo(id) {
  lojaIncentivo = id;
  const l = loja(id), a = ultima(id), p = penultima(id);
  $("#in-t").textContent = `Parabenizar ${rotuloLoja(id)}`;
  $("#in-sub").textContent = `Para ${l.franqueado}; nota de ${fDec(p.nota)} para ${fDec(a.nota)} em ${mesLongo(a.mes)}.`;
  $("#in-msg").value = `Parabéns, ${l.franqueado.split(" ")[0]}! A loja ${rotuloLoja(id)} foi a que mais evoluiu na rede em ${mesLongo(a.mes)}, de ${fDec(p.nota)} para ${fDec(a.nota)}. Agradeça à equipe por nós.`;
  $("#in-bonus").value = "";
  $("#in-erro").hidden = true;
  $("#dlg-incentivo").showModal();
}
function enviarIncentivo(e) {
  e.preventDefault();
  const msg = $("#in-msg").value.trim();
  $("#in-erro").hidden = !!msg;
  if (!msg) { $("#in-msg").focus(); return; }
  (gestao.incentivos = gestao.incentivos || []).push({ loja: lojaIncentivo, msg, bonus: $("#in-bonus").value, quando: agora() });
  salvarGestao();
  $("#dlg-incentivo").close();
  toast(`Mensagem enviada para ${loja(lojaIncentivo).franqueado}.`);
}

/* Resumo */
// Um período é guardado como "2026-11" (um mês) ou "2026-09_2026-11" (de setembro a novembro).
const chavePeriodo = (de, ate) => de === ate ? ate : `${de}_${ate}`;
const periodoDe = k => { const [de, ate = de] = k.split("_"); return { de, ate }; };
const textoPeriodo = k => { const { de, ate } = periodoDe(k); return de === ate ? mesLongo(ate) : `${mesLongo(de)} a ${mesLongo(ate)}`; };
const nomeResumo = k => `Resumo_Rede_${k}.pdf`;
function periodoResumo() {
  const ate = rede.resumoAte || MES_IND, de = rede.resumoDe && rede.resumoDe <= ate ? rede.resumoDe : ate;
  return { de, ate, k: chavePeriodo(de, ate) };
}
function renderEnvio() {
  const P = periodoResumo(), q = gestao.envios[P.k], op = sel => MESES_IND.map(m => `<option value="${m}" ${m === sel ? "selected" : ""}>${mesLongo(m)}</option>`).join("");
  $("#r-resumo").innerHTML = `<h2 class="subtitulo">Resumo automático</h2><p class="text-[15px] text-mute mt-1">Notas, ranking, alertas e planos de ação de ${textoPeriodo(P.k)}, montados a partir dos dados do portal.</p>
    <div class="mt-4 grid grid-cols-2 gap-3"><div><label class="rotulo" for="r-de">De</label><select id="r-de" class="campo">${op(P.de)}</select></div><div><label class="rotulo" for="r-ate">Até</label><select id="r-ate" class="campo">${op(P.ate)}</select></div></div>
    <div class="mt-2 flex flex-wrap gap-1" role="group" aria-label="Atalhos de período">${[[1, "Só o último mês"], [3, "Últimos 3 meses"], [6, "Últimos 6 meses"]].map(([n, t]) => `<button type="button" class="kpi h-9" data-periodo="${n}">${t}</button>`).join("")}</div>
    <div class="mt-4 rounded-md border border-line p-3.5 flex items-center gap-3"><i data-lucide="file-text" class="text-bad" style="width:28px;height:28px"></i><div><p class="font-semibold break-all">${nomeResumo(P.k)}</p><p class="text-sm text-mute">${q ? `Enviado à rede em ${new Date(q).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : "Ainda não enviado"}</p></div></div>
    <div class="mt-4 flex flex-wrap gap-2"><button id="r-pdf" class="botao-azul"><i data-lucide="file-text" class="ic"></i>Abrir PDF</button><button id="r-enviar" class="botao-claro"><i data-lucide="send" class="ic"></i>${q ? "Enviar de novo" : "Enviar à rede"}</button></div>
    <p class="text-sm text-mute mt-3">Cada franqueado e cada consultor recebe no portal a versão só com as lojas dele.</p>`;
}
// Monta o PDF com o que o perfil aberto pode ver: rede inteira, carteira ou lojas do franqueado.
function pdfResumo(M, de = M) {
  if (!window.jspdf) return null;
  return noMes(M, () => {
    const d = new jspdf.jsPDF({ unit: "pt", format: "a4" }), X = 40, W = 515, dono = sessao.papel === "franquia" ? "Rede Grão Dourado" : sessao[sessao.papel];
    let y = 120;
    const f = (tam, peso = "normal", cor = [15, 30, 51]) => { d.setFont("helvetica", peso); d.setFontSize(tam); d.setTextColor(...cor); };
    const cabe = h => { if (y + h > 790) { d.addPage(); y = 56; } };
    const titulo = t => { cabe(60); y += 14; f(13, "bold", [14, 39, 72]); d.text(t, X, y); y += 18; };
    const par = t => { f(10.5); d.splitTextToSize(t, W).forEach(l => { cabe(15); f(10.5); d.text(l, X, y); y += 15; }); };
    const tab = (cab, ls, larg) => {
      const linha = (c, peso, fundo) => { cabe(18); if (fundo) { d.setFillColor(232, 237, 243); d.rect(X, y - 11, W, 16, "F"); } f(9, peso); let x = X + 4; c.forEach((v, i) => { const dir = larg[i] < 0, w = Math.abs(larg[i]); const s = String(v); let tam = 9; while (d.getTextWidth(s) > w - 8 && tam > 6.5) d.setFontSize(tam -= 0.25); d.text(s, dir ? x + w - 8 : x, y, { align: dir ? "right" : "left" }); d.setFontSize(9); x += w; }); y += 16; };
      linha(cab, "bold", true); ls.forEach(l => linha(l, "normal"));
    };
    const pct = v => v == null ? "sem dados" : fPct(arred1(v));
    d.setFillColor(14, 39, 72); d.rect(0, 0, 596, 90, "F");
    f(18, "bold", [255, 255, 255]); d.text("Prisma Consultoria", X, 44);
    f(12, "normal", [255, 255, 255]); d.text(`Resumo | ${textoPeriodo(chavePeriodo(de, M))} | ${dono}`, X, 66);
    const at = emDia(), R = prontos() ? doMes(M) : naRede(() => ({ nota: media(emDia().map(l => ultima(l.id).nota)), mom: mom("", M) })), ind = indicador("", M), pl = andamento(at.flatMap(l => planoDe(l.id))), al = lojasEmAlerta();
    titulo(de < M ? `Números de ${mesLongo(M)}` : "Números do mês");
    par(`Nota média: ${at.length ? fDec(media(at.map(l => ultima(l.id).nota))) : "sem auditoria"}${sessao.papel === "franquia" ? "" : ` (média da rede: ${fDec(R.nota)})`}`);
    if (ind) par(`Faturamento: ${fReais(ind.fat)} (${pct(mom("", M))} sobre o mês anterior${sessao.papel === "franquia" ? "" : `; rede: ${pct(R.mom)}`})`);
    if (ind) par(`NPS médio: ${fDec(ind.nps, 0)}`);
    par(`Planos de ação: ${pl.total ? `${pl.feitas} de ${pl.total} tarefas concluídas, ${pl.atrasadas} atrasadas` : "sem tarefas"}`);
    par(`Lojas em alerta: ${al.length} de ${at.length} (${regraTexto})`);
    if (de < M) {
      const ms = MESES_IND.filter(m => m >= de && m <= M);
      titulo(`Evolução de ${mesLongo(de)} a ${mesLongo(M)}`);
      tab(["Mês", "Nota média", "Faturamento", "NPS", "Lojas em alerta"], ms.map(m => noMes(m, () => { const i = indicador("", m), a = emDia(); return [mesLongo(m), a.length ? fDec(media(a.map(l => ultima(l.id).nota))) : "-", i ? fReais(i.fat) : "sem dados", i ? fDec(i.nps, 0) : "-", String(lojasEmAlerta().length)]; })), [110, -90, -120, -70, -125]);
      par(`Faturamento somado no período: ${fReais(ms.reduce((s, m) => s + (indicador("", m)?.fat || 0), 0))}.`);
    }
    if (sessao.papel === "franquia") {
      const q = destaques();
      titulo("Selo de evolução");
      par(q.subiu.v > 0 ? `Mais subiu: ${rotuloLoja(q.subiu.l[0])}, de ${fDec(penultima(q.subiu.l[0]).nota)} para ${fDec(ultima(q.subiu.l[0]).nota)}.` : "Sem comparação com o mês anterior.");
      if (q.verde.v) par(`Mais meses seguidos no verde: ${nomes(q.verde.l)}, ${plural(q.verde.v, "mês", "meses")}.`);
      par(`Melhor NPS: ${nomes(q.nps.l)}, ${fDec(q.nps.v, 0)}.`);
    }
    if (al.length) { titulo("Lojas em alerta"); tab(["Loja", "Nota", "Quedas seguidas", "Crescimento", "Franqueado", "Consultor"], al.map(a => [rotuloLoja(a.id), fDec(a.nota), a.q, pct(mom(a.id, M)), loja(a.id).franqueado, loja(a.id).consultor]), [140, -45, -85, -70, 90, 85]); }
    titulo(sessao.papel === "franquia" ? "Ranking por nota" : "Suas lojas");
    tab(["Loja", "Franqueado", "Nota", "Faturamento", "Crescimento", "Participação", "Tarefas"], [...at].sort((a, b) => ultima(b.id).nota - ultima(a.id).nota).map(l => { const i = indicador(l.id, M), p = andamento(planoDe(l.id)); return [rotuloLoja(l.id), l.franqueado, fDec(ultima(l.id).nota), i ? fReais(i.fat) : "sem dados", pct(mom(l.id, M)), i ? fDec(participacao(l.id, M)) + "%" : "", p.total ? `${p.feitas} de ${p.total}` : "nenhuma"]; }), [130, 88, -38, -72, -64, -68, -55]);
    const ab = at.flatMap(l => planoDe(l.id).filter(t => !t.feito));
    if (ab.length) { titulo("Tarefas em aberto"); tab(["Loja", "Tarefa", "Responsável", "Prazo"], ab.sort((a, b) => a.prazo.localeCompare(b.prazo)).map(t => [rotuloLoja(t.loja), t.texto, t.responsavel, fDia(t.prazo) + (t.atrasada ? " atrasada" : "")]), [112, 222, 112, 69]); }
    const n = d.getNumberOfPages();
    for (let i = 1; i <= n; i++) { d.setPage(i); f(8, "italic", [120, 120, 120]); d.text("Documento fictício, protótipo para a Dinâmica de Sites (UFRJ Consulting Club).", X, 818); d.text(`${i} de ${n}`, X + W, 818, { align: "right" }); }
    d.setProperties({ title: nomeResumo(chavePeriodo(de, M)) });
    return d.output("blob");
  });
}
function enviarResumo() {
  gestao.envios[naVisao(periodoResumo).k] = Date.now();
  salvarGestao();
  naVisao(renderEnvio); icones();
  toast("Resumo enviado ao portal dos 18 franqueados e dos 6 consultores.");
}

// Ordenações da tabela de alertas. "desc" é o sentido do primeiro clique.
const ORDENS_ALERTA = {
  urgencia: { nome: "Urgência", desc: true, v: null },
  nota: { nome: "Nota", desc: false, v: a => a.nota },
  quedas: { nome: "Quedas seguidas", desc: true, v: a => a.q },
  mom: { nome: "Crescimento m/m", desc: false, v: a => mom(a.id, MES_IND) },
  plano: { nome: "Plano de ação", desc: false, v: a => andamento(planoDe(a.id)).pct }
};
// No histórico, cada loja aparece uma vez, com os meses em que entrou em alerta.
const ORDENS_ALERTA_HIST = {
  urgencia: { nome: "Meses em alerta", desc: true, v: a => a.meses.length },
  nota: { nome: "Pior nota", desc: false, v: a => a.nota },
  quedas: { nome: "Maior sequência de quedas", desc: true, v: a => a.q }
};
function alertasHistorico() {
  const por = {};
  MESES_IND.forEach(M => noMes(M, lojasEmAlerta).forEach(a => {
    const h = por[a.id] = por[a.id] || { id: a.id, meses: [], nota: 10, q: 0, baixa: false, caindo: false };
    h.meses.push(M); h.nota = Math.min(h.nota, a.nota); h.q = Math.max(h.q, a.q); h.baixa = h.baixa || a.baixa; h.caindo = h.caindo || a.caindo;
  }));
  return Object.values(por);
}
function renderAlertas(al) {
  const hist = rede.mes === "todos", ORD = hist ? ORDENS_ALERTA_HIST : ORDENS_ALERTA;
  if (hist) al = alertasHistorico();
  if (!ORD[rede.ordemAlerta]) { rede.ordemAlerta = "urgencia"; rede.descAlerta = true; }
  const O = ORD[rede.ordemAlerta], s = rede.descAlerta ? -1 : 1;
  let f = al.filter(a => (!rede.motivoAlerta || a[rede.motivoAlerta]) && (!rede.consultorAlerta || loja(a.id).consultor === rede.consultorAlerta));
  if (O.v) f = [...f].sort((a, b) => { const x = O.v(a), y = O.v(b); return (x == null) - (y == null) || s * (x - y) || a.id.localeCompare(b.id); });
  else if (!rede.descAlerta) f = [...f].reverse();
  const v = rede.todosAlertas ? f : f.slice(0, 6), filtrado = f.length !== al.length;
  $("#a-titulo").textContent = `${plural(al.length, "loja", "lojas")} ${hist ? "entraram em alerta no período" : "em alerta"}${filtrado ? `; ${f.length} no filtro` : ""}`;
  $("#a-sub").textContent = hist ? `De ${mesLongo(MESES_IND[0])} a ${mesLongo(MESES_IND.at(-1))}. Regra: ${regraTexto}.` : `Regra: ${regraTexto}.`;
  $("#a-botoes").innerHTML = Object.entries(ORD).map(([k, o]) => `<button class="kpi inline-flex items-center gap-1.5" data-ordem-alerta="${k}" aria-pressed="${k === rede.ordemAlerta}">${o.nome}${k === rede.ordemAlerta ? `<i data-lucide="${rede.descAlerta ? "arrow-down" : "arrow-up"}" class="ic-s"></i>` : ""}</button>`).join("");
  $("#a-lista").innerHTML = hist
    ? tabela([["Loja"], ["Motivos no período"], ["Meses em alerta", 1], ["Pior nota", 1], ["Franqueado"], ["Consultor"]], v.map(a => `<tr>
      <td><button data-ver-loja="${a.id}" class="font-semibold text-navy-700 hover:underline text-left">${rotuloLoja(a.id)}</button></td><td><div class="flex flex-wrap gap-1.5">${motivos({ baixa: a.baixa, q: a.q, nota: a.nota })}</div></td>
      <td class="dir">${a.meses.length} <span class="text-sm text-mute">(${a.meses.map(mesNome).join(", ")})</span></td><td class="dir">${fDec(a.nota)}</td><td>${esc(loja(a.id).franqueado)}</td><td>${esc(loja(a.id).consultor)}</td></tr>`))
    : tabela([["Loja"], ["Motivo"], ["Crescimento m/m", 1], ["Plano de ação"], ["Franqueado"], ["Consultor"]], v.map(a => { const p = andamento(planoDe(a.id)); return `<tr>
    <td><button data-ver-loja="${a.id}" class="font-semibold text-navy-700 hover:underline text-left">${rotuloLoja(a.id)}</button></td><td><div class="flex flex-wrap gap-1.5">${motivos(a)}</div></td>
    <td class="dir">${pctOuTraco(mom(a.id, MES_IND))}</td><td class="sm:whitespace-nowrap">${p.total ? `${p.feitas} de ${p.total}${p.atrasadas ? `<span class="text-bad font-semibold">, ${plural(p.atrasadas, "atrasada", "atrasadas")}</span>` : ""}` : semBase("sem tarefas")}</td><td>${esc(loja(a.id).franqueado)}</td><td>${esc(loja(a.id).consultor)}</td></tr>`; }));
  if (!f.length) $("#a-lista").innerHTML = `<p class="rounded-md bg-ice px-4 py-3 text-mute">Nenhuma loja em alerta com esses filtros.</p>`;
  $("#a-mais").hidden = f.length <= 6;
  $("#a-mais").textContent = rede.todosAlertas ? "Mostrar só as 6 primeiras" : `Ver as ${f.length} lojas`;
  icones();
}
const ORDENS = {
  nota: { nome: "Nota", v: id => ultima(id).nota },
  fat: { nome: "Faturamento", v: id => indicador(id, MES_IND)?.fat ?? null },
  mom: { nome: "Crescimento m/m", v: id => mom(id, MES_IND) },
  part: { nome: "Participação na rede", v: id => participacao(id, MES_IND) }
};
// No histórico, o ranking usa o período inteiro em vez de um mês.
const fatLoja = id => INDICADORES.filter(i => i[0] === id).sort((a, b) => a[1].localeCompare(b[1]));
const ORDENS_HIST = {
  nota: { nome: "Nota média", v: id => { const a = auditoriasDe(id).filter(x => x.mes <= MES_IND); return a.length ? media(a.map(x => x.nota)) : null; } },
  fat: { nome: "Faturamento acumulado", v: id => { const f = fatLoja(id); return f.length ? f.reduce((s, i) => s + i[2], 0) : null; } },
  mom: { nome: "Crescimento no período", v: id => { const f = fatLoja(id); return f.length > 1 ? (f.at(-1)[2] / f[0][2] - 1) * 100 : null; } },
  part: { nome: "Participação acumulada", v: id => { const v = ORDENS_HIST.fat.v(id); return v == null ? null : v / INDICADORES.reduce((s, i) => s + i[2], 0) * 100; } }
};
function renderRanking() {
  const hist = rede.mes === "todos", ORD = hist ? ORDENS_HIST : ORDENS, O = ORD[rede.ordem], s = rede.desc ? -1 : 1, V = (k, id) => ORD[k].v(id);
  const l = LOJAS.map(x => ({ id: x.id, v: !hist && ultima(x.id).mes < MES_IND ? null : O.v(x.id) })).sort((a, b) => (a.v == null) - (b.v == null) || s * (a.v - b.v) || a.id.localeCompare(b.id));
  const pos = x => 1 + l.filter(y => y.v != null && y.v > x.v).length;
  const maxP = Math.max(...LOJAS.map(x => V("part", x.id) || 0));
  $("#rk-botoes").innerHTML = Object.entries(ORD).map(([k, o]) => `<button class="kpi inline-flex items-center gap-1.5" data-ordem="${k}" aria-pressed="${k === rede.ordem}">${o.nome}${k === rede.ordem ? `<i data-lucide="${rede.desc ? "arrow-down" : "arrow-up"}" class="ic-s"></i>` : ""}</button>`).join("");
  $("#k-ordem").textContent = `${hist ? `Período de ${mesLongo(MESES_IND[0])} a ${mesLongo(MESES_IND.at(-1))}. ` : ""}Do ${rede.desc ? "maior para o menor" : "menor para o maior"}. Clique de novo no botão ativo para inverter.`;
  const forte = k => k === rede.ordem ? "font-bold" : "";
  $("#rk-lista").dataset.col = rede.ordem;
  $("#rk-lista").innerHTML = tabela([["Posição", 1], ["Loja"], ["Franqueado"], [ORD.nota.nome, 1], [hist ? `Faturamento ${mesCurto(MESES_IND[0])} a ${mesCurto(MESES_IND.at(-1))}` : `Faturamento ${mesCurto(MES_IND)}`, 1], [ORD.mom.nome, 1], [hist ? "Participação acumulada" : "Participação na rede"]],
    (rede.todoRanking ? l : l.slice(0, 10)).map(x => {
      const n = V("nota", x.id), f = V("fat", x.id), p = V("part", x.id), st = statusDe(n);
      return `<tr><td class="dir text-mute">${x.v == null ? "" : pos(x) + "º"}</td><td><button data-ver-loja="${x.id}" class="font-semibold text-navy-700 hover:underline text-left">${rotuloLoja(x.id)}</button>${!hist && ultima(x.id).mes < MES_IND ? `<span class="text-sm text-mute"> em reforma</span>` : ""}</td><td>${esc(loja(x.id).franqueado)}</td>
        <td class="dir ${forte("nota")}"><span class="inline-flex items-center gap-2"><span class="size-2.5 rounded-full" style="background:${ESTILO[st].cor}" title="${st}"></span>${fDec(n)}</span></td><td class="dir ${forte("fat")}">${f == null ? semBase("sem dados") : fReais(f)}</td><td class="dir ${forte("mom")}">${pctOuTraco(V("mom", x.id))}</td>
        <td><span class="flex items-center gap-3 ${forte("part")}"><span class="w-12 text-right num">${p == null ? "" : fDec(p) + "%"}</span><span class="block h-2 rounded-full bg-navy-100 w-28"><span class="block h-2 rounded-full bg-navy-700" style="width:${(p || 0) / maxP * 100}%"></span></span></span></td></tr>`;
    }));
  $("#rk-mais").textContent = rede.todoRanking ? "Mostrar só as 10 primeiras" : "Ver as 32 lojas";
  icones();
}
function renderFormatos() {
  const M = MES_IND, P = mesAnterior(M), g = ["Quiosque", "Loja de Rua", "Shopping"].map(f => {
    const ids = emDia().filter(x => x.formato === f).map(x => x.id), com = ids.filter(x => temDado(x, M)), ambos = com.filter(x => temDado(x, P));
    const soma = (m, c) => c.reduce((s, x) => s + indicador(x, m).fat, 0);
    return { f, n: ids.length, nota: media(ids.map(x => ultima(x).nota)), fat: soma(M, com) / com.length, mom: ambos.length ? (soma(M, ambos) / soma(P, ambos) - 1) * 100 : null, nps: media(com.map(x => indicador(x, M).nps)), al: ids.filter(x => alerta(x)).length };
  });
  const mx = Math.max(...g.map(x => x.fat));
  $("#fm-sub").textContent = `Médias por loja em ${mesLongo(M)}, com a última nota. Loja em reforma não entra.`;
  $("#fm-lista").innerHTML = tabela([["Formato"], ["Lojas", 1], ["Nota média", 1], ["Faturamento por loja"], ["Crescimento m/m", 1], ["NPS médio", 1], ["Em alerta", 1]], g.map(x => `<tr><td class="font-semibold">${x.f}</td><td class="dir">${x.n}</td><td class="dir">${fDec(x.nota)}</td>
    <td><span class="flex items-center gap-3"><span class="num w-24 text-right">${fReais(x.fat)}</span><span class="block h-2 rounded-full bg-navy-100 w-32"><span class="block h-2 rounded-full bg-navy-700" style="width:${x.fat / mx * 100}%"></span></span></span></td>
    <td class="dir">${pctOuTraco(x.mom)}</td><td class="dir">${fDec(x.nps, 0)}</td><td class="dir">${x.al} de ${x.n}</td></tr>`));
}

/* Gráficos simples usados na Franquia e no Franqueado */
function colunas(id, rot, d, nome) {
  const mx = Math.max(...d.filter(x => x != null));
  $("#" + id).setAttribute("aria-label", `${nome}: ${rot.map((r, i) => `${r} ${d[i] == null ? "sem dados" : fReais(d[i])}`).join("; ")}`);
  desenhar(id, { type: "bar", data: { labels: rot, datasets: [{ label: nome, data: d, backgroundColor: COR.azul, borderRadius: { topLeft: 4, topRight: 4 }, maxBarThickness: 44 }] },
    options: { layout: { padding: { top: 24 } }, interaction: { mode: "index", intersect: false }, scales: { x: { grid: { display: false }, border: { color: COR.grade } }, y: { min: 0, suggestedMax: mx, grid: { color: COR.grade }, border: { display: false }, ticks: { maxTicksLimit: 5, callback: KPIS.fat.eixo } } },
      plugins: { legend: { display: false }, rotulos: { serie: { 0: v => mx >= 1e6 ? "R$ " + fDec(v / 1e6, 2) + " mi" : "R$ " + fDec(v / 1e3, 0) + " mil" } }, tooltip: { callbacks: { label: c => ` ${nome}: ${fReais(c.raw)}` } } } } });
}
function linhas(id, rot, series) {
  const t = [...series.flatMap(s => s.d).filter(x => x != null), 7.5], ult = series[0].d.findLastIndex(x => x != null);
  $("#" + id).setAttribute("aria-label", series.map(s => `${s.nome}: ${rot.map((r, i) => `${r} ${s.d[i] == null ? "sem auditoria" : fDec(s.d[i])}`).join("; ")}`).join(". "));
  desenhar(id, { type: "line", data: { labels: rot, datasets: series.map((s, i) => ({ label: s.nome, data: s.d, borderColor: s.cor, backgroundColor: s.cor, borderWidth: 2, pointRadius: 4.5, pointHoverRadius: 7, pointBorderColor: "#fff", pointBorderWidth: 2, spanGaps: true, order: i })) },
    options: { layout: { padding: { right: 22, top: 12 } }, interaction: { mode: "index", intersect: false }, scales: { x: { grid: { display: false }, border: { color: COR.grade } }, y: { min: Math.floor(Math.min(...t) - 0.5), max: Math.min(10, Math.ceil(Math.max(...t) + 0.5)), grid: { color: COR.grade }, border: { display: false }, ticks: { maxTicksLimit: 6, callback: v => fDec(v) } } },
      plugins: { legend: { display: series.length > 1 }, linhaRef: { eixo: "y", valor: 7.5, texto: "Conforme a partir de 7,5" }, rotulos: { serie: { 0: (v, i) => i === ult ? fDec(v) : "" } }, tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${fDec(c.raw)}` } } } } });
}

/* ============================================================
   12. FRANQUEADO
   ============================================================ */
function renderAviso() {
  const n = naoVistas(), a = n[0];
  $("#l-aviso").hidden = !a;
  contarAba("minhas-auditorias", n.length);
  if (a) $("#l-aviso").innerHTML = `<i data-lucide="bell-ring" class="ic" style="width:26px;height:26px"></i><div class="grow basis-64"><p class="text-lg font-bold leading-tight">Nova auditoria disponível</p><p class="text-[15px] mt-0.5">${rotuloLoja(a.loja)}, ${mesLongo(a.mes)}, nota ${fDec(a.nota)}${n.length > 1 ? `; e mais ${n.length - 1}` : ""}.</p></div><button data-ver-auditoria="${idDe(a)}" class="botao-azul">Ver auditoria</button>`;
  icones();
}

// Selos conquistados e a próxima meta de uma loja.
function selosDe(id) {
  const a = ultima(id), p = penultima(id), v = verdeSeguido(id), pl = andamento(planoDe(id)), s = [];
  if (prontos() ? prontos().atual.destaque === id : naRede(() => { const d = destaques().subiu; return d.v > 0 && d.l[0] === id; })) s.push(["award", "Selo de evolução da rede", 1]);
  if (a.nota >= 9) s.push(["star", "Nota 9 ou mais"]);
  if (a.nota >= 7.5) s.push(["circle-check", v > 1 ? `${v} meses seguidos no verde` : "Loja conforme"]);
  if (p && a.nota > p.nota) s.push(["trending-up", `Subiu ${fDec(arred1(a.nota - p.nota))} desde ${mesNome(p.mes)}`]);
  if (pl.total && pl.feitas === pl.total) s.push(["list-checks", "Plano de ação concluído"]);
  else if (pl.total && !pl.atrasadas) s.push(["clock", "Plano de ação em dia"]);
  if (planoDe(id).some(t => t.fotos.length)) s.push(["camera", "Tarefa com foto"]);
  const metas = [[6, "Sair do crítico"], [NOTA_ALERTA, "Sair do alerta"], [7.5, "Virar loja conforme"], [9, "Chegar à nota 9"], [10, "Nota máxima"]], i = metas.findIndex(m => a.nota < m[0]);
  const de = i > 0 ? metas[i - 1][0] : 0;
  return { s, meta: i < 0 ? null : { texto: metas[i][1], falta: arred1(metas[i][0] - a.nota), alvo: metas[i][0], pct: Math.max(4, Math.round((a.nota - de) / (metas[i][0] - de) * 100)) } };
}

function renderMapaLojas() {
  desenharMapa("mapa-loja", {
    lojas: LOJAS.map(l => l.id), cor: corStatus, texto: i => fDec(ultima(i).nota), sel: sessao.loja, sempreTexto: true,
    resumo: i => { const a = ultima(i); return `<p class="font-bold text-base">${rotuloLoja(i)}</p><dl>${linhaResumo("Próxima visita", textoProxima(i))}${linhaResumo("Última visita", fDia(ultimaVisita(i)))}${linhaResumo("Nota final", fDec(a.nota))}${CRITERIOS.map((c, k) => linhaResumo(c, `<span class="${a.notas[k] < NOTA_ALERTA ? "text-bad" : ""}">${fDec(a.notas[k])}</span>`)).join("")}${linhaResumo("Pontos resolvidos", textoPlano(i))}</dl>`; },
    clique: i => irParaLoja(i)
  });
}
function contarAba(aba, n) { const c = $(`[data-conta="${aba}"]`); if (c) { c.hidden = !n; c.textContent = n; } }
// Média geral das lojas do franqueado, ao lado da média da rede.
function renderNumerosLoja() {
  const ids = LOJAS.map(l => l.id), um = ids.length === 1, M = ids.map(ultimoMes).sort().at(-1), i = indicador("", M), c = mom("", M);
  const nota = media(ids.map(x => ultima(x).nota)), rd = notaRedeAtual(), p = andamento(ids.flatMap(planoDe));
  const v = ids.flatMap(x => visitasAbertas(x)).filter(x => x.data >= hojeISO()).sort((a, b) => (a.data + a.hora).localeCompare(b.data + b.hora))[0], d = arred1(arred1(nota) - arred1(rd));
  $("#l-numeros").innerHTML =
    cardKpi(um ? "Nota da sua loja" : `Média geral das suas ${ids.length} lojas`, fDec(nota), `<span>${d === 0 ? "Igual à" : `<span class="font-semibold ${d > 0 ? "text-ok" : "text-bad"}">${fDec(Math.abs(d))} ${d > 0 ? "acima" : "abaixo"}</span> da`} média da rede, ${fDec(rd)}</span>`) +
    cardKpi(`Faturamento em ${mesCurto(M)}`, fReais(i.fat), c == null ? "" : `${variacaoTexto(arred1(c), "%")}<span>ante ${mesCurto(mesAnterior(M))}</span>`) +
    cardKpi("Plano de ação", p.total ? `${p.pct}%` : "Em dia", p.total ? `<span>${p.feitas} de ${p.total} tarefas concluídas</span>${p.atrasadas ? `<span class="font-semibold text-bad">${plural(p.atrasadas, "atrasada", "atrasadas")}</span>` : ""}` : "<span>Nenhum critério abaixo de 7</span>") +
    cardKpi("Próxima visita", v ? `${fDia(v.data)}, ${v.hora}` : "Não marcada", v ? `<span>${rotuloLoja(v.loja)}${confirmada(v) ? "" : ", esperando sua resposta"}</span>` : "");
}
// Planos de todas as auditorias de todas as lojas do franqueado: os abertos primeiro, depois do mais novo para o mais antigo.
function renderTodosPlanos() {
  const l = auditorias.map(a => ({ a, t: tarefasDe(a) })).filter(x => x.t.length).map(x => ({ ...x, p: andamento(x.t) }))
    .sort((x, y) => (x.p.feitas === x.p.total) - (y.p.feitas === y.p.total) || y.a.mes.localeCompare(x.a.mes) || x.a.loja.localeCompare(y.a.loja));
  const ab = l.filter(x => x.p.feitas < x.p.total).length, abertos = new Set([...document.querySelectorAll("#l-planos details[open]")].map(d => d.dataset.p));
  $("#l-planos-sub").textContent = l.length ? `${plural(l.length, "plano", "planos")} ${LOJAS.length > 1 ? `das suas ${LOJAS.length} lojas` : "da sua loja"}, ${ab ? `${ab} em andamento` : l.length === 1 ? "concluído" : "todos concluídos"}; clique para ver as tarefas.` : "Nenhuma auditoria gerou plano até agora.";
  $("#l-planos").innerHTML = l.map(({ a, t, p }) => `<details data-p="${idDe(a)}" class="border-t border-line" ${abertos.has(idDe(a)) ? "open" : ""}>
    <summary class="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 cursor-pointer rounded-md hover:bg-ice sm:px-2"><i data-lucide="chevron-down" class="ic seta"></i><span class="font-semibold sm:w-56">${rotuloLoja(a.loja)}</span><span class="text-mute">${mesLongo(a.mes)}</span>
      <span class="ml-auto text-[15px]">${p.feitas} de ${p.total} ${p.total === 1 ? "concluída" : "concluídas"}${p.atrasadas ? `<span class="font-semibold text-bad">, ${plural(p.atrasadas, "atrasada", "atrasadas")}</span>` : ""}</span></summary>
    <ul class="pb-4 sm:pl-11 space-y-2 text-[15px]">${ordemTarefas(t).map(x => `<li class="flex flex-wrap gap-x-3"><span class="min-w-0">${x.texto}</span><span class="text-sm text-mute">${CRITERIOS[x.k]}, nota ${fDec(x.nota)}</span><span class="text-sm font-medium ${x.feito ? "text-ok" : x.atrasada ? "text-bad" : ""}">${x.feito ? `Concluída em ${fDia(x.feito)}` : `${x.atrasada ? "Venceu em" : "Prazo"} ${fDia(x.prazo)}`}</span></li>`).join("")}
      ${a === ultima(a.loja) && a.loja !== sessao.loja ? `<li><button type="button" class="botao-claro h-10 text-sm mt-1" data-minha-loja="${a.loja}">Abrir este plano para editar</button></li>` : ""}</ul></details>`).join("");
}
function irParaLoja(id) {
  sessao.loja = id; salvarSessao(); renderLoja();
  const c = $("#l-card"), r = c.getBoundingClientRect();
  if (r.top < 60 || r.top > innerHeight * 0.6) c.scrollIntoView({ block: "start" });
  destacar(c);
}

// Pedidos de visita para aceitar ou cancelar, de todas as lojas do franqueado.
function renderVisitasLoja() {
  const hoje = hojeISO(), ab = LOJAS.flatMap(l => visitasAbertas(l.id)).filter(v => v.data >= hoje).sort((a, b) => (a.data + a.hora).localeCompare(b.data + b.hora)), pend = ab.filter(v => !confirmada(v)), fora = LOJAS.flatMap(l => canceladas(l.id, "consultor")).filter(v => v.data >= hoje);
  $("#l-convites").hidden = !pend.length;
  contarAba("minhas-visitas", pend.length);
  $("#l-convites").innerHTML = pend.map(v => `<li class="rounded-lg bg-white border-2 border-gold-400 px-4 sm:px-5 py-3.5 flex flex-wrap items-center gap-x-4 gap-y-3"><i data-lucide="calendar-clock" class="text-gold-600" style="width:24px;height:24px"></i><div class="grow basis-64"><p class="font-bold leading-tight">${esc(loja(v.loja).consultor)} pediu uma visita em ${rotuloLoja(v.loja)}</p><p class="text-[15px] mt-0.5 first-letter:uppercase">${fQuando(v.data)}, às ${v.hora}; ${esc(v.motivo.charAt(0).toLowerCase() + v.motivo.slice(1))}.</p></div><div class="flex flex-wrap gap-2"><button data-aceitar="${v.id}" class="botao-azul"><i data-lucide="check" class="ic"></i>Aceitar horário</button><button data-desmarcar="${v.id}" class="botao-claro">Cancelar</button></div></li>`).join("");
  $("#l-visitas-sub").textContent = ab.length ? `${plural(ab.length, "visita marcada", "visitas marcadas")}${pend.length ? `, ${pend.length} esperando sua resposta` : ""}; para outro horário, cancele e diga o motivo.` : "Nenhuma visita marcada; quando o consultor pedir um horário, ele aparece aqui.";
  $("#l-visitas").innerHTML = ab.map(v => `<li class="rounded-md border border-line p-4 flex gap-4">${blocoDia(v.data, confirmada(v) ? "bg-navy-100 text-navy-900" : "bg-warn-bg text-warn")}<div class="grow min-w-0"><p class="font-semibold leading-tight">${v.hora}, ${rotuloLoja(v.loja)}</p><p class="text-sm text-mute mt-0.5">${esc(v.motivo)}, com ${esc(loja(v.loja).consultor)}</p><div class="mt-2">${confirmada(v) ? seloVisita(v) : `<span class="selo bg-warn-bg text-warn"><i data-lucide="clock" class="ic-s"></i>Esperando sua resposta</span>`}</div>
    <div class="flex flex-wrap mt-1.5 -ml-2.5">${confirmada(v) ? "" : `<button data-aceitar="${v.id}" class="${btnLeve}"><i data-lucide="check" class="ic-s"></i>Aceitar</button>`}<button data-desmarcar="${v.id}" class="${btnLeve}"><i data-lucide="x" class="ic-s"></i>Cancelar visita</button></div></div></li>`).join("") +
    fora.map(v => `<li class="rounded-md border border-line bg-ice p-4 flex gap-4">${blocoDia(v.data, "bg-white text-mute")}<div class="grow min-w-0"><p class="font-semibold leading-tight">${v.hora}, ${rotuloLoja(v.loja)}</p><p class="text-sm mt-1">Cancelada por ${esc(v.cancelada.autor)}${v.cancelada.motivo ? `: ${esc(v.cancelada.motivo)}` : ""}.</p><button data-dispensar="${v.id}" class="${btnLeve} -ml-2.5 mt-1">Entendi</button></div></li>`).join("");
}
function renderLoja() {
  if (!LOJAS.some(l => l.id === sessao.loja)) sessao.loja = LOJAS[0].id;
  const id = sessao.loja, l = loja(id), a = ultima(id), ant = penultima(id), M = ultimoMes(id), i = indicador(id, M), st = statusDe(a.nota), q = quedas(id).n, cm = mom(id, M);
  renderAviso();
  renderNumerosLoja();
  renderVisitasLoja();
  $("#l-titulo").textContent = `${id} ${l.nome}`;
  $("#l-sub").textContent = `${l.formato}; franqueado: ${l.franqueado}; consultor da Prisma: ${l.consultor}${l.reforma ? `; loja em reforma, com dados até ${mesLongo(M)}` : ""}.`;
  $("#l-lojas-cx").hidden = LOJAS.length < 2;
  $("#l-lojas").innerHTML = LOJAS.map(x => `<button class="kpi kpi-caixa" data-minha-loja="${x.id}" aria-pressed="${x.id === id}">${rotuloLoja(x.id)}</button>`).join("");
  $("#l-mapa-t").textContent = LOJAS.length > 1 ? "Suas lojas no mapa" : "Sua loja no mapa";

  $("#l-card").innerHTML = `
    <div class="flex items-start justify-between gap-3"><p class="font-semibold">${rotuloLoja(id)}</p><p class="text-navy-200 text-sm">${mesLongo(a.mes)}</p></div>
    <div class="flex items-end gap-3 mt-2"><span class="text-7xl font-bold leading-none" style="font-stretch:112%">${fDec(a.nota)}</span><span class="mb-1.5">${selo(st)}</span></div>
    <p class="mt-3 text-[15px]">${ant ? `${a.nota === ant.nota ? "Igual a" : `${fSinal(arred1(a.nota - ant.nota))} em relação a`} ${mesNome(ant.mes)}${q >= 2 ? `, ${q}ª queda seguida` : ""}.` : ""}</p>
    <div class="grid grid-cols-2 gap-4 mt-4 pt-4 border-t border-navy-800">
      <div><p class="text-sm text-navy-200">Crescimento m/m</p><p class="text-2xl font-bold mt-0.5">${fPct(arred1(cm))}</p><p class="text-sm text-navy-200">${fReais(i.fat)} em ${mesNome(M)}</p></div>
      <div><p class="text-sm text-navy-200">Participação na rede</p><p class="text-2xl font-bold mt-0.5">${fDec(participacao(id, M))}%</p><p class="text-sm text-navy-200">do faturamento de ${mesNome(M)}</p></div>
      <div><p class="text-sm text-navy-200">Próxima visita</p><p class="text-lg font-bold mt-0.5 leading-tight">${textoProxima(id)}</p></div>
      <div><p class="text-sm text-navy-200">Última visita</p><p class="text-lg font-bold mt-0.5">${fDia(ultimaVisita(id))}</p></div>
    </div>
    <div class="mt-4 pt-4 border-t border-navy-800"><h2 class="font-semibold mb-2.5">Últimas atualizações</h2><div class="no-escuro">${listaAtualizacoes(id)}</div></div>
    <div class="mt-4 pt-4 border-t border-navy-800">${botaoDocs(id, true)}</div>`;

  const R = prontos() ? { ...doMes(M), nota: a.mes >= MES_IND ? prontos().atual.nota : doMes(a.mes).nota } : naRede(() => ({ nota: a.mes >= MES_IND ? media(emDia().map(x => ultima(x.id).nota)) : notaEm("", a.mes), mom: mom("", M), ...indicador("", M), n: LOJAS.filter(x => temDado(x.id, M)).length }));
  const linha = (t, meu, rd, d, f) => `<tr><td class="font-medium">${t}</td><td class="dir font-bold">${meu}</td><td class="dir">${rd}</td><td class="dir">${d === 0 ? `<span class="text-mute">na média</span>` : `<span class="font-semibold ${d > 0 ? "text-ok" : "text-bad"}">${f} ${d > 0 ? "acima" : "abaixo"}</span>`}</td></tr>`;
  const dif = (x, y, c = 1) => +(+x.toFixed(c) - +y.toFixed(c)).toFixed(c), rel = (x, y) => arred1((x / y - 1) * 100), A = Math.abs;
  const dn = dif(a.nota, R.nota), dm = dif(cm, R.mom), df = rel(i.fat, R.fat / R.n), dt = rel(i.ticket, R.ticket), dp = dif(i.nps, R.nps, 0);
  $("#l-cartao").innerHTML = `<h2 class="subtitulo">Sua loja e a média da rede</h2><p class="text-sm text-mute mt-0.5">Vendas de ${mesLongo(M)}; os números das outras lojas não aparecem aqui.</p>
      <div class="mt-3 relative overflow-x-auto">${tabela([["Indicador"], ["Sua loja", 1], ["Média da rede", 1], ["Diferença", 1]], [
        linha("Nota de auditoria", fDec(a.nota), fDec(R.nota), dn, fDec(A(dn))),
        linha("Crescimento m/m", fPct(arred1(cm)), fPct(arred1(R.mom)), dm, fDec(A(dm)) + " p.p."),
        linha("Faturamento", fReais(i.fat), fReais(R.fat / R.n), df, fDec(A(df)) + "%"),
        linha("Ticket médio", fReais(i.ticket, 2), fReais(R.ticket, 2), dt, fDec(A(dt)) + "%"),
        linha("NPS", fDec(i.nps, 0), fDec(R.nps, 0), dp, plural(A(dp), "ponto", "pontos"))])}</div>`;

  const C = prontos() ? prontos().atual.criterios.map((c, k) => ({ m: c.m, x: Math.max(c.x, a.notas[k]) })) : naRede(() => CRITERIOS.map((_, k) => { const v = emDia().map(x => ultima(x.id).notas[k]); return { m: media(v), x: Math.max(...v, a.notas[k]) }; }));
  const chave = (c, t) => `<span class="inline-flex items-center gap-2">${c}${t}</span>`;
  $("#l-comparador").innerHTML = `<h2 class="subtitulo">Comparador por critério</h2><p class="text-sm text-mute mt-0.5">Sua última nota ao lado da média e da melhor nota da rede, sem dizer de quem é.</p>
    <p class="flex flex-wrap gap-x-5 gap-y-1 text-sm mt-3">${chave(`<span class="w-4 h-2.5 rounded-sm bg-navy-700"></span>`, "Sua loja")}${chave(`<span class="w-4 h-1.5 rounded-sm bg-navy-200"></span>`, "Média da rede")}${chave(`<span class="w-0.5 h-4 bg-ink"></span>`, "Melhor da rede")}</p>
    <ul class="mt-4 space-y-3.5">${CRITERIOS.map((c, k) => `<li class="grid grid-cols-[112px_1fr] sm:grid-cols-[140px_1fr_118px] items-center gap-x-3 gap-y-1 text-[15px]"><span class="text-sm sm:text-[15px]">${c}</span>
      <span class="relative block h-5" role="img" aria-label="${c}: sua loja ${fDec(a.notas[k])}, média ${fDec(C[k].m)}, melhor ${fDec(C[k].x)}"><span class="absolute left-0 top-0 h-2.5 rounded-r bg-navy-700" style="width:${a.notas[k] * 10}%"></span><span class="absolute left-0 top-3 h-1.5 rounded-r bg-navy-200" style="width:${C[k].m * 10}%"></span><span class="absolute top-0 h-5 w-0.5 bg-ink" style="left:calc(${C[k].x * 10}% - 2px)"></span></span>
      <span class="col-start-2 sm:col-start-3 num text-sm sm:text-right"><b class="${a.notas[k] < C[k].m ? "text-bad" : "text-ok"}">${fDec(a.notas[k])}</b><span class="text-mute"> / ${fDec(C[k].m)} / ${fDec(C[k].x)}</span></span></li>`).join("")}</ul>`;

  renderPlano($("#l-plano"), id, "franqueado");
  renderTodosPlanos();
  const S = selosDe(id), inc = (gestao.incentivos || []).filter(x => x.loja === id).at(-1);
  $("#l-selos").innerHTML = `${inc ? `<div class="mb-5 rounded-md bg-gold-400 text-navy-950 p-4"><p class="font-bold flex items-center gap-2"><i data-lucide="party-popper" class="ic"></i>Mensagem da franqueadora</p><p class="text-[15px] mt-1 break-words">${esc(inc.msg)}</p>${inc.bonus ? `<p class="text-sm font-semibold mt-2">Bônus: ${esc(inc.bonus)}</p>` : ""}<p class="text-[13px] mt-2">${esc(inc.quando)}</p></div>` : ""}<h2 class="font-bold text-lg">Seus selos</h2>
    <ul class="mt-3 flex flex-wrap gap-2">${S.s.length ? S.s.map(([ic, t, ouro]) => `<li class="inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold ${ouro ? "bg-gold-400 text-navy-950" : "bg-navy-800"}"><i data-lucide="${ic}" class="ic-s"></i>${t}</li>`).join("") : `<li class="text-navy-200 text-[15px]">Nenhum selo neste mês; a próxima meta está logo abaixo.</li>`}</ul>
    <div class="mt-5 pt-4 border-t border-navy-800">${S.meta ? `<p class="text-sm text-navy-200">Próxima meta</p><p class="font-semibold mt-0.5">${S.meta.texto}: ${S.meta.falta === 1 ? "falta 1,0 ponto" : `${S.meta.falta > 1 ? "faltam" : "falta"} ${fDec(S.meta.falta)} ${S.meta.falta > 1 ? "pontos" : "ponto"}`} para ${fDec(S.meta.alvo)}</p><div class="h-2 rounded-full bg-navy-800 mt-3"><div class="h-2 rounded-full bg-gold-400" style="width:${S.meta.pct}%"></div></div>` : `<p class="font-semibold">Nota máxima; mantenha a rotina atual.</p>`}</div>`;
  $("#l-chat-t").textContent = `Fale com ${l.consultor}`;
  renderChat($("#l-chat"), id, "franqueado");

  $("#l-auditoria").innerHTML = `
    <div class="flex flex-wrap items-center gap-3"><div class="mr-auto"><h2 class="subtitulo">Última auditoria</h2><p class="text-sm text-mute mt-0.5">${mesLongo(a.mes)}, por ${esc(a.consultor)}</p></div><button data-pdf="${idDe(a)}" class="botao-azul"><i data-lucide="file-text" class="ic"></i>Abrir PDF</button></div>
    <ul class="mt-5 space-y-3">${CRITERIOS.map((c, k) => `<li class="grid grid-cols-[140px_1fr_34px] items-center gap-3 text-[15px]"><span>${c}</span><span class="h-2.5 rounded-full bg-navy-100 overflow-hidden"><span class="block h-full rounded-full" style="width:${a.notas[k] * 10}%;background:${corNota(a.notas[k])}"></span></span><span class="num text-right font-semibold">${fDec(a.notas[k])}</span></li>`).join("")}</ul>
    ${a.nota !== notaDosCriterios(a.notas) ? `<p class="mt-3 text-[13px] text-mute">Nota final conforme o relatório em PDF; a média simples dos critérios é ${fDec(notaDosCriterios(a.notas))}.</p>` : ""}
    <div class="mt-5 rounded-md bg-ice px-4 py-3.5"><p class="text-sm font-semibold">Observações do consultor</p><p class="text-[15px] leading-relaxed mt-1 break-words">${esc(a.obs)}</p></div>`;

  $("#l-historico").innerHTML = tabela([["Mês"], ["Nota", 1], ["Status"], ["Arquivo"], ["", 1]], auditoriasDe(id).reverse().map(x => `<tr><td class="font-semibold">${mesLongo(x.mes)}</td><td class="dir font-bold">${fDec(x.nota)}</td><td>${selo(statusDe(x.nota))}</td><td class="text-mute">${nomeArquivo(x)}</td><td class="dir">${botaoPdf(x)}</td></tr>`));
  if (!$("#sec-loja").hidden) renderMapaLojas();
  if (!$("#sec-desempenho").hidden) {
    const ms = [...new Set([...MESES_IND, ...auditoriasDe(id).map(x => x.mes)])].sort();
    colunas("g-loja-fat", MESES_IND.map(mesCurto), MESES_IND.map(m => indicador(id, m)?.fat ?? null), "Faturamento");
    linhas("g-loja-nota", ms.map(mesCurto), [{ nome: "Sua loja", d: ms.map(m => notaEm(id, m)), cor: COR.azul }, { nome: "Média da rede", d: prontos() ? ms.map(m => doMes(m).nota ?? null) : naRede(() => ms.map(m => notaEm("", m))), cor: COR.claro }]);
  }
  icones();
}

/* ============================================================
   13. CONSULTOR: CARTEIRA, VISITAS E CENTRAL
   ============================================================ */
/* O que fazer agora: até 6 pendências, da mais urgente para a menos. Tarefas atrasadas do plano ficam com a franquia. */
function pendencias() {
  const p = [], hoje = hojeISO();
  LOJAS.forEach(l => { const t = planoDe(l.id).filter(x => x.feito && x.marcada && !x.revisada), f = t.reduce((s, x) => s + x.fotos.length, 0); if (t.length) p.push({ o: 0, i: "list-checks", l: l.id, t: `revisar ${plural(t.length, "tarefa concluída", "tarefas concluídas")}${f ? ` com ${plural(f, "foto", "fotos")}` : ""}`, b: "Revisar", a: `data-plano="${l.id}"` }); });
  LOJAS.forEach(l => { const v = visitasAbertas(l.id).find(x => x.data <= diaMais(hoje, 1)); if (!v) return;
    if (confirmada(v)) p.push({ o: v.data < hoje ? 1 : v.data === hoje ? 1.1 : 2, i: "map-pin", l: l.id, t: v.data < hoje ? `visita de ${fDia(v.data)} ainda não concluída` : `visita ${fQuando(v.data)}, ${v.hora}. ${v.motivo}`, b: "Preparar", a: `data-campo="${l.id}"` });
    else p.push({ o: 1.5, i: "clock", l: l.id, t: v.data < hoje ? `${l.franqueado} não respondeu ao pedido de visita de ${fDia(v.data)}` : `${l.franqueado} ainda não aceitou a visita de ${fQuando(v.data)}, ${v.hora}`, b: v.data < hoje ? "Remarcar" : "Conversar", a: v.data < hoje ? `data-remarcar="${v.id}"` : `data-conversa="${l.id}"` }); });
  LOJAS.forEach(l => { const v = canceladas(l.id, "franqueado")[0]; if (v && !visitasAbertas(l.id).length) p.push({ o: 0.5, i: "calendar-x", l: l.id, t: `${l.franqueado} cancelou a visita de ${fDia(v.data)}${v.cancelada.motivo ? `: ${v.cancelada.motivo}` : ""}`, b: "Remarcar", a: `data-remarcar="${v.id}"` }); });
  LOJAS.forEach(l => { const m = semResposta(l.id); if (m) p.push({ o: 3, i: "message-square", l: l.id, t: `${m.autor} espera sua resposta`, b: "Responder", a: `data-conversa="${l.id}"` }); });
  LOJAS.forEach(l => { const q = quedas(l.id).n; if (!l.reforma && q >= QUEDAS_ALERTA && !proximaVisita(l.id)) p.push({ o: 5, i: "trending-down", l: l.id, t: `caiu ${q} meses seguidos e não tem visita marcada`, b: "Marcar", a: `data-marcar="${l.id}"` }); });
  const f = pendentes();
  if (f.length) p.push({ o: 6, i: "clipboard-pen", l: f[0].id, t: f.length > 1 ? `falta a auditoria de ${mesNome(MES_NOVA_VISTORIA)}, e de mais ${plural(f.length - 1, "loja", "lojas")}` : `falta a auditoria de ${mesNome(MES_NOVA_VISTORIA)}`, b: "Vistoriar", a: `data-vistoriar="${f[0].id}"` });
  return p.sort((a, b) => a.o - b.o);
}
function renderAgora() {
  const p = pendencias(), v = p.slice(0, 6);
  $("#c-agora").innerHTML = `<h2 class="font-bold text-lg">O que fazer agora</h2>` + (v.length ? `<ul class="mt-4 space-y-2.5">${v.map(x => `<li class="rounded-md bg-navy-800 px-3.5 py-3 flex items-center gap-3"><i data-lucide="${x.i}" class="text-gold-400 ic"></i><p class="grow text-[15px] leading-snug"><span class="font-semibold">${loja(x.l).nome}:</span> ${esc(x.t)}</p><button ${x.a} class="h-9 px-2 rounded-md font-semibold text-sm text-gold-400 hover:bg-navy-900 whitespace-nowrap">${x.b}</button></li>`).join("")}</ul>${p.length > 6 ? `<p class="text-sm text-navy-200 mt-3">E mais ${plural(p.length - 6, "pendência", "pendências")} depois dessas.</p>` : ""}`
    : `<p class="mt-4 text-navy-200">Nada pendente na sua carteira. As próximas visitas estão na aba Visitas.</p>`);
}
function renderMapaCarteira() {
  desenharMapa("mapa-carteira", {
    lojas: LOJAS.map(l => l.id), cor: corStatus, texto: i => fDec(ultima(i).nota), sempreTexto: true,
    resumo: i => { const a = ultima(i), f = a.notas.map((n, k) => [n, k]).filter(x => x[0] < NOTA_ALERTA).sort((x, y) => x[0] - y[0]); return `<p class="font-bold text-base">${rotuloLoja(i)}</p><dl>${linhaResumo("Próxima visita", textoProxima(i))}${linhaResumo("Última visita", fDia(ultimaVisita(i)))}${linhaResumo("Franqueado", esc(loja(i).franqueado))}</dl><p class="mt-2.5 text-mute">Pontos de atenção em ${mesLongo(a.mes)}</p>${f.length ? `<ul>${f.map(([n, k]) => `<li class="flex justify-between"><span>${CRITERIOS[k]}</span><b class="text-bad">${fDec(n)}</b></li>`).join("")}</ul>` : `<p>Nenhum critério abaixo de ${NOTA_ALERTA}.</p>`}<p class="mt-1.5">${esc(a.obs.length > 130 ? a.obs.slice(0, 127).trimEnd() + "..." : a.obs)}</p>`; },
    clique: i => verCard(i)
  });
}

/* Agenda de visitas */
const canceladas = (id, por) => gestao.visitas.filter(v => v.loja === id && v.cancelada && v.cancelada.por === por).sort((a, b) => b.data.localeCompare(a.data));
const blocoDia = (d, cor) => `<div class="w-16 shrink-0 text-center rounded-md py-2 h-fit ${cor}"><p class="text-sm">${diaSemana(d).slice(0, 3)}</p><p class="text-xl font-bold leading-tight">${fDia(d).slice(0, 2)}</p><p class="text-sm">${mesNome(d.slice(0, 7))}</p></div>`;
const seloVisita = v => confirmada(v) ? `<span class="selo bg-ok-bg text-ok"><i data-lucide="circle-check" class="ic-s"></i>Confirmada</span>` : `<span class="selo bg-warn-bg text-warn"><i data-lucide="clock" class="ic-s"></i>Aguardando aceite</span>`;
function renderVisitas() {
  const hoje = hojeISO(), ids = new Set(LOJAS.map(l => l.id)), minhas = gestao.visitas.filter(v => ids.has(v.loja)), ab = minhas.filter(v => !v.feita && !v.cancelada).sort((a, b) => (a.data + a.hora).localeCompare(b.data + b.hora)), ok = minhas.filter(v => v.feita).sort((a, b) => b.feita.localeCompare(a.feita)).slice(0, 5), fora = LOJAS.flatMap(l => canceladas(l.id, "franqueado"));
  const dias = [...new Set(ab.map(v => v.data))], esp = ab.filter(v => !confirmada(v)).length;
  $("#g-sub").textContent = `${plural(ab.length, "visita marcada", "visitas marcadas")} para ${perfil}${esp ? `, ${esp} aguardando o aceite do franqueado` : ""}.`;
  $("#g-lista").innerHTML = (dias.length ? dias.map(d => `<li class="flex gap-4 py-4 border-t border-line first:border-t-0">${blocoDia(d, d === hoje ? "bg-gold-400 text-navy-950" : d < hoje ? "bg-bad-bg text-bad" : "bg-navy-100 text-navy-900")}
    <ul class="grow min-w-0 space-y-4">${ab.filter(v => v.data === d).map(v => `<li><p class="flex flex-wrap items-center gap-x-3 gap-y-1"><span class="font-semibold">${v.hora}, ${rotuloLoja(v.loja)}</span>${seloVisita(v)}</p><p class="text-[15px] text-mute mt-0.5">${esc(v.motivo)}. Franqueado: ${esc(loja(v.loja).franqueado)}</p>${d < hoje ? `<p class="text-sm font-semibold text-bad mt-0.5">${confirmada(v) ? "Data passou sem conclusão" : "Data passou sem resposta do franqueado"}</p>` : ""}
      <div class="flex flex-wrap mt-1 -ml-2.5">${confirmada(v) ? `<button data-campo="${v.loja}" class="${btnLeve}"><i data-lucide="smartphone" class="ic-s"></i>${gestao.campo[v.loja] ? "Continuar visita" : "Abrir visita de campo"}</button>` : ""}<button data-remarcar="${v.id}" class="${btnLeve}"><i data-lucide="calendar-clock" class="ic-s"></i>Remarcar</button><button data-desmarcar="${v.id}" class="${btnLeve}"><i data-lucide="x" class="ic-s"></i>Cancelar</button></div></li>`).join("")}</ul></li>`).join("") : `<li class="py-6 text-center"><p class="font-semibold">Nenhuma visita marcada</p><p class="text-mute mt-1">Use o botão Marcar visita para montar sua agenda.</p></li>`);
  $("#g-feitas").innerHTML = (fora.length ? `<h3 class="font-semibold mt-4 pt-4 border-t border-line">Canceladas pelo franqueado</h3><ul class="mt-2 space-y-3">${fora.map(v => `<li><p class="text-[15px]"><span class="font-semibold">${rotuloLoja(v.loja)}</span>, ${fDia(v.data)}, ${v.hora}. Cancelada por ${esc(v.cancelada.autor)}${v.cancelada.motivo ? `: ${esc(v.cancelada.motivo)}` : ", sem motivo informado"}</p><div class="flex flex-wrap -ml-2.5"><button data-remarcar="${v.id}" class="${btnLeve}"><i data-lucide="calendar-clock" class="ic-s"></i>Remarcar</button><button data-dispensar="${v.id}" class="${btnLeve}"><i data-lucide="x" class="ic-s"></i>Tirar da lista</button></div></li>`).join("")}</ul>` : "") +
    (ok.length ? `<h3 class="font-semibold mt-4 pt-4 border-t border-line">Visitas concluídas</h3><ul class="mt-2 space-y-1.5">${ok.map(v => { const n = v.itens ? Object.values(v.itens).filter(x => x.s === "problema").length : 0; return `<li class="text-[15px] flex justify-between gap-3"><span>${rotuloLoja(v.loja)}${v.itens ? `, ${n ? plural(n, "problema", "problemas") : "sem problemas"}` : ""}</span><span class="text-mute">${fDia(v.feita)}</span></li>`; }).join("")}</ul>` : "");
  const sel = $("#cv-loja"), atual = LOJAS.some(l => l.id === sel.value) ? sel.value : (LOJAS.find(l => semResposta(l.id)) || LOJAS.find(l => gestao.chat[l.id]) || LOJAS[0]).id;
  sel.innerHTML = LOJAS.map(l => `<option value="${l.id}">${rotuloLoja(l.id)}, ${l.franqueado}${semResposta(l.id) ? " (responder)" : ""}</option>`).join("");
  sel.value = atual;
  renderChat($("#cv-chat"), atual, "consultor");
}
function abrirMarcar(o) {
  const v = o.id ? gestao.visitas.find(x => x.id === o.id) : null;
  $("#vs-t").textContent = v ? "Remarcar visita" : "Marcar visita";
  $("#vs-ok").textContent = v ? "Remarcar" : "Marcar visita";
  $("#vs-loja").innerHTML = LOJAS.filter(l => !l.reforma || (v && v.loja === l.id)).map(l => `<option value="${l.id}">${rotuloLoja(l.id)}</option>`).join("");
  $("#vs-loja").value = v ? v.loja : o.loja || $("#vs-loja").options[0].value;
  $("#vs-loja").disabled = !!v;
  $("#vs-data").min = hojeISO();
  $("#vs-data").value = v && v.data >= hojeISO() ? v.data : diaMais(hojeISO(), 1);
  $("#vs-hora").value = v ? v.hora : "09:00";
  $("#vs-motivo").value = v ? v.motivo : "Visita de acompanhamento";
  $("#dlg-visita").dataset.id = v ? v.id : "";
  $("#vs-erro").hidden = true;
  $("#dlg-visita").showModal();
}
function salvarVisita(e) {
  e.preventDefault();
  const data = $("#vs-data").value, hora = $("#vs-hora").value, motivo = $("#vs-motivo").value.trim() || "Visita de acompanhamento", id = $("#dlg-visita").dataset.id, lj = $("#vs-loja").value;
  const choque = gestao.visitas.find(v => !v.feita && !v.cancelada && v.id !== id && v.data === data && v.hora === hora && LOJAS.some(l => l.id === v.loja));
  const erro = !data || !hora ? "Preencha o dia e a hora." : data < hojeISO() ? "Escolha uma data de hoje em diante." : choque ? `Você já tem visita em ${rotuloLoja(choque.loja)} nesse horário.` : "";
  $("#vs-erro").hidden = !erro; $("#vs-erro").textContent = erro;
  if (erro) return;
  const v = id ? gestao.visitas.find(x => x.id === id) : null, mudou = !v || v.cancelada || v.data !== data || v.hora !== hora;
  if (v) Object.assign(v, { data, hora, motivo, cancelada: null, aceite: mudou ? false : v.aceite });
  else gestao.visitas.push({ id: "v" + Date.now(), loja: lj, data, hora, motivo, feita: null, aceite: false });
  salvarGestao();
  $("#dlg-visita").close();
  renderTudo();
  toast(mudou ? `Pedido enviado a ${loja(lj).franqueado}: ${rotuloLoja(lj)}, ${fQuando(data)}, ${hora}. A visita vale depois do aceite.` : `Visita em ${rotuloLoja(lj)} atualizada.`);
}
// Cancelar vale para os dois lados; quem não cancelou recebe o aviso com o motivo.
function abrirCancelar(id) {
  const v = gestao.visitas.find(x => x.id === id && LOJAS.some(l => l.id === x.loja));
  if (!v) return;
  const outro = sessao.papel === "franqueado" ? loja(v.loja).consultor : loja(v.loja).franqueado;
  $("#cc-texto").textContent = `${rotuloLoja(v.loja)}, ${fQuando(v.data)}, ${v.hora}. ${outro} verá o aviso no portal.`;
  $("#cc-motivo").value = "";
  $("#dlg-cancelar").dataset.id = id;
  $("#dlg-cancelar").showModal();
}
function cancelarVisita(e) {
  e.preventDefault();
  const v = gestao.visitas.find(x => x.id === $("#dlg-cancelar").dataset.id);
  v.cancelada = { por: sessao.papel, autor: sessao[sessao.papel], motivo: $("#cc-motivo").value.trim().replace(/[.]+$/, ""), quando: agora() };
  salvarGestao();
  $("#dlg-cancelar").close();
  renderTudo();
  toast(`Visita cancelada: ${rotuloLoja(v.loja)}, ${fDia(v.data)}, ${v.hora}.`);
}
function aceitarVisita(id) {
  const v = gestao.visitas.find(x => x.id === id && LOJAS.some(l => l.id === x.loja));
  if (!v) return;
  v.aceite = true;
  salvarGestao();
  renderTudo();
  toast(`Visita confirmada: ${rotuloLoja(v.loja)}, ${fQuando(v.data)}, ${v.hora}.`);
}
function dispensarVisita(id) { gestao.visitas = gestao.visitas.filter(v => v.id !== id); salvarGestao(); renderTudo(); }

/* Modo visita de campo */
let campoLoja = null;
const SITUACOES = [["ok", "OK", "check", "ok"], ["atencao", "Atenção", "triangle-alert", "at"], ["problema", "Problema", "x", "pr"]];
function abrirCampo(id) {
  campoLoja = id;
  const a = ultima(id), q = quedas(id).n, t = planoDe(id), p = andamento(t), v = visitaConfirmada(id), g = gestao.campo[id] || { itens: {} }, st = statusDe(a.nota);
  const avisos = [...a.notas.map((n, k) => [n, k]).filter(x => x[0] < NOTA_ALERTA).sort((x, y) => x[0] - y[0]).slice(0, 2).map(([n, k]) => `${CRITERIOS[k]} com nota ${fDec(n)}`), ...t.filter(x => x.atrasada).slice(0, 2).map(x => `Tarefa atrasada: ${x.texto.toLowerCase()}`), a.obs].slice(0, 4);
  const mini = (r, x) => `<div class="rounded-md bg-navy-800 px-2.5 py-2"><p class="text-[13px] text-navy-200">${r}</p><p class="text-sm font-semibold leading-tight mt-0.5">${x}</p></div>`;
  $("#campo-topo").innerHTML = `<div class="flex items-center gap-3"><button type="button" id="campo-fechar" class="grid place-items-center size-10 rounded-md bg-navy-800 hover:bg-navy-700" aria-label="Fechar e continuar depois"><i data-lucide="chevron-left" class="ic"></i></button><div class="grow min-w-0"><p class="text-sm text-navy-200">Visita de campo${v ? `, ${fQuando(v.data)}, ${v.hora}` : ""}</p><h2 class="text-xl font-bold leading-tight">${rotuloLoja(id)}</h2></div><p class="text-2xl font-bold rounded-md px-2.5 py-1 ${ESTILO[st].selo}">${fDec(a.nota)}</p></div>
    <div class="grid grid-cols-3 gap-2 mt-4">${mini("Franqueado", esc(loja(id).franqueado))}${mini("Tendência", q ? plural(q, "queda seguida", "quedas seguidas") : "sem queda")}${mini("Plano", p.total ? `${p.feitas} de ${p.total}` : "sem tarefas")}</div>`;
  $("#campo-corpo").innerHTML = `<section class="painel p-4"><h3 class="font-bold">Antes de entrar, olhe isto</h3><ul class="mt-2 space-y-1.5 text-[15px] leading-snug list-disc pl-5">${avisos.map(x => `<li>${esc(x)}</li>`).join("")}</ul></section>
    <h3 class="font-bold flex justify-between mt-5 mb-2">Checklist da visita<span id="campo-n" class="font-medium text-mute"></span></h3>
    <div class="space-y-3">${CRITERIOS.map((c, k) => { const it = g.itens[k] || {}; return `<fieldset class="painel p-4"><legend class="sr-only">${c}</legend><p class="flex justify-between gap-3"><span class="font-semibold">${c}</span><span class="text-sm text-mute">${mesNome(a.mes)}: ${fDec(a.notas[k])}</span></p>
      <div class="grid grid-cols-3 gap-2 mt-2.5">${SITUACOES.map(([s, r, ic, cl]) => `<label><input type="radio" class="sr-only" name="cp-${k}" value="${s}" data-sit="${k}" ${it.s === s ? "checked" : ""}><span class="sit ${cl}"><i data-lucide="${ic}" class="ic-s"></i>${r}</span></label>`).join("")}</div>
      <input type="text" maxlength="160" class="campo mt-2.5" data-viu="${k}" value="${esc(it.obs || "")}" placeholder="O que você viu?" aria-label="O que você viu em ${c}" ${it.s && it.s !== "ok" ? "" : "hidden"}></fieldset>`; }).join("")}</div>`;
  contarCampo();
  if (!$("#campo").open) $("#campo").showModal();
  $("#campo-corpo").scrollTop = 0;
  icones();
}
function contarCampo() {
  const n = Object.values((gestao.campo[campoLoja] || { itens: {} }).itens).filter(x => x.s).length;
  $("#campo-n").textContent = `${n} de 6`;
  $("#campo-concluir").textContent = n === 6 ? "Concluir visita e dar as notas" : `Concluir visita (${n} de 6)`;
}
function mudarCampo(k, m) {
  const g = gestao.campo[campoLoja] || (gestao.campo[campoLoja] = { itens: {} });
  g.itens[k] = { ...(g.itens[k] || {}), ...m };
  salvarGestao(); contarCampo();
}
function concluirCampo(e) {
  e.preventDefault();
  const id = campoLoja, it = (gestao.campo[id] || { itens: {} }).itens, falta = CRITERIOS.findIndex((_, k) => !it[k] || !it[k].s);
  if (falta >= 0) { const r = $(`#campo [data-sit="${falta}"]`); r.closest("fieldset").scrollIntoView({ block: "center" }); r.focus({ preventScroll: true }); $("#campo-n").textContent = `Falta marcar: ${CRITERIOS[falta]}`; return; }
  const v = visitaConfirmada(id);
  if (v) Object.assign(v, { feita: hojeISO(), itens: it }); else gestao.visitas.push({ id: "v" + Date.now(), loja: id, data: hojeISO(), hora: "", motivo: "Visita de campo", feita: hojeISO(), itens: it });
  delete gestao.campo[id];
  salvarGestao();
  $("#campo").close();
  renderTudo();
  // As anotações viram o rascunho da vistoria; as notas continuam sendo decisão do consultor.
  abrirVistoria(id);
  const ruins = CRITERIOS.map((c, k) => [c, it[k]]).filter(([, x]) => x.s !== "ok");
  $("#v-obs").value = ruins.length ? ruins.map(([c, x]) => `${c}: ${x.obs ? x.obs.trim().replace(/[.]+$/, "") : x.s === "problema" ? "problema encontrado na visita" : "ponto de atenção na visita"}.`).join(" ") : "Visita sem problemas. Manter a rotina atual.";
  $(`input[name=prioridade][value="${ruins.some(([, x]) => x.s === "problema") ? "Alta" : ruins.length ? "Média" : "Baixa"}"]`).checked = true;
  ajudaPrioridade();
  toast(`Visita concluída em ${rotuloLoja(id)}. Suas anotações já estão no texto da vistoria; agora dê as notas.`);
}

function statusMes(l) {
  const a = auditorias.find(x => x.loja === l.id && x.mes === MES_NOVA_VISTORIA);
  return a ? "Recebida" : l.reforma ? "Em reforma" : "Pendente";
}
function renderCarteira() {
  const feita = a => statusMes(loja(a.id)) === "Recebida", al = lojasEmAlerta().sort((a, b) => feita(a) - feita(b)), pend = pendentes().length;
  $("#c-sub").textContent = `${perfil}, ${LOJAS.length} lojas. ${pend ? `${plural(pend, "auditoria pendente", "auditorias pendentes")} em ${mesLongo(MES_NOVA_VISTORIA)}.` : `Todas as auditorias de ${mesLongo(MES_NOVA_VISTORIA)} já chegaram.`}`;
  $("#c-prio-sub").textContent = `Lojas em alerta na sua carteira: ${regraTexto}.`;
  $("#c-prio").innerHTML = al.length ? al.map((a, i) => `<li class="rounded-md border border-line p-4 flex flex-col">
    <div class="flex items-start gap-3"><span class="grid place-items-center size-8 shrink-0 rounded-full bg-navy-900 text-white font-bold text-sm">${i + 1}</span><div><p class="font-bold text-navy-900 leading-tight">${rotuloLoja(a.id)}</p><p class="text-sm text-mute mt-0.5">${esc(loja(a.id).franqueado)}</p></div></div>
    <div class="flex flex-wrap gap-1.5 mt-3">${motivos(a)}${feita(a) ? ` <span class="selo bg-ok-bg text-ok">Já vistoriada em ${mesNome(MES_NOVA_VISTORIA)}</span>` : ""}</div>
    <p class="text-sm mt-3 grow">Critério mais fraco: ${CRITERIOS[ultima(a.id).notas.indexOf(Math.min(...ultima(a.id).notas))]} (${fDec(Math.min(...ultima(a.id).notas))})</p>
    <div class="nao-imprime flex flex-wrap gap-1 mt-2 -ml-2.5">${botaoPdf(ultima(a.id))}<button data-vistoriar="${a.id}" class="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-md font-semibold text-sm text-navy-700 hover:bg-navy-100"><i data-lucide="clipboard-pen" class="ic-s"></i>Nova vistoria</button></div></li>`).join("")
    : `<li class="rounded-md bg-ok-bg text-ok px-4 py-3 font-medium md:col-span-2 xl:col-span-3">Nenhuma loja em alerta na sua carteira.</li>`;
  renderAgora();
  if (!$("#sec-carteira").hidden) renderMapaCarteira();
  const cor = { "Recebida": "bg-ok-bg text-ok", "Pendente": "bg-warn-bg text-warn", "Em reforma": "bg-ice text-ink" };
  $("#c-tabela").innerHTML = tabela([["Loja"], ["Nota", 1], ["Status"], ["Meses seguidos de queda", 1], ["Crescimento m/m", 1], ["Participação na rede", 1], [`Auditoria de ${mesCurto(MES_NOVA_VISTORIA)}`], ["", 1]], LOJAS.map(l => {
    const a = ultima(l.id), q = quedas(l.id).n, M = ultimoMes(l.id), s = statusMes(l);
    return `<tr><td><span class="font-semibold">${rotuloLoja(l.id)}</span><span class="block text-sm text-mute">${esc(l.franqueado)}</span></td><td class="dir font-bold">${fDec(a.nota)}<span class="block text-sm font-normal text-mute">${mesCurto(a.mes)}</span></td><td>${selo(statusDe(a.nota))}</td>
      <td class="dir ${q >= QUEDAS_ALERTA ? "font-bold text-bad" : ""}">${q}</td><td class="dir">${pctOuTraco(mom(l.id, MES_IND))}</td><td class="dir">${temDado(l.id, MES_IND) ? fDec(participacao(l.id, MES_IND)) + "%" : `<span class="text-mute">sem dados</span>`}</td>
      <td><span class="selo ${cor[s]}">${s}</span></td><td class="dir nao-imprime">${s === "Pendente" ? `<button data-vistoriar="${l.id}" class="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-md font-semibold text-sm text-navy-700 hover:bg-navy-100 whitespace-nowrap"><i data-lucide="clipboard-pen" class="ic-s"></i>Vistoriar</button>` : botaoPdf(a)}</td></tr>`;
  }));
}
function exportarCarteira() {
  const cab = ["Loja", "Franqueado", "Formato", "Nota", "Mês da nota", "Status", "Meses seguidos de queda", `Faturamento ${mesCurto(MES_IND)}`, "Crescimento m/m (%)", "Participação na rede (%)", "Em alerta", `Auditoria de ${mesCurto(MES_NOVA_VISTORIA)}`];
  baixarCSV([cab, ...LOJAS.map(l => { const a = ultima(l.id), i = indicador(l.id, MES_IND), c = mom(l.id, MES_IND), p = participacao(l.id, MES_IND); return [rotuloLoja(l.id), l.franqueado, l.formato, fDec(a.nota), mesLongo(a.mes), statusDe(a.nota), quedas(l.id).n, i ? i.fat : "", c == null ? "" : fDec(c), p == null ? "" : fDec(p), alerta(l.id) ? "Sim" : "Não", statusMes(l)]; })], `prisma_carteira_${semAcento(perfil).replace(/ /g, "_")}.csv`, plural(LOJAS.length, "loja exportada", "lojas exportadas"));
}
// Destaca as palavras buscadas, sem diferenciar acento nem maiúscula.
function marcar(txt, termos) {
  const n = [...txt].map(c => semAcento(c)[0] || c).join(""), on = new Array(n.length).fill(false), cs = [...txt];
  termos.forEach(t => { for (let i = n.indexOf(t); i >= 0; i = n.indexOf(t, i + 1)) for (let j = 0; j < t.length; j++) on[i + j] = true; });
  return cs.map((c, i) => (on[i] && !on[i - 1] ? "<mark>" : "") + esc(c) + (on[i] && !on[i + 1] ? "</mark>" : "")).join("");
}
function montarCentral() {
  $("#b-loja").innerHTML = `<option value="">Todas</option>` + LOJAS.map(l => `<option value="${l.id}">${rotuloLoja(l.id)}</option>`).join("");
  ["#b-busca", "#b-status"].forEach(s => $(s).value = "");
  $("#b-mes").innerHTML = "";
}
function renderCentral() {
  const env = Object.entries(gestao.envios).sort((a, b) => b[1] - a[1])[0];
  $("#b-resumo").hidden = !env;
  if (env) $("#b-resumo").innerHTML = `<i data-lucide="file-text" class="ic text-bad"></i><p class="grow"><span class="font-semibold">Resumo de ${textoPeriodo(env[0])}</span> <span class="text-mute">enviado pela franquia, só com as suas lojas</span></p><button data-resumo="${env[0]}" class="${btnLeve}"><i data-lucide="file-text" class="ic-s"></i>Abrir PDF</button>`;
  const ms = mesesNota().reverse(), atual = $("#b-mes").value;
  $("#b-mes").innerHTML = `<option value="">Todos</option>` + ms.map(m => `<option value="${m}">${mesLongo(m)}</option>`).join("");
  $("#b-mes").value = ms.includes(atual) ? atual : "";
  const termos = semAcento($("#b-busca").value.trim()).split(/\s+/).filter(Boolean), lj = $("#b-loja").value, m = $("#b-mes").value, s = $("#b-status").value;
  const linhasDe = a => [...a.obs.split(/(?<=[.!?])\s+|\n+/).filter(Boolean), ...CRITERIOS.map((c, i) => `${c}: nota ${fDec(a.notas[i])}`), `Nota final ${fDec(a.nota)}, ${statusDe(a.nota)}`, `Prioridade ${a.prioridade.toLowerCase()}`, `Franqueado: ${loja(a.loja).franqueado}`, `Formato: ${loja(a.loja).formato}`];
  const l = [...auditorias].sort((x, y) => (y.registro || 0) - (x.registro || 0) || y.mes.localeCompare(x.mes) || x.loja.localeCompare(y.loja))
    .map(a => ({ a, ls: linhasDe(a) }))
    .filter(({ a, ls }) => { const tudo = semAcento([nomeArquivo(a), rotuloLoja(a.loja), mesLongo(a.mes), ...ls].join(" ")); return (!lj || a.loja === lj) && (!m || a.mes === m) && (!s || statusDe(a.nota) === s) && termos.every(x => tudo.includes(x)); });
  // Trecho: a linha do relatório que reúne mais palavras buscadas.
  const trecho = ls => { if (!termos.length) return ls[0]; const p = ls.map(x => termos.filter(y => semAcento(x).includes(y)).length), k = p.indexOf(Math.max(...p)); return p[k] ? ls[k] : ls[0]; };
  $("#b-contagem").textContent = l.length === auditorias.length ? plural(l.length, "arquivo", "arquivos") : `${l.length} de ${auditorias.length} arquivos`;
  $("#b-lista").innerHTML = l.length ? tabela([["Arquivo"], ["Mês"], ["Nota", 1], ["Status"], [termos.length ? "Trecho encontrado" : "Observação"], ["", 1]], l.map(({ a, ls }) => `<tr class="${idDe(a) === novaId ? "nova" : ""}"><td><span class="flex gap-2"><i data-lucide="file-text" class="ic text-bad mt-0.5"></i><span><span class="block font-medium break-all">${marcar(nomeArquivo(a), termos)}</span><span class="block text-sm text-mute">${marcar(rotuloLoja(a.loja), termos)}${a.registro ? `, chegou ${quandoChegou(a)}` : ""}</span></span></span></td><td class="whitespace-nowrap">${mesLongo(a.mes)}</td><td class="dir font-bold">${fDec(a.nota)}</td><td>${selo(statusDe(a.nota))}</td><td class="text-[15px] leading-snug max-w-md break-words">${marcar(trecho(ls), termos)}</td><td class="dir">${botaoPdf(a)}</td></tr>`))
    : `<p class="p-8 text-center"><span class="block font-semibold">Nenhum relatório com esses filtros</span><span class="block text-mute mt-1">Tente outra palavra, loja, mês ou status.</span></p>`;
}
function baixarCSV(linhasCsv, arquivo, msg) {
  const cel = v => { if (typeof v === "number") return v; let t = String(v); if (/^[=+@\t\r]/.test(t) || /^-(?![\d,.]+$)/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; };
  const url = URL.createObjectURL(new Blob(["﻿" + linhasCsv.map(r => r.map(cel).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const k = document.createElement("a");
  k.href = url; k.download = arquivo;
  document.body.appendChild(k); k.click(); k.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`${msg} para ${arquivo}.`);
}

/* ============================================================
   14. PERFIS, NAVEGAÇÃO E INICIALIZAÇÃO
   ============================================================ */
const ABAS = {
  franquia: [["rede", "Visão geral", "map"], ["alertas", "Alertas", "siren"], ["ranking", "Ranking", "trophy"], ["evolucao", "Evolução", "chart-column"], ["resumo", "Resumo", "file-text"]],
  franqueado: [["loja", "Visão geral", "map"], ["minhas-auditorias", "Auditorias", "clipboard-check"], ["plano", "Plano de ação", "list-checks"], ["desempenho", "Desempenho", "chart-column"], ["minhas-visitas", "Visitas e conversa", "calendar-days"]],
  consultor: [["carteira", "Carteira", "briefcase"], ["visitas", "Visitas", "calendar-days"], ["auditorias", "Últimas auditorias", "clipboard-check"], ["conferencia", "Conferência", "clipboard-pen"], ["central", "Central", "library"], ["kpis", "KPIs", "chart-column"]]
};
const TITULOS_REDE = { rede: "Visão geral da rede", alertas: "Alertas", ranking: "Ranking", evolucao: "Evolução e formatos", resumo: "Resumo" };
const PRINCIPAL = { franquia: "rede", franqueado: "loja" };
const FRANQUEADOS = [...new Set(TODAS_LOJAS.map(l => l.franqueado))].sort((a, b) => a.localeCompare(b, "pt-BR"));
const iniciais = n => n.split(" ").map(p => p[0]).join("");
const sessao = { papel: "franquia", franqueado: "Ana Ribeiro", consultor: "Rita Campos", loja: null, aba: {} };

function salvarSessao() { try { localStorage.setItem(CHAVE_PERFIL, JSON.stringify(sessao)); } catch (e) { /* vale só até fechar a página */ } }

// Define o que a pessoa enxerga. Daqui em diante, LOJAS e auditorias contêm só o escopo dela.
function aplicarEscopo() {
  LOJAS = sessao.papel === "franquia" ? TODAS_LOJAS : TODAS_LOJAS.filter(l => l[sessao.papel] === sessao[sessao.papel]);
  perfil = sessao.papel === "consultor" ? sessao.consultor : null;
  auditorias = todasAuditorias.filter(daCarteira);
}
function entrar(papel, pessoa, aba) {
  sessao.papel = papel;
  if (pessoa) sessao[papel] = pessoa;
  aplicarEscopo();
  if (papel === "franqueado" && !LOJAS.some(l => l.id === sessao.loja)) sessao.loja = LOJAS[0].id;
  const nome = papel === "franquia" ? "Grão Dourado e Prisma" : sessao[papel];
  const d = { iniciais: papel === "franquia" ? "GD" : iniciais(nome), nome, detalhe: papel === "franquia" ? "Visão da rede completa" : papel === "franqueado" ? `${plural(LOJAS.length, "loja", "lojas")} Grão Dourado` : `${CARGOS[nome]}, ${LOJAS.length} lojas` };
  $$("[data-p]").forEach(e => e.textContent = d[e.dataset.p]);
  $("#portal-nome").textContent = { franquia: "Portal da Franquia", franqueado: "Portal do Franqueado", consultor: "Portal do Consultor" }[papel];
  $("#abas").innerHTML = ABAS[papel].map(([k, n, ic]) => `<button class="aba" role="tab" id="tab-${k}" aria-controls="sec-${k}" data-aba="${k}"><i data-lucide="${ic}" class="ic hidden sm:block"></i>${n}<span data-conta="${k}" hidden class="grid place-items-center min-w-5 h-5 px-1 rounded-full bg-gold-400 text-navy-950 text-[13px] font-bold"></span></button>`).join("");
  $("#nav-abas").hidden = ABAS[papel].length < 2;
  $("#topo-franquia").hidden = papel !== "franquia";
  $("#topo-franqueado").hidden = papel !== "franqueado";
  $("#restaurar").hidden = papel === "franqueado" || !!NUVEM;
  $("#bot").hidden = !!NUVEM;
  $("#bot-estado").hidden = !NUVEM;
  if (NUVEM) $("#rodape-salvo").textContent = "As mudanças ficam salvas no banco de dados e aparecem para os outros perfis.";
  $("#toast").innerHTML = "";
  if (papel === "consultor") {
    const op = LOJAS.map(l => `<option value="${l.id}">${rotuloLoja(l.id)}${l.reforma ? " (em reforma)" : ""}</option>`).join("");
    $("#v-loja").innerHTML = op;
    $("#k-loja").innerHTML = `<option value="">Todas as lojas da carteira</option>` + op;
    ["#f-busca", "#f-status", "#f-formato"].forEach(s => $(s).value = "");
    filtro.loja = ""; filtro.kpi = "fat";
    montarCentral();
    iniciarForm();
  }
  const validas = ABAS[papel].map(x => x[0]);
  abrirAba(validas.includes(aba) ? aba : validas[0]);
  renderTudo();
}
// "Todos os meses" só existe em Alertas e Ranking; nas outras abas volta para o mais recente.
function opcoesMes(comHistorico) {
  if (!comHistorico && rede.mes === "todos") rede.mes = null;
  $("#r-mes").innerHTML = `<option value="">Mais recente</option>${comHistorico ? `<option value="todos">Todos os meses</option>` : ""}` + [...MESES_IND].reverse().map(m => `<option value="${m}">${mesLongo(m)}</option>`).join("");
  $("#r-mes").value = rede.mes || "";
}
function abrirAba(nome) {
  const daqui = ABAS[sessao.papel].map(x => x[0]);
  Object.values(ABAS).flat().forEach(([a]) => {
    const on = a === nome;
    $("#sec-" + a).hidden = !on;
    const t = $("#tab-" + a);
    if (t) { t.setAttribute("aria-selected", on); t.tabIndex = on ? 0 : -1; }
  });
  sessao.aba[sessao.papel] = daqui.includes(nome) ? nome : daqui[0];
  salvarSessao();
  try { history.replaceState(null, "", `#${sessao.papel}/${nome}`); } catch (e) { /* visualização isolada: a aba só não fica no endereço */ }
  scrollTo(0, 0);
  $("#chegou").hidden = nome !== PRINCIPAL[sessao.papel];   // Recentes fica só na página principal da franquia e do franqueado
  if (sessao.papel === "franquia") { opcoesMes(["alertas", "ranking"].includes(nome)); $("#r-titulo").textContent = TITULOS_REDE[nome]; renderRede(); }
  if (sessao.papel === "franqueado") renderLoja();
  if (nome === "kpis") renderKpis();
  if (nome === "carteira") renderMapaCarteira();
  icones();
}

/* Tela de entrada (protótipo). Na versão final, trocar por Supabase Auth: o perfil e as lojas vêm da conta. */
const SENHA_DEMO = "prisma2026";
function montarEntrada() {
  if (NUVEM) return;   // a entrada da versão no ar está em entrada.js
  const papel = ($("#e-papeis input:checked") || {}).value;
  $("#e-pessoa-cx").hidden = !papel || papel === "franquia";
  if (papel && papel !== "franquia") {
    $("#e-pessoa-rot").textContent = papel === "franqueado" ? "Login do franqueado" : "Login do consultor";
    $("#e-pessoa").innerHTML = (papel === "franqueado" ? FRANQUEADOS : CONSULTORES).map(n => `<option value="${n}">${n}</option>`).join("");
    $("#e-pessoa").value = sessao[papel];
  }
}
function fazerLogin(e) {
  e.preventDefault();
  const papel = ($("#e-papeis input:checked") || {}).value, ok = $("#e-senha").value === SENHA_DEMO;
  $("#e-erro").hidden = !!papel && ok;
  $("#e-erro").textContent = !papel ? "Escolha como você quer entrar." : "Senha incorreta.";
  if (!papel || !ok) return;
  sessao.logado = true;
  $("#e-senha").value = "";
  $("#entrada").hidden = true;
  $("#portal").hidden = false;
  entrar(papel, papel === "franquia" ? null : $("#e-pessoa").value, sessao.aba[papel]);
}
function sair() {
  if (NUVEM) { NUVEM.sair(); return; }
  sessao.logado = false;
  salvarSessao();
  try { history.replaceState(null, "", location.pathname); } catch (e) { /* sem endereço */ }
  $("#portal").hidden = true;
  $("#entrada").hidden = false;
  montarEntrada();
}
let tempoToast;
function toast(msg, acao) {
  clearTimeout(tempoToast);
  $("#toast").innerHTML = `<div class="flex items-center gap-3 rounded-lg bg-navy-950 text-white px-4 py-3.5 shadow-xl"><i data-lucide="circle-check" class="ic text-gold-400"></i><p class="grow text-[15px] break-words min-w-0">${esc(msg)}</p>${acao ? `<button class="font-semibold text-gold-400 hover:underline whitespace-nowrap">${acao.texto}</button>` : ""}</div>`;
  if (acao) $("#toast button").addEventListener("click", () => { $("#toast").innerHTML = ""; acao.acao(); });
  icones();
  tempoToast = setTimeout(() => { $("#toast").innerHTML = ""; }, 7000);
}

function renderTudo() {
  renderChegou();
  if (sessao.papel === "franquia") renderRede();
  else if (sessao.papel === "franqueado") renderLoja();
  else { renderCarteira(); renderVisitas(); renderCentral(); renderResumo(); renderCards(); renderKpis(); }
  icones();
}

function iniciar() {
  carregar();
  carregarExtras();
  carregarGestao();
  opcoesMes(false);
  $("#m-vistas").innerHTML = Object.keys(VISTAS).map(v => `<button class="kpi" data-vista="${v}">${v}</button>`).join("");
  padroesGrafico();
  montarForm();
  $("#k-kpis").innerHTML = Object.entries(KPIS).map(([k, v]) => `<button type="button" class="kpi" data-kpi="${k}" aria-pressed="false">${v.nome}</button>`).join("");

  if (!NUVEM) {
    $("#e-papeis").addEventListener("change", montarEntrada);
    $("#form-entrada").addEventListener("submit", fazerLogin);
  }
  $("#sair").addEventListener("click", sair);
  $("#abas").addEventListener("click", e => { const b = e.target.closest("[data-aba]"); if (b) abrirAba(b.dataset.aba); });
  $("#abas").addEventListener("keydown", e => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key], l = $$("#abas [data-aba]"), i = l.indexOf(document.activeElement);
    if (d && i >= 0) { const p = l[(i + d + l.length) % l.length]; abrirAba(p.dataset.aba); p.focus(); }
  });
  $("#bot").addEventListener("click", simularBot);
  $("#a-mais").addEventListener("click", () => { rede.todosAlertas = !rede.todosAlertas; naVisao(() => renderAlertas(lojasEmAlerta())); icones(); });
  $("#rk-mais").addEventListener("click", () => { rede.todoRanking = !rede.todoRanking; naVisao(renderRanking); });
  $("#a-consultor").innerHTML = `<option value="">Todos</option>` + CONSULTORES.map(n => `<option value="${n}">${n}</option>`).join("");
  $("#a-motivo").addEventListener("change", e => { rede.motivoAlerta = e.target.value; naVisao(() => renderAlertas(lojasEmAlerta())); });
  $("#a-consultor").addEventListener("change", e => { rede.consultorAlerta = e.target.value; naVisao(() => renderAlertas(lojasEmAlerta())); });
  $("#c-csv").addEventListener("click", exportarCarteira);
  $("#c-imprimir").addEventListener("click", () => window.print());
  ["#b-busca", "#b-loja", "#b-mes", "#b-status"].forEach(s => $(s).addEventListener("input", () => { renderCentral(); icones(); }));

  $("#f-busca").addEventListener("input", renderCards);
  $("#f-status").addEventListener("change", renderCards);
  $("#f-formato").addEventListener("change", renderCards);
  $("#f-limpar").addEventListener("click", () => { ["#f-busca", "#f-status", "#f-formato"].forEach(s => $(s).value = ""); renderCards(); $("#f-busca").focus(); });
  $("#v-loja").addEventListener("change", () => { recemSalva = null; carregarBase(); });
  $("#v-mes").addEventListener("change", () => { recemSalva = null; carregarBase(); });
  $("#v-obs").addEventListener("input", () => { if ($("#v-obs").value.trim()) { $("#v-obs-erro").hidden = true; $("#v-obs").removeAttribute("aria-invalid"); } });
  $("#form").addEventListener("submit", submeter);
  $("#t-csv").addEventListener("click", exportarCSV);
  $("#k-loja").addEventListener("change", e => { filtro.loja = e.target.value; renderKpis(); });
  $("#k-kpis").addEventListener("click", e => { const b = e.target.closest("[data-kpi]"); if (b) { filtro.kpi = b.dataset.kpi; renderKpis(); } });

  $("#r-mes").addEventListener("change", e => { rede.mes = e.target.value || null; renderRede(); icones(); });
  $("#g-marcar").addEventListener("click", () => abrirMarcar({}));
  $("#form-visita").addEventListener("submit", salvarVisita);
  $("#form-campo").addEventListener("submit", concluirCampo);
  $("#form-cancelar").addEventListener("submit", cancelarVisita);
  $("#campo").addEventListener("close", () => { if (sessao.papel === "consultor") { renderVisitas(); renderAgora(); icones(); } });
  $("#cv-loja").addEventListener("change", e => renderChat($("#cv-chat"), e.target.value, "consultor"));

  // Período do resumo: "De" nunca passa de "Até"
  document.addEventListener("change", e => {
    if (e.target.id !== "r-de" && e.target.id !== "r-ate") return;
    const P = naVisao(periodoResumo), v = e.target.value;
    if (e.target.id === "r-de") { rede.resumoDe = v; rede.resumoAte = v > P.ate ? v : P.ate; }
    else { rede.resumoAte = v; rede.resumoDe = P.de > v ? v : P.de; }
    naVisao(renderEnvio); icones();
  });
  document.addEventListener("change", e => {
    const d = e.target.dataset || {};
    if (d.feito) {
      mudarTarefa(d.feito, { feito: e.target.checked ? hojeISO() : null, marcada: e.target.checked, revisada: false });
      atualizarPlanos();
      const c = $$("[data-feito]").find(x => x.dataset.feito === d.feito);
      if (c) { c.focus({ preventScroll: true }); destacar(c.closest("li")); }
    } else if (d.responsavel) { mudarTarefa(d.responsavel, { responsavel: e.target.value.trim() || null }); toast("Responsável atualizado."); }
    else if (d.foto) anexarFotos(d.foto, e.target.files);
    else if (d.sit) {
      mudarCampo(d.sit, { s: e.target.value });
      const c = $(`#campo [data-viu="${d.sit}"]`);
      c.hidden = e.target.value === "ok";
      if (!c.hidden && !c.value) c.focus();
    }
  });
  document.addEventListener("input", e => { const k = e.target.dataset && e.target.dataset.viu; if (k) mudarCampo(k, { obs: e.target.value }); });
  document.addEventListener("submit", e => {
    const d = e.target.dataset;
    if (!d.chat && !d.comentar) return;
    e.preventDefault();
    const i = e.target.querySelector("input"), texto = i.value.trim(), autor = sessao[sessao.papel];
    if (!texto) { i.focus(); return; }
    i.value = "";
    if (d.chat) {
      (gestao.chat[d.chat] = gestao.chat[d.chat] || []).push({ de: d.de, autor, texto, quando: agora() });
      salvarGestao();
      const cx = e.target.parentElement;
      if (sessao.papel === "consultor") { renderVisitas(); renderAgora(); icones(); } else renderChat(cx, d.chat, d.de);
      cx.querySelector("form input").focus({ preventScroll: true });
    } else {
      const c = (gestao.planos[d.comentar] || {}).comentarios || [];
      mudarTarefa(d.comentar, { comentarios: [...c, { autor, texto, quando: agora() }] });
      atualizarPlanos();
      const n = $$("[data-comentar]").find(x => x.dataset.comentar === d.comentar && x.offsetParent);
      if (n) n.querySelector("input").focus({ preventScroll: true });
    }
  });
  document.addEventListener("click", e => {
    const p = s => e.target.closest(s);
    let b;
    if ((b = p("[data-vistoriar]"))) abrirVistoria(b.dataset.vistoriar);
    else if ((b = p("[data-fechar]"))) b.closest("dialog").close();
    else if ((b = p("[data-plano]"))) abrirPlano(b.dataset.plano);
    else if ((b = p("[data-campo]"))) abrirCampo(b.dataset.campo);
    else if (p("#campo-fechar")) $("#campo").close();
    else if ((b = p("[data-marcar]"))) abrirMarcar({ loja: b.dataset.marcar });
    else if ((b = p("[data-remarcar]"))) abrirMarcar({ id: b.dataset.remarcar });
    else if ((b = p("[data-desmarcar]"))) abrirCancelar(b.dataset.desmarcar);
    else if ((b = p("[data-aceitar]"))) aceitarVisita(b.dataset.aceitar);
    else if ((b = p("[data-dispensar]"))) dispensarVisita(b.dataset.dispensar);
    else if ((b = p("[data-conversa]"))) { abrirAba("visitas"); $("#cv-loja").value = b.dataset.conversa; renderChat($("#cv-chat"), b.dataset.conversa, "consultor"); $("#g-conversa").scrollIntoView({ block: "center" }); $("#cv-chat input").focus({ preventScroll: true }); }
    else if ((b = p("[data-comentarios]"))) { const k = b.dataset.comentarios; if (!comentariosAbertos.delete(k)) comentariosAbertos.add(k); atualizarPlanos(); const n = $$("[data-comentar]").find(x => x.dataset.comentar === k && x.offsetParent); if (n) n.querySelector("input").focus({ preventScroll: true }); }
    else if ((b = p("[data-aprovar]"))) { mudarTarefa(b.dataset.aprovar, { revisada: true }); atualizarPlanos(); toast("Tarefa aprovada."); }
    else if ((b = p("[data-reabrir]"))) { const k = b.dataset.reabrir, c = (gestao.planos[k] || {}).comentarios || []; mudarTarefa(k, { feito: null, revisada: false, marcada: false, comentarios: [...c, { autor: perfil, texto: "Reabri esta tarefa. Ainda falta resolver o ponto.", quando: agora() }] }); comentariosAbertos.add(k); atualizarPlanos(); toast("Tarefa reaberta. Explique o que falta nos comentários."); }
    else if ((b = p("[data-ver-foto]"))) { const k = b.dataset.verFoto, n = +b.dataset.n; $("#foto-grande").src = gestao.planos[k].fotos[n]; $("#foto-remover").hidden = sessao.papel !== "franqueado"; $("#foto-remover").onclick = () => { mudarTarefa(k, { fotos: gestao.planos[k].fotos.filter((_, i) => i !== n) }); $("#dlg-foto").close(); atualizarPlanos(); }; $("#dlg-foto").showModal(); }
    else if (p("#r-pdf")) { const P = naVisao(periodoResumo); abrirBlob(pdfResumo(P.ate, P.de), nomeResumo(P.k)); }
    else if (p("#r-enviar")) enviarResumo();
    else if ((b = p("[data-resumo]"))) { const P = periodoDe(b.dataset.resumo); abrirBlob(pdfResumo(P.ate, P.de), nomeResumo(b.dataset.resumo)); }
    else if ((b = p("[data-modo]"))) { rede.modo = b.dataset.modo; renderMapaRede(); }
    else if ((b = p("[data-pdf]"))) abrirPdf(b.dataset.pdf);
    else if ((b = p("[data-docs]"))) baixarDocs(b.dataset.docs);
    else if ((b = p("[data-ver-loja]"))) selecionarLoja(b.dataset.verLoja, "mapa");
    else if ((b = p("[data-ordem-alerta]"))) { const k = b.dataset.ordemAlerta, ORD = rede.mes === "todos" ? ORDENS_ALERTA_HIST : ORDENS_ALERTA; rede.descAlerta = k === rede.ordemAlerta ? !rede.descAlerta : ORD[k].desc; rede.ordemAlerta = k; naVisao(() => renderAlertas(lojasEmAlerta())); $(`[data-ordem-alerta="${k}"]`).focus(); }
    else if ((b = p("[data-incentivar]"))) naVisao(() => abrirIncentivo(b.dataset.incentivar));
    else if ((b = p("[data-periodo]"))) { const ate = naVisao(periodoResumo).ate, i = MESES_IND.indexOf(ate); rede.resumoAte = ate; rede.resumoDe = MESES_IND[Math.max(0, i - +b.dataset.periodo + 1)]; naVisao(renderEnvio); icones(); }
    else if ((b = p("[data-ordem]"))) { const k = b.dataset.ordem; rede.desc = k === rede.ordem ? !rede.desc : true; rede.ordem = k; naVisao(renderRanking); $(`[data-ordem="${k}"]`).focus(); }
    else if ((b = p("[data-vista]"))) { rede.vista = b.dataset.vista; mapas.mapa.livre = false; mapas.mapa.chave = ""; renderMapaRede(); }
    else if ((b = p("[data-minha-loja]"))) { const dePlanos = !!b.closest("#l-planos"); sessao.loja = b.dataset.minhaLoja; salvarSessao(); renderLoja(); $(`#l-lojas [data-minha-loja="${sessao.loja}"]`).focus(); if (dePlanos) scrollTo(0, 0); }
    else if ((b = p("[data-ver-auditoria]"))) {
      const a = auditorias.find(x => idDe(x) === b.dataset.verAuditoria);
      sessao.loja = a.loja; marcarVista(a); abrirAba("minhas-auditorias");
      $("#l-auditoria").classList.remove("cartao-novo"); void $("#l-auditoria").offsetWidth; $("#l-auditoria").classList.add("cartao-novo");
    }
    else if (p("[data-restaurar]")) {
      const n = auditorias.filter(a => a.registro).length, tudo = sessao.papel === "franquia", q = n ? ` (${plural(n, "auditoria nova", "auditorias novas")})` : "";
      $("#dlg-texto").textContent = tudo ? `Tudo o que foi registrado na rede volta ao início${q}: auditorias, visitas, planos de ação, fotos, conversas e resumos enviados.` : `Tudo o que foi registrado nas suas lojas volta ao início${q}: auditorias, visitas, planos de ação, fotos e conversas. As carteiras dos outros consultores não mudam.`;
      $("#dlg").showModal();
    }
  });
  $("#form-incentivo").addEventListener("submit", enviarIncentivo);
  $("#dlg-nao").addEventListener("click", () => $("#dlg").close());
  $("#dlg-sim").addEventListener("click", () => {
    auditorias = copiaInicial().filter(daCarteira);
    salvar();
    const ini = gestaoInicial(), meu = id => LOJAS.some(l => l.id === id), fora = o => Object.fromEntries(Object.entries(o).filter(([k]) => !meu(k.slice(0, 6)))), dentro = o => Object.fromEntries(Object.entries(o).filter(([k]) => meu(k.slice(0, 6))));
    gestao = sessao.papel === "franquia" ? ini : { visitas: [...gestao.visitas.filter(v => !meu(v.loja)), ...ini.visitas.filter(v => meu(v.loja))], campo: fora(gestao.campo), planos: fora(gestao.planos), incentivos: gestao.incentivos || [], chat: { ...fora(gestao.chat), ...dentro(ini.chat) }, envios: gestao.envios };
    salvarGestao();
    if (sessao.papel === "franquia") { extras = { vistas: {}, feitos: {} }; salvarExtras(); rede.mes = null; }
    $("#dlg").close();
    if (sessao.papel === "consultor") iniciarForm();
    renderTudo();
    toast("Dados iniciais restaurados.");
  });

  // Duas janelas abertas lado a lado: o que chega em uma aparece na outra.
  const chegou = e => {
    if (e.key === CHAVE_GESTAO) { carregarGestao(); renderTudo(); if (planoAberto && $("#dlg-plano").open) renderPlano($("#dlg-plano-corpo"), planoAberto, "consultor"); return; }
    if (e.key !== CHAVE) return;
    const antes = new Set(auditorias.map(chaveVista));
    carregar();
    aplicarEscopo();
    const novas = auditorias.filter(a => a.registro && !antes.has(chaveVista(a)));
    if (novas[0]) novaId = idDe(novas[0]);
    renderTudo();
    novaId = null;
    if (novas[0]) toast(`Nova auditoria: ${rotuloLoja(novas[0].loja)}, ${mesLongo(novas[0].mes)}, nota ${fDec(novas[0].nota)}.`);
  };
  if (NUVEM) NUVEM.aoChegar(tipo => { if (tipo === "bot") { renderChegou(); icones(); } else chegou({ key: tipo === "auditorias" ? CHAVE : CHAVE_GESTAO }); }, toast);
  else window.addEventListener("storage", chegou);
  setInterval(() => { renderChegou(); icones(); }, 60000);

  const medirTopo = () => document.documentElement.style.setProperty("--topo", $("header").offsetHeight + "px");
  medirTopo();
  if (window.ResizeObserver) new ResizeObserver(medirTopo).observe($("header"));

  try {
    const s = JSON.parse(localStorage.getItem(CHAVE_PERFIL));
    if (s && ABAS[s.papel] && (NUVEM || (FRANQUEADOS.includes(s.franqueado) && CONSULTORES.includes(s.consultor)))) Object.assign(sessao, s, { aba: s.aba || {} });
  } catch (e) { /* primeira visita */ }
  if (NUVEM) Object.assign(sessao, NUVEM.perfil, { logado: true });   // o perfil vem da conta, não do navegador
  montarEntrada();
  if (sessao.logado) {
    $("#entrada").hidden = true;
    $("#portal").hidden = false;
    entrar(sessao.papel, null, sessao.aba[sessao.papel]);
  }
  if (document.fonts) document.fonts.ready.then(() => Object.values(graficos).forEach(g => g.update("none")));
  if (!window.Chart) toast("Os gráficos não carregaram. Verifique a conexão com a internet e recarregue a página.");
}
iniciar();
