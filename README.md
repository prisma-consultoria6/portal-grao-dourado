# Portal Grão Dourado

Portal da **Prisma Consultoria** para a rede de franquias **Grão Dourado** (32 padarias e cafés no Rio e em Niterói). Projeto da Dinâmica de Sites da Fábrica de Consultores, UFRJ Consulting Club. Os dados são fictícios.

## A ideia

Hoje a informação da Prisma morre em pastas soltas no Drive. O portal transforma esses arquivos em três visões, cada uma com o que aquela pessoa precisa decidir:

| Perfil | O que vê | Abas |
|---|---|---|
| **Franquia** | A rede inteira | Visão geral (média e mapa), Alertas, Ranking, Evolução, Resumo |
| **Franqueado** | Só as próprias lojas, comparadas com a média da rede | Visão geral, Auditorias, Plano de ação, Desempenho, Visitas e conversa |
| **Consultor** | Só a própria carteira | Carteira, Visitas, Últimas auditorias, Conferência, Central, KPIs |

## Como funciona

```
Drive do grupo ──(a cada 10 min)──> bot-drive (Supabase Edge Function) ──> banco no Supabase ──> site na Vercel
      ^                                          │
      └──────── planilha "Auditorias" <──────────┘
```

- **Site:** HTML, CSS e JavaScript, sem framework. Antes do login só a tela de entrada é baixada.
- **Banco:** Supabase. As regras de acesso ficam no banco (Row Level Security): um franqueado não consegue ler a loja de outro nem chamando a API direto. Para comparar com a rede, ele recebe só as médias.
- **Bot:** o Supabase Cron chama a função `bot-drive` a cada 10 minutos. Ela lê a pasta do Drive e as subpastas e grava o que é novo:
  - relatórios em PDF ou Documento Google com nome começando em `AUD_`;
  - planilha com "Indicadores" no nome;
  - planilha com "Base de lojas" no nome (atualiza as 32 lojas; loja nova precisa antes de um ponto no mapa).

  Depois preenche a Planilha Google com "Auditorias" no nome, na aba **Auditorias (bot)**, com todas as auditorias, inclusive as registradas no portal. O bot reescreve essa aba; anotações manuais devem ficar em outra.

## Pastas

| Caminho | O que é |
|---|---|
| `src/` | O site: `entrada.js` (login e ligação com o banco), `portal.js` (telas), `mapa.js` (contornos dos bairros) |
| `build.mjs` | Monta a pasta `dist/`, que a Vercel publica |
| `supabase/migrations/` | Tabelas, regras de acesso, dados iniciais e o relógio do bot |
| `supabase/functions/bot-drive/` | O bot |

## Instalar

1. **Supabase:** rode `0001` e `0002` de `supabase/migrations/` no SQL Editor.
2. **Função:** publique `supabase/functions/bot-drive/index.ts` com o nome `bot-drive`, sem verificação de JWT (a função confere o próprio segredo).
3. **Segredos da função:** `GOOGLE_CONTA_SERVICO` (JSON da conta de serviço), `DRIVE_PASTA_ID` (link da pasta), `BOT_SEGREDO` (16 caracteres ou mais) e `CONTAS_SENHA` (senha inicial das contas).
4. **Vault:** guarde `projeto_url` e `bot_segredo` e rode a migração `0003`.
5. **Contas:** `select privado.chamar_bot('criar_contas');`
6. **Vercel:** importe o repositório e defina `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY`.

## Rodar no computador

```bash
npm install
SUPABASE_URL=https://SEU-PROJETO.supabase.co SUPABASE_PUBLISHABLE_KEY=sb_publishable_... npm run build
npx serve dist
```

## Chaves

Nenhuma chave secreta fica neste repositório. A do Google e o segredo do bot ficam no Supabase. A única chave que vai para o navegador é a pública (`sb_publishable_...`), que sozinha não lê nada.

## Créditos

Contornos dos bairros: Prefeitura do Rio (ODbL). Municípios: Click That Hood.
