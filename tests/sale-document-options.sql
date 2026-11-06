begin;
do $$
declare s jsonb; r jsonb; m jsonb; c jsonb; seller_id uuid:=gen_random_uuid(); editor_id uuid:=gen_random_uuid();
begin
 insert into auth.users(id,aud,role,email,created_at,updated_at) values
  (seller_id,'authenticated','authenticated','seller-'||seller_id::text||'@qa.invalid',now(),now()),
  (editor_id,'authenticated','authenticated','editor-'||editor_id::text||'@qa.invalid',now(),now());
 perform set_config('request.jwt.claim.sub',seller_id::text,true);
 s:='{"version":1,"name":"QA","products":[],"contacts":[],"debts":[],"movements":[],"processed":[]}';
 s:=private.apply_store_command(s,'{"type":"product","product":{"id":"p","name":"Item","code":"","category":"QA","price":1000,"cost":400,"stock":3,"minimum":1}}','product',now(),true);
 c:='{"type":"sale","lines":[{"productId":"p","qty":1}],"paid":400,"contactId":"","customerName":"Buyer","due":"2026-12-01","documentEnabled":false,"sellerEmail":"forged@qa.invalid"}';
 r:=private.apply_store_command(s,c,'sale',now(),false);
 m:=r#>'{movements,0}';
 if m->'documentEnabled'<>'false'::jsonb or m->>'sellerEmail'<>'seller-'||seller_id::text||'@qa.invalid' then raise exception 'FAIL metadata';end if;
 if r#>>'{products,0,stock}'<>'2' or m->>'revenue'<>'1000' or m->>'cash'<>'400' or r#>>'{debts,0,total}'<>'600' then raise exception 'FAIL ledger';end if;
 -- Another employee edits the sale and turns A4 on; the original seller remains.
 perform set_config('request.jwt.claim.sub',editor_id::text,true);
 r:=private.apply_store_command(r,jsonb_build_object('type','saleUpdate','saleId','sale','expectedMovement',private.redact_store_crm_payload(jsonb_build_object('products','[]'::jsonb,'movements',jsonb_build_array(m)))#>'{movements,0}','sale',c||'{"documentEnabled":true}'::jsonb),'edit',now(),false);
 if r#>>'{movements,0,sellerEmail}'<>m->>'sellerEmail' or r#>'{movements,0,documentEnabled}'<>'true'::jsonb then raise exception 'FAIL edited metadata';end if;
 if r#>>'{products,0,stock}'<>'2' or r#>>'{debts,0,total}'<>'600' then raise exception 'FAIL edited ledger';end if;
 r:=private.apply_store_command(s,c-'documentEnabled','legacy',now(),false);
 if r#>'{movements,0,documentEnabled}'<>'true'::jsonb then raise exception 'FAIL legacy default';end if;
 begin
  perform private.apply_store_command(s,c||'{"documentEnabled":"false"}'::jsonb,'bad',now(),false);
  raise exception 'FAIL accepted invalid option';
 exception when others then if sqlerrm<>'INVALID_DOCUMENT_OPTION' then raise;end if;end;
 if has_function_privilege('authenticated','private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)','execute')
  or has_function_privilege('anon','private.apply_store_command_before_document_options(jsonb,jsonb,text,timestamptz,boolean)','execute') then raise exception 'FAIL exposed private function';end if;
end $$;
rollback;
