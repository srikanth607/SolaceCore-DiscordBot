import { randomBytes, createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import express from 'express';
import session from 'express-session';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { createClient } from '@supabase/supabase-js';

const app=express();
const env=process.env;
const guildId=env.DISCORD_GUILD_ID||'';
const botToken=env.DISCORD_BOT_TOKEN||'';
const clientId=env.DISCORD_CLIENT_ID||'1587433510317072456';
const clientSecret=env.DISCORD_CLIENT_SECRET||'';
const callbackUrl=env.DISCORD_REDIRECT_URI||'https://solacecore-discord-control.onrender.com/auth/callback';
const supabaseUrl=env.SUPABASE_URL||'';
const supabaseKey=env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY||'';
const supabase=supabaseUrl&&supabaseKey?createClient(supabaseUrl,supabaseKey,{auth:{autoRefreshToken:false,persistSession:false}}):null;
const configured=()=>Boolean(guildId&&botToken&&clientSecret&&env.DASHBOARD_SESSION_SECRET&&supabase);
class EphemeralSessionStore extends session.Store {
 constructor(){super();this.rows=new Map();}
 get(id,cb){const row=this.rows.get(id);if(row&&row.expires>Date.now())return cb(null,row.data);if(row)this.rows.delete(id);cb(null,null);}
 set(id,data,cb){const expires=data.cookie?.expires?new Date(data.cookie.expires).getTime():Date.now()+28800000;this.rows.set(id,{data,expires});cb?.(null);}
 destroy(id,cb){this.rows.delete(id);cb?.(null);}
 touch(id,data,cb){const expires=data.cookie?.expires?new Date(data.cookie.expires).getTime():Date.now()+28800000;const row=this.rows.get(id);if(row)this.rows.set(id,{data,expires});cb?.(null);}
}
class SupabaseSessionStore extends session.Store {
 constructor(db){super();this.db=db;}
 get(id,cb){this.db.from('discord_dashboard_sessions').select('data,expires_at').eq('session_id',id).maybeSingle().then(async({data,error})=>{if(error)return cb(error);if(!data)return cb(null,null);if(new Date(data.expires_at).getTime()<=Date.now()){await this.destroy(id,()=>{});return cb(null,null);}cb(null,data.data);}).catch(cb);}
 set(id,value,cb){const expires=value.cookie?.expires?new Date(value.cookie.expires).toISOString():new Date(Date.now()+28800000).toISOString();this.db.from('discord_dashboard_sessions').upsert({session_id:id,data:JSON.parse(JSON.stringify(value)),expires_at:expires},{onConflict:'session_id'}).then(({error})=>cb?.(error||null)).catch(cb);}
 destroy(id,cb){this.db.from('discord_dashboard_sessions').delete().eq('session_id',id).then(({error})=>cb?.(error||null)).catch(cb);}
 touch(id,value,cb){const expires=value.cookie?.expires?new Date(value.cookie.expires).toISOString():new Date(Date.now()+28800000).toISOString();this.db.from('discord_dashboard_sessions').update({expires_at:expires}).eq('session_id',id).then(({error})=>cb?.(error||null)).catch(cb);}
}
const dashboardSessionStore=supabase?new SupabaseSessionStore(supabase):new EphemeralSessionStore();
app.set('trust proxy',1);
app.use(helmet({contentSecurityPolicy:{directives:{defaultSrc:["'self'"],scriptSrc:["'self'"],styleSrc:["'self'"],imgSrc:["'self'","https://cdn.discordapp.com"],connectSrc:["'self'"],objectSrc:["'none'"],baseUri:["'self'"],frameAncestors:["'none'"]}}}));
app.use(express.json({limit:'32kb'}));
app.use(session({name:'solace_dc_sid',secret:env.DASHBOARD_SESSION_SECRET||randomBytes(48).toString('hex'),store:dashboardSessionStore,resave:false,saveUninitialized:false,cookie:{httpOnly:true,secure:true,sameSite:'lax',maxAge:1000*60*60*8}}));
app.use('/auth',rateLimit({windowMs:60000,limit:20,standardHeaders:true,legacyHeaders:false}));
app.use('/api',rateLimit({windowMs:60000,limit:90,standardHeaders:true,legacyHeaders:false}));
app.use(express.static('public',{index:false,fallthrough:true}));
const discord=async(path,options={})=>{if(!botToken)throw new Error('DISCORD_BOT_TOKEN is not configured');const r=await fetch('https://discord.com/api/v10'+path,{...options,headers:{Authorization:'Bot '+botToken,'Content-Type':'application/json',...(options.headers||{})}});const body=await r.json().catch(()=>({}));if(!r.ok)throw new Error(body.message||'Discord API request failed');return body;};
const safe=(v,n=500)=>String(v??'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n);

let eventDeletionPollRunning=false;
async function processEventDeletionQueue(){
 if(!supabase||!botToken||eventDeletionPollRunning)return;
 eventDeletionPollRunning=true;
 try{
  const {data:jobs,error}=await supabase.from('event_deletion_queue').select('id,discord_channel_ids,discord_message_refs').is('processed_at',null).order('created_at',{ascending:true}).limit(10);
  if(error)throw error;
  for(const job of jobs||[]){
   let complete=true;
   for(const ref of Array.isArray(job.discord_message_refs)?job.discord_message_refs:[]){
    try{await discord('/channels/'+encodeURIComponent(String(ref.channel_id))+'/messages/'+encodeURIComponent(String(ref.message_id)),{method:'DELETE'});}
    catch(error){if(!/unknown message|unknown channel/i.test(error.message)){complete=false;console.error('[Discord deletion] message cleanup failed:',error.message);}}
   }
   for(const channelId of Array.isArray(job.discord_channel_ids)?job.discord_channel_ids:[]){
    try{await discord('/channels/'+encodeURIComponent(String(channelId)),{method:'DELETE'});}
    catch(error){if(!/unknown channel/i.test(error.message)){complete=false;console.error('[Discord deletion] channel cleanup failed:',error.message);}}
   }
   if(complete){
    const {error:doneError}=await supabase.from('event_deletion_queue').update({processed_at:new Date().toISOString()}).eq('id',job.id);
    if(doneError)throw doneError;
   }
  }
 }finally{eventDeletionPollRunning=false;}
}

let eventMirrorRunning=false;
let eventChannelCache={id:null,checkedAt:0};
async function resolveEventChannel(){
 if(env.DISCORD_EVENT_CHANNEL_ID)return env.DISCORD_EVENT_CHANNEL_ID;
 if(eventChannelCache.checkedAt>Date.now()-60000)return eventChannelCache.id;
 const channels=await discord('/guilds/'+guildId+'/channels');
 const textChannels=channels.filter(x=>x.type===0||x.type===5);
 const channel=textChannels.find(x=>String(x.name).toLowerCase()==='events')
   ||textChannels.find(x=>String(x.name).toLowerCase().includes('event'));
 eventChannelCache={id:channel?.id||null,checkedAt:Date.now()};
 if(!eventChannelCache.id)console.warn('[Discord event mirror] No #events channel found; create it with /setup or set DISCORD_EVENT_CHANNEL_ID.');
 return eventChannelCache.id;
}
async function processEventMirror(){
 if(!supabase||!botToken||!guildId||eventMirrorRunning)return;
 eventMirrorRunning=true;
 try{
  const channelId=await resolveEventChannel();
  if(!channelId)return;
  const {data:events,error}=await supabase.from('server_events').select('id,title,description,category,status,starts_at,ends_at,location,host_name,teams_enabled,registration_required,capacity,featured,postponed_until').order('starts_at',{ascending:true,nullsFirst:false}).limit(1000);
  if(error)throw error;
  for(const event of events||[]){
   const status=String(event.status||'SCHEDULED').toUpperCase();
   if(status==='CANCELLED'||status==='CANCELED')continue;
   const start=event.postponed_until||event.starts_at;
   const startMs=start?new Date(start).getTime():null;
   const endMs=event.ends_at?new Date(event.ends_at).getTime():null;
   const ended=['COMPLETED','ENDED','FINISHED'].includes(status)||(endMs&&endMs<=Date.now());
   const live=!ended&&(status==='LIVE'||(startMs&&startMs<=Date.now()));
   const embed={
    title:safe(event.title,256)||'SolaceCore Event',
    description:(safe(event.description,3500)||'Event details on the SolaceCore website.')+'\n\n[View SolaceCore events]('+((env.SOLACE_WEBSITE_URL||'https://solacecore.onrender.com').replace(/\/$/,''))+'/#events)',
    color:ended?0x788797:live?0x39c987:0x67d5ff,
    fields:[
     {name:'Status',value:ended?'COMPLETED':live?'LIVE':'SCHEDULED',inline:true},
     {name:'Category',value:safe(event.category||'COMMUNITY',60),inline:true},
     {name:'Teams',value:event.teams_enabled?'Enabled':'Disabled',inline:true},
     {name:'Registration',value:event.registration_required?'Required':'Open',inline:true},
     ...(start?[{name:'Starts',value:'<t:'+Math.floor(new Date(start).getTime()/1000)+':F>',inline:true}]:[]),
     ...(event.ends_at?[{name:'Ends',value:'<t:'+Math.floor(new Date(event.ends_at).getTime()/1000)+':F>',inline:true}]:[]),
     ...(event.host_name?[{name:'Host',value:safe(event.host_name,200),inline:true}]:[]),
     ...(event.location?[{name:'Location',value:safe(event.location,200),inline:true}]:[])
    ],
    footer:{text:'SolaceCore • One Community. One Experience.'},
    timestamp:new Date().toISOString()
   };
   const hash=createHash('sha256').update(JSON.stringify({event,live,ended,channelId})).digest('hex');
   const {data:old,error:oldError}=await supabase.from('discord_event_messages').select('discord_channel_id,discord_message_id,content_hash').eq('event_id',event.id).maybeSingle();
   if(oldError)throw oldError;
   if(old?.content_hash===hash&&old.discord_channel_id===channelId)continue;
   let messageId=old?.discord_message_id;
   if(messageId&&old.discord_channel_id===channelId){
    try{await discord('/channels/'+channelId+'/messages/'+messageId,{method:'PATCH',body:JSON.stringify({embeds:[embed],content:live?'🟢 Event is live':ended?'🏁 Event completed':'📢 New / updated SolaceCore event',allowed_mentions:{parse:[]}})});}
    catch(error){if(!/unknown message/i.test(error.message))throw error;messageId=null;}
   }else messageId=null;
   if(!messageId){
    const created=await discord('/channels/'+channelId+'/messages',{method:'POST',body:JSON.stringify({embeds:[embed],content:live?'🟢 Event is live':ended?'🏁 Event completed':'📢 New SolaceCore event',allowed_mentions:{parse:[]}})});
    messageId=created.id;
   }
   if(messageId){
    const {error:saveError}=await supabase.from('discord_event_messages').upsert({event_id:event.id,discord_channel_id:channelId,discord_message_id:messageId,content_hash:hash,last_status:status,updated_at:new Date().toISOString()},{onConflict:'event_id'});
    if(saveError)throw saveError;
   }
  }
 }catch(error){console.error('[Discord event mirror]',error.message);}
 finally{eventMirrorRunning=false;}
}

async function removeLegacyEventTeamsCommand(){
 try{
  const commands=await discord('/applications/'+clientId+'/guilds/'+guildId+'/commands');
  const legacy=(commands||[]).find(command=>command.name==='event-teams');
  if(legacy){
   await discord('/applications/'+clientId+'/guilds/'+guildId+'/commands/'+legacy.id,{method:'DELETE'});
   console.log('[Discord Control] Removed duplicate /event-teams command; manage teams on the SolaceCore website.');
  }
 }catch(error){console.error('[Discord Control] Could not remove legacy /event-teams command:',error.message);}
}
async function staffCheck(accessToken){
 const [user,roles]=await Promise.all([
  fetch('https://discord.com/api/users/@me',{headers:{Authorization:'Bearer '+accessToken}}).then(r=>r.json()),
  discord('/guilds/'+guildId+'/roles').catch(()=>[])
 ]);
 if(!user.id)return null;
 const guildMember=await discord('/guilds/'+guildId+'/members/'+user.id).catch(()=>null);
 if(!guildMember)return null;
 const byId=new Map(roles.map(r=>[r.id,r]));
 const authorized=(guildMember.roles||[]).some(id=>{const p=BigInt(byId.get(id)?.permissions||'0');return (p&(1n<<3n))!==0n||(p&(1n<<5n))!==0n||(p&(1n<<28n))!==0n;});
 return authorized?{id:user.id,username:user.username,global_name:user.global_name||user.username,avatar:user.avatar? 'https://cdn.discordapp.com/avatars/'+user.id+'/'+user.avatar+'.png':null}:null;
}
function requireStaff(req,res,next){if(!req.session.staff)return res.status(401).json({error:'Sign in with an authorized Discord staff account.'});next();}
function requireConfig(req,res,next){if(!configured())return res.status(503).json({error:'Dashboard setup is incomplete. Configure Discord OAuth, bot, Supabase and session environment variables in Render.'});next();}
app.get('/healthz',(req,res)=>res.json({ok:true,app:'SolaceCore Discord Control',authConfigured:Boolean(clientSecret&&env.DASHBOARD_SESSION_SECRET),backendConfigured:Boolean(guildId&&botToken&&supabase)}));
app.get('/api/health',requireStaff,async(req,res)=>{
 try{
  const {data,error}=await supabase.from('discord_bot_heartbeat').select('bot_user,bot_version,status,last_seen_at,updated_at').eq('guild_id',guildId).maybeSingle();
  if(error)throw error;
  const seenAt=data?.last_seen_at?new Date(data.last_seen_at).getTime():0;
  const ageSeconds=seenAt?Math.max(0,Math.floor((Date.now()-seenAt)/1000)):null;
  const botOnline=Boolean(data&&String(data.status).toUpperCase()==='ONLINE'&&ageSeconds!==null&&ageSeconds<=90);
  res.json({ok:Boolean(supabase&&data),dashboard:'ONLINE',database:'CONNECTED',bot:botOnline?'ONLINE':'OFFLINE',botUser:data?.bot_user||null,botVersion:data?.bot_version||null,lastHeartbeat:data?.last_seen_at||null,heartbeatAgeSeconds:ageSeconds,checkedAt:new Date().toISOString()});
 }catch(error){res.status(503).json({ok:false,dashboard:'ONLINE',database:'ERROR',bot:'UNKNOWN',error:safe(error.message,180),checkedAt:new Date().toISOString()});}
});
app.get('/api/config',(req,res)=>{const missing=[];for(const k of ['DISCORD_GUILD_ID','DISCORD_BOT_TOKEN','DISCORD_CLIENT_SECRET','DASHBOARD_SESSION_SECRET','SUPABASE_URL','SUPABASE_SECRET_KEY'])if(!env[k]&&!(k==='SUPABASE_SECRET_KEY'&&env.SUPABASE_SERVICE_ROLE_KEY))missing.push(k);res.json({configured:missing.length===0,missing});});
app.get('/',(req,res)=>res.sendFile(process.cwd()+'/public/index.html'));
app.get('/dashboard',(req,res)=>res.sendFile(process.cwd()+'/public/dashboard.html'));
app.get('/auth/login',requireConfig,(req,res)=>{const state=cryptoRandom();req.session.oauthState=state;const u=new URL('https://discord.com/oauth2/authorize');u.searchParams.set('client_id',clientId);u.searchParams.set('redirect_uri',callbackUrl);u.searchParams.set('response_type','code');u.searchParams.set('scope','identify');u.searchParams.set('state',state);res.redirect(u.toString());});
app.get('/auth/callback',requireConfig,async(req,res)=>{try{if(!req.query.code||!req.query.state||req.query.state!==req.session.oauthState)return res.status(400).send('Invalid sign-in state. Return to dashboard and try again.');delete req.session.oauthState;const form=new URLSearchParams({client_id:clientId,client_secret:clientSecret,grant_type:'authorization_code',code:String(req.query.code),redirect_uri:callbackUrl});const tokenRes=await fetch('https://discord.com/api/oauth2/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:form});const token=await tokenRes.json();if(!token.access_token)throw new Error('Discord sign-in could not be completed');const staff=await staffCheck(token.access_token);if(!staff)return res.status(403).send('This Discord account does not have an authorized staff role in the SolaceCore server.');req.session.staff=staff;res.redirect('/');}catch(e){res.status(400).send(safe(e.message));}});
app.post('/auth/logout',(req,res)=>req.session.destroy(()=>res.json({ok:true})));
app.get('/api/me',requireStaff,(req,res)=>res.json({staff:req.session.staff}));
app.get('/api/overview',requireStaff,async(req,res)=>{try{const [events,applications,tickets,moderation,heartbeat]=await Promise.all([
 supabase.from('server_events').select('id,title,status,starts_at,teams_enabled,registration_required').order('starts_at',{ascending:true}).limit(30),
 supabase.from('discord_staff_applications').select('id,discord_user_id,position,status,created_at').eq('guild_id',guildId).order('created_at',{ascending:false}).limit(20),
 supabase.from('discord_tickets').select('id,opener_user_id,channel_id,status,category,created_at').eq('guild_id',guildId).order('created_at',{ascending:false}).limit(20),
 supabase.from('discord_moderation_logs').select('*').eq('guild_id',guildId).order('created_at',{ascending:false}).limit(20),
 supabase.from('discord_bot_heartbeat').select('status,bot_user,last_seen_at').eq('guild_id',guildId).maybeSingle()
 ]);res.json({events:events.data||[],applications:applications.data||[],tickets:tickets.data||[],moderation:moderation.data||[],heartbeat:heartbeat.data||{status:'OFFLINE'},warnings:[events,applications,tickets,moderation,heartbeat].filter(x=>x.error).map(x=>x.error.message)});}catch(e){res.status(500).json({error:safe(e.message)});}});

app.get('/api/server',requireStaff,async(req,res)=>{try{const [guild,channels,roles]=await Promise.all([discord('/guilds/'+guildId+'?with_counts=true'),discord('/guilds/'+guildId+'/channels'),discord('/guilds/'+guildId+'/roles')]);res.json({guild:{id:guild.id,name:guild.name,icon:guild.icon? 'https://cdn.discordapp.com/icons/'+guild.id+'/'+guild.icon+'.png':null,member_count:guild.approximate_member_count||guild.member_count||null,presence_count:guild.approximate_presence_count||null,verification_level:guild.verification_level},channels:channels.filter(x=>x.type===0||x.type===5).map(x=>({id:x.id,name:x.name,type:x.type})),roles:roles.map(x=>({id:x.id,name:x.name,color:x.color,position:x.position})).sort((a,b)=>b.position-a.position)});}catch(e){res.status(502).json({error:safe(e.message)});}});
app.get('/api/channels',requireStaff,async(req,res)=>{try{const channels=await discord('/guilds/'+guildId+'/channels');res.json({channels:channels.filter(x=>x.type===0||x.type===5).map(x=>({id:x.id,name:x.name,type:x.type}))});}catch(e){res.status(502).json({error:safe(e.message)});}});
app.post('/api/announce',requireStaff,async(req,res)=>{try{const channel=safe(req.body.channel_id,24),message=safe(req.body.message,1800);if(!/^\d{15,22}$/.test(channel)||message.length<1)throw new Error('Enter a valid channel ID and announcement.');await discord('/channels/'+channel+'/messages',{method:'POST',body:JSON.stringify({content:message,allowed_mentions:{parse:[]}})});res.json({ok:true});}catch(e){res.status(400).json({error:safe(e.message)});}});
app.post('/api/moderation',requireStaff,async(req,res)=>{try{const user=safe(req.body.user_id,24),action=safe(req.body.action,12),reason=safe(req.body.reason,400)||'SolaceCore staff action';if(!/^\d{15,22}$/.test(user))throw new Error('Enter a valid Discord user ID.');if(action==='timeout'){const mins=Math.max(1,Math.min(40320,Number(req.body.minutes)||10));await discord('/guilds/'+guildId+'/members/'+user,{method:'PATCH',body:JSON.stringify({communication_disabled_until:new Date(Date.now()+mins*60000).toISOString()}),headers:{'X-Audit-Log-Reason':encodeURIComponent(reason)}});}else if(action==='kick'){await discord('/guilds/'+guildId+'/members/'+user,{method:'DELETE',headers:{'X-Audit-Log-Reason':encodeURIComponent(reason)}});}else if(action==='ban'){await discord('/guilds/'+guildId+'/bans/'+user,{method:'PUT',body:JSON.stringify({delete_message_seconds:0}),headers:{'X-Audit-Log-Reason':encodeURIComponent(reason)}});}else throw new Error('Unsupported moderation action.');await supabase.from('discord_moderation_logs').insert({guild_id:guildId,target_user_id:user,moderator_user_id:req.session.staff.id,moderator_tag:req.session.staff.username,action:action.toUpperCase(),reason,duration_seconds:action==='timeout'?Math.max(1,Math.min(40320,Number(req.body.minutes)||10))*60:null});await supabase.from('discord_dashboard_audit').insert({guild_id:guildId,actor_user_id:req.session.staff.id,action:'MOD_'+action.toUpperCase(),target_type:'discord_user',target_id:user,details:{reason}});res.json({ok:true});}catch(e){res.status(400).json({error:safe(e.message)});}});

app.get('/api/operations',requireStaff,async(req,res)=>{try{
 const [tickets,suggestions,polls,cases,feedback,giveaways]=await Promise.all([
  supabase.from('discord_tickets').select('id,status,priority,claimed_by,created_at,closed_at').eq('guild_id',guildId).order('created_at',{ascending:false}).limit(500),
  supabase.from('discord_suggestions').select('id,discord_user_id,idea,status,created_at').eq('guild_id',guildId).order('created_at',{ascending:false}).limit(40),
  supabase.from('discord_polls').select('id,question,status,ends_at').eq('guild_id',guildId).order('created_at',{ascending:false}).limit(20),
  supabase.from('discord_member_case_notes').select('id,discord_user_id,author_user_id,note,created_at').eq('guild_id',guildId).order('created_at',{ascending:false}).limit(30),
  supabase.from('discord_ticket_feedback').select('rating').eq('guild_id',guildId).limit(500),
  supabase.from('discord_giveaways').select('id,prize,winner_count,ends_at,status,created_at').eq('guild_id',guildId).order('created_at',{ascending:false}).limit(30)
 ]);
 const all=[tickets,suggestions,polls,cases,feedback];
 res.json({tickets:tickets.data||[],suggestions:suggestions.data||[],polls:polls.data||[],caseNotes:cases.data||[],feedback:feedback.data||[],giveaways:giveaways.data||[],warnings:[...all,giveaways].filter(x=>x.error).map(x=>x.error.message)});
}catch(e){res.status(500).json({error:safe(e.message)});}});
app.post('/api/giveaway-end',requireStaff,async(req,res)=>{try{
 const id=safe(req.body.id,40);
 if(!/^[0-9a-f-]{36}$/i.test(id))throw new Error('Invalid giveaway ID.');
 const {data,error}=await supabase.from('discord_giveaways').update({ends_at:new Date().toISOString()}).eq('id',id).eq('guild_id',guildId).eq('status','OPEN').select('id').maybeSingle();
 if(error)throw error;if(!data)throw new Error('Giveaway is already closed or was not found.');
 res.json({ok:true});
}catch(e){res.status(400).json({error:safe(e.message)});}});
app.post('/api/suggestion-review',requireStaff,async(req,res)=>{try{
 const id=safe(req.body.id,40),decision=safe(req.body.decision,12).toUpperCase();
 if(!/^[0-9a-f-]{36}$/i.test(id)||!['APPROVED','DECLINED'].includes(decision))throw new Error('Invalid suggestion review.');
 const {data:s,error}=await supabase.from('discord_suggestions').update({status:decision,reviewed_by:req.session.staff.id,reviewed_at:new Date().toISOString()}).eq('id',id).eq('guild_id',guildId).eq('status','PENDING').select('idea,discord_user_id,channel_id,message_id').maybeSingle();
 if(error)throw error;if(!s)throw new Error('Suggestion was already reviewed.');
 if(s.channel_id&&s.message_id){const statusEmbed={title:'💡 Community Suggestion',description:safe(s.idea,1500)+'\\n\\n**Status:** '+decision+' by <@'+req.session.staff.id+'>',color:decision==='APPROVED'?0x39c987:0x788797};await discord('/channels/'+s.channel_id+'/messages/'+s.message_id,{method:'PATCH',body:JSON.stringify({embeds:[statusEmbed],components:[]})}).catch(()=>{});}
 res.json({ok:true});
}catch(e){res.status(400).json({error:safe(e.message)});}});

app.use((err,req,res,next)=>{console.error('[Discord dashboard]',err);res.status(500).json({error:'Unexpected dashboard error.'});});
function cryptoRandom(){return randomBytes(24).toString('hex');}
const port=Number(env.PORT||10000);app.listen(port,'0.0.0.0',()=>console.log('[SolaceCore Discord Control] listening on '+port));
processEventDeletionQueue().catch(error=>console.error('[Discord deletion] queue poll failed:',error.message));
setInterval(()=>processEventDeletionQueue().catch(error=>console.error('[Discord deletion] queue poll failed:',error.message)),15000);
processEventMirror().catch(error=>console.error('[Discord event mirror] initial sync failed:',error.message));
setInterval(()=>processEventMirror().catch(error=>console.error('[Discord event mirror] sync failed:',error.message)),15000);
removeLegacyEventTeamsCommand();


// Run the Discord Gateway bot alongside the dashboard in this same Render service.
// This avoids a separately billed background-worker service.
let botProcess=null;
let botRestartTimer=null;
let shuttingDown=false;
function startGatewayBot(){
 if(shuttingDown||!botToken||!guildId||!supabaseUrl||!supabaseKey){
  console.warn('[SolaceCore Discord] Gateway bot not started: required Discord/Supabase settings are missing.');
  return;
 }
 botProcess=spawn(process.execPath,['index.js'],{cwd:process.cwd(),env,stdio:'inherit'});
 botProcess.on('error',error=>console.error('[SolaceCore Discord] Gateway process error:',error.message));
 botProcess.on('exit',(code,signal)=>{
  botProcess=null;
  if(shuttingDown)return;
  console.error('[SolaceCore Discord] Gateway process exited (code='+code+', signal='+signal+'); restarting in 5 seconds.');
  botRestartTimer=setTimeout(startGatewayBot,5000);
 });
 console.log('[SolaceCore Discord] Started Discord Gateway bot process.');
}
startGatewayBot();
async function stopGatewayBot(){
 shuttingDown=true;
 if(botRestartTimer)clearTimeout(botRestartTimer);
 if(botProcess){
  const child=botProcess;
  botProcess=null;
  child.kill('SIGTERM');
  await new Promise(resolve=>{
   const timeout=setTimeout(()=>{try{child.kill('SIGKILL');}catch{}resolve();},8000);
   child.once('exit',()=>{clearTimeout(timeout);resolve();});
  });
 }
}
process.once('SIGTERM',()=>stopGatewayBot().finally(()=>process.exit(0)));
process.once('SIGINT',()=>stopGatewayBot().finally(()=>process.exit(0)));
