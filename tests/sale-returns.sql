do $$
declare s jsonb; before_return jsonb; c jsonb; original jsonb; returned jsonb; row jsonb; i integer;
begin
 s:='{"version":1,"name":"QA","products":[{"id":"p","name":"Товар","code":"","category":"Прочее","price":101,"cost":40,"stock":10,"minimum":0}],"contacts":[{"id":"c","name":"Клиент","phone":"","note":""}],"debts":[],"movements":[],"processed":[]}'::jsonb;
 s:=private.apply_store_command(s,'{"type":"sale","lines":[{"productId":"p","qty":3}],"paid":302,"discount":1,"contactId":"c","due":"2026-10-20"}','sale','2026-10-01',true);
 before_return:=s;
 for i in 1..3 loop
  original:=s#>'{movements,0}';
  c:=jsonb_build_object('type','saleReturn','saleId','sale','expectedMovement',original,'lines','[{"productId":"p","qty":1}]'::jsonb,'paymentMethod','cash');
  s:=private.apply_store_command(s,c,'return'||i,'2026-10-10',true);
 end loop;
 if (s#>>'{products,0,stock}')::int<>10 or (select sum((m->>'revenue')::bigint) from jsonb_array_elements(s->'movements') m)<>0 or (select sum((m->>'cash')::bigint) from jsonb_array_elements(s->'movements') m)<>0 then raise exception 'QA_FULL_RETURN';end if;
 if (s#>>'{movements,0,returnRevision}')::int<>3 then raise exception 'QA_RETURN_REVISION';end if;
 begin
  perform private.apply_store_command(s,c,'stale','2026-10-10',true);raise exception 'QA_STALE_ACCEPTED';
 exception when others then if sqlerrm<>'STALE_STATE' then raise;end if;end;
 original:=s#>'{movements,0}';c:=jsonb_set(c,'{expectedMovement}',original);
 begin
  perform private.apply_store_command(s,c,'excess','2026-10-10',true);raise exception 'QA_EXCESS_ACCEPTED';
 exception when others then if sqlerrm<>'RETURN_EXCEEDS_SALE' then raise;end if;end;
 begin
  perform private.apply_store_command(s,'{"type":"saleVoid","saleId":"sale"}','void','2026-10-10',true);raise exception 'QA_VOID_ACCEPTED';
 exception when others then if sqlerrm<>'SALE_HAS_RETURNS' then raise;end if;end;
 -- Ordinary staff pass the redacted expected sale; server still restores real cost.
 original:=private.redact_store_crm_payload(before_return)#>'{movements,0}';
 c:=jsonb_build_object('type','saleReturn','saleId','sale','expectedMovement',original,'lines','[{"productId":"p","qty":1}]'::jsonb,'paymentMethod','transfer');
 returned:=private.apply_store_command(before_return,c,'staff-return','2026-10-10',false);
 if (returned#>>'{movements,1,cogs}')::bigint<>-40 then raise exception 'QA_STAFF_COST';end if;
 -- A paid debt: cancel the unpaid part and refund only money actually received.
 s:=jsonb_set(before_return,'{products,0,price}','1000');s:=jsonb_set(s,'{products,0,stock}','5');s:=jsonb_set(s,'{movements}','[]');s:=jsonb_set(s,'{processed}','[]');
 s:=private.apply_store_command(s,'{"type":"sale","lines":[{"productId":"p","qty":2}],"paid":600,"discount":200,"contactId":"c","due":"2026-10-20"}','debt-sale','2026-10-01',true);
 s:=private.apply_store_command(s,'{"type":"payment","debtId":"debt-sale-debt","amount":700,"paymentMethod":"transfer"}','payment','2026-10-05',true);
 original:=s#>'{movements,0}';
 c:=jsonb_build_object('type','saleReturn','saleId','debt-sale','expectedMovement',original,'expectedDebt',s#>'{debts,0}','lines','[{"productId":"p","qty":2}]'::jsonb,'paymentMethod','cash');
 returned:=private.apply_store_command(s,c,'debt-return','2026-10-10',true);
 if (returned#>>'{debts,0,total}')::bigint<>700 or (returned#>>'{debts,0,paid}')::bigint<>700 or (returned#>>'{movements,2,cash}')::bigint<>-1300 or (returned#>>'{movements,2,debtReduction}')::bigint<>500 then raise exception 'QA_DEBT_RETURN';end if;
 s:=private.apply_store_command(s,'{"type":"payment","debtId":"debt-sale-debt","amount":100}','payment2','2026-10-10',true);
 begin
  perform private.apply_store_command(s,c,'stale-debt','2026-10-10',true);raise exception 'QA_STALE_DEBT_ACCEPTED';
 exception when others then if sqlerrm<>'STALE_STATE' then raise;end if;end;
 if has_function_privilege('authenticated','private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)','execute') then raise exception 'QA_PRIVILEGES';end if;
end $$;
