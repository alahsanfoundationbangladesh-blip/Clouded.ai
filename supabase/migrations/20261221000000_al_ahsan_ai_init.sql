-- Al Ahsan AI — chat storage
-- Every row belongs to the signed-in user; Row Level Security keeps each user's chats private.

create table if not exists public.conversations (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title       text not null default 'নতুন চ্যাট' check (char_length(title) <= 200),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.messages (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null references public.conversations(id) on delete cascade,
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  role             text not null check (role in ('user', 'model')),
  content          text not null check (char_length(content) <= 100000),
  created_at       timestamptz not null default now()
);

create index if not exists conversations_user_updated_idx on public.conversations (user_id, updated_at desc);
create index if not exists messages_conversation_created_idx on public.messages (conversation_id, created_at);

alter table public.conversations enable row level security;
alter table public.messages enable row level security;

-- conversations: owner only
drop policy if exists "conversations_select_own" on public.conversations;
drop policy if exists "conversations_insert_own" on public.conversations;
drop policy if exists "conversations_update_own" on public.conversations;
drop policy if exists "conversations_delete_own" on public.conversations;
create policy "conversations_select_own" on public.conversations for select to authenticated using (user_id = auth.uid());
create policy "conversations_insert_own" on public.conversations for insert to authenticated with check (user_id = auth.uid());
create policy "conversations_update_own" on public.conversations for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "conversations_delete_own" on public.conversations for delete to authenticated using (user_id = auth.uid());

-- messages: owner only, and only inside the owner's own conversation
drop policy if exists "messages_select_own" on public.messages;
drop policy if exists "messages_insert_own" on public.messages;
drop policy if exists "messages_delete_own" on public.messages;
create policy "messages_select_own" on public.messages for select to authenticated using (user_id = auth.uid());
create policy "messages_insert_own" on public.messages for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.conversations c where c.id = conversation_id and c.user_id = auth.uid())
  );
create policy "messages_delete_own" on public.messages for delete to authenticated using (user_id = auth.uid());

grant select, insert, update, delete on public.conversations to authenticated;
grant select, insert, delete on public.messages to authenticated;
revoke all on public.conversations from anon;
revoke all on public.messages from anon;

-- Bump the conversation's updated_at whenever a message is added (keeps the sidebar sorted)
create or replace function public.touch_conversation()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  update public.conversations set updated_at = now() where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists messages_touch_conversation on public.messages;
create trigger messages_touch_conversation
  after insert on public.messages
  for each row execute function public.touch_conversation();
