import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
let sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');for(const f of readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+f,'utf8'));
class Statement{constructor(query,params=[]){this.query=query;this.params=params;}bind(...params){return new Statement(this.query,params);}async first(){return sql.prepare(this.query).get(...this.params)||null;}async all(){return this.execute();}async run(){return this.execute();}execute(){const s=sql.prepare(this.query);if(/^\s*SELECT/i.test(this.query))return{results:s.all(...this.params),success:true};const r=s.run(...this.params);return {results:[],success:true,meta:{changes:Number(r.changes)}};}}
globalThis.testEnv={HOTEL_OWNER_EMAIL:'owner@example.test',HOTEL_OWNER_NAME:'Test Owner',HOTEL_OWNER_PASSWORD:'Owner-test-password-123',DB:{prepare:q=>new Statement(q),batch:async statements=>{sql.exec('BEGIN');try{const results=statements.map(s=>s.execute());sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}}}};
for(const f of ['mfa','reporting']){mkdirSync('.sites-runtime/tests',{recursive:true});writeFileSync('.sites-runtime/tests/'+f+'.mjs',ts.transpileModule(readFileSync('lib/'+f+'.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);}
const source=readFileSync('app/api/hotel/route.ts','utf8').replace("import {env} from 'cloudflare:workers';","const env = globalThis.testEnv;").replace('../../../lib/mfa','./mfa.mjs').replace('../../../lib/reporting','./reporting.mjs');
mkdirSync('.sites-runtime/tests',{recursive:true});writeFileSync('.sites-runtime/tests/api.mjs',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
const {GET,POST}=await import('../.sites-runtime/tests/api.mjs');
const headers={'oai-authenticated-user-id':'owner-test','oai-authenticated-user-email':'owner@example.test','oai-authenticated-user-full-name':'Test Owner','origin':'https://hotel.test','content-type':'application/json'};
let checks=0;
async function call(body,status=200,h=headers){const r=body?await POST(new Request('https://hotel.test/api/hotel',{method:'POST',headers:h,body:JSON.stringify(body)})):await GET(new Request('https://hotel.test/api/hotel',{headers:h}));const d=await r.json();assert.equal(r.status,status,`${JSON.stringify(body)} => ${JSON.stringify(d)}`);checks++;return d;}
async function signIn(email,password){const r=await POST(new Request('https://hotel.test/api/hotel',{method:'POST',headers,body:JSON.stringify({action:'login',email,password})}));assert.equal(r.status,200,await r.clone().text());return {...headers,cookie:r.headers.get('set-cookie').split(';')[0]};}
await call(null,401,headers);Object.assign(headers,await signIn('owner@example.test','Owner-test-password-123'));let d=await call();assert.equal(d.rooms.length,104);assert.equal(d.me.role,'developer');
await call({action:'policy_set',login_limit:2,idle_minutes:30,session_hours:8,api_limit:240},400);await call({action:'policy_set',login_limit:5,idle_minutes:30,session_hours:8,api_limit:240});
const start=d.today,plus=n=>new Date(Date.parse(start)+n*86400000).toISOString().slice(0,10),end=plus(3);
const male={name:'Тест Мужчина',gender:'male',phone:''},female={name:'Тест Женщина',gender:'female',phone:''};
const checkin=(room,guests=[male],sharing=false)=>({action:'checkin',room,guests,sharing,start,end,purpose:'private'});
const book=(room,s=start,e=end,people=1)=>({action:'book',room,guest:male,people,start:s,end:e,purpose:'business'});
await call(checkin(501,[male],true));await call(checkin(501,[female],true),409);await call(checkin(501,[male],false),409);await call(checkin(501,[male],true));await call(checkin(501,[male],true),409);await call(book(501),409);
d=await call();assert.equal(d.guests.length,2,'Failed transaction must not create orphan guests');checks++;
const s1=d.stays.find(s=>s.room===501);await call({action:'checkout',id:s1.id});await call(checkin(501,[male],true));
await call(checkin(301,[male,female]),400);await call(checkin(301));await call(checkin(301),409);
await call(checkin(502,[male,female],false));await call(checkin(502,[male],true),409);
await call(book(201,start,end,2));await call(book(201,plus(1),plus(4)),409);await call(book(201,end,plus(5)));await call(checkin(201),409);
d=await call();let b=d.bookings.find(b=>b.room===201&&b.start===start);await call({action:'arrive',id:b.id,secondGuest:female});await call({action:'arrive',id:b.id,secondGuest:female},409);
d=await call();assert.equal(d.stays.filter(s=>s.room===201).length,2);checks++;
await call(book(202));d=await call();b=d.bookings.find(b=>b.room===202);await call({action:'cancel',id:b.id});await call({action:'arrive',id:b.id},409);
await call({...book(203),start:'2026-02-31'},400);await call({...book(203),start:plus(-1)},400);await call({...checkin(203),start:plus(1)},400);await call({...book(203),end:start},400);
await call({action:'staff_add',name:'Администратор',email:'admin@example.test',role:'admin',password:'Admin-test-password-123'});const adminHeaders=await signIn('admin@example.test','Admin-test-password-123');let a=await call(null,200,adminHeaders);assert.equal(a.me.role,'admin');assert.equal(a.staff.length,0);await call({action:'policy_set',login_limit:5,idle_minutes:30,session_hours:8,api_limit:240},403,adminHeaders);await call({action:'staff_add',name:'Другой',email:'other@example.test'},403,adminHeaders);await call(book(204),200,adminHeaders);await call({action:'staff_toggle',id:a.me.id,enabled:false});await call(null,401,adminHeaders);await call({action:'staff_toggle',id:d.me.id,enabled:false},400);
for(const role of ['manager','housekeeper','technician','accountant']){const email=role+'@example.test';await call({action:'staff_add',name:role,email,role,password:'Role-test-password-123'});const h=await signIn(email,'Role-test-password-123');const profile=await call(null,200,h);assert.equal(profile.me.role,role);if(role!=='manager'){assert.equal(profile.guests.length,0);await call(book(206),403,h);}else await call({action:'staff_add',name:'Elevate',email:'elevate@example.test',role:'developer',password:'Role-test-password-123'},400,h);await call({action:'logout'},200,h);await call(null,401,h);}
await call(book(205),403,{...headers,origin:'https://evil.test'});await call(book(205),401,{origin:'https://hotel.test','content-type':'application/json'});
d=await call();assert.equal(d.rooms.length,104);assert.ok(d.audit.length>=10);checks+=2;
sql.prepare("UPDATE stays SET end=? WHERE room=301 AND status='active'").run(plus(1));await call(book(301,plus(1),plus(4)));await call(checkin(301),409);
// An overdue guest still occupies a physical place, despite the planned date.
sql.prepare("UPDATE stays SET start=?,end=? WHERE room=301 AND status='active'").run(plus(-3),plus(-1));await call(checkin(301),409);await call(book(301),409);
// Failed arrival is atomic, preserving reservation and rolling back extra guests.
await call(book(205,start,end,2));d=await call();b=d.bookings.find(b=>b.room===205);await call({action:'arrive',id:b.id,secondGuest:{name:'',gender:'female'}},400);d=await call();assert.equal(d.bookings.find(x=>x.id===b.id).status,'reserved');assert.equal(d.stays.filter(s=>s.room===205).length,0);checks+=2;
await call(null,401,{'oai-authenticated-user-id':'fake','oai-authenticated-user-email':'owner@example.test'});
sql.exec("DELETE FROM rate_limits");for(let i=0;i<5;i++)await call({action:'login',email:'admin@example.test',password:'Wrong-password-123'},401);await call({action:'login',email:'admin@example.test',password:'Wrong-password-123'},429);
await call({action:'password_change',oldPassword:'Owner-test-password-123',password:'New-owner-password-123'});await call(null,401);Object.assign(headers,await signIn('owner@example.test','New-owner-password-123'));
sql.close();sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');for(const f of readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+f,'utf8'));Object.assign(headers,await signIn('owner@example.test','Owner-test-password-123'));const fresh=await call();
console.log(`PASS: ${checks} API, database and authorization checks; 104 rooms / 176 places.`);

const reportRequest=async(h=headers,start=fresh.today,end=new Date(Date.parse(start)+86400000).toISOString().slice(0,10))=>GET(new Request('https://hotel.test/api/hotel?'+new URLSearchParams({mode:'reports',start,end}),{headers:h}));
let rr=await reportRequest();assert.equal(rr.status,200);let report=await rr.json();assert.equal(report.free.length,104);assert.equal(report.male.length,0);assert.equal(report.female.length,0);assert.equal(report.private.length,0);assert.equal(report.booked.length,0);
await call(checkin(501,[male],true));await call(checkin(502,[female],true));await call(book(201));
rr=await reportRequest();report=await rr.json();assert.equal(report.free.length,101);assert.deepEqual(report.male,[501]);assert.deepEqual(report.female,[502]);assert.equal(report.private.length,2);assert.deepEqual(report.booked,[201]);assert.equal((await reportRequest({})).status,401);assert.equal((await reportRequest(headers,fresh.today,fresh.today)).status,400);
console.log('PASS: 13 additional SQL report assertions');
assert.equal(sql.prepare('SELECT count(*) n FROM beds').get().n,176);
let profile=await call();const first=profile.stays.find(s=>s.room===501);assert.equal(first.bed_position,1);
await call(checkin(503,[{id:first.guest_id}]),409);
await call({action:'checkout',id:first.id});assert.ok(sql.prepare('SELECT released_at FROM bed_assignments WHERE stay_id=?').get(first.id).released_at);
await call(checkin(503,[{id:first.guest_id}]));await call({action:'guest_edit',id:first.guest_id,name:'Повторный гость',phone:'123456'});
profile=await call();assert.equal(profile.guests.find(g=>g.id===first.guest_id).phone,'123456');assert.equal(profile.stays.filter(s=>s.guest_id===first.guest_id).length,2);
await call(checkin(504,[{id:'missing'}]),404);
console.log('PASS: 10 bed and guest profile checks');
const moving=profile.stays.find(s=>s.room===503&&s.status==='active');
await call({action:'extend',id:moving.id,end:plus(5)});
assert.equal(sql.prepare('SELECT end FROM stays WHERE id=?').get(moving.id).end,plus(5));
await call({action:'extend',id:moving.id,end:plus(4)},400);
await call(book(503,plus(6),plus(8)));
await call({action:'extend',id:moving.id,end:plus(7)},409);
await call({action:'transfer',id:moving.id,room:201},409);
assert.equal(sql.prepare('SELECT status FROM stays WHERE id=?').get(moving.id).status,'active');
await call({action:'transfer',id:moving.id,room:504});
const moved=sql.prepare('SELECT * FROM stay_transfers WHERE old_stay_id=?').get(moving.id);
assert.ok(moved);assert.equal(sql.prepare('SELECT room FROM stays WHERE id=?').get(moved.new_stay_id).room,504);
assert.ok(sql.prepare('SELECT released_at FROM bed_assignments WHERE stay_id=?').get(moving.id).released_at);
await call({action:'transfer',id:moving.id,room:505},409);
console.log('PASS: 12 extension and transfer checks');
