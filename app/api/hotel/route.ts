import {base32,matchingStep,seal,openSecret} from '../../../lib/mfa';
import {reportDefinitions,allowedReport} from '../../../lib/reporting';
import {env} from 'cloudflare:workers';
export const dynamic='force-dynamic';
const db=()=>(env as unknown as {DB:D1Database}).DB;
const mfaKey=()=>{const key=(env as unknown as {HOTEL_MFA_KEY?:string}).HOTEL_MFA_KEY;if(!key||! /^[0-9a-f]{64}$/.test(key))throw new AppError('Защита 2FA не настроена на сервере.',503);return key;};
const id=()=>crypto.randomUUID();
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const response=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'}});
class AppError extends Error{constructor(message:string,public status=400){super(message);}}
function clean(v:unknown,label:string,max=100){if(typeof v!=='string'||v.trim().length<2||v.trim().length>max)throw new AppError(`Проверьте поле «${label}».`);return v.trim();}
function choice(v:unknown,list:string[]){if(typeof v!=='string'||!list.includes(v))throw new AppError('Некорректное значение поля.');return v;}
function date(v:unknown){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)throw new AppError('Укажите корректные даты.');return v;}
const roles=['developer','manager','admin','housekeeper','technician','accountant'];
const operational=(role:string)=>['developer','manager','admin'].includes(role);
const finance=(role:string)=>['developer','manager','admin','accountant'].includes(role);
const management=(role:string)=>['developer','manager'].includes(role);
const hex=(a:ArrayBuffer|Uint8Array)=>Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,'0')).join('');
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
async function digest(s:string){return hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));}
async function passwordHash(password:string,salt:string,iterations=600000){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:new TextEncoder().encode(salt),iterations},key,256));}
function password(v:unknown){if(typeof v!=='string'||v.length<12||v.length>128)throw new AppError('Пароль: от 12 до 128 символов.');return v;}
function existingPassword(v:unknown){if(typeof v!=='string'||v.length<1||v.length>128)throw new AppError('Некорректный пароль.');return v;}
function equal(a:string,b:string){let diff=a.length^b.length;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^(b.charCodeAt(i)||0);return diff===0;}
async function ensureOwner(){const c=env as unknown as {HOTEL_OWNER_EMAIL?:string;HOTEL_OWNER_PASSWORD?:string;HOTEL_OWNER_NAME?:string};const email=c.HOTEL_OWNER_EMAIL?.trim().toLowerCase();if(!email||!c.HOTEL_OWNER_PASSWORD) return;if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.endsWith('@sites.invalid'))throw new AppError('Некорректная почта владельца.',503);const existing:any=await db().prepare("SELECT * FROM staff WHERE role='developer'").first();if(existing&&existing.email!==email)throw new AppError('Проверьте настройки владельца.',503);const uid=existing?.id||id(),salt=random(),hash=await passwordHash(password(c.HOTEL_OWNER_PASSWORD),salt);await db().batch([db().prepare("INSERT OR IGNORE INTO staff(id,email,name,role) VALUES(?,?,?,'developer')").bind(uid,email,c.HOTEL_OWNER_NAME||'Владелец'),db().prepare('INSERT OR IGNORE INTO credentials(staff_id,salt,password_hash,iterations) SELECT id,?,?,600000 FROM staff WHERE email=? AND role=\'developer\'').bind(salt,hash,email)]);}
async function tokenHash(req:Request){const token=req.headers.get('cookie')?.match(/(?:^|;\s*)hotel_session=([a-f0-9]{64})(?:;|$)/)?.[1];return token?digest(token):null;}
async function event(staff:string|null,event:string){await db().prepare('INSERT INTO security_events(id,staff_id,event) VALUES(?,?,?)').bind(id(),staff,event).run();}
async function limit(bucket:string,max:number){const window=Math.floor(Date.now()/60000);const row:any=await db().prepare('INSERT INTO rate_limits(bucket,window,hits) VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN window=excluded.window THEN hits+1 ELSE 1 END,window=excluded.window RETURNING hits').bind(bucket,window).first();if(row.hits>max)throw new AppError('Слишком много запросов.',429);}
const permissionKeys=["read:rooms", "read:reporting", "read:analytics", "read:services", "read:finance", "read:operations", "read:reports", "write:report_preset", "write:service_save", "write:service_order", "write:service_status", "write:tariff_set", "write:invoice_create", "write:payment_add", "write:repair_create", "write:task_assign", "write:task_done", "write:guest_edit", "write:book", "write:checkin", "write:cancel", "write:arrive", "write:extend", "write:transfer", "write:checkout", "write:sharing", "write:staff_add", "write:staff_toggle", "write:staff_role", "write:staff_reset"];
async function checkDenial(me:any,key:string){if(me.role!=='developer'&&permissionKeys.includes(key)&&await db().prepare('SELECT 1 FROM role_denials WHERE role=? AND permission=?').bind(me.role,key).first())throw new AppError('Операция запрещена политикой доступа.',403);}
async function policy(){const p=await db().prepare('SELECT * FROM security_policy WHERE id=1').first<any>();if(!p)throw new AppError('Политика безопасности недоступна.',503);return p;}
async function actor(req:Request){const hash=await tokenHash(req);const now=Date.now(),p=await policy();const member:any=hash&&await db().prepare('SELECT s.* FROM sessions t JOIN staff s ON s.id=t.staff_id WHERE t.token_hash=? AND t.expires_at>? AND t.last_seen>? AND s.enabled=1').bind(hash,now,now-p.idle_minutes*60000).first();if(!member)throw new AppError('Войдите в систему.',401);await limit('staff:'+member.id,p.api_limit);await db().prepare('UPDATE sessions SET last_seen=? WHERE token_hash=?').bind(now,hash).run();return member;}
function cookie(req:Request,value:string,age:number){return `hotel_session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${new URL(req.url).protocol==='https:'?'; Secure':''}`;}
async function login(req:Request,body:any){
 const email=clean(body.email,'Почта',254).toLowerCase(),pw=existingPassword(body.password),now=Date.now();
 const p=await policy();await limit('login:'+await digest(email),p.login_limit);await limit('login:global',60);
 const c=env as unknown as {HOTEL_OWNER_EMAIL?:string};if(email===c.HOTEL_OWNER_EMAIL?.trim().toLowerCase()&&!await db().prepare('SELECT c.staff_id FROM credentials c JOIN staff s ON s.id=c.staff_id WHERE s.email=?').bind(email).first())await ensureOwner();
 const m:any=await db().prepare('SELECT s.*,c.salt,c.password_hash,c.iterations,c.failed,c.locked_until FROM staff s JOIN credentials c ON c.staff_id=s.id WHERE s.email=?').bind(email).first();
 if(m?.locked_until>now)throw new AppError('Вход временно недоступен.',429);
 const hash=await passwordHash(pw,m?.salt||'dummy-salt',m?.iterations||600000);
 if(!m||!m.enabled||!equal(hash,m.password_hash)){
 if(m)await db().prepare('UPDATE credentials SET failed=CASE WHEN locked_until>0 AND locked_until<=? THEN 1 ELSE failed+1 END,locked_until=CASE WHEN locked_until>? THEN locked_until WHEN locked_until>0 THEN 0 WHEN failed>=4 THEN ? ELSE 0 END WHERE staff_id=?').bind(now,now,now+900000,m.id).run();
 await event(m?.id||null,'login_failed');throw new AppError('Неверная почта или пароль.',401);}
 const mfa:any=await db().prepare('SELECT * FROM two_factor_auth WHERE staff_id=? AND enabled=1').bind(m.id).first();
 if(mfa){const code=String(body.code||'').trim();const step=await matchingStep(await openSecret(mfa.secret,mfaKey(),m.id),code);let used=false;
 if(step!==null){const r=await db().prepare('UPDATE two_factor_auth SET last_step=? WHERE staff_id=? AND enabled=1 AND secret=? AND last_step<?').bind(step,m.id,mfa.secret,step).run();used=r.meta.changes===1;}
 else if(/^[a-f0-9]{24}$/.test(code)){const r=await db().prepare('DELETE FROM recovery_codes WHERE staff_id=? AND code_hash=?').bind(m.id,await digest(code)).run();used=r.meta.changes===1;}
 if(!used){await event(m.id,'mfa_failed');throw new AppError('Введите действующий код 2FA или резервный код.',401);}}
 const token=random(),salt=random(),upgrade=m.iterations<600000;
 const statements=[db().prepare('UPDATE credentials SET failed=0,locked_until=0 WHERE staff_id=?').bind(m.id),db().prepare('DELETE FROM sessions WHERE expires_at<=? OR last_seen<=?').bind(now,now-p.idle_minutes*60000),db().prepare('INSERT INTO sessions(token_hash,staff_id,expires_at,session_id,last_seen,agent) VALUES(?,?,?,?,?,?)').bind(await digest(token),m.id,now+p.session_hours*3600000,id(),now,(req.headers.get('user-agent')||'').slice(0,250)),db().prepare('INSERT INTO security_events(id,staff_id,event) VALUES(?,?,?)').bind(id(),m.id,'login_success')];
 if(upgrade)statements.push(db().prepare('UPDATE credentials SET salt=?,password_hash=?,iterations=600000 WHERE staff_id=? AND password_hash=?').bind(salt,await passwordHash(pw,salt),m.id,m.password_hash));
 await db().batch(statements);const r=response({ok:true});r.headers.set('Set-Cookie',cookie(req,token,p.session_hours*3600));return r;
}
async function seed(){const row:any=await db().prepare('SELECT count(*) AS n FROM rooms').first();if(row.n===104)return;const v=[];for(let f=2;f<=8;f++)for(let n=1;n<=(f===2?8:16);n++)v.push(`(${f*100+n},${f},'${f===2?'suite':f<=4?'single':'double'}',${f===3||f===4?1:2},${f===2?2:1})`);await db().prepare('INSERT OR IGNORE INTO rooms(number,floor,category,capacity,room_count) VALUES '+v.join(',')).run();}
function fail(e:unknown){if(e instanceof AppError)return response({error:e.message},e.status);const s=String(e);const errors:Record<string,string>={SERVICE_PENDING:'Завершите или отмените ожидающие услуги.',SERVICE_CLOSED:'Заказ или проживание уже закрыты.',PAYMENT_LIMIT:'Платёж превышает задолженность.',ROOM_NOT_READY:'Номер требует уборки или ремонта.',MAINTENANCE_OCCUPIED:'Сначала освободите номер.',TRANSFER_CHANGED:'Проживание изменилось. Обновите данные.',STAY_IMMUTABLE:'Нельзя изменить номер или гостя существующего проживания.',GUEST_ACTIVE:'Гость уже проживает в гостинице.',BOOKING_CHANGED:'Бронь уже изменена. Обновите список.',BOOKING_CONFLICT:'Номер уже занят или забронирован на эти даты.',ROOM_CAPACITY:'В номере недостаточно свободных мест.',SHARING_CONFLICT:'Подселение возможно только с разрешения обоих гостей и при совпадении пола.','UNIQUE constraint':'Такая запись уже существует.'};for(const key in errors)if(s.includes(key))return response({error:errors[key]},409);console.error('Hotel API failed');return response({error:'Не удалось выполнить операцию. Попробуйте ещё раз.'},500);}
export async function GET(req:Request){try{
 const me=await actor(req);await seed();
 const params=new URL(req.url).searchParams;await checkDenial(me,'read:'+ (params.get('mode')||'rooms'));
 if(params.get('mode')==='security'){
 const p=await policy();const hash=await tokenHash(req);const sessions=await db().prepare('SELECT session_id,agent,last_seen,expires_at,token_hash=? AS current FROM sessions WHERE staff_id=? AND expires_at>? AND last_seen>?').bind(hash,me.id,Date.now(),Date.now()-p.idle_minutes*60000).all();
 const events=await db().prepare('SELECT event,created_at FROM security_events WHERE staff_id=? ORDER BY created_at DESC LIMIT 50').bind(me.id).all();
 const summary=management(me.role)?(await db().prepare('SELECT * FROM v_security_statistics').all()).results:[];
 const mfa:any=await db().prepare('SELECT enabled FROM two_factor_auth WHERE staff_id=?').bind(me.id).first();const codes:any=await db().prepare('SELECT count(*) n FROM recovery_codes WHERE staff_id=?').bind(me.id).first();return response({sessions:sessions.results,events:events.results,summary,policy:me.role==='developer'?p:null,mfa:!!mfa?.enabled,codes:codes.n,permissionKeys,denials:me.role==='developer'?(await db().prepare('SELECT * FROM role_denials').all()).results:null});}
 if(params.get('mode')==='reporting'){
 const defs=reportDefinitions.filter(r=>allowedReport(me.role,r.group));
 const selected=params.get('report');
 if(!selected){const presets=await db().prepare('SELECT * FROM report_presets WHERE staff_id=? ORDER BY name').bind(me.id).all();return response({definitions:defs.map(({sql,...r})=>r),presets:presets.results});}
 const r=defs.find(x=>x.id===selected);if(!r)throw new AppError('Нет доступа к отчёту.',403);
 const start=date(params.get('start')),end=date(params.get('end'));if(end<start||Date.parse(end)-Date.parse(start)>366*86400000)throw new AppError('Период: не более 367 дней.');
 const own=['housekeeper','technician'].includes(me.role)?me.id:null;
 let stmt=db().prepare('SELECT * FROM ('+r.sql+') LIMIT 5001');
 if(r.sql.includes('?3'))stmt=stmt.bind(start,end,own);else if(r.period)stmt=stmt.bind(start,end);
 const result=await stmt.all();const rows=result.results.slice(0,5000);
 await db().prepare('INSERT INTO report_history(id,staff_id,report_id,parameters) VALUES(?,?,?,?)').bind(id(),me.id,r.id,JSON.stringify({start,end})).run();
 return response({rows,truncated:result.results.length>5000});
 }
 if(params.get('mode')==='analytics'){
 const queries:Record<string,string>={};
 if(operational(me.role))Object.assign(queries,{rooms:"SELECT count(*) rooms,sum(occupied>0) occupied,sum(capacity) capacity,sum(occupied) guests,sum(occupied=0 AND reserved=0 AND dirty=0 AND repair=0) free,sum(dirty) dirty,sum(repair) repair FROM v_room_status",floors:'SELECT * FROM v_floor_occupancy',categories:'SELECT * FROM v_room_type_occupancy',guests:"SELECT purpose,gender,count(*) count FROM v_guest_history WHERE status='active' GROUP BY purpose,gender",bookings:"SELECT substr(day,1,7) month,status,sum(count) count FROM v_booking_statistics GROUP BY 1,2 ORDER BY 1 DESC LIMIT 36",arrivals:'SELECT count(*) count FROM v_today_arrivals',departures:'SELECT count(*) count FROM v_today_departures'});
 if(management(me.role)||me.role==='accountant')Object.assign(queries,{payments:'SELECT * FROM v_monthly_revenue ORDER BY month DESC LIMIT 12',methods:'SELECT * FROM v_payment_statistics',debts:'SELECT coalesce(sum(debt),0) debt FROM v_guest_debts',services:'SELECT * FROM v_service_revenue'});
 if(management(me.role))Object.assign(queries,{cleaning:'SELECT name,count,hours FROM v_cleaning_statistics',repair:'SELECT name,count,hours FROM v_maintenance_statistics'});
 if(me.role==='housekeeper')queries.cleaning="SELECT count(*) count FROM cleaning_tasks WHERE status='done' AND completed_by=?";
 if(me.role==='technician')queries.repair="SELECT count(*) count FROM maintenance_requests WHERE status='done' AND completed_by=?";
 const keys=Object.keys(queries);const results=await db().batch(keys.map(k=>{const q=db().prepare(queries[k]);return queries[k].includes('?')?q.bind(me.id):q;}));return response(Object.fromEntries(keys.map((k,i)=>[k,results[i].results])));
 }
 if(params.get('mode')==='services'){
 if(!finance(me.role))throw new AppError('Недостаточно прав.',403);
 const q=await db().batch([db().prepare('SELECT * FROM services ORDER BY name'),db().prepare('SELECT o.*,g.name AS guest_name,s.room FROM service_orders o JOIN stays s ON s.id=o.stay_id JOIN guests g ON g.id=s.guest_id ORDER BY o.created_at DESC'),db().prepare("SELECT s.id,s.room,g.name FROM stays s JOIN guests g ON g.id=s.guest_id WHERE s.status='active'")]);
 return response({services:q[0].results,orders:q[1].results,stays:q[2].results});
 }
 if(params.get('mode')==='finance'){
 if(!finance(me.role))throw new AppError('Недостаточно прав.',403);
 const q=await db().batch([db().prepare('SELECT * FROM tariffs'),db().prepare('SELECT * FROM v_invoice_balance ORDER BY created_at DESC'),db().prepare('SELECT s.id,s.room,g.name,s.start,s.end,s.checked_out_at FROM stays s JOIN guests g ON g.id=s.guest_id WHERE s.status=\'completed\' AND NOT EXISTS(SELECT 1 FROM invoices i WHERE i.stay_id=s.id)'),db().prepare('SELECT * FROM payments ORDER BY created_at DESC'),db().prepare('SELECT * FROM invoice_items')]);
 return response({tariffs:q[0].results,invoices:q[1].results,stays:q[2].results,payments:q[3].results,items:q[4].results});
 }
 if(params.get('mode')==='operations'){
 const cleanAccess=operational(me.role)||me.role==='housekeeper',repairAccess=operational(me.role)||me.role==='technician';
 if(!cleanAccess&&!repairAccess)throw new AppError('Недостаточно прав.',403);
 const tasks=cleanAccess?(await db().prepare('SELECT * FROM cleaning_tasks ORDER BY created_at DESC').all()).results:[];
 const repairs=repairAccess?(await db().prepare('SELECT * FROM maintenance_requests ORDER BY created_at DESC').all()).results:[];
 const workers=operational(me.role)?(await db().prepare("SELECT id,name,role FROM staff WHERE enabled=1 AND role IN ('housekeeper','technician')").all()).results:[];
 return response({tasks,repairs,workers});
 }

 if(params.get('mode')==='reports'){
 if(!operational(me.role))throw new AppError('Нет доступа к отчётам.',403);
  const start=date(params.get('start')),end=date(params.get('end'));
  if(start<today()||end<=start||end>'2100-01-01')throw new AppError('Некорректный период отчёта.');
  const base=`SELECT r.number FROM rooms r WHERE `;
  const active=`s.room=r.number AND s.status='active' AND s.start<? AND max(s.end,?)>?`;
  const reserved=`b.room=r.number AND b.status='reserved' AND b.start<? AND b.end>?`;
  const tomorrow=new Date(Date.parse(today())+86400000).toISOString().slice(0,10);
  const free=db().prepare(base+`NOT EXISTS(SELECT 1 FROM maintenance_requests m WHERE m.room=r.number AND m.status='open') AND NOT EXISTS(SELECT 1 FROM cleaning_tasks c WHERE c.room=r.number AND c.status='pending') AND NOT EXISTS(SELECT 1 FROM stays s WHERE ${active}) AND NOT EXISTS(SELECT 1 FROM bookings b WHERE ${reserved})`).bind(end,tomorrow,start,end,start);
  const sharing=(gender:string)=>db().prepare(base+`r.capacity=2 AND (SELECT count(*) FROM stays s WHERE ${active})=1 AND EXISTS(SELECT 1 FROM stays s JOIN guests g ON g.id=s.guest_id WHERE ${active} AND s.sharing=1 AND g.gender=?) AND NOT EXISTS(SELECT 1 FROM bookings b WHERE ${reserved})`).bind(end,tomorrow,start,end,tomorrow,start,gender,end,start);
  const booked=db().prepare(base+`EXISTS(SELECT 1 FROM bookings b WHERE ${reserved})`).bind(end,start);
  const rows=await db().batch([free,sharing('male'),sharing('female'),db().prepare("SELECT id FROM stays WHERE status='active' AND purpose='private'"),booked]);
  return response(Object.fromEntries(['free','male','female','private','booked'].map((key,i)=>[key,rows[i].results.map((r:any)=>r.number??r.id)])));
 }
 if(!operational(me.role)){const rooms=await db().prepare("SELECT r.*, EXISTS(SELECT 1 FROM cleaning_tasks c WHERE c.room=r.number AND c.status='pending') AS dirty, EXISTS(SELECT 1 FROM maintenance_requests m WHERE m.room=r.number AND m.status='open') AS repair FROM rooms r ORDER BY number").all();return response({me:{id:me.id,name:me.name,email:me.email,role:me.role},today:today(),rooms:rooms.results,guests:[],bookings:[],stays:[],staff:[],audit:[]});}
 const q=[db().prepare("SELECT r.*, EXISTS(SELECT 1 FROM cleaning_tasks c WHERE c.room=r.number AND c.status='pending') AS dirty, EXISTS(SELECT 1 FROM maintenance_requests m WHERE m.room=r.number AND m.status='open') AS repair FROM rooms r ORDER BY number"),db().prepare('SELECT * FROM guests ORDER BY created_at DESC'),db().prepare('SELECT * FROM bookings ORDER BY start DESC,created_at DESC'),db().prepare('SELECT s.*,b.position AS bed_position FROM stays s LEFT JOIN bed_assignments a ON a.stay_id=s.id LEFT JOIN beds b ON b.id=a.bed_id ORDER BY s.created_at DESC')];
 if(management(me.role))q.push(db().prepare('SELECT id,email,name,role,enabled,created_at FROM staff ORDER BY role DESC,created_at'),db().prepare('SELECT a.*,s.name AS actor_name FROM audit a JOIN staff s ON s.id=a.actor ORDER BY a.created_at DESC,a.rowid DESC LIMIT 200'));
 const rows=await db().batch(q);return response({me:{id:me.id,name:me.name,email:me.email,role:me.role},today:today(),rooms:rows[0].results,guests:rows[1].results,bookings:rows[2].results,stays:rows[3].results,staff:rows[4]?.results||[],audit:rows[5]?.results||[]});
}catch(e){return fail(e);}}
export async function POST(req:Request){try{
 const origin=req.headers.get('origin');if(!origin||origin!==new URL(req.url).origin)throw new AppError('Недопустимый источник запроса.',403);
 if(!req.headers.get('content-type')?.includes('application/json'))throw new AppError('Ожидается JSON.',415);
 if(Number(req.headers.get('content-length')||0)>20000)throw new AppError('Слишком большой запрос.',413);
 const raw=await req.text();if(raw.length>20000)throw new AppError('Слишком большой запрос.',413);
 let body:any;try{body=JSON.parse(raw);}catch{throw new AppError('Некорректный запрос.');}if(!body||typeof body!=='object')throw new AppError('Некорректный запрос.');
 if(body.action==='login')return await login(req,body);
 if(body.action==='logout'){const h=await tokenHash(req);if(h)await db().prepare('DELETE FROM sessions WHERE token_hash=?').bind(h).run();const r=response({ok:true});r.headers.set('Set-Cookie',cookie(req,'',0));return r;}
 const me=await actor(req);
 await checkDenial(me,'write:'+String(body.action));
 if(body.action==='policy_set'){if(me.role!=='developer')throw new AppError('Недостаточно прав.',403);const values=[body.login_limit,body.idle_minutes,body.session_hours,body.api_limit];const bounds=[[3,10],[5,60],[1,24],[30,240]];if(values.some((v,i)=>!Number.isInteger(v)||v<bounds[i][0]||v>bounds[i][1]))throw new AppError('Некорректные параметры политики.');await db().batch([db().prepare('UPDATE security_policy SET login_limit=?,idle_minutes=?,session_hours=?,api_limit=? WHERE id=1').bind(...values),db().prepare('INSERT INTO security_events(id,staff_id,event) VALUES(?,?,?)').bind(id(),me.id,'policy_changed')]);return response({ok:true});}
 if(body.action==='permission_set'){if(me.role!=='developer')throw new AppError('Недостаточно прав.',403);const role=choice(body.role,roles.filter(r=>r!=='developer')),permission=choice(body.permission,permissionKeys);await db().batch([body.denied===true?db().prepare('INSERT OR IGNORE INTO role_denials VALUES(?,?)').bind(role,permission):db().prepare('DELETE FROM role_denials WHERE role=? AND permission=?').bind(role,permission),db().prepare('INSERT INTO security_events(id,staff_id,event) VALUES(?,?,?)').bind(id(),me.id,'permission_changed')]);return response({ok:true});}
 if(['mfa_setup','mfa_enable','mfa_disable'].includes(body.action)){
 await limit('mfa:'+me.id,5);const c:any=await db().prepare('SELECT * FROM credentials WHERE staff_id=?').bind(me.id).first();if(!equal(await passwordHash(existingPassword(body.password),c.salt,c.iterations),c.password_hash))throw new AppError('Неверный пароль.',403);
 const m:any=await db().prepare('SELECT * FROM two_factor_auth WHERE staff_id=?').bind(me.id).first();
 if(body.action==='mfa_setup'){if(m?.enabled)throw new AppError('2FA уже включена.');const secret=base32(crypto.getRandomValues(new Uint8Array(20)));await db().prepare('INSERT INTO two_factor_auth(staff_id,secret) VALUES(?,?) ON CONFLICT(staff_id) DO UPDATE SET secret=excluded.secret,last_step=-1 WHERE enabled=0').bind(me.id,await seal(secret,mfaKey(),me.id)).run();return response({secret});}
 if(!m)throw new AppError('Сначала настройте 2FA.');const step=await matchingStep(await openSecret(m.secret,mfaKey(),me.id),String(body.code||''));if(step===null||step<=m.last_step)throw new AppError('Неверный или использованный код.',403);
 if(body.action==='mfa_enable'&&!m.enabled){const codes=Array.from({length:10},()=>random().slice(0,24));const hashes=await Promise.all(codes.map(digest));await db().batch([db().prepare('UPDATE two_factor_auth SET enabled=1,last_step=? WHERE staff_id=? AND secret=? AND enabled=0').bind(step,me.id,m.secret),db().prepare('DELETE FROM recovery_codes WHERE staff_id=?').bind(me.id),...hashes.map(h=>db().prepare('INSERT INTO recovery_codes VALUES(?,?)').bind(me.id,h)),db().prepare('DELETE FROM sessions WHERE staff_id=? AND token_hash<>?').bind(me.id,await tokenHash(req)),db().prepare('INSERT INTO security_events(id,staff_id,event) VALUES(?,?,?)').bind(id(),me.id,'mfa_enabled')]);return response({codes});}
 if(body.action==='mfa_disable'&&m.enabled){await db().batch([db().prepare('DELETE FROM two_factor_auth WHERE staff_id=?').bind(me.id),db().prepare('DELETE FROM recovery_codes WHERE staff_id=?').bind(me.id),db().prepare('DELETE FROM sessions WHERE staff_id=? AND token_hash<>?').bind(me.id,await tokenHash(req)),db().prepare('INSERT INTO security_events(id,staff_id,event) VALUES(?,?,?)').bind(id(),me.id,'mfa_disabled')]);return response({ok:true});}throw new AppError('Некорректное состояние 2FA.');}
 if(body.action==='session_revoke'){const hash=await tokenHash(req);await db().batch([db().prepare('DELETE FROM sessions WHERE staff_id=? AND session_id=? AND token_hash<>?').bind(me.id,String(body.id),hash),db().prepare('INSERT INTO security_events(id,staff_id,event) VALUES(?,?,?)').bind(id(),me.id,'session_revoke')]);return response({ok:true});}
 if(body.action==='report_preset'){
 const r=reportDefinitions.find(x=>x.id===body.report);if(!r||!allowedReport(me.role,r.group))throw new AppError('Нет доступа.',403);
 const start=date(body.start),end=date(body.end);if(end<start||Date.parse(end)-Date.parse(start)>366*86400000)throw new AppError('Некорректный период.');
 await db().prepare('INSERT INTO report_presets(id,staff_id,report_id,name,parameters) VALUES(?,?,?,?,?)').bind(id(),me.id,r.id,clean(body.name,'Название'),JSON.stringify({start,end})).run();return response({ok:true});}
 if(body.action==='password_change'){const c:any=await db().prepare('SELECT * FROM credentials WHERE staff_id=?').bind(me.id).first();if(!equal(await passwordHash(existingPassword(body.oldPassword),c.salt,c.iterations),c.password_hash))throw new AppError('Неверный текущий пароль.',403);const salt=random(),hash=await passwordHash(password(body.password),salt);await db().batch([db().prepare('UPDATE credentials SET salt=?,password_hash=?,iterations=600000 WHERE staff_id=?').bind(salt,hash,me.id),db().prepare('DELETE FROM sessions WHERE staff_id=?').bind(me.id)]);return response({ok:true,message:'Пароль изменён. Войдите снова.'});}
 if(['service_save','service_order','service_status'].includes(body.action)){
 if(!finance(me.role))throw new AppError('Недостаточно прав.',403);
 let stmt:D1PreparedStatement;
 if(body.action==='service_save'){
 if(!management(me.role)&&me.role!=='accountant')throw new AppError('Недостаточно прав.',403);
 const amount=body.amount;if(!Number.isSafeInteger(amount)||amount<1||amount>100000000)throw new AppError('Некорректная цена.');
 stmt=db().prepare('INSERT INTO services(id,name,category,unit_kopecks,enabled) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,category=excluded.category,unit_kopecks=excluded.unit_kopecks,enabled=excluded.enabled').bind(body.id?String(body.id):id(),clean(body.name,'Название'),choice(body.category,['restaurant','laundry','transfer','other']),amount,body.enabled===false?0:1);
 }else if(body.action==='service_order'){
 if(!operational(me.role))throw new AppError('Недостаточно прав.',403);
 const quantity=body.quantity;if(!Number.isInteger(quantity)||quantity<1||quantity>100)throw new AppError('Количество от 1 до 100.');
 const service:any=await db().prepare('SELECT * FROM services WHERE id=? AND enabled=1').bind(String(body.service)).first();if(!service)throw new AppError('Услуга недоступна.',409);
 stmt=db().prepare('INSERT INTO service_orders(id,stay_id,service_id,description,quantity,unit_kopecks,created_by) VALUES(?,?,?,?,?,?,?)').bind(id(),String(body.stay),service.id,service.name,quantity,service.unit_kopecks,me.id);
 }else{
 if(!operational(me.role))throw new AppError('Недостаточно прав.',403);
 if(!await db().prepare("SELECT id FROM service_orders WHERE id=? AND status='pending'").bind(String(body.id)).first())throw new AppError('Заказ закрыт.',409);
 stmt=db().prepare('UPDATE service_orders SET status=? WHERE id=?').bind(choice(body.status,['completed','cancelled']),String(body.id));
 }
 await db().batch([stmt,db().prepare('INSERT INTO audit(id,actor,action,detail) VALUES(?,?,?,?)').bind(id(),me.id,body.action,'Дополнительные услуги')]);return response({ok:true});
 }
 if(['tariff_set','invoice_create','payment_add'].includes(body.action)){
 if(!finance(me.role))throw new AppError('Недостаточно прав.',403);
 const statements:D1PreparedStatement[]=[];
 const money=(v:unknown)=>{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<1||v>100000000)throw new AppError('Некорректная сумма.');return v;};
 if(body.action==='tariff_set'){
 if(me.role==='admin')throw new AppError('Недостаточно прав.',403);
 statements.push(db().prepare('UPDATE tariffs SET nightly_kopecks=? WHERE category=?').bind(money(body.amount),choice(body.category,['suite','single','double'])));
 }else if(body.action==='invoice_create'){
 const stay:any=await db().prepare("SELECT s.*,t.nightly_kopecks FROM stays s JOIN rooms r ON r.number=s.room JOIN tariffs t ON t.category=r.category WHERE s.id=? AND s.status='completed'").bind(String(body.id)).first();if(!stay)throw new AppError('Завершённое проживание не найдено.',404);
 const nights=Math.max(1,Math.round((Date.parse(stay.checked_out_at.slice(0,10))-Date.parse(stay.start))/86400000));if(nights>3650)throw new AppError('Слишком длительное проживание.');const invoice=id();
 statements.push(db().prepare('INSERT INTO invoices(id,stay_id,created_by) VALUES(?,?,?)').bind(invoice,stay.id,me.id),db().prepare('INSERT INTO invoice_items(id,invoice_id,description,quantity,unit_kopecks) VALUES(?,?,?,?,?)').bind(id(),invoice,'Проживание',nights,stay.nightly_kopecks));
 }else{
 if(!await db().prepare('SELECT id FROM invoices WHERE id=?').bind(String(body.id)).first())throw new AppError('Счёт не найден.',404);
 statements.push(db().prepare('INSERT INTO payments(id,invoice_id,amount_kopecks,method,created_by) VALUES(?,?,?,?,?)').bind(id(),String(body.id),money(body.amount),choice(body.method,['cash','card','transfer']),me.id));
 }
 statements.push(db().prepare('INSERT INTO audit(id,actor,action,detail) VALUES(?,?,?,?)').bind(id(),me.id,body.action,'Финансовая операция'));await db().batch(statements);return response({ok:true});
 }
 if(['repair_create','task_assign','task_done'].includes(body.action)){
 const manager=operational(me.role), action=body.action, kind=choice(body.kind,['cleaning','repair']), table=kind==='cleaning'?'cleaning_tasks':'maintenance_requests', pending=kind==='cleaning'?'pending':'open', role=kind==='cleaning'?'housekeeper':'technician';
 const statements:D1PreparedStatement[]=[];
 if(action==='repair_create'){
 if(!manager||kind!=='repair')throw new AppError('Недостаточно прав.',403);
 const room=Number(body.room);if(!await db().prepare('SELECT number FROM rooms WHERE number=?').bind(room).first())throw new AppError('Номер не найден.');
 statements.push(db().prepare('INSERT INTO maintenance_requests(id,room,description) VALUES(?,?,?)').bind(id(),room,clean(body.description,'Описание',500)));
 }else{
 const task:any=await db().prepare(`SELECT * FROM ${table} WHERE id=? AND status=?`).bind(String(body.id),pending).first();if(!task)throw new AppError('Задание уже изменено.',409);
 if(action==='task_assign'){
 if(!manager)throw new AppError('Недостаточно прав.',403);
 const worker=String(body.assignee);if(!await db().prepare('SELECT id FROM staff WHERE id=? AND role=? AND enabled=1').bind(worker,role).first())throw new AppError('Выберите сотрудника.');
 statements.push(db().prepare(`UPDATE ${table} SET assignee=? WHERE id=? AND status=?`).bind(worker,task.id,pending));
 }else{
 if(!manager&&(me.role!==role||task.assignee!==me.id))throw new AppError('Недостаточно прав.',403);
 statements.push(db().prepare(`UPDATE ${table} SET status='done',completed_at=CURRENT_TIMESTAMP,completed_by=? WHERE id=? AND status=? AND (?=1 OR assignee=?)`).bind(me.id,task.id,pending,manager?1:0,me.id));
 }
 }
 statements.push(db().prepare('INSERT INTO audit(id,actor,action,detail) VALUES(?,?,?,?)').bind(id(),me.id,action,`Обслуживание: ${kind}`));await db().batch(statements);return response({ok:true,message:'Задание обновлено.'});
 }
 if(!operational(me.role))throw new AppError('Недостаточно прав.',403);
 const {action}=body,statements:D1PreparedStatement[]=[];let detail='';
 const guest=async(g:any)=>{if(!g||typeof g!=='object')throw new AppError('Заполните данные гостя.');if(g.id){const existing=await db().prepare('SELECT id FROM guests WHERE id=?').bind(String(g.id)).first();if(!existing)throw new AppError('Карточка гостя не найдена.',404);return String(g.id);}const gid=id(),name=clean(g.name,'ФИО'),gender=choice(g.gender,['male','female']),phone=typeof g.phone==='string'?g.phone.trim():'';if(phone.length>30)throw new AppError('Телефон: не более 30 символов.');statements.push(db().prepare('INSERT INTO guests(id,name,gender,phone) VALUES(?,?,?,?)').bind(gid,name,gender,phone));return gid;};
 if(action==='guest_edit'){const gid=String(body.id),name=clean(body.name,'ФИО'),phone=typeof body.phone==='string'?body.phone.trim():'';if(phone.length>30)throw new AppError('Телефон: не более 30 символов.');if(!await db().prepare('SELECT id FROM guests WHERE id=?').bind(gid).first())throw new AppError('Гость не найден.',404);statements.push(db().prepare('UPDATE guests SET name=?,phone=? WHERE id=?').bind(name,phone,gid));detail='Обновлена карточка гостя';
 }else if(action==='book'||action==='checkin'){
  const room=Number(body.room),r:any=await db().prepare('SELECT * FROM rooms WHERE number=?').bind(room).first();if(!r)throw new AppError('Выберите существующий номер.');
  const start=date(body.start),end=date(body.end);if(start<today()||end<=start||end>'2100-01-01')throw new AppError('Заезд не может быть в прошлом, а выезд должен быть позже заезда.');
  if(action==='checkin'&&start!==today())throw new AppError('Заселение оформляется на сегодня. Для будущего заезда создайте бронь.');
  const purpose=choice(body.purpose,['business','private']);
  if(action==='book'){const people=Number(body.people);if(![1,2].includes(people)||people>r.capacity)throw new AppError('Проверьте количество гостей.');const gid=await guest(body.guest);statements.push(db().prepare('INSERT INTO bookings(id,room,guest_id,people,start,end,purpose,created_by) VALUES(?,?,?,?,?,?,?,?)').bind(id(),room,gid,people,start,end,purpose,me.id));detail=`Бронь · № ${room} · ${start} — ${end}`;}
  else{if(!Array.isArray(body.guests)||body.guests.length<1||body.guests.length>r.capacity)throw new AppError('Проверьте количество гостей.');const group=id(),sharing=body.sharing===true&&r.capacity===2&&body.guests.length===1?1:0;for(const g of body.guests){const gid=await guest(g);statements.push(db().prepare('INSERT INTO stays(id,room,guest_id,group_id,start,end,purpose,sharing,created_by) VALUES(?,?,?,?,?,?,?,?,?)').bind(id(),room,gid,group,start,end,purpose,sharing,me.id));}detail=`Заселение · № ${room} · гостей: ${body.guests.length}`;}
 }else if(action==='cancel'){
  const b:any=await db().prepare("SELECT * FROM bookings WHERE id=? AND status='reserved'").bind(String(body.id)).first();if(!b)throw new AppError('Бронь уже изменена.',409);statements.push(db().prepare("UPDATE bookings SET status='cancelled' WHERE id=? AND status='reserved'").bind(b.id));detail=`Отмена брони · № ${b.room}`;
 }else if(action==='arrive'){
  const b:any=await db().prepare("SELECT b.*,r.capacity FROM bookings b JOIN rooms r ON r.number=b.room WHERE b.id=? AND b.status='reserved'").bind(String(body.id)).first();if(!b)throw new AppError('Бронь уже изменена.',409);if(b.start>today()||b.end<=today())throw new AppError('Заселение доступно в период бронирования, до даты выезда.');
  const group=id();statements.push(db().prepare('INSERT INTO checkin_claims(booking_id,group_id) VALUES(?,?)').bind(b.id,group));const ids=[b.guest_id];if(b.people===2)ids.push(await guest(body.secondGuest));
  statements.push(db().prepare("UPDATE bookings SET status='checked_in' WHERE id=? AND status='reserved'").bind(b.id));
  for(const gid of ids)statements.push(db().prepare('INSERT INTO stays(id,room,guest_id,group_id,booking_id,start,end,purpose,sharing,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id(),b.room,gid,group,b.id,today(),b.end,b.purpose,body.sharing===true&&b.people===1&&b.capacity===2?1:0,me.id));detail=`Заезд по брони · № ${b.room}`;
 }else if(action==='extend'||action==='transfer'){
  const s:any=await db().prepare("SELECT * FROM stays WHERE id=? AND status='active'").bind(String(body.id)).first();if(!s)throw new AppError('Проживание уже завершено.',409);
  if(action==='extend'){
   const end=date(body.end);if(end<=s.end||end<=today()||end>'2100-01-01')throw new AppError('Новая дата выезда должна быть позже прежней и сегодняшней даты.');
   statements.push(db().prepare("UPDATE stays SET end=? WHERE id=? AND status='active' AND end=?").bind(end,s.id,s.end));detail=`Продление · № ${s.room} · до ${end}`;
  }else{
   const room=Number(body.room),r:any=await db().prepare('SELECT * FROM rooms WHERE number=?').bind(room).first();if(!r||room===s.room)throw new AppError('Выберите другой существующий номер.');
   if(s.end<=today())throw new AppError('Сначала продлите проживание.');
   const next=id(),group=id();
   statements.push(db().prepare("UPDATE stays SET status='completed',checked_out_at=CURRENT_TIMESTAMP WHERE id=? AND status='active' AND end=?").bind(s.id,s.end),db().prepare("INSERT INTO stays(id,room,guest_id,group_id,booking_id,start,end,purpose,sharing,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(next,room,s.guest_id,group,s.booking_id,today(),s.end,s.purpose,body.sharing===true&&r.capacity===2?1:0,me.id),db().prepare('INSERT INTO stay_transfers(id,old_stay_id,new_stay_id,actor) VALUES(?,?,?,?)').bind(id(),s.id,next,me.id));detail=`Переселение · № ${s.room} → № ${room}`;
  }
 }else if(action==='checkout'||action==='sharing'){
  const s:any=await db().prepare("SELECT * FROM stays WHERE id=? AND status='active'").bind(String(body.id)).first();if(!s)throw new AppError('Проживание уже завершено.',409);
  if(action==='checkout'){statements.push(db().prepare("UPDATE stays SET status='completed',checked_out_at=CURRENT_TIMESTAMP WHERE id=? AND status='active'").bind(s.id));detail=`Выезд гостя · № ${s.room}`;}
  else{const count:any=await db().prepare("SELECT count(*) AS n FROM stays WHERE room=? AND status='active'").bind(s.room).first(),r:any=await db().prepare('SELECT capacity FROM rooms WHERE number=?').bind(s.room).first();if(count.n!==1||r.capacity!==2)throw new AppError('Разрешение меняется только для одного гостя в двухместном номере.');statements.push(db().prepare('UPDATE stays SET sharing=? WHERE id=?').bind(body.sharing===true?1:0,s.id));detail=`Разрешение на подселение · № ${s.room}`;}
 }else if(['staff_add','staff_toggle','staff_role','staff_reset'].includes(action)){
  if(!management(me.role))throw new AppError('Недостаточно прав.',403);
  if(action==='staff_add'){const name=clean(body.name,'Имя'),email=clean(body.email,'Почта',254).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new AppError('Укажите корректную почту.');const role=choice(body.role,roles.filter(r=>r!=='developer'&&(me.role==='developer'||r!=='manager'))),uid=id(),salt=random(),hash=await passwordHash(password(body.password),salt);statements.push(db().prepare('INSERT INTO staff(id,name,email,role) VALUES(?,?,?,?)').bind(uid,name,email,role),db().prepare('INSERT INTO credentials(staff_id,salt,password_hash,iterations) VALUES(?,?,?,600000)').bind(uid,salt,hash));detail=`Добавлен сотрудник · ${email}`;}
  else{const target:any=await db().prepare('SELECT * FROM staff WHERE id=?').bind(String(body.id)).first();if(!target||target.role==='developer'||target.id===me.id||(me.role==='manager'&&target.role==='manager'))throw new AppError('Эту учётную запись нельзя изменить.');if(action==='staff_toggle')statements.push(db().prepare('UPDATE staff SET enabled=? WHERE id=?').bind(body.enabled===true?1:0,target.id));else if(action==='staff_role')statements.push(db().prepare('UPDATE staff SET role=? WHERE id=?').bind(choice(body.role,roles.filter(r=>r!=='developer'&&(me.role==='developer'||r!=='manager'))),target.id));else{const salt=random(),hash=await passwordHash(password(body.password),salt);statements.push(db().prepare('INSERT INTO credentials(staff_id,salt,password_hash,iterations) VALUES(?,?,?,600000) ON CONFLICT(staff_id) DO UPDATE SET salt=excluded.salt,password_hash=excluded.password_hash,iterations=600000,failed=0,locked_until=0').bind(target.id,salt,hash));}statements.push(db().prepare('DELETE FROM sessions WHERE staff_id=?').bind(target.id));detail=`Изменён доступ · ${target.email}`;}

 }else throw new AppError('Неизвестная операция.');
 statements.push(db().prepare('INSERT INTO audit(id,actor,action,detail) VALUES(?,?,?,?)').bind(id(),me.id,action,detail));await db().batch(statements);return response({ok:true,message:detail});
}catch(e){return fail(e);}}
