create table private.stock_document_numbers (
 org_id uuid not null references public.organizations(id) on delete cascade,
 kind text not null check (kind in ('return','supplierReceipt')),
 document_id text not null,
 number bigint not null check (number > 0),
 primary key (org_id,kind,document_id),
 unique (org_id,kind,number)
);
alter table private.stock_document_numbers enable row level security;
revoke all on private.stock_document_numbers from public,anon,authenticated;

create function private.number_stock_documents() returns trigger
language plpgsql set search_path='' as $$
declare
 movements jsonb:=new.payload->'movements';
 numbered jsonb;
begin
 if jsonb_typeof(movements) is distinct from 'array' then return new; end if;

 -- Updates to the same snapshot already hold its row lock.
 with candidates as (
  select distinct on (kind,document_id) kind,document_id,at,position
  from (
   select case when m->>'kind'='return' then 'return' else 'supplierReceipt' end as kind,
    m->>'id' as document_id,m->>'at' as at,position
   from jsonb_array_elements(movements) with ordinality as x(m,position)
   where (m->>'kind'='return' or m->>'stockDocument'='supplierReceipt') and nullif(m->>'id','') is not null
  ) docs
  order by kind,document_id,position
 ), pending as (
  select d.*,row_number() over (partition by d.kind order by d.at::timestamptz nulls last,d.position) as offset_number
  from candidates d
  where not exists (
   select 1 from private.stock_document_numbers n
   where n.org_id=new.org_id and n.kind=d.kind and n.document_id=d.document_id
  )
 )
 insert into private.stock_document_numbers(org_id,kind,document_id,number)
 select new.org_id,p.kind,p.document_id,p.offset_number+coalesce((
  select max(n.number) from private.stock_document_numbers n where n.org_id=new.org_id and n.kind=p.kind
 ),0)
 from pending p;

 select jsonb_agg(
  case when n.number is null then m else
   jsonb_set(m,'{documentNumber}',to_jsonb(
    (case when n.kind='return' then 'ВЗ-' else 'НК-' end)||
    lpad(n.number::text,greatest(length(n.number::text),case when n.kind='return' then 6 else 5 end),'0')
   ))
  end order by position
 ) into numbered
 from jsonb_array_elements(movements) with ordinality as x(m,position)
 left join private.stock_document_numbers n on n.org_id=new.org_id and n.document_id=m->>'id'
  and n.kind=case when m->>'kind'='return' then 'return' when m->>'stockDocument'='supplierReceipt' then 'supplierReceipt' end;

 if numbered is distinct from movements and numbered is not null then
  new.payload:=jsonb_set(new.payload,'{movements}',numbered);
 end if;
 return new;
end $$;
revoke all on function private.number_stock_documents() from public,anon,authenticated;

create trigger number_stock_documents
 before insert or update of payload on public.store_crm_snapshots
 for each row execute function private.number_stock_documents();

update public.store_crm_snapshots s
 set payload=s.payload,updated_at=clock_timestamp()
 where exists (
  select 1 from jsonb_array_elements(s.payload->'movements') m
  where m->>'kind'='return' or m->>'stockDocument'='supplierReceipt'
 );
