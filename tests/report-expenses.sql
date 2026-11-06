do $$
declare s jsonb:='{"version":1,"name":"QA","products":[],"contacts":[],"debts":[],"movements":[],"processed":[]}'; original jsonb; c jsonb; r jsonb;
begin
 s:=private.apply_store_command(s,'{"type":"expense","amount":10000,"category":"Delivery","note":"Courier","date":"2026-10-05"}', 'expense','2026-10-10T10:00:00Z',true);
 original:=s#>'{movements,0}';
 if (original->>'at')::timestamptz<>'2026-10-05T12:00:00+06:00'::timestamptz or original->>'expense'<>'10000' then raise exception 'FAIL expense date';end if;
 c:=jsonb_build_object('type','expenseUpdate','expenseId','expense','expectedMovement',original,'amount',20000,'category','Rent','note','October','date','2026-10-02');
 begin perform private.apply_store_command(s,c,'user-edit',now(),false);raise exception 'FAIL user edited expense';exception when others then if sqlerrm<>'ADMIN_REQUIRED' then raise;end if;end;
 r:=private.apply_store_command(s,c,'edit','2026-10-10T11:00:00Z',true);
 if r#>>'{movements,0,expense}'<>'20000' or r#>>'{movements,0,cash}'<>'-20000' or r#>>'{movements,0,title}'<>'October' then raise exception 'FAIL edited expense';end if;
 if r#>>'{movements,0,expenseHistory,0,amount}'<>'10000' or jsonb_array_length(r#>'{movements,0,expenseHistory}')<>1 then raise exception 'FAIL expense history';end if;
 if jsonb_array_length(r->'movements')<>1 or not (r->'processed' ? 'edit') then raise exception 'FAIL duplicate expense';end if;
 begin perform private.apply_store_command(r,c,'stale',now(),true);raise exception 'FAIL stale edit';exception when others then if sqlerrm<>'STALE_STATE' then raise;end if;end;
 begin perform private.apply_store_command(s,jsonb_set(c,'{amount}','0'),'zero',now(),true);raise exception 'FAIL zero expense';exception when others then if sqlerrm<>'INVALID_EXPENSE' then raise;end if;end;
 begin perform private.apply_store_command(s,jsonb_set(c,'{date}','"2026-02-30"'),'bad-date',now(),true);raise exception 'FAIL invalid date';exception when datetime_field_overflow then null;end;
 if has_function_privilege('authenticated','private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)','execute') then raise exception 'FAIL private API exposed';end if;
end $$;
