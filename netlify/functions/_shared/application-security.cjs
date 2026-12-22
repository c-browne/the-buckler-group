// Shared by the public configuration endpoint and the private submission handler.
// Never expose the secret, verification token, form values or client IP in logs.
const { isIP } = require('node:net');
const TURNSTILE_ACTION = 'strategic_session_application';
function readEnv(name) {
  return globalThis.Netlify?.env?.get(name) ?? process.env[name];
}
function allowedHostnames() {
  const hosts=new Set(['thebucklergroup.com','www.thebucklergroup.com','the-buckler-group.netlify.app']);
  const origins=[readEnv('TBG_REGISTRATION_ORIGIN'),readEnv('URL')];
  if(['deploy-preview','branch-deploy'].includes(readEnv('CONTEXT')))origins.push(readEnv('DEPLOY_PRIME_URL'));
  for(const origin of origins){try{const url=new URL(origin);if(url.protocol==='https:')hosts.add(url.hostname.toLowerCase());}catch{}}
  return hosts;
}
function productionTestKey(value) {
  return readEnv('CONTEXT')==='production' && /^[123]x00000000000000000000/.test(String(value||''));
}
async function verifyApplicationChallenge(data,clientIp) {
  const secret=readEnv('TURNSTILE_SECRET_KEY');
  if(!secret||productionTestKey(secret))return {statusCode:503,error:'Security verification is temporarily unavailable. Please try again later or contact TBG.'};
  const token=data['cf-turnstile-response'];
  if(typeof token!=='string'||!token.trim()||token.length>2048)return {statusCode:400,error:'Complete the security verification before submitting.'};
  const body=new URLSearchParams({secret,response:token.trim()});
  if(typeof clientIp==='string'&&isIP(clientIp))body.set('remoteip',clientIp);
  try{
    const result=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
      method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body,
      signal:AbortSignal.timeout(6000)
    });
    if(!result.ok)return {statusCode:503,error:'Security verification is temporarily unavailable. Please retry the security check.'};
    const check=await result.json();
    if(check.success!==true||check.action!==TURNSTILE_ACTION||!allowedHostnames().has(String(check.hostname||'').toLowerCase())){
      return {statusCode:403,error:'Security verification could not be confirmed. Please retry the security check, or refresh the page if it was opened before our security update.'};
    }
    return null;
  }catch{
    return {statusCode:503,error:'Security verification is temporarily unavailable. Please retry the security check.'};
  }
}
module.exports={TURNSTILE_ACTION,readEnv,productionTestKey,allowedHostnames,verifyApplicationChallenge};
