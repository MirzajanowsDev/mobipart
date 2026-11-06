begin;
do $$
declare
 s jsonb:='{"version":1,"name":"Debt QA","products":[],"contacts":[{"id":"c","name":"QA","phone":"+996700111222","note":""}],"debts":[],"movements":[],"processed":[]}';
 before_state jsonb; d jsonb; m jsonb; c jsonb; t timestamptz:='2026-10-03T10:00:00Z';
 admin_id uuid; user_id uuid; org uuid; r jsonb;
begin
 s:=private.apply_store_command(s,'{"type":"product","product":{"id":"p","name":"QA","price":2000000,"cost":800000,"stock":5,"minimum":1}}','p',t,true);
 s:=private.apply_store_command(s,'{"type":"debt","contactId":"c","side":"receivable","amount":5000000,"due":"2026-10-10"}','opening',t,false);
 s:=private.apply_store_command(s,'{"type":"sale","contactId":"c","lines":[{"productId":"p","qty":1}],"paid":0,"due":"2026-10-10"}','sale',t,false);
 if (select sum((x->>'total')::bigint-(x->>'paid')::bigint) from jsonb_array_elements(s->'debts') x)<>7000000 then raise exception 'FAIL 50k + 20k debt'; end if;
 if (select sum((x->>'revenue')::bigint) from jsonb_array_elements(s->'movements') x)<>2000000 or (select sum((x->>'cash')::bigint) from jsonb_array_elements(s->'movements') x)<>0 then raise exception 'FAIL opening affects revenue/cash'; end if;
 if s#>>'{movements,0,contactId}'<>'c' or s#>>'{movements,1,contactId}'<>'c' then raise exception 'FAIL contact attribution'; end if;
 s:=private.apply_store_command(s,'{"type":"payment","debtId":"sale-debt","amount":500000,"paymentMethod":"cash"}','pay',t,false);
 select value into m from jsonb_array_elements(s->'movements') where value->>'id'='pay';
 c:=jsonb_build_object('type','paymentUpdate','paymentId','pay','expectedMovement',m,'amount',700000,'paymentMethod','transfer');
 begin perform private.apply_store_command(s,c,'user-edit',t,false);raise exception 'FAIL user edit';exception when others then if sqlerrm<>'ADMIN_REQUIRED' then raise;end if;end;
 s:=private.apply_store_command(s,c,'edit-pay',t,true);
 if s#>>'{debts,1,paid}'<>'700000' or s#>>'{movements,2,cash}'<>'700000' or s#>>'{movements,2,paymentMethod}'<>'transfer' then raise exception 'FAIL payment edit'; end if;
 begin perform private.apply_store_command(s,c,'stale-edit',t,true);raise exception 'FAIL stale edit';exception when others then if sqlerrm<>'STALE_STATE' then raise;end if;end;
 select value into m from jsonb_array_elements(s->'movements') where value->>'id'='pay';
 begin perform private.apply_store_command(s,jsonb_build_object('type','paymentUpdate','paymentId','pay','expectedMovement',m,'amount',2000001,'paymentMethod','cash'),'overpay',t,true);raise exception 'FAIL overpay';exception when others then if sqlerrm<>'OVERPAYMENT' then raise;end if;end;
 before_state:=s;
 select value into m from jsonb_array_elements(s->'movements') where value->>'id'='sale';
 begin perform private.apply_store_command(s,jsonb_build_object('type','saleUpdate','saleId','sale','expectedMovement',m,'sale','{"type":"sale","contactId":"c","lines":[{"productId":"p","qty":2}],"paid":0,"due":"2026-10-10"}'::jsonb),'sale-has-payment',t,true);raise exception 'FAIL lost payments';exception when others then if sqlerrm<>'DOCUMENT_HAS_PAYMENTS' then raise;end if;end;
 if s is distinct from before_state then raise exception 'FAIL mutation after rejection';end if;
 select value into m from jsonb_array_elements(s->'movements') where value->>'id'='pay';
 s:=private.apply_store_command(s,jsonb_build_object('type','paymentVoid','paymentId','pay','expectedMovement',m),'undo-pay',t,true);
 if s#>>'{debts,1,paid}'<>'0' or s#>>'{movements,2,voided}'<>'true' then raise exception 'FAIL payment void'; end if;
 select value into m from jsonb_array_elements(s->'movements') where value->>'id'='sale';
 s:=private.apply_store_command(s,jsonb_build_object('type','saleUpdate','saleId','sale','expectedMovement',m,'sale','{"type":"sale","contactId":"c","lines":[{"productId":"p","qty":2}],"paid":500000,"due":"2026-10-10","dueTime":"11:30"}'::jsonb),'edit-sale',t,true);
 if s#>>'{products,0,stock}'<>'3' or s#>>'{debts,1,total}'<>'3500000' or s#>>'{debts,1,dueTime}'<>'11:30' or s#>>'{movements,1,documentNumber}'<>'ПР-000001' then raise exception 'FAIL atomic sale update';end if;
 if s#>>'{movements,2,voided}'<>'true' or jsonb_array_length(s->'movements')<>3 then raise exception 'FAIL lost payment tombstone'; end if;
 s:=private.apply_store_command(s,'{"type":"saleVoid","saleId":"sale"}','void-sale',t,true);
 if s#>>'{products,0,stock}'<>'5' or jsonb_array_length(s->'debts')<>1 then raise exception 'FAIL sale void after cancelled payment'; end if;
 d:=s#>'{debts,0}';
 s:=private.apply_store_command(s,jsonb_build_object('type','debtUpdate','debtId','opening-debt','expectedDebt',d,'contactId','c','customerName','QA','amount',6000000,'due','2026-10-11','dueTime','10:30'),'edit-opening',t,true);
 if s#>>'{debts,0,total}'<>'6000000' or s#>>'{movements,0,amount}'<>'6000000' then raise exception 'FAIL opening edit';end if;
 d:=s#>'{debts,0}';
 s:=private.apply_store_command(s,jsonb_build_object('type','debtVoid','debtId','opening-debt','expectedDebt',d),'void-opening',t,true);
 if jsonb_array_length(s->'debts')<>0 or s#>>'{movements,0,voided}'<>'true' then raise exception 'FAIL opening void';end if;
 if has_function_privilege('authenticated','private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)','execute') or has_function_privilege('anon','public.execute_store_command(jsonb,text)','execute') then raise exception 'FAIL permissions';end if;

 -- RPC checks exercise the actual role boundary and retry protection. Everything
 -- below, including audit entries and automatic backups, rolls back at the end.
 select q.user_id,q.org_id into admin_id,org from public.memberships q where q.role='OWNER' limit 1;
 select q.user_id into user_id from public.memberships q where q.org_id=org and q.role not in ('OWNER','MANAGER') limit 1;
 if admin_id is null or user_id is null then raise exception 'TEST_REQUIRES_ADMIN_AND_USER';end if;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 r:=public.execute_store_command('{"type":"debt","contactId":"","customerName":"Debt QA anonymous","side":"receivable","amount":5000000,"due":"2026-10-10"}','debt-qa-opening');
 select value into d from jsonb_array_elements(r#>'{payload,debts}') where value->>'id'='debt-qa-opening-debt';
 if d->>'contactId'<>'' or exists(select 1 from jsonb_array_elements(r#>'{payload,movements}') where value->>'id'='debt-qa-opening' and value->>'contactId'<>'') then raise exception 'FAIL temporary contact persisted';end if;
 c:=jsonb_build_object('type','debtUpdate','debtId',d->>'id','expectedDebt',d,'contactId','','customerName','Debt QA anonymous','amount',6000000,'due','2026-10-11');
 perform set_config('request.jwt.claim.sub',user_id::text,true);
 begin perform public.execute_store_command(c,'debt-qa-denied');raise exception 'FAIL RPC user edited';exception when others then if sqlerrm<>'ADMIN_REQUIRED' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 r:=public.execute_store_command(c,'debt-qa-edit');r:=public.execute_store_command(c,'debt-qa-edit');
 select value into d from jsonb_array_elements(r#>'{payload,debts}') where value->>'id'='debt-qa-opening-debt';
 if d->>'total'<>'6000000' then raise exception 'FAIL RPC edit retry';end if;
 r:=public.execute_store_command('{"type":"payment","debtId":"debt-qa-opening-debt","amount":1000000,"paymentMethod":"cash"}','debt-qa-pay');
 select value into m from jsonb_array_elements(r#>'{payload,movements}') where value->>'id'='debt-qa-pay';
 c:=jsonb_build_object('type','paymentVoid','paymentId','debt-qa-pay','expectedMovement',m);
 r:=public.execute_store_command(c,'debt-qa-undo');r:=public.execute_store_command(c,'debt-qa-undo');
 select value into d from jsonb_array_elements(r#>'{payload,debts}') where value->>'id'='debt-qa-opening-debt';
 if d->>'paid'<>'0' then raise exception 'FAIL RPC payment void retry';end if;
 perform public.execute_store_command(jsonb_build_object('type','debtVoid','debtId',d->>'id','expectedDebt',d),'debt-qa-delete');
end $$;
rollback;
select 'debt operation security checks passed; all test writes rolled back' as result;
