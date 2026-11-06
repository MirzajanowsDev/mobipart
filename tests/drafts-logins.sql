do $$
declare s jsonb:='{"version":1,"name":"QA","products":[],"contacts":[],"debts":[],"movements":[],"processed":[]}'; r jsonb; d jsonb; c jsonb; role_admin boolean; stamp timestamptz:='2026-10-06T00:00:00Z'; actor uuid; login text;
begin
 select user_id,l.login into actor,login from private.store_logins l limit 1;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 foreach role_admin in array array[false,true] loop
  r:=private.apply_store_command(s,'{"type":"draftSave","kind":"receipt","values":{"paid":"10","customerName":"Buyer"},"cart":{"p":1}}','draft',stamp,role_admin);
  if r->'movements'<>s->'movements' or r->'products'<>s->'products' or r->'debts'<>s->'debts' then raise exception 'FAIL draft affected ledger';end if;
  d:=r#>'{drafts,0}';
  if d->>'authorLogin' is distinct from login or (d->>'expiresAt')::timestamptz<>stamp+interval '30 days' then raise exception 'FAIL identity/lifetime';end if;
  c:=jsonb_build_object('type','draftSave','draftId','draft','expectedDraft',d,'kind','receipt','values','{"paid":"20"}'::jsonb,'cart','{"p":1}'::jsonb);
  r:=private.apply_store_command(r,c,'edit',stamp+interval '1 day',role_admin);
  if jsonb_array_length(r->'drafts')<>1 or r#>>'{drafts,0,expiresAt}'<>d->>'expiresAt' then raise exception 'FAIL draft edit extended expiry';end if;
  begin perform private.apply_store_command(r,c,'stale',stamp+interval '1 day',role_admin);raise exception 'FAIL stale draft accepted';exception when others then if sqlerrm<>'STALE_STATE' then raise;end if;end;
  r:=private.apply_store_command(r,'{"type":"draftDelete","draftId":"draft"}','delete',stamp+interval '2 days',role_admin);
  if r->'drafts'<>'[]'::jsonb or r->'movements'<>s->'movements' then raise exception 'FAIL draft delete';end if;
  r:=private.apply_store_command(s,'{"type":"draftSave","kind":"payment","values":{"amount":"10","debtId":"debt"},"cart":{}}','expired',stamp,role_admin);
  begin perform private.apply_store_command(r,'{"type":"draftDelete","draftId":"expired"}','late',stamp+interval '30 days',role_admin);raise exception 'FAIL expired draft available';exception when others then if sqlerrm<>'DRAFT_EXPIRED' then raise;end if;end;
  r:=private.apply_store_command(s,'{"type":"product","product":{"id":"p","name":"Item","code":"","category":"QA","price":1000,"cost":500,"stock":2,"minimum":0}}','product',stamp,true);
  r:=private.apply_store_command(r,'{"type":"draftSave","kind":"receipt","values":{},"cart":{"p":1}}','sale-draft',stamp,role_admin);
  c:='{"type":"sale","draftId":"sale-draft","sellerLogin":"forged","lines":[{"productId":"p","qty":1}],"paid":1000,"contactId":"","due":"2026-10-06"}';
  r:=private.apply_store_command(r,c,'sale',stamp,role_admin);
  if r->'drafts'<>'[]'::jsonb or r#>>'{products,0,stock}'<>'1' or r#>>'{movements,0,sellerLogin}' is distinct from login then raise exception 'FAIL sale confirmation';end if;
  begin perform private.apply_store_command(r,c,'duplicate-sale',stamp,role_admin);raise exception 'FAIL double confirmation';exception when others then if sqlerrm<>'DRAFT_EXPIRED' then raise;end if;end;
  r:=private.apply_store_command(r,'{"type":"contact","contact":{"id":"buyer","name":"Buyer","phone":"+996700111222","note":""}}','contact',stamp,role_admin);
  r:=private.apply_store_command(r,'{"type":"debt","side":"receivable","contactId":"buyer","customerName":"Buyer","amount":2000,"due":"2026-10-06"}','debt',stamp,role_admin);
  r:=private.apply_store_command(r,'{"type":"draftSave","kind":"payment","values":{"amount":"5","debtId":"debt-debt"},"cart":{}}','pay-draft',stamp,role_admin);
  r:=private.apply_store_command(r,'{"type":"payment","draftId":"pay-draft","debtId":"debt-debt","amount":500}','payment',stamp,role_admin);
  if r->'drafts'<>'[]'::jsonb or r#>>'{debts,0,paid}'<>'500' then raise exception 'FAIL payment confirmation';end if;
 end loop;
 if has_function_privilege('anon','public.store_login_email(text)','execute') or has_function_privilege('authenticated','public.store_register_login(uuid,text)','execute') then raise exception 'FAIL exposed login directory';end if;
end $$;
