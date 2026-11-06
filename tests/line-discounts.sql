begin;
do $$
declare s jsonb:='{"version":1,"name":"QA","products":[{"id":"a","name":"a","price":10001,"cost":4000,"stock":3,"minimum":0},{"id":"b","name":"b","price":10000,"cost":4000,"stock":2,"minimum":0}],"contacts":[],"debts":[],"movements":[],"processed":[]}';
 sale jsonb; m jsonb; i integer; total bigint:=0; expected bigint; bad jsonb; stamp timestamptz:='2026-10-18T10:00:00Z';
begin
 s:=private.apply_store_command(s,'{"type":"sale","lines":[{"productId":"a","qty":3,"discountPercent":3333},{"productId":"b","qty":1,"discountPercent":0}],"paid":30003,"contactId":"","due":"2026-10-20"}','sale',stamp,true);
 select value into sale from jsonb_array_elements(s->'movements') where value->>'id'='sale';
 if sale->>'revenue'<>'30003' or sale->>'discount'<>'10000' then raise exception 'FAIL selective total';end if;
 if not exists(select 1 from jsonb_array_elements(sale->'lines') l where l->>'productId'='a' and l->>'discount'='10000') then raise exception 'FAIL line snapshot';end if;
 for i in 1..3 loop
  select value into sale from jsonb_array_elements(s->'movements') where value->>'id'='sale';
  s:=private.apply_store_command(s,jsonb_build_object('type','saleReturn','saleId','sale','expectedMovement',sale,'lines','[{"productId":"a","qty":1}]'::jsonb,'paymentMethod','cash'),'return-'||i,stamp,true);
  select value into m from jsonb_array_elements(s->'movements') where value->>'id'='return-'||i;
  expected:=case when i=2 then 6667 else 6668 end;
  if (m->>'revenue')::bigint<>-expected then raise exception 'FAIL partial return %, %',i,m->>'revenue';end if;
  total:=total-(m->>'revenue')::bigint;
 end loop;
 if total<>20003 then raise exception 'FAIL cents';end if;
 select value into sale from jsonb_array_elements(s->'movements') where value->>'id'='sale';
 s:=private.apply_store_command(s,jsonb_build_object('type','saleReturn','saleId','sale','expectedMovement',sale,'lines','[{"productId":"b","qty":1}]'::jsonb,'paymentMethod','cash'),'return-b',stamp,true);
 select value into m from jsonb_array_elements(s->'movements') where value->>'id'='return-b';
 if m->>'revenue'<>'-10000' then raise exception 'FAIL undiscounted refund';end if;
 if has_function_privilege('authenticated','private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)','execute') then raise exception 'FAIL private function exposed';end if;
end $$;
do $$
declare s jsonb:='{"version":1,"name":"QA","products":[{"id":"a","name":"a","price":10000,"cost":4000,"stock":3,"minimum":0}],"contacts":[],"debts":[],"movements":[],"processed":[]}'; sale jsonb; stamp timestamptz:='2026-10-18T10:00:00Z';
begin
 s:=private.apply_store_command(s,'{"type":"sale","lines":[{"productId":"a","qty":1,"discountPercent":1000}],"paid":9000,"contactId":"","due":"2026-10-20"}','sale',stamp,true);
 select value into sale from jsonb_array_elements(s->'movements') where value->>'id'='sale';
 s:=private.apply_store_command(s,jsonb_build_object('type','saleUpdate','saleId','sale','expectedMovement',sale,'sale','{"type":"sale","lines":[{"productId":"a","qty":1,"discountPercent":2000}],"paid":8000,"contactId":"","due":"2026-10-20"}'::jsonb),'edit',stamp,true);
 select value into sale from jsonb_array_elements(s->'movements') where value->>'id'='sale';
 if sale->>'revenue' is distinct from '8000' or sale#>>'{lines,0,discount}' is distinct from '2000' then raise exception 'FAIL selective sale edit';end if;
 begin
  perform private.apply_store_command(s,'{"type":"sale","lines":[{"productId":"a","qty":1,"discountPercent":2000}],"discount":0,"paid":8000,"contactId":"","due":"2026-10-20"}','forged',stamp,true);
  raise exception 'FAIL forged discount accepted';
 exception when others then if sqlerrm<>'INVALID_DISCOUNT' then raise;end if;end;
 begin
  perform private.apply_store_command(s,'{"type":"sale","lines":[{"productId":"a","qty":1,"discountPercent":10001}],"paid":0,"contactId":"","due":"2026-10-20"}','invalid',stamp,true);
  raise exception 'FAIL invalid percent accepted';
 exception when others then if sqlerrm='FAIL invalid percent accepted' then raise;end if;end;
 s:=private.apply_store_command(s,'{"type":"sale","lines":[{"productId":"a","qty":1}],"discount":1000,"discountPercent":1000,"paid":9000,"contactId":"","due":"2026-10-20"}','legacy',stamp,true);
 select value into sale from jsonb_array_elements(s->'movements') where value->>'id'='legacy';
 if sale->>'revenue'<>'9000' then raise exception 'FAIL legacy global discount';end if;
end $$;
rollback;
