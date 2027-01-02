import { SlashCommandBuilder, REST, Routes, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits } from 'discord.js';

const clean=(v,n=900)=>String(v??'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n);
const inviteUrl=value=>{
  try {
    const u=new URL(String(value||'')),host=u.hostname.toLowerCase().replace(/^www\./,'');
    const p=u.pathname.split('/').filter(Boolean);
    const code=host==='discord.gg'&&p.length===1?p[0]:(['discord.com','discordapp.com'].includes(host)&&p.length===2&&p[0]==='invite'?p[1]:'');
    return ['https:','http:'].includes(u.protocol)&&/^[A-Za-z0-9-]{2,64}$/.test(code)?'https://discord.gg/'+code:null;
  } catch { return null; }
};

export function installAutoPartner(client,supabase,logError=()=>{}) {
  const command=new SlashCommandBuilder().setName('partner-network').setDescription('Join and manage automatic Discord partner exchanges')
    .addSubcommand(s=>s.setName('setup').setDescription('Register this server in AutoPartner')
      .addChannelOption(o=>o.setName('channel').setDescription('Channel for incoming partner adverts').addChannelTypes(ChannelType.GuildText).setRequired(true))
      .addStringOption(o=>o.setName('invite').setDescription('Permanent invite to your server').setMaxLength(200).setRequired(true))
      .addStringOption(o=>o.setName('description').setDescription('Your server advert').setMaxLength(700).setRequired(true))
      .addIntegerOption(o=>o.setName('interval_hours').setDescription('Hours between adverts (6–168)').setMinValue(6).setMaxValue(168).setRequired(false)))
    .addSubcommand(s=>s.setName('status').setDescription('View your AutoPartner status'))
    .addSubcommand(s=>s.setName('pause').setDescription('Pause or resume incoming adverts')
      .addBooleanOption(o=>o.setName('paused').setDescription('True to pause; false to resume').setRequired(true)))
    .addSubcommand(s=>s.setName('leave').setDescription('Leave the AutoPartner network'));
  const body=command.toJSON();

  async function registerGuild(guild) {
    try {
      const rest=new REST({version:'10'}).setToken(process.env.DISCORD_BOT_TOKEN);
      const route=Routes.applicationGuildCommands(client.user.id,guild.id);
      const current=await rest.get(route);
      const old=(current||[]).find(x=>x.name==='partner-network');
      const signature=x=>JSON.stringify({description:x.description,options:x.options||[]});
      if(old) {
        if(signature(old)!==signature(body))
          await rest.patch(Routes.applicationGuildCommand(client.user.id,guild.id,old.id),{body});
      } else await rest.post(route,{body});
      console.log('[AutoPartner] Registered in '+guild.name+' ('+guild.id+').');
    } catch(e) { logError('AutoPartner command registration '+guild.id,e); }
  }

  client.once('clientReady',()=>{
    for(const guild of client.guilds.cache.values()) registerGuild(guild);
    const retry=setInterval(()=>{for(const guild of client.guilds.cache.values())registerGuild(guild);},30*60*1000); retry.unref?.();
    const timer=setInterval(()=>processDue().catch(e=>logError('AutoPartner scheduler',e)),60*1000); timer.unref?.();
    processDue().catch(e=>logError('AutoPartner initial scheduler',e));
  });
  client.on('guildCreate',guild=>registerGuild(guild));
  client.on('guildDelete',guild=>{
    supabase.from('discord_autopartner_servers').update({status:'LEFT',updated_at:new Date().toISOString()}).eq('guild_id',guild.id)
      .then(({error})=>{if(error)logError('AutoPartner guild removal',error);});
  });

  async function handle(i) {
    if(!i.isChatInputCommand()||i.commandName!=='partner-network'||!i.inGuild())return false;
    const sub=i.options.getSubcommand();
    const manager=i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.Administrator);
    if(sub==='setup') {
      if(!manager)return i.reply({content:'Manage Server permission is required.',ephemeral:true});
      await i.deferReply({ephemeral:true});
      const channel=i.options.getChannel('channel'),invite=inviteUrl(i.options.getString('invite'));
      const description=clean(i.options.getString('description'),700),interval=i.options.getInteger('interval_hours')||12;
      if(!invite)return i.editReply('Please provide a valid Discord invite URL.');
      if(!channel||channel.guildId!==i.guildId||!channel.isTextBased())return i.editReply('Choose a text channel in this server.');
      const perms=channel.permissionsFor(i.guild.members.me);
      if(!perms?.has(PermissionFlagsBits.ViewChannel)||!perms?.has(PermissionFlagsBits.SendMessages)||!perms?.has(PermissionFlagsBits.EmbedLinks))
        return i.editReply('I need View Channel, Send Messages and Embed Links in '+channel+'.');
      const {error}=await supabase.from('discord_autopartner_servers').upsert({
        guild_id:i.guildId,guild_name:clean(i.guild.name,100),channel_id:channel.id,invite_url:invite,
        description,status:'ACTIVE',interval_hours:interval,next_post_at:new Date().toISOString(),updated_at:new Date().toISOString()
      },{onConflict:'guild_id'});
      if(error)throw error;
      return i.editReply('**Your server joined AutoPartner!**\nAd channel: '+channel+'\nIncoming advert interval: '+interval+' hours\nYour advert: '+description+'\n\nAds begin when another server joins the network. Use the pause or leave options any time.');
    }
    if(sub==='status') {
      const [ownResult,countResult,recentResult]=await Promise.all([
        supabase.from('discord_autopartner_servers').select('channel_id,status,interval_hours,next_post_at,last_posted_at').eq('guild_id',i.guildId).maybeSingle(),
        supabase.from('discord_autopartner_servers').select('guild_id',{count:'exact',head:true}).eq('status','ACTIVE'),
        supabase.from('discord_autopartner_deliveries').select('status,created_at').eq('target_guild_id',i.guildId).order('created_at',{ascending:false}).limit(5)
      ]);
      if(ownResult.error)throw ownResult.error;if(countResult.error)throw countResult.error;if(recentResult.error)throw recentResult.error;
      const own=ownResult.data;if(!own)return i.reply({content:'This server has not joined yet. A server administrator can use the setup option.',ephemeral:true});
      const when=own.status==='ACTIVE'?'<t:'+Math.floor(new Date(own.next_post_at).getTime()/1000)+':R>':'Paused';
      const desc='**Status:** '+own.status+'\n**Advert channel:** <#'+own.channel_id+'>\n**Interval:** '+own.interval_hours+' hours\n**Next incoming advert:** '+when+'\n**Last advert received:** '+(own.last_posted_at?'<t:'+Math.floor(new Date(own.last_posted_at).getTime()/1000)+':R>':'None')+'\n**Active servers:** '+(countResult.count||0)+'\n**Recent delivery results:** '+((recentResult.data||[]).map(x=>x.status).join(', ')||'None');
      return i.reply({embeds:[new EmbedBuilder().setColor(0x67d5ff).setTitle('AutoPartner • Network status').setDescription(desc)],ephemeral:true});
    }
    if(sub==='pause') {
      if(!manager)return i.reply({content:'Manage Server permission is required.',ephemeral:true});
      const paused=i.options.getBoolean('paused');
      const {data,error}=await supabase.from('discord_autopartner_servers').update({status:paused?'PAUSED':'ACTIVE',next_post_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('guild_id',i.guildId).select('guild_id').maybeSingle();
      if(error)throw error;if(!data)return i.reply({content:'This server is not registered yet. Run setup first.',ephemeral:true});
      return i.reply({content:paused?'AutoPartner paused. No adverts will be posted here.':'AutoPartner resumed. Incoming adverts will restart.',ephemeral:true});
    }
    if(sub==='leave') {
      if(!manager)return i.reply({content:'Manage Server permission is required.',ephemeral:true});
      const {data,error}=await supabase.from('discord_autopartner_servers').update({status:'LEFT',updated_at:new Date().toISOString()}).eq('guild_id',i.guildId).neq('status','LEFT').select('guild_id').maybeSingle();
      if(error)throw error;if(!data)return i.reply({content:'This server is not currently in the network.',ephemeral:true});
      return i.reply({content:'This server has left AutoPartner. Existing messages and delivery history remain unchanged.',ephemeral:true});
    }
    return false;
  }

  async function processDue() {
    const {data:targets,error}=await supabase.from('discord_autopartner_servers').select('guild_id,channel_id,interval_hours,last_source_guild_id')
      .eq('status','ACTIVE').lte('next_post_at',new Date().toISOString()).order('next_post_at').limit(20);
    if(error)throw error;
    for(const target of targets||[]) {
      try {
        let guild=client.guilds.cache.get(target.guild_id);
        if(!guild)guild=await client.guilds.fetch(target.guild_id).catch(()=>null);
        if(!guild) {
          await supabase.from('discord_autopartner_servers').update({status:'LEFT',updated_at:new Date().toISOString()}).eq('guild_id',target.guild_id);
          continue;
        }
        const {data:sources,error:sourceError}=await supabase.from('discord_autopartner_servers').select('guild_id,guild_name,invite_url,description,joined_at')
          .eq('status','ACTIVE').neq('guild_id',target.guild_id).order('joined_at').limit(100);
        if(sourceError)throw sourceError;
        const candidates=(sources||[]).filter(s=>client.guilds.cache.has(s.guild_id));
        if(!candidates.length) {
          await supabase.from('discord_autopartner_servers').update({next_post_at:new Date(Date.now()+30*60*1000).toISOString()}).eq('guild_id',target.guild_id);
          continue;
        }
        const {data:history,error:historyError}=await supabase.from('discord_autopartner_deliveries').select('source_guild_id')
          .eq('target_guild_id',target.guild_id).eq('status','POSTED').order('created_at',{ascending:false}).limit(500);
        if(historyError)throw historyError;
        const counts=new Map();for(const row of history||[])counts.set(row.source_guild_id,(counts.get(row.source_guild_id)||0)+1);
        candidates.sort((a,b)=>(counts.get(a.guild_id)||0)-(counts.get(b.guild_id)||0));
        let source=candidates[0];
        if(candidates.length>1&&source.guild_id===target.last_source_guild_id)source=candidates.find(s=>s.guild_id!==target.last_source_guild_id)||source;
        const channel=await client.channels.fetch(target.channel_id).catch(()=>null);
        if(!channel?.isTextBased())throw new Error('Configured partner channel is missing or is not a text channel.');
        const perms=channel.permissionsFor(guild.members.me);
        if(!perms?.has(PermissionFlagsBits.ViewChannel)||!perms?.has(PermissionFlagsBits.SendMessages)||!perms?.has(PermissionFlagsBits.EmbedLinks))
          throw new Error('Bot lacks View Channel, Send Messages or Embed Links in the configured channel.');
        const embed=new EmbedBuilder().setColor(0x67d5ff).setTitle('Partner spotlight • '+clean(source.guild_name,100))
          .setDescription(clean(source.description,700)||'Discover this community and say hello!')
          .addFields({name:'Join their community',value:source.invite_url})
          .setFooter({text:'AutoPartner Network • Community exchange'}).setTimestamp();
        const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Join server').setStyle(ButtonStyle.Link).setURL(source.invite_url));
        const message=await channel.send({embeds:[embed],components:[row],allowedMentions:{parse:[]}});
        const {error:deliveryError}=await supabase.from('discord_autopartner_deliveries').insert({source_guild_id:source.guild_id,target_guild_id:target.guild_id,target_channel_id:target.channel_id,message_id:message.id,status:'POSTED'});
        if(deliveryError)throw deliveryError;
        const now=new Date().toISOString(),next=new Date(Date.now()+Number(target.interval_hours||12)*3600000).toISOString();
        const {error:updateError}=await supabase.from('discord_autopartner_servers').update({last_source_guild_id:source.guild_id,last_posted_at:now,next_post_at:next,updated_at:now}).eq('guild_id',target.guild_id).eq('status','ACTIVE');
        if(updateError)throw updateError;
      } catch(e) {
        await supabase.from('discord_autopartner_deliveries').insert({source_guild_id:target.last_source_guild_id||'unknown',target_guild_id:target.guild_id,target_channel_id:target.channel_id,status:'FAILED',error:clean(e?.message||e,500)})
          .then(({error})=>{if(error)logError('AutoPartner failed-delivery log',error);});
        await supabase.from('discord_autopartner_servers').update({next_post_at:new Date(Date.now()+6*3600000).toISOString(),updated_at:new Date().toISOString()}).eq('guild_id',target.guild_id).eq('status','ACTIVE');
        logError('AutoPartner delivery '+target.guild_id,e);
      }
    }
  }

  client.on('interactionCreate',i=>{handle(i).catch(e=>{
    logError('AutoPartner interaction',e);
    if(i.isRepliable()&&!i.replied&&!i.deferred)i.reply({content:'AutoPartner could not complete that action. Please try again.',ephemeral:true}).catch(()=>{});
    else if(i.isRepliable()&&i.deferred)i.editReply({content:'AutoPartner could not complete that action. Please try again.'}).catch(()=>{});
  });});
}
