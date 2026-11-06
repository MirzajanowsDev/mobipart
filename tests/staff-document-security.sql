begin;
do $$
declare owner_id uuid; org uuid; manager_id uuid:=gen_random_uuid(); worker_id uuid:=gen_random_uuid(); email text:=gen_random_uuid()::text||'@staff-qa.invalid';
 r jsonb; prior jsonb; m jsonb; expected jsonb; c jsonb; s jsonb; command_id text:=gen_random_uuid()::text;
begin
 select q.user_id,q.org_id into owner_id,org from public.memberships q where q.role='OWNER' limit 1;
 if owner_id is null then raise exception 'TEST_REQUIRES_OWNER';end if;
 insert into auth.users(id,aud,role,email,created_at,updated_at) values
  (manager_id,'authenticated','authenticated',gen_random_uuid()::text||'@manager-qa.invalid',now(),now()),
  (worker_id,'authenticated','authenticated',email,now(),now());
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.store_staff('add',manager_id,'MANAGER');
 -- MANAGER can add, assign roles, remove and re-add another employee.
 perform set_config('request.jwt.claim.sub',manager_id::text,true);
 r:=public.store_staff_add_email('  '||upper(email)||'  ','CASHIER');
 if not exists(select 1 from jsonb_array_elements(r) x where x->>'id'=worker_id::text and x->>'role'='CASHIER') then raise exception 'FAIL manager add';end if;
 r:=public.store_staff('role',worker_id,'MANAGER');
 if not exists(select 1 from jsonb_array_elements(r) x where x->>'id'=worker_id::text and x->>'role'='MANAGER') then raise exception 'FAIL manager role';end if;
 perform public.store_staff('role',worker_id,'CASHIER');
 r:=public.store_staff('remove',worker_id);
 if exists(select 1 from jsonb_array_elements(r) x where x->>'id'=worker_id::text) then raise exception 'FAIL manager remove';end if;
 if not exists(select 1 from auth.users where id=worker_id) then raise exception 'FAIL remove deleted Auth account';end if;
 perform set_config('request.jwt.claim.sub',worker_id::text,true);
 begin perform public.get_store_crm_context();raise exception 'FAIL removed worker retained access';exception when others then if sqlerrm<>'MEMBERSHIP_REQUIRED' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',manager_id::text,true);
 perform public.store_staff_add_email(email,'CASHIER');
 begin perform public.store_staff_add_email(email,'CASHIER');raise exception 'FAIL duplicate membership';exception when others then if sqlerrm<>'ALREADY_MEMBER' then raise;end if;end;
 begin perform public.store_staff('remove',manager_id);raise exception 'FAIL removed self';exception when others then if sqlerrm<>'INVALID_STAFF_CHANGE' then raise;end if;end;
 begin perform public.store_staff('role',owner_id,'CASHIER');raise exception 'FAIL owner demoted';exception when others then if sqlerrm<>'OWNER_PROTECTED' then raise;end if;end;
 begin perform public.store_staff_add_email(gen_random_uuid()::text||'@unknown.invalid','CASHIER');raise exception 'FAIL unknown account';exception when others then if sqlerrm<>'EMAIL_NOT_FOUND' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',worker_id::text,true);
 begin perform public.store_staff('list');raise exception 'FAIL staff visible to user';exception when others then if sqlerrm<>'ADMIN_REQUIRED' then raise;end if;end;
 begin perform public.store_staff_add_email(email,'MANAGER');raise exception 'FAIL self promotion';exception when others then if sqlerrm<>'ADMIN_REQUIRED' then raise;end if;end;
 begin perform public.store_staff('remove',manager_id);raise exception 'FAIL user removed admin';exception when others then if sqlerrm<>'ADMIN_REQUIRED' then raise;end if;end;

 -- A4 editing uses a real redacted user response, rather than an admin snapshot.
 perform set_config('request.jwt.claim.sub',manager_id::text,true);
 r:=public.execute_store_command(jsonb_build_object('type','product','product',jsonb_build_object('id',command_id||'-product','name','QA A4','code','','category','QA','price',2000000,'cost',800000,'stock',5,'minimum',1)),command_id||'-product');
 r:=public.execute_store_command(jsonb_build_object('type','sale','lines',jsonb_build_array(jsonb_build_object('productId',command_id||'-product','qty',1)),'paid',0,'contactId','','customerName','QA A4','due','2026-10-10'),command_id||'-sale');
 perform set_config('request.jwt.claim.sub',worker_id::text,true);
 r:=public.get_store_crm_context();
 select value into m from jsonb_array_elements(r#>'{payload,movements}') where value->>'id'=command_id||'-sale';
 if m->>'cogs'<>'0' or m#>>'{lines,0,cost}'<>'0' then raise exception 'FAIL cost leak';end if;
 c:=jsonb_build_object('type','saleUpdate','saleId',m->>'id','expectedMovement',m,'sale',jsonb_build_object('type','sale','lines',jsonb_build_array(jsonb_build_object('productId',command_id||'-product','qty',2)),'expectedTotal',4000000,'paid',500000,'contactId','','customerName','QA A4','due','2026-10-10'));
 r:=public.execute_store_command(c,command_id||'-edit');r:=public.execute_store_command(c,command_id||'-edit');
 if (select count(*) from private.store_crm_activity where org_id=org and entity_id=m->>'id' and actor_id=worker_id and action='Изменена операция')<>1 then raise exception 'FAIL duplicate edit audit';end if;
 select value into expected from jsonb_array_elements(r#>'{payload,movements}') where value->>'id'=m->>'id';
 if expected->>'revenue'<>'4000000' or expected->>'cash'<>'500000' or expected->>'cogs'<>'0' or expected->>'documentNumber' is distinct from m->>'documentNumber' then raise exception 'FAIL user edited A4';end if;
 begin perform public.execute_store_command(c,command_id||'-stale');raise exception 'FAIL stale A4';exception when others then if sqlerrm<>'STALE_STATE' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',manager_id::text,true);
 prior:=public.get_store_crm_context();
 select value into expected from jsonb_array_elements(prior#>'{payload,movements}') where value->>'id'=m->>'id';
 if expected->>'cogs'<>'1600000' then raise exception 'FAIL authoritative costs';end if;
 perform set_config('request.jwt.claim.sub',worker_id::text,true);
 r:=public.execute_store_command(jsonb_build_object('type','saleVoid','saleId',m->>'id'),command_id||'-void');
 if not exists(select 1 from jsonb_array_elements(r#>'{payload,products}') p where p->>'id'=command_id||'-product' and p->>'stock'='5') then raise exception 'FAIL void stock';end if;
 if exists(select 1 from jsonb_array_elements(r#>'{payload,debts}') d where d->>'id'=command_id||'-sale-debt') then raise exception 'FAIL void debt';end if;
 if not exists(select 1 from private.store_crm_activity where org_id=org and entity_id=m->>'id' and actor_id=worker_id and action='Аннулирована операция') then raise exception 'FAIL missing audit';end if;
 begin perform public.execute_store_command(jsonb_build_object('type','productArchive','productId',command_id||'-product','archived',true),command_id||'-denied');raise exception 'FAIL user gained product rights';exception when others then if sqlerrm<>'ADMIN_REQUIRED' then raise;end if;end;
 -- Keep the other operation management permissions unchanged.
 r:=public.execute_store_command(jsonb_build_object('type','debt','contactId','','customerName','QA opening','side','receivable','amount',500000,'due','2026-10-10'),command_id||'-opening');
 select value into expected from jsonb_array_elements(r#>'{payload,debts}') where value->>'id'=command_id||'-opening-debt';
 begin perform public.execute_store_command(jsonb_build_object('type','debtVoid','debtId',expected->>'id','expectedDebt',expected),command_id||'-denied-debt');raise exception 'FAIL user gained debt rights';exception when others then if sqlerrm<>'ADMIN_REQUIRED' then raise;end if;end;
 r:=public.execute_store_command(jsonb_build_object('type','payment','debtId',expected->>'id','amount',100000,'paymentMethod','cash'),command_id||'-pay');
 select value into expected from jsonb_array_elements(r#>'{payload,movements}') where value->>'id'=command_id||'-pay';
 begin perform public.execute_store_command(jsonb_build_object('type','paymentVoid','paymentId',expected->>'id','expectedMovement',expected),command_id||'-denied-pay');raise exception 'FAIL user gained payment rights';exception when others then if sqlerrm<>'ADMIN_REQUIRED' then raise;end if;end;
 if has_function_privilege('anon','public.store_staff_add_email(text,text)','execute') then raise exception 'FAIL anonymous staff lookup';end if;
end $$;
rollback;
select 'PASS: admin staff lifecycle, user A4 edit/cancel, cost redaction, audit, other rights unchanged; all test writes rolled back' as result;
