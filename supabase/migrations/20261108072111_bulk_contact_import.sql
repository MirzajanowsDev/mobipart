alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_contact_import;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 incoming jsonb:=c->'contacts';
 existing jsonb:=coalesce(s->'contacts','[]'::jsonb);
 additions jsonb;
begin
 if c->>'type' is distinct from 'contactImport' then
  return private.apply_store_command_before_contact_import(s,c,op,stamp,is_admin);
 end if;
 if not coalesce(is_admin,false) then raise exception 'ADMIN_REQUIRED'; end if;
 if coalesce(s->'processed' ? op,false) then return s; end if;
 if jsonb_typeof(incoming) is distinct from 'array' then raise exception 'INVALID_CONTACT'; end if;
 if jsonb_array_length(incoming) not between 1 and 2000 then raise exception 'INVALID_CONTACT'; end if;
 if exists (
  select 1 from jsonb_array_elements(incoming) x
  where jsonb_typeof(x) is distinct from 'object'
   or coalesce(length(btrim(x->>'name')),0) not between 1 and 120
   or coalesce(x->>'phone','') !~ '^[+][1-9][0-9]{7,14}$'
 ) then raise exception 'INVALID_CONTACT'; end if;

 with candidates as (
  select distinct on (value->>'phone') value,position
  from jsonb_array_elements(incoming) with ordinality x(value,position)
  order by value->>'phone',position
 ), phones as (
  select value->>'phone' as phone from jsonb_array_elements(existing)
  where not coalesce((value->>'archived')::boolean,false)
 )
 select coalesce(jsonb_agg(jsonb_build_object(
  'id','import-'||md5(op||':'||p.position::text),
  'name',btrim(p.value->>'name'),'phone',p.value->>'phone',
  'note',left(coalesce(p.value->>'note',''),1000),'whatsappConsent',false
 ) order by p.position),'[]'::jsonb) into additions
 from candidates p where not exists(select 1 from phones e where e.phone=p.value->>'phone');

 return jsonb_set(jsonb_set(s,'{contacts}',existing||additions),
  '{processed}',coalesce(s->'processed','[]'::jsonb)||to_jsonb(op));
end $$;

revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_contact_import(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
