import fs from 'node:fs';
import postgres from 'postgres';
const dir=process.env.TURNIA_MOVE_TASKDIR;
if(!dir) throw Error('TURNIA_MOVE_TASKDIR must point to a private configuration directory');
const read=n=>JSON.parse(fs.readFileSync(dir+'/'+n,'utf8'));
const source=postgres(read('source.json').url,{max:2,prepare:false,onnotice:()=>{},connection:{TimeZone:'UTC'}});
const dest=postgres(read('destination-session.json').url,{max:2,prepare:false,onnotice:()=>{},connection:{TimeZone:'UTC'}});
const qi=s=>'"'+s.replaceAll('"','""')+'"';
const table=n=>'public.'+qi(n);
const save=(name,value)=>{fs.writeFileSync(dir+'/'+name,JSON.stringify(value),{mode:0o600});};
async function metadata(db){
 const rows=await db`select c.relname as name, array_agg(a.attname::text order by a.attnum) as cols,
 (select array_agg(pa.attname::text order by k.ord) from pg_index i cross join lateral unnest(i.indkey) with ordinality k(attnum,ord) join pg_attribute pa on pa.attrelid=i.indrelid and pa.attnum=k.attnum where i.indrelid=c.oid and i.indisprimary) as pk
 from pg_class c join pg_namespace n on n.oid=c.relnamespace join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
 where n.nspname='public' and c.relkind='r' group by c.oid,c.relname order by c.relname`;
 if(rows.some(t=>!t.pk?.length)) throw Error('Missing primary key');return rows;
}
const key=t=>`jsonb_build_array(${t.pk.map(c=>'t.'+qi(c)).join(',')})`;
async function hashes(db,meta){
 return await db.unsafe(meta.map(t=>`select '${t.name}' as tbl, ${key(t)}::text as key, md5(row_to_json(t)::text) as hash from ${table(t.name)} t`).join(' union all '));
}
const index=rows=>new Map(rows.map(r=>[r.tbl+'\0'+r.key,r.hash]));
async function delta(a,b,meta){
 const ah=index(await hashes(a,meta)),bh=index(await hashes(b,meta));const work=[];
 for(const t of meta){const prefix=t.name+'\0';const changed=[...ah].filter(([k,v])=>k.startsWith(prefix)&&bh.get(k)!==v).map(([k])=>k.slice(prefix.length));const deleted=[...bh.keys()].filter(k=>k.startsWith(prefix)&&!ah.has(k)).map(k=>k.slice(prefix.length));
 if(changed.length||deleted.length)work.push({table:t.name,changed,deleted});}
 return {work,ah,bh};
}
async function synchronize(a,b,meta){
 const {work,ah}=await delta(a,b,meta);
 // Destination is private/unserved until verification and source phase commit.
 const constraints=await b`select c.relname as tbl,k.conname as name,k.contype,pg_get_constraintdef(k.oid) as ddl from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and k.contype in ('f','u') order by k.contype desc,c.relname,k.conname`;
 const unique=await b`select c.relname as tbl,ci.relname as name,pg_get_indexdef(i.indexrelid) as ddl from pg_index i join pg_class c on c.oid=i.indrelid join pg_namespace n on n.oid=c.relnamespace join pg_class ci on ci.oid=i.indexrelid where n.nspname='public' and i.indisunique and not i.indisprimary and not exists(select 1 from pg_constraint k where k.conindid=i.indexrelid)`;
 const triggers=await b`select c.relname as tbl,t.tgname as name,t.tgenabled as enabled from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal`;
 await b.begin(async tx=>{
  await tx`set local statement_timeout='45s'`;await tx`set local lock_timeout='5s'`;
  for(const t of triggers)await tx.unsafe(`alter table ${table(t.tbl)} disable trigger ${qi(t.name)}`);
  for(const c of constraints.filter(c=>c.contype==='f'))await tx.unsafe(`alter table ${table(c.tbl)} drop constraint ${qi(c.name)}`);
  for(const c of constraints.filter(c=>c.contype==='u'))await tx.unsafe(`alter table ${table(c.tbl)} drop constraint ${qi(c.name)}`);
  for(const i of unique)await tx.unsafe(`drop index public.${qi(i.name)}`);
  for(const w of work){const t=meta.find(t=>t.name===w.table);
   if(w.deleted.length)await tx.unsafe(`delete from ${table(t.name)} t where ${key(t)} in (select value from jsonb_array_elements($1::text::jsonb))`,['['+w.deleted.join(',')+']']);
   if(w.changed.length){
    const rows=await a.unsafe(`select row_to_json(t)::text as payload from ${table(t.name)} t where ${key(t)} in (select value from jsonb_array_elements($1::text::jsonb))`,['['+w.changed.join(',')+']']);
    const update=t.cols.filter(c=>!t.pk.includes(c)).map(c=>qi(c)+'=excluded.'+qi(c)).join(',');
    await tx.unsafe(`insert into ${table(t.name)} select * from json_populate_recordset(null::${table(t.name)},$1::text::json) on conflict (${t.pk.map(qi).join(',')}) do ${update?'update set '+update:'nothing'}`,['['+rows.map(r=>r.payload).join(',')+']']);
   }
  }
  for(const c of constraints.filter(c=>c.contype==='u'))await tx.unsafe(`alter table ${table(c.tbl)} add constraint ${qi(c.name)} ${c.ddl}`);
  for(const i of unique)await tx.unsafe(i.ddl);
  for(const c of constraints.filter(c=>c.contype==='f'))await tx.unsafe(`alter table ${table(c.tbl)} add constraint ${qi(c.name)} ${c.ddl}`);
  for(const t of triggers){const mode={O:'enable',A:'enable always',R:'enable replica',D:'disable'}[t.enabled];await tx.unsafe(`alter table ${table(t.tbl)} ${mode} trigger ${qi(t.name)}`);}
  const result=index(await hashes(tx,meta));if(result.size!==ah.size||[...ah].some(([k,v])=>result.get(k)!==v))throw Error('Fingerprint mismatch; target transaction aborted');
  const seq=await a`select schemaname,sequencename from pg_sequences where schemaname='public'`;
  for(const s of seq){const [v]=await a.unsafe(`select last_value::text,is_called from public.${qi(s.sequencename)}`);await tx`select setval(${`public.${s.sequencename}`}::regclass,${v.last_value}::bigint,${v.is_called})`;}
 });
 return {tables:meta.length,rows:ah.size,changed:work.reduce((n,w)=>n+w.changed.length,0),deleted:work.reduce((n,w)=>n+w.deleted.length,0)};
}
try{
 const mode=process.argv[2]||'inspect';
 if(!['inspect','snapshot'].includes(mode)&&process.env.TURNIA_ALLOW_DATABASE_MOVE!=='1')throw Error('Explicit TURNIA_ALLOW_DATABASE_MOVE=1 is required');
 if(read('source.json').url===read('destination-session.json').url)throw Error('Source and destination must differ');
 if(mode==='snapshot'){
  const local=read('restore17.json');const reference=postgres({host:'127.0.0.1',port:55437,username:'postgres',password:local.password,database:'turnia_snapshot',max:1,prepare:false,onnotice:()=>{},connection:{TimeZone:'UTC'}});
  try{const meta=await metadata(reference);const d=await delta(reference,dest,meta);console.log(JSON.stringify({snapshot_equal:d.work.length===0,tables:meta.length,rows:d.ah.size,different_tables:d.work.length}));}finally{await reference.end();}
 }else if(mode==='precopy'){
  const result=await source.begin('isolation level repeatable read read only',async a=>synchronize(a,dest,await metadata(a)));save('precopy-result.json',result);console.log(JSON.stringify(result));
 }else if(mode==='install'){
  await source.begin(async tx=>{
   await tx`set local lock_timeout='2s'`;
   await tx.unsafe("create schema if not exists turnia_migration; revoke all on schema turnia_migration from public; create table if not exists turnia_migration.control(id int primary key check(id=1),phase text not null check(phase in ('primary','destination'))); insert into turnia_migration.control values(1,'primary') on conflict do nothing;");
  });console.log('Handoff control installed (source remains primary)');
 }else if(mode==='guards'){
  await source.begin(async tx=>{
   await tx`set local lock_timeout='2s'`;
   await tx.unsafe("create or replace function turnia_migration.guard() returns trigger language plpgsql as $$ declare p text; begin perform pg_advisory_xact_lock_shared(782341,20261214); select phase into p from turnia_migration.control where id=1 for share; if p is distinct from 'primary' then raise exception using errcode='25006',message='This database has moved; use the current deployment'; end if; if TG_OP='DELETE' then return OLD; else return NEW; end if; end $$;");
   for(const t of await metadata(tx))await tx.unsafe(`create trigger turnia_migration_guard before insert or update or delete on ${table(t.name)} for each row execute function turnia_migration.guard()`);
  });console.log('Source write guards installed');
 }else if(mode==='cutover'){
  const started=Date.now();let result;
  await source.begin(async tx=>{
   await tx`set local lock_timeout='15s'`;await tx`set local idle_in_transaction_session_timeout='90s'`;await tx`set local statement_timeout='60s'`;
   await tx`select pg_advisory_xact_lock(782341,20261214)`;
   const [c]=await tx`select phase from turnia_migration.control where id=1 for update`;if(c.phase!=='primary')throw Error('Source phase is not primary');
   result=await synchronize(tx,dest,await metadata(tx));
   await tx`update turnia_migration.control set phase='destination' where id=1`;
  });
  save('cutover-result.json',{...result,seconds:(Date.now()-started)/1000,at:new Date().toISOString()});console.log(JSON.stringify({...result,seconds:(Date.now()-started)/1000,phase:'destination'}));
 }else{const m=await metadata(source);console.log(JSON.stringify({source_tables:m.length,destination_tables:(await metadata(dest)).length}));}
}catch(error){save('admin-error.json',{message:error.message,code:error.code,stack:error.stack});console.log(JSON.stringify({ok:false,code:error.code||null,error:'Private diagnostic saved. Do not switch production.'}));process.exitCode=1;}
finally{await source.end({timeout:5});await dest.end({timeout:5});}
