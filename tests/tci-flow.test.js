const test=require('node:test');
const assert=require('node:assert/strict');
const {createHmac}=require('node:crypto');
const SESSION='Turks and Caicos Islands';
process.env.TCI_ZOOM_MEETING_ID='12345678901';
process.env.TCI_ZOOM_PASSCODE='test-only';
process.env.TBG_REGISTRATION_SIGNING_SECRET='local-test-secret';
const access=require('../netlify/functions/tci-access').handler;
const verify=require('../netlify/functions/tci-verify').handler;
const {existsSync,readFileSync}=require('node:fs');
const {join}=require('node:path');
function token(payload){const body=Buffer.from(JSON.stringify(payload)).toString('base64url');return body+'.'+createHmac('sha256',process.env.TBG_REGISTRATION_SIGNING_SECRET).update('tbg-tci-v1.'+body).digest('base64url');}
test('anonymous and forged access cannot reveal meeting credentials',async()=>{
 assert.equal((await access({httpMethod:'GET',headers:{}})).statusCode,403);
 assert.equal((await access({httpMethod:'GET',headers:{cookie:'tbg_tci_access=forged.signature'}})).statusCode,403);
});
test('verified link grants protected access and expired links are rejected',async()=>{
 const valid=token({session:SESSION,email:'test@example.com',exp:Date.now()+60000});
 const result=await verify({httpMethod:'GET',rawQuery:'token='+valid});
 assert.equal(result.statusCode,302);assert.match(result.headers['Set-Cookie'],/Secure; HttpOnly; SameSite=Lax/);
 const cookie=result.headers['Set-Cookie'].split(';')[0];
 const granted=await access({httpMethod:'GET',headers:{cookie}});
 assert.equal(granted.statusCode,200);assert.equal(JSON.parse(granted.body).authorized,true);
 assert.equal((await verify({httpMethod:'GET',rawQuery:'token='+token({session:SESSION,exp:Date.now()-1})})).statusCode,403);
});
test('October approval function cannot run by schedule or HTTP',()=>{
 assert.equal(existsSync(join(__dirname,'../netlify/functions/tci-approval-dispatch.js')),false);
 assert.doesNotMatch(readFileSync(join(__dirname,'../netlify.toml'),'utf8'),/tci-approval-dispatch/);
});
