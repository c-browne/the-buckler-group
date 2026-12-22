import application from './_shared/application-handler.cjs';

// Platform-level limiting runs before function execution and upstream API calls.
// Retain the existing public URL so current links and form actions keep working.
export const config={
  path:'/.netlify/functions/airtable',
  rateLimit:{action:'rate_limit',aggregateBy:['ip','domain'],windowLimit:30,windowSize:60}
};

export default async function(request,context={}){
  const headers=Object.fromEntries(request.headers);
  headers.host=new URL(request.url).host;
  // Only the trusted Netlify context supplies an IP to the verifier, never a
  // caller-controlled forwarded-for header.
  delete headers['x-nf-client-connection-ip'];
  if(context.ip)headers['x-nf-client-connection-ip']=context.ip;
  const size=Number(request.headers.get('content-length'));
  if(Number.isFinite(size)&&size>30000){
    return Response.json({error:'Form submission is too large.'},{status:413,headers:{'Cache-Control':'no-store'}});
  }
  const event={httpMethod:request.method,headers,body:request.body?await request.text():'',isBase64Encoded:false};
  const result=await application.handler(event);
  return new Response(result.body,{status:result.statusCode,headers:result.headers});
}
