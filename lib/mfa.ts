const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(bytes:Uint8Array){let out='',bits=0,v=0;for(const b of bytes){v=(v<<8)|b;bits+=8;while(bits>=5){out+=alphabet[(v>>>(bits-=5))&31];}}if(bits)out+=alphabet[(v<<(5-bits))&31];return out;}
export function decode(s:string){let v=0,bits=0;const out:number[]=[];for(const c of s){const n=alphabet.indexOf(c);if(n<0)throw Error('Invalid secret');v=(v<<5)|n;bits+=5;if(bits>=8)out.push((v>>>(bits-=8))&255);}return new Uint8Array(out);}
export async function totp(secret:string,step:number){const key=await crypto.subtle.importKey('raw',decode(secret),{name:'HMAC',hash:'SHA-1'},false,['sign']);const counter=new ArrayBuffer(8);new DataView(counter).setBigUint64(0,BigInt(step));const h=new Uint8Array(await crypto.subtle.sign('HMAC',key,counter));const i=h[h.length-1]&15;return String((new DataView(h.buffer).getUint32(i)&0x7fffffff)%1000000).padStart(6,'0');}
export async function matchingStep(secret:string,code:string,now=Date.now()){if(!/^\d{6}$/.test(code))return null;const step=Math.floor(now/30000);for(const n of [step,step-1,step+1])if(n>=0&&await totp(secret,n)===code)return n;return null;}

// AES-GCM with a unique random IV and account-bound associated data.
const hex=(b:Uint8Array)=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
function unhex(s:string){if(!/^(?:[0-9a-f]{2})+$/.test(s))throw Error('Invalid hex');return Uint8Array.from(s.match(/../g)!,x=>parseInt(x,16));}
async function encryptionKey(key:string){if(!/^[0-9a-f]{64}$/.test(key))throw Error('HOTEL_MFA_KEY must contain 64 lowercase hex characters');return crypto.subtle.importKey('raw',unhex(key),'AES-GCM',false,['encrypt','decrypt']);}
export async function seal(secret:string,key:string,staff:string){const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(staff)},await encryptionKey(key),new TextEncoder().encode(secret));return 'v1:'+hex(iv)+':'+hex(new Uint8Array(data));}
export async function openSecret(value:string,key:string,staff:string){const [version,iv,data]=value.split(':');if(version!=='v1'||!iv||!data)throw Error('Invalid encrypted secret');return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(iv),additionalData:new TextEncoder().encode(staff)},await encryptionKey(key),unhex(data)));}
