create index if not exists store_crm_activity_product_history_idx
 on private.store_crm_activity (org_id, entity_id, id desc) where entity_type='product';

create or replace function public.mobipart_product_history(p_product_id text, p_before_id bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare member public.memberships; result jsonb;
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
 member:=private.store_member();
 if member.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 if p_product_id is null or length(p_product_id)=0 or length(p_product_id)>160 then raise exception 'INVALID_PRODUCT'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'at',a.at,'actorLabel',a.actor_label,'action',a.action,'changes',a.changes) order by a.id desc),'[]'::jsonb)
 into result from (
  select id,at,actor_label,action,changes from private.store_crm_activity
  where org_id=member.org_id and entity_type='product' and entity_id=p_product_id and (p_before_id is null or id<p_before_id)
  order by id desc limit 51
 ) a;
 return result;
end $$;
revoke all on function public.mobipart_product_history(text,bigint) from public,anon;
grant execute on function public.mobipart_product_history(text,bigint) to authenticated;
