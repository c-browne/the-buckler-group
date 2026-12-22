import security from './_shared/application-security.cjs';

export default async function(request){
  if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
  const siteKey=security.readEnv('TURNSTILE_SITE_KEY');
  const secret=security.readEnv('TURNSTILE_SECRET_KEY');
  const available=siteKey&&secret&&!security.productionTestKey(siteKey)&&!security.productionTestKey(secret);
  const body=available?{siteKey,action:security.TURNSTILE_ACTION}:{error:'Security verification is temporarily unavailable.'};
  return new Response(request.method==='HEAD'?null:JSON.stringify(body),{
    status:available?200:503,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}
  });
}
