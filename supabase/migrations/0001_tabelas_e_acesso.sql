-- Portal Grão Dourado: tabelas e regras de acesso.
-- Regra geral: a franquia vê a rede inteira; o franqueado vê só as lojas dele; o consultor vê só a carteira dele.
-- Quem garante isso é o banco (Row Level Security), não a tela.

create schema if not exists privado;

-- ---------------------------------------------------------------- Tabelas
create table public.lojas (
  id         text primary key check (id ~ '^GD-[0-9]{3}$'),
  nome       text not null,
  franqueado text not null,
  formato    text not null,
  consultor  text not null,
  reforma    boolean not null default false
);

create table public.indicadores (
  loja        text not null references public.lojas (id),
  mes         text not null check (mes ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  faturamento numeric(12, 2) not null check (faturamento >= 0),
  ticket      numeric(10, 2) not null check (ticket >= 0),
  clientes    integer not null check (clientes >= 0),
  nps         integer not null check (nps between -100 and 100),
  primary key (loja, mes)
);

create table public.auditorias (
  loja          text not null references public.lojas (id),
  mes           text not null check (mes ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  consultor     text not null,
  higiene       numeric(3, 1) not null check (higiene between 0 and 10),
  atendimento   numeric(3, 1) not null check (atendimento between 0 and 10),
  produto       numeric(3, 1) not null check (produto between 0 and 10),
  estoque       numeric(3, 1) not null check (estoque between 0 and 10),
  fachada       numeric(3, 1) not null check (fachada between 0 and 10),
  equipe        numeric(3, 1) not null check (equipe between 0 and 10),
  nota          numeric(3, 1) not null check (nota between 0 and 10),
  prioridade    text not null check (prioridade in ('Baixa', 'Média', 'Alta')),
  observacoes   text not null default '',
  origem        text not null default 'base' check (origem in ('base', 'bot', 'portal')),
  arquivo_id    text,                 -- arquivo do Drive, quando veio do bot
  registrado_em timestamptz,          -- vazio nas auditorias da base inicial
  atualizado_em timestamptz not null default now(),
  primary key (loja, mes)
);
create index on public.auditorias (atualizado_em);

-- Quem é cada conta. Uma conta sem linha aqui entra e não vê nada.
create table public.perfis (
  usuario uuid primary key references auth.users (id) on delete cascade,
  papel   text not null check (papel in ('franquia', 'franqueado', 'consultor')),
  nome    text not null
);

-- O que as pessoas fazem no portal: visitas, visita de campo, tarefas, conversas, incentivos e resumos enviados.
create table public.gestao (
  tipo          text not null check (tipo in ('visita', 'campo', 'plano', 'comentario', 'chat', 'incentivo', 'envio')),
  chave         text not null check (length(chave) between 1 and 80),
  loja          text references public.lojas (id),
  dados         jsonb not null default '{}'::jsonb,
  apagado       boolean not null default false,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  primary key (tipo, chave),
  check (tipo = 'envio' or loja is not null)
);
create index on public.gestao (atualizado_em);
create index on public.gestao (loja);

-- Controle do bot
create table public.arquivos_drive (
  id         text primary key,
  nome       text not null,
  modificado timestamptz not null,
  resultado  text not null,
  erro       text,
  lido_em    timestamptz not null default now()
);
create table public.bot_execucoes (
  id        bigint generated always as identity primary key,
  inicio    timestamptz not null default now(),
  fim       timestamptz,
  situacao  text not null default 'rodando' check (situacao in ('rodando', 'ok', 'falhou')),
  lidos     integer not null default 0,
  novidades integer not null default 0,
  mensagem  text
);
create table privado.bot_estado (chave text primary key, valor text not null);

-- ---------------------------------------------------------------- Quem é a pessoa conectada
create function privado.papel() returns text language sql stable security definer set search_path = '' as
$$ select p.papel from public.perfis p where p.usuario = (select auth.uid()) $$;

create function privado.nome() returns text language sql stable security definer set search_path = '' as
$$ select p.nome from public.perfis p where p.usuario = (select auth.uid()) $$;

create function privado.ve_loja(p_loja text) returns boolean language sql stable security definer set search_path = '' as
$$
  select exists (
    select 1 from public.perfis p
    where p.usuario = (select auth.uid())
      and (p.papel = 'franquia' or exists (
        select 1 from public.lojas l
        where l.id = p_loja
          and ((p.papel = 'franqueado' and l.franqueado = p.nome) or (p.papel = 'consultor' and l.consultor = p.nome))
      ))
  )
$$;

-- ---------------------------------------------------------------- Leitura (RLS)
alter table public.lojas          enable row level security;
alter table public.indicadores    enable row level security;
alter table public.auditorias     enable row level security;
alter table public.perfis         enable row level security;
alter table public.gestao         enable row level security;
alter table public.arquivos_drive enable row level security;
alter table public.bot_execucoes  enable row level security;

create policy "vê as próprias lojas"     on public.lojas       for select to authenticated using (privado.ve_loja(id));
create policy "vê os próprios números"   on public.indicadores for select to authenticated using (privado.ve_loja(loja));
create policy "vê as próprias auditorias" on public.auditorias for select to authenticated using (privado.ve_loja(loja));
create policy "vê o próprio perfil"      on public.perfis      for select to authenticated using (usuario = (select auth.uid()));
create policy "vê a própria gestão"      on public.gestao      for select to authenticated using (
  case
    when tipo = 'envio' then (select privado.papel()) is not null
    when tipo = 'campo' then (select privado.papel()) <> 'franqueado' and privado.ve_loja(loja)   -- rascunho da visita é da consultoria
    else privado.ve_loja(loja)
  end);
create policy "franquia vê os arquivos"  on public.arquivos_drive for select to authenticated using ((select privado.papel()) = 'franquia');
create policy "todos veem o bot"         on public.bot_execucoes  for select to authenticated using ((select privado.papel()) is not null);

-- Ninguém escreve direto nas tabelas: a escrita passa pelas funções abaixo, que conferem quem está pedindo.
revoke all on all tables in schema public from anon, authenticated;
grant usage on schema public to authenticated, service_role;
grant select on public.lojas, public.indicadores, public.auditorias, public.perfis, public.gestao, public.arquivos_drive, public.bot_execucoes to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant usage on schema privado to authenticated, service_role;
grant all on privado.bot_estado to service_role;

-- ---------------------------------------------------------------- Escrita: auditoria feita pelo consultor
create function public.registrar_auditoria(p_loja text, p_mes text, p_notas numeric[], p_prioridade text, p_observacoes text)
returns timestamptz language plpgsql security definer set search_path = '' as
$$
declare quando timestamptz := now();
begin
  if privado.papel() is distinct from 'consultor' or not privado.ve_loja(p_loja) then
    raise exception 'Só o consultor da loja registra auditoria.' using errcode = '42501';
  end if;
  if (select reforma from public.lojas where id = p_loja) then raise exception 'Loja em reforma não recebe auditoria.'; end if;
  if array_length(p_notas, 1) is distinct from 6 or array_position(p_notas, null) is not null then raise exception 'A auditoria precisa das seis notas.'; end if;
  if length(btrim(coalesce(p_observacoes, ''))) = 0 then raise exception 'Escreva as observações.'; end if;
  if length(p_observacoes) > 5000 then raise exception 'As observações passam de 5.000 caracteres.'; end if;
  insert into public.auditorias as a (loja, mes, consultor, higiene, atendimento, produto, estoque, fachada, equipe, nota, prioridade, observacoes, origem, registrado_em, atualizado_em)
  values (p_loja, p_mes, privado.nome(), p_notas[1], p_notas[2], p_notas[3], p_notas[4], p_notas[5], p_notas[6],
          round((p_notas[1] + p_notas[2] + p_notas[3] + p_notas[4] + p_notas[5] + p_notas[6]) / 6, 1), p_prioridade, btrim(p_observacoes), 'portal', quando, quando)
  on conflict (loja, mes) do update set consultor = excluded.consultor, higiene = excluded.higiene, atendimento = excluded.atendimento, produto = excluded.produto,
    estoque = excluded.estoque, fachada = excluded.fachada, equipe = excluded.equipe, nota = excluded.nota, prioridade = excluded.prioridade, observacoes = excluded.observacoes,
    origem = 'portal', arquivo_id = null, registrado_em = quando, atualizado_em = quando;
  return quando;
end $$;

-- ---------------------------------------------------------------- Escrita: visitas, tarefas, conversas, incentivos e resumos
-- p_mudanca traz só os campos que mudaram, para duas pessoas não apagarem o que a outra fez.
create function public.gravar_gestao(p_tipo text, p_chave text, p_loja text, p_mudanca jsonb, p_apagado boolean default false)
returns timestamptz language plpgsql security definer set search_path = '' as
$$
declare
  eu text := privado.papel();
  meu_nome text := privado.nome();
  atual public.gestao;
  m jsonb := coalesce(p_mudanca, '{}'::jsonb);
  pode text[];          -- campos que este perfil pode mudar neste tipo
  quando timestamptz := clock_timestamp();
begin
  if eu is null then raise exception 'Entre no portal de novo.' using errcode = '42501'; end if;
  if jsonb_typeof(m) <> 'object' then raise exception 'Formato inválido.'; end if;
  if p_tipo <> 'envio' and not privado.ve_loja(p_loja) then raise exception 'Esta loja não é do seu perfil.' using errcode = '42501'; end if;

  select * into atual from public.gestao where tipo = p_tipo and chave = p_chave for update;
  if found and atual.loja is distinct from p_loja then raise exception 'Este registro é de outra loja.' using errcode = '42501'; end if;

  pode := case p_tipo || ':' || eu
    when 'visita:consultor'     then array['data', 'hora', 'motivo', 'feita', 'itens', 'cancelada', 'aceite']
    when 'visita:franqueado'    then array['aceite', 'cancelada']
    when 'campo:consultor'      then array['itens']
    when 'plano:franqueado'     then array['feito', 'marcada', 'revisada', 'responsavel', 'fotos']
    when 'plano:consultor'      then array['feito', 'marcada', 'revisada']
    when 'comentario:franqueado' then array['tid', 'texto', 'quando', 'autor']
    when 'comentario:consultor' then array['tid', 'texto', 'quando', 'autor']
    when 'chat:franqueado'      then array['de', 'texto', 'quando', 'autor']
    when 'chat:consultor'       then array['de', 'texto', 'quando', 'autor']
    when 'incentivo:franquia'   then array['msg', 'bonus', 'quando']
    when 'envio:franquia'       then array['q']
  end;
  if pode is null or exists (select 1 from jsonb_object_keys(m) k where k <> all (pode)) then
    raise exception 'Seu perfil não pode fazer esta mudança.' using errcode = '42501';
  end if;
  if p_apagado and p_tipo not in ('visita', 'campo') then raise exception 'Este registro não pode ser apagado.' using errcode = '42501'; end if;

  if p_tipo = 'visita' then
    if eu = 'franqueado' and atual.chave is null then raise exception 'Quem marca a visita é o consultor.' using errcode = '42501'; end if;
    if p_apagado and jsonb_typeof(atual.dados -> 'cancelada') is distinct from 'object' then raise exception 'Cancele a visita antes de tirar da lista.'; end if;
    if eu = 'consultor' then
      -- Visita nova ou com outro horário sempre volta a esperar o aceite do franqueado.
      if m ? 'data' or m ? 'hora' or atual.chave is null then
        if not (m ? 'feita' and m ->> 'feita' is not null) then m := m || '{"aceite": false}'; end if;
      elsif m -> 'aceite' = 'true'::jsonb then
        raise exception 'Quem aceita a visita é o franqueado.' using errcode = '42501';
      end if;
    end if;
    if jsonb_typeof(m -> 'cancelada') = 'object' then
      m := jsonb_set(m, '{cancelada}', (m -> 'cancelada') || jsonb_build_object('por', eu, 'autor', meu_nome));
    end if;
  elsif p_tipo = 'campo' then
    if p_chave <> p_loja then raise exception 'Formato inválido.'; end if;
  elsif p_tipo = 'plano' then
    if left(p_chave, 6) <> p_loja then raise exception 'Formato inválido.'; end if;
    if eu = 'franqueado' and m -> 'revisada' = 'true'::jsonb then raise exception 'Quem aprova a tarefa é o consultor.' using errcode = '42501'; end if;
    if eu = 'consultor' and ((m ? 'feito' and m ->> 'feito' is not null) or m -> 'marcada' = 'true'::jsonb) then raise exception 'Quem conclui a tarefa é o franqueado.' using errcode = '42501'; end if;
  elsif p_tipo in ('comentario', 'chat', 'incentivo') then
    if atual.chave is not null then raise exception 'Mensagem enviada não muda.' using errcode = '42501'; end if;
    if length(btrim(coalesce(m ->> 'texto', m ->> 'msg', ''))) not between 1 and 500 then raise exception 'Escreva uma mensagem de até 500 caracteres.'; end if;
    if p_tipo = 'comentario' and left(coalesce(m ->> 'tid', ''), 6) <> p_loja then raise exception 'Formato inválido.'; end if;
    if p_tipo <> 'incentivo' then m := m || jsonb_build_object('autor', meu_nome); end if;   -- o autor vem da conta
    if p_tipo = 'chat' then m := m || jsonb_build_object('de', eu); end if;
  end if;

  if octet_length((coalesce(atual.dados, '{}'::jsonb) || m)::text) > 2500000 then raise exception 'As fotos desta tarefa passam do limite. Remova uma para anexar outra.'; end if;

  insert into public.gestao as g (tipo, chave, loja, dados, apagado, criado_em, atualizado_em)
  values (p_tipo, p_chave, p_loja, m, p_apagado, quando, quando)
  on conflict (tipo, chave) do update set dados = g.dados || excluded.dados, apagado = excluded.apagado, atualizado_em = quando;
  return quando;
end $$;

-- ---------------------------------------------------------------- Médias da rede
-- O franqueado compara a loja dele com a rede sem receber os números das outras lojas: só as médias saem daqui.
create function public.rede_agregada() returns jsonb language plpgsql stable security definer set search_path = '' as
$$
declare m_ind text; r jsonb;
begin
  if privado.papel() is null then raise exception 'Entre no portal de novo.' using errcode = '42501'; end if;
  select max(mes) into m_ind from public.indicadores;
  with ordem as (
    select a.*, row_number() over (partition by loja order by mes desc) n, lead(nota) over (partition by loja order by mes desc) antes from public.auditorias a
  ), atuais as (select * from ordem where n = 1 and mes >= m_ind),
  meses as (select mes from public.indicadores union select mes from public.auditorias),
  notas as (
    -- No mês ainda aberto, loja sem auditoria entra com a última nota conhecida.
    select m.mes, avg(coalesce(a.nota, case when m.mes > m_ind then t.nota end)) nota
    from meses m cross join public.lojas l
    left join public.auditorias a on a.loja = l.id and a.mes = m.mes
    left join atuais t on t.loja = l.id
    group by m.mes
  ), numeros as (
    select mes, sum(faturamento) fat, sum(faturamento) / nullif(sum(clientes), 0) ticket, avg(nps) nps, count(*) n from public.indicadores group by mes
  ), crescimento as (
    select i.mes, (sum(i.faturamento) / nullif(sum(p.faturamento), 0) - 1) * 100 mom
    from public.indicadores i join public.indicadores p on p.loja = i.loja and p.mes = to_char(to_date(i.mes, 'YYYY-MM') - interval '1 month', 'YYYY-MM')
    group by i.mes
  )
  select jsonb_build_object(
    'atual', jsonb_build_object(
      'nota', (select avg(nota) from atuais),
      'criterios', (select jsonb_build_array(
        jsonb_build_object('m', avg(higiene), 'x', max(higiene)), jsonb_build_object('m', avg(atendimento), 'x', max(atendimento)), jsonb_build_object('m', avg(produto), 'x', max(produto)),
        jsonb_build_object('m', avg(estoque), 'x', max(estoque)), jsonb_build_object('m', avg(fachada), 'x', max(fachada)), jsonb_build_object('m', avg(equipe), 'x', max(equipe))) from atuais),
      'destaque', (select loja from atuais where nota > antes order by nota - antes desc, nota desc, loja limit 1)),
    'meses', (select jsonb_object_agg(n.mes, jsonb_build_object('nota', n.nota, 'fat', x.fat, 'ticket', x.ticket, 'nps', x.nps, 'n', x.n, 'mom', c.mom))
              from notas n left join numeros x using (mes) left join crescimento c using (mes)))
  into r;
  return r;
end $$;

-- ---------------------------------------------------------------- Funções só para quem precisa
revoke all on all functions in schema public  from public, anon;
revoke all on all functions in schema privado from public, anon;
grant execute on function public.registrar_auditoria(text, text, numeric[], text, text), public.gravar_gestao(text, text, text, jsonb, boolean), public.rede_agregada() to authenticated;
grant execute on function privado.papel(), privado.nome(), privado.ve_loja(text) to authenticated, service_role;

-- Memória do bot entre uma leitura e outra. Só o próprio bot usa.
create function public.bot_estado(p_chave text, p_valor text default null) returns text language plpgsql security definer set search_path = '' as
$$
declare v text;
begin
  if p_valor is not null then
    insert into privado.bot_estado (chave, valor) values (p_chave, p_valor) on conflict (chave) do update set valor = excluded.valor;
  end if;
  select valor into v from privado.bot_estado where chave = p_chave;
  return v;
end $$;
revoke all on function public.bot_estado(text, text) from public, anon, authenticated;
grant execute on function public.bot_estado(text, text) to service_role;
