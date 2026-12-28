import test from 'node:test';
import assert from 'node:assert/strict';
import {CLIENT,REDIRECT,OWNER,SCOPE,ready,trustedClient,trustedUser,trustedToken,allowedScopes,consentHtml} from '../src/oauth-policy.mjs';
test("only stable official client and redirect",()=>assert.equal((()=>trustedClient(CLIENT,REDIRECT)&&!trustedClient('https://other.invalid/client.json',REDIRECT)&&!trustedClient(CLIENT,REDIRECT+'?next=bad')&&!trustedClient(CLIENT,'https://chatgpt.com.evil.invalid/connector_platform_oauth_redirect'))(),true));
test("owner identity uses immutable ID",()=>assert.equal((()=>trustedUser({id:374907220,login:'renamed'})&&!trustedUser({id:3,login:'NaAgarwal362'})&&!trustedUser(null))(),true));
test("token requires owner, client and scope",()=>assert.equal((()=>{const c={props:{ownerId:OWNER},auth:{clientId:CLIENT,scope:[SCOPE]}};return trustedToken(c)&&!trustedToken({...c,props:{ownerId:'123'}})&&!trustedToken({...c,auth:{...c.auth,scope:[]}})&&!trustedToken({...c,auth:{...c.auth,clientId:'other'}})&&!trustedToken({});})(),true));
test("runtime config fails closed",()=>assert.equal((()=>!ready({})&&!ready({OAUTH_KV:{},GITHUB_CLIENT_ID:'abcdefgh',GITHUB_CLIENT_SECRET:'short'})&&ready({OAUTH_KV:{},GITHUB_CLIENT_ID:'abcdefgh',GITHUB_CLIENT_SECRET:'x'.repeat(30)}))(),true));
test("consent HTML escapes attacker metadata",()=>assert.equal((()=>{const h=consentHtml({clientName:'<script>',clientDomain:'x&y',redirectHost:'<img>'},'"><script>');return !h.includes('<script>')&&!h.includes('<img>')&&h.includes('&#60;script&#62;')&&h.includes('x&#38;y');})(),true));
test("read scope only, optional offline access",()=>assert.equal((()=>allowedScopes([SCOPE,'offline_access'])&&!allowedScopes(['repo'])&&!allowedScopes('mcp:read'))(),true));
