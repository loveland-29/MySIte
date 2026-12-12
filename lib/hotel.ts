export type Room={dirty?:number;repair?:number;number:number;floor:number;category:string;capacity:number;room_count:number};
export type Guest={id:string;name:string;gender:string;phone:string};
export type Stay={bed_position?:number|null;id:string;room:number;guest_id:string;group_id:string;start:string;end:string;purpose:string;sharing:number;status:string};
export type Booking={id:string;room:number;guest_id:string;people:number;start:string;end:string;purpose:string;status:string};
export type HotelData={me:{id:string;name:string;email:string;role:string};today:string;rooms:Room[];guests:Guest[];stays:Stay[];bookings:Booking[];staff:any[];audit:any[]};
export const labels:Record<string,string>={dirty:'Требуется уборка',repair:'На ремонте',suite:'Люкс',single:'Одноместный',double:'Двухместный',business:'Командировка',private:'Частный приезд',male:'Мужчина',female:'Женщина',reserved:'Забронирован',cancelled:'Отменена',checked_in:'Заселён',active:'Проживает',completed:'Выехал',free:'Свободен',occupied:'Занят',booked:'Забронирован',developer:'Разработчик',admin:'Администратор',manager:'Управляющий',housekeeper:'Горничная',technician:'Техник',accountant:'Бухгалтер'};
export const nextDay=(d:string)=>new Date(Date.parse(d)+86400000).toISOString().slice(0,10);
export const fmt=(d:string)=>new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short'}).format(new Date(d+'T12:00:00'));
export const range=(a:string,b:string)=>`${fmt(a)} — ${fmt(b)}`;
export const initials=(s:string)=>s.split(' ').slice(0,2).map(x=>x[0]).join('').toUpperCase();
export const fullDate=(d:string)=>new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric'}).format(new Date(d+'T12:00:00'));
export function roomInfo(data:HotelData,r:Room,start:string,end:string){
 const stays=data.stays.filter(s=>s.status==='active'&&s.room===r.number&&s.start<end&&(s.end>data.today?s.end:nextDay(data.today))>start);
 const bookings=data.bookings.filter(b=>b.status==='reserved'&&b.room===r.number&&b.start<end&&b.end>start);
 return {stays,bookings,state:r.repair?'repair':stays.length?'occupied':r.dirty?'dirty':bookings.length?'booked':'free',sharing:r.capacity===2&&stays.length===1&&!!stays[0].sharing&&!bookings.length};
}
export function exportCSV(name:string,rows:(string|number)[][]){const esc=(x:string|number)=>{let v=String(x);if(/^[=+@\-\t\r]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"';};const blob=new Blob(['\ufeff'+rows.map(r=>r.map(esc).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}

export function plural(n:number,forms:[string,string,string]){const v=Math.abs(n)%100;if(v>=11&&v<=19)return forms[2];const last=v%10;return last===1?forms[0]:last>=2&&last<=4?forms[1]:forms[2];}
