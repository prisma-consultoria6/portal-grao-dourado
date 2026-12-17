-- O relógio do bot: o Supabase Cron chama a função bot-drive a cada 10 minutos.
-- Antes de funcionar, guarde no Vault o endereço do projeto e o segredo do bot (veja o README).
create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function privado.chamar_bot(p_acao text default 'ler_drive') returns bigint language plpgsql security definer set search_path = '' as
$$
declare endereco text; segredo text;
begin
  select decrypted_secret into endereco from vault.decrypted_secrets where name = 'projeto_url';
  select decrypted_secret into segredo  from vault.decrypted_secrets where name = 'bot_segredo';
  if endereco is null or segredo is null then raise exception 'Guarde projeto_url e bot_segredo no Vault antes de chamar o bot.'; end if;
  return net.http_post(
    url := rtrim(endereco, '/') || '/functions/v1/bot-drive',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-bot-segredo', segredo),
    body := jsonb_build_object('acao', p_acao),
    timeout_milliseconds := 60000);
end $$;
revoke all on function privado.chamar_bot(text) from public, anon, authenticated;

select cron.schedule('bot-drive-10-minutos', '*/10 * * * *', $$select privado.chamar_bot('ler_drive')$$);
