import {
  SlashCommandBuilder, REST, Routes, EmbedBuilder, ActionRowBuilder,
  ButtonBuilder, ButtonStyle, PermissionFlagsBits, ChannelType
} from 'discord.js';

const safe=(v,n=1000)=>String(v??'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n);
const card=(title,description,color=0x67d5ff)=>new EmbedBuilder().setColor(color).setTitle(title).setDescription(description).setFooter({text:'SolaceCore • One Community. One Experience.'}).setTimestamp();
const staff=i=>Boolean(i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)||i.memberPermissions?.has(PermissionFlagsBits.Administrator));

export function installAdvancedFeatures(client,supabase,guildId,token,logError=()=>{}) {
  const commands=[
    new SlashCommandBuilder().setName('giveaway').setDescription('Create a timed community giveaway').addStringOption(o=>o.setName('prize').setDescription('Giveaway prize').setMaxLength(150).setRequired(true)).addIntegerOption(o=>o.setName('hours').setDescription('Duration in hours').setMinValue(1).setMaxValue(168).setRequired(true)).addIntegerOption(o=>o.setName('winners').setDescription('Number of winners').setMinValue(1).setMaxValue(10).setRequired(true)).addChannelOption(o=>o.setName('channel').setDescription('Where to publish').addChannelTypes(ChannelType.GuildText).setRequired(false)),
    new SlashCommandBuilder().setName('giveaway-winner').setDescription('Select an eligible giveaway winner after entries close').addStringOption(o=>o.setName('giveaway_id').setDescription('Giveaway ID').setRequired(true)).addUserOption(o=>o.setName('member').setDescription('Eligible entrant selected by staff').setRequired(true)),
    new SlashCommandBuilder().setName('poll-create').setDescription('Create a live button-voting poll').addStringOption(o=>o.setName('question').setDescription('Poll question').setMaxLength(200).setRequired(true)).addStringOption(o=>o.setName('option_one').setDescription('First option').setMaxLength(80).setRequired(true)).addStringOption(o=>o.setName('option_two').setDescription('Second option').setMaxLength(80).setRequired(true)).addIntegerOption(o=>o.setName('hours').setDescription('Auto-close after hours (1–168)').setMinValue(1).setMaxValue(168).setRequired(false)),
    new SlashCommandBuilder().setName('suggestion-create').setDescription('Submit a suggestion for staff review').addStringOption(o=>o.setName('idea').setDescription('Your idea').setMaxLength(1500).setRequired(true)),
    new SlashCommandBuilder().setName('case-note').setDescription('Add a private staff note to a member case').addUserOption(o=>o.setName('member').setDescription('Member').setRequired(true)).addStringOption(o=>o.setName('note').setDescription('Private staff note').setMaxLength(1200).setRequired(true)),
    new SlashCommandBuilder().setName('ticket-note').setDescription('Save a private internal note on the current ticket').addStringOption(o=>o.setName('note').setDescription('Staff-only note').setMaxLength(1200).setRequired(true)),
    new SlashCommandBuilder().setName('ticket-handover').setDescription('Hand an open ticket to another staff member').addUserOption(o=>o.setName('member').setDescription('New assigned staff member').setRequired(true)),
    new SlashCommandBuilder().setName('ticket-reopen').setDescription('Reopen a previously closed support ticket').addChannelOption(o=>o.setName('channel').setDescription('Closed ticket channel').addChannelTypes(ChannelType.GuildText).setRequired(true)),
    new SlashCommandBuilder().setName('case-history').setDescription('View private staff notes for a member').addUserOption(o=>o.setName('member').setDescription('Member').setRequired(true)),
    new SlashCommandBuilder().setName('ticket-report').setDescription('View support ticket workload and response overview')
  ].map(x=>x.toJSON());

  client.once('clientReady',()=>{
    const register=async()=>{
      try {
        const rest=new REST({version:'10'}).setToken(token);
        const route=Routes.applicationGuildCommands(client.user.id,guildId);
        const current=await rest.get(route);
        const advancedNames=new Set(commands.map(x=>x.name));
        const merged=[...(current||[]).filter(x=>!advancedNames.has(x.name)),...commands];
        await rest.put(route,{body:merged});
        console.log('[SolaceCore Advanced] Advanced commands registered without replacing existing commands.');
      } catch(e){logError('advanced command registration',e);}
    };
    const timer=setTimeout(register,5000);timer.unref?.();
  });

  async function finishGiveaways(){
    const {data,error}=await supabase.from('discord_giveaways').select('*').eq('guild_id',guildId).eq('status','OPEN').lte('ends_at',new Date().toISOString()).limit(10);
    if(error)throw error;
    for(const g of data||[]){
      const {count,error:entryError}=await supabase.from('discord_giveaway_entries').select('id',{count:'exact',head:true}).eq('giveaway_id',g.id);
      if(entryError)throw entryError;
      const {error:updateError}=await supabase.from('discord_giveaways').update({status:'ENDED',ended_at:new Date().toISOString()}).eq('id',g.id).eq('status','OPEN');
      if(updateError)throw updateError;
      const channel=await client.channels.fetch(g.channel_id).catch(()=>null);
      if(channel?.isTextBased())await channel.send({embeds:[card('🎉 Giveaway entries closed: '+safe(g.prize,150),(count||0)+' eligible entries received. Staff will review entries and announce the selected winner(s).',0x67d5ff)]});
    }
  }
  async function finishPolls(){
    const {data:due,error}=await supabase.from('discord_polls').select('*').eq('guild_id',guildId).eq('status','OPEN').lte('ends_at',new Date().toISOString()).limit(10);
    if(error)throw error;
    for(const p of due||[]){
      const {data:votes,error:voteError}=await supabase.from('discord_poll_votes').select('option_index').eq('poll_id',p.id);
      if(voteError)throw voteError;
      const counts=(p.options||[]).map((label,index)=>({label,count:(votes||[]).filter(v=>v.option_index===index).length}));
      const total=counts.reduce((sum,x)=>sum+x.count,0);
      const result=counts.map(x=>'**'+safe(x.label,80)+'** — '+x.count+' vote(s)'+(total?' ('+Math.round(x.count/total*100)+'%)':'')).join('\\n')||'No votes.';
      const {error:updateError}=await supabase.from('discord_polls').update({status:'CLOSED'}).eq('id',p.id).eq('status','OPEN');
      if(updateError)throw updateError;
      const channel=await client.channels.fetch(p.channel_id).catch(()=>null);
      if(channel?.isTextBased()&&p.message_id){
        const msg=await channel.messages.fetch(p.message_id).catch(()=>null);
        if(msg)await msg.edit({embeds:[card('📊 Poll closed: '+safe(p.question,180),result+'\\n\\n**Total votes:** '+total)],components:[]});
      }
    }
  }
  const giveawayTimer=setInterval(()=>finishGiveaways().catch(e=>logError('giveaway scheduler',e)),30000);
  giveawayTimer.unref?.();
  const pollTimer=setInterval(()=>finishPolls().catch(e=>logError('poll scheduler',e)),30000);pollTimer.unref?.();

  async function handle(i){
    if(!i.inGuild()||i.guildId!==guildId)return false;
    if(i.isChatInputCommand()){
      if(i.commandName==='giveaway'){
        if(!staff(i))return i.reply({content:'Staff permission is required to create a giveaway.',ephemeral:true});
        const prize=safe(i.options.getString('prize'),150),hours=i.options.getInteger('hours'),count=i.options.getInteger('winners'),channel=i.options.getChannel('channel')||i.channel;
        const ends=new Date(Date.now()+hours*3600000).toISOString();
        const {data,error}=await supabase.from('discord_giveaways').insert({guild_id:guildId,channel_id:channel.id,host_user_id:i.user.id,prize,winner_count:count,ends_at:ends,status:'OPEN'}).select('id').single();
        if(error)throw error;
        const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('sc_giveaway_'+data.id).setLabel('Enter Giveaway').setEmoji('🎉').setStyle(ButtonStyle.Primary));
        const msg=await channel.send({embeds:[card('🎉 SolaceCore Giveaway', '**Prize:** '+prize+'\n**Winners:** '+count+'\n**Ends:** <t:'+Math.floor(new Date(ends).getTime()/1000)+':R>\n**Hosted by:** '+i.user)],components:[row]});
        await supabase.from('discord_giveaways').update({message_id:msg.id}).eq('id',data.id);
        return i.reply({content:'Giveaway published in '+channel+'.',ephemeral:true});
      }
      if(i.commandName==='giveaway-winner'){
        if(!staff(i))return i.reply({content:'Staff permission is required to select giveaway winners.',ephemeral:true});
        const id=safe(i.options.getString('giveaway_id'),40),member=i.options.getUser('member');
        const {data:g,error}=await supabase.from('discord_giveaways').select('id,channel_id,prize,winner_count,winners,status').eq('id',id).eq('guild_id',guildId).maybeSingle();
        if(error)throw error;
        if(!g||g.status!=='ENDED')return i.reply({content:'That giveaway was not found or its entries are still open.',ephemeral:true});
        const {data:entry,error:entryError}=await supabase.from('discord_giveaway_entries').select('id').eq('giveaway_id',id).eq('discord_user_id',member.id).maybeSingle();
        if(entryError)throw entryError;
        if(!entry)return i.reply({content:'That member did not enter this giveaway.',ephemeral:true});
        const winners=Array.isArray(g.winners)?g.winners:[];
        if(winners.includes(member.id))return i.reply({content:'That member has already been selected.',ephemeral:true});
        if(winners.length>=Number(g.winner_count))return i.reply({content:'All winner slots have already been filled.',ephemeral:true});
        winners.push(member.id);
        const {error:updateError}=await supabase.from('discord_giveaways').update({winners}).eq('id',id).eq('guild_id',guildId);
        if(updateError)throw updateError;
        if(winners.length===Number(g.winner_count)){
          const channel=await client.channels.fetch(g.channel_id).catch(()=>null);
          if(channel?.isTextBased())await channel.send({embeds:[card('🏆 Giveaway winner: '+safe(g.prize,150),winners.map(x=>'<@'+x+'>').join(', '),0x39c987)],allowedMentions:{users:winners}});
        }
        return i.reply({content:'Winner selection recorded for '+member.tag+'.',ephemeral:true});
      }
      if(i.commandName==='poll-create'){
        const question=safe(i.options.getString('question'),200),a=safe(i.options.getString('option_one'),80),b=safe(i.options.getString('option_two'),80),hours=i.options.getInteger('hours')||24;
        const ends=new Date(Date.now()+hours*3600000).toISOString();
        const {data,error}=await supabase.from('discord_polls').insert({guild_id:guildId,channel_id:i.channelId,creator_user_id:i.user.id,question,options:[a,b],ends_at:ends,status:'OPEN'}).select('id').single();
        if(error)throw error;
        const rows=[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('sc_poll_'+data.id+'_0').setLabel(a).setStyle(ButtonStyle.Primary),new ButtonBuilder().setCustomId('sc_poll_'+data.id+'_1').setLabel(b).setStyle(ButtonStyle.Secondary))];
        const msg=await i.channel.send({embeds:[card('📊 '+question,'Choose one option below. You can change your vote until the poll closes.\n\n**Closes:** <t:'+Math.floor(new Date(ends).getTime()/1000)+':R>')],components:rows});
        await supabase.from('discord_polls').update({message_id:msg.id}).eq('id',data.id);
        return i.reply({content:'Poll published.',ephemeral:true});
      }
      if(i.commandName==='suggestion-create'){
        const idea=safe(i.options.getString('idea'),1500);
        const {data,error}=await supabase.from('discord_suggestions').insert({guild_id:guildId,discord_user_id:i.user.id,idea,status:'PENDING'}).select('id').single();
        if(error)throw error;
        const settings=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();
        const channelId=settings.data?.settings?.suggestionChannelId;
        const channel=channelId?await client.channels.fetch(channelId).catch(()=>null):i.channel;
        if(channel?.isTextBased()){
          const buttons=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('sc_suggest_approve_'+data.id).setLabel('Approve').setStyle(ButtonStyle.Success),new ButtonBuilder().setCustomId('sc_suggest_reject_'+data.id).setLabel('Decline').setStyle(ButtonStyle.Danger));
          const msg=await channel.send({embeds:[card('💡 Community Suggestion',idea+'\n\n**Submitted by:** '+i.user+'\n**Status:** Pending staff review')],components:[buttons]});
          await supabase.from('discord_suggestions').update({channel_id:channel.id,message_id:msg.id}).eq('id',data.id);
        }
        return i.reply({content:'Your suggestion has been sent for staff review.',ephemeral:true});
      }
      if(i.commandName==='case-note'){
        if(!staff(i))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const member=i.options.getUser('member'),note=safe(i.options.getString('note'),1200);
        const {error}=await supabase.from('discord_member_case_notes').insert({guild_id:guildId,discord_user_id:member.id,author_user_id:i.user.id,note});
        if(error)throw error;
        return i.reply({content:'Private case note saved for '+member.tag+'.',ephemeral:true});
      }
      if(i.commandName==='ticket-note'){
        if(!staff(i))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const {data:t,error}=await supabase.from('discord_tickets').select('id').eq('guild_id',guildId).eq('channel_id',i.channelId).eq('status','OPEN').maybeSingle();
        if(error)throw error;if(!t)return i.reply({content:'Use this command inside an open SolaceCore ticket.',ephemeral:true});
        const note=safe(i.options.getString('note'),1200);
        const {error:saveError}=await supabase.from('discord_ticket_notes').insert({guild_id:guildId,ticket_id:t.id,channel_id:i.channelId,author_user_id:i.user.id,note});
        if(saveError)throw saveError;
        return i.reply({content:'Private internal note saved. It is not visible to the ticket opener.',ephemeral:true});
      }
      if(i.commandName==='ticket-handover'){
        if(!staff(i))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const target=i.options.getUser('member');
        const targetMember=await i.guild.members.fetch(target.id).catch(()=>null);
        const {data:gs}=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();
        const configuredRoles=Object.values(gs?.settings?.roles||{}).filter(Boolean);
        const isStaff=targetMember&&(targetMember.permissions.has(PermissionFlagsBits.ManageChannels)||targetMember.permissions.has(PermissionFlagsBits.ModerateMembers)||targetMember.permissions.has(PermissionFlagsBits.Administrator)||targetMember.roles.cache.some(r=>configuredRoles.includes(r.id)));
        if(!isStaff)return i.reply({content:'Choose a member with a configured SolaceCore staff role or staff permissions.',ephemeral:true});
        const {data:t,error}=await supabase.from('discord_tickets').select('id,opener_user_id,claimed_by').eq('guild_id',guildId).eq('channel_id',i.channelId).eq('status','OPEN').maybeSingle();
        if(error)throw error;if(!t)return i.reply({content:'Use this command inside an open SolaceCore ticket.',ephemeral:true});
        const {error:updateError}=await supabase.from('discord_tickets').update({claimed_by:target.id}).eq('id',t.id);
        if(updateError)throw updateError;
        await i.channel.permissionOverwrites.edit(target.id,{ViewChannel:true,SendMessages:true,ReadMessageHistory:true});
        await i.channel.send({embeds:[card('↪️ Ticket handed over', 'This ticket is now assigned to '+target+'.')]});
        return i.reply({content:'Ticket handed over to '+target.tag+'.',ephemeral:true});
      }
      if(i.commandName==='ticket-reopen'){
        if(!staff(i))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const channel=i.options.getChannel('channel');
        const {data:t,error}=await supabase.from('discord_tickets').select('id,opener_user_id,category').eq('guild_id',guildId).eq('channel_id',channel.id).eq('status','CLOSED').maybeSingle();
        if(error)throw error;if(!t)return i.reply({content:'No closed SolaceCore ticket was found for that channel.',ephemeral:true});
        const {error:updateError}=await supabase.from('discord_tickets').update({status:'OPEN',closed_by:null,closed_at:null,close_reason:null}).eq('id',t.id);
        if(updateError)throw updateError;
        await channel.permissionOverwrites.edit(t.opener_user_id,{ViewChannel:true,SendMessages:true,ReadMessageHistory:true});
        if(channel.name.startsWith('closed-'))await channel.setName(channel.name.slice(7)).catch(()=>{});
        await channel.send({embeds:[card('🔓 Ticket reopened','This support ticket has been reopened by '+i.user+'.')]});
        return i.reply({content:'Ticket reopened: '+channel,ephemeral:true});
      }
      if(i.commandName==='case-history'){
        if(!staff(i))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const member=i.options.getUser('member');
        const {data:notes,error}=await supabase.from('discord_member_case_notes').select('author_user_id,note,created_at').eq('guild_id',guildId).eq('discord_user_id',member.id).order('created_at',{ascending:false}).limit(10);
        if(error)throw error;
        const body=(notes||[]).map((n,k)=>'**'+(k+1)+'.** '+safe(n.note,500)+'\\n<@'+n.author_user_id+'> · <t:'+Math.floor(new Date(n.created_at).getTime()/1000)+':R>').join('\\n\\n')||'No private staff notes recorded.';
        return i.reply({content:body.slice(0,1900),ephemeral:true});
      }
      if(i.commandName==='ticket-report'){
        if(!staff(i))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const {data,error}=await supabase.from('discord_tickets').select('status,priority,created_at,closed_at,claimed_by').eq('guild_id',guildId).order('created_at',{ascending:false}).limit(500);
        if(error)throw error;
        const {data:ratings,error:ratingError}=await supabase.from('discord_ticket_feedback').select('rating').eq('guild_id',guildId).limit(500);
        if(ratingError)throw ratingError;
        const rows=data||[],open=rows.filter(x=>x.status==='OPEN'),closed=rows.filter(x=>x.status==='CLOSED'),urgent=open.filter(x=>x.priority==='URGENT').length;
        const avg=closed.filter(x=>x.closed_at).map(x=>(new Date(x.closed_at)-new Date(x.created_at))/60000).filter(Number.isFinite);
        const minutes=avg.length?Math.round(avg.reduce((a,b)=>a+b,0)/avg.length):null;
        const score=(ratings||[]).length?(ratings.reduce((a,b)=>a+b.rating,0)/ratings.length).toFixed(2):'No ratings yet';
        return i.reply({ephemeral:true,embeds:[card('📈 Support workload','**Open:** '+open.length+'\\n**Closed (latest 500):** '+closed.length+'\\n**Urgent open:** '+urgent+'\\n**Claimed open:** '+open.filter(x=>x.claimed_by).length+'\\n**Average time to close:** '+(minutes===null?'Not enough data':minutes+' minutes')+'\\n**Average satisfaction:** '+score)]});
      }
    }
    if(i.isButton()&&i.customId.startsWith('solace_ticket_rate_')){
      const parts=i.customId.split('_'),rating=Number(parts[parts.length-1]),ticketId=parts.slice(3,-1).join('_');
      if(!Number.isInteger(rating)||rating<1||rating>5)return i.reply({content:'That rating is invalid.',ephemeral:true});
      const {data:t,error}=await supabase.from('discord_tickets').select('id,opener_user_id,status').eq('id',ticketId).eq('guild_id',guildId).maybeSingle();
      if(error)throw error;
      if(!t||t.opener_user_id!==i.user.id||t.status!=='CLOSED')return i.reply({content:'Only the ticket opener can rate a closed ticket.',ephemeral:true});
      const {error:saveError}=await supabase.from('discord_ticket_feedback').upsert({guild_id:guildId,ticket_id:ticketId,discord_user_id:i.user.id,rating},{onConflict:'ticket_id,discord_user_id'});
      if(saveError)throw saveError;
      await i.message.edit({components:[]}).catch(()=>{});
      return i.reply({content:'Thank you. Your support rating has been saved.',ephemeral:true});
    }
    if(i.isButton()&&i.customId.startsWith('sc_giveaway_')){
      const id=i.customId.slice('sc_giveaway_'.length);
      const {data:g,error}=await supabase.from('discord_giveaways').select('id,status,ends_at').eq('id',id).maybeSingle();
      if(error)throw error;
      if(!g||g.status!=='OPEN'||new Date(g.ends_at)<=new Date())return i.reply({content:'This giveaway has ended.',ephemeral:true});
      const {error:entryError}=await supabase.from('discord_giveaway_entries').upsert({giveaway_id:id,discord_user_id:i.user.id},{onConflict:'giveaway_id,discord_user_id'});
      if(entryError)throw entryError;
      return i.reply({content:'You are entered in the giveaway. Good luck!',ephemeral:true});
    }
    if(i.isButton()&&i.customId.startsWith('sc_poll_')){
      const [, , id,choice]=i.customId.split('_');
      const {data:p,error}=await supabase.from('discord_polls').select('id,status,ends_at,options').eq('id',id).maybeSingle();
      if(error)throw error;
      if(!p||p.status!=='OPEN'||new Date(p.ends_at)<=new Date())return i.reply({content:'This poll is closed.',ephemeral:true});
      const {error:voteError}=await supabase.from('discord_poll_votes').upsert({poll_id:id,discord_user_id:i.user.id,option_index:Number(choice)},{onConflict:'poll_id,discord_user_id'});
      if(voteError)throw voteError;
      return i.reply({content:'Vote saved for **'+safe(p.options[Number(choice)],80)+'**. You can change it while the poll is open.',ephemeral:true});
    }
    if(i.isButton()&&i.customId.startsWith('sc_suggest_')){
      if(!staff(i))return i.reply({content:'Only staff can review suggestions.',ephemeral:true});
      const [, ,decision,id]=i.customId.split('_');
      const status=decision==='approve'?'APPROVED':'DECLINED';
      const {data:s,error}=await supabase.from('discord_suggestions').update({status,reviewed_by:i.user.id,reviewed_at:new Date().toISOString()}).eq('id',id).eq('guild_id',guildId).eq('status','PENDING').select('idea,discord_user_id').maybeSingle();
      if(error)throw error;
      if(!s)return i.reply({content:'This suggestion has already been reviewed.',ephemeral:true});
      await i.message.edit({embeds:[card('💡 Community Suggestion',safe(s.idea,1500)+'\n\n**Status:** '+status+' by '+i.user)],components:[]});
      const author=await client.users.fetch(s.discord_user_id).catch(()=>null);
      if(author)await author.send('Your SolaceCore suggestion was '+status.toLowerCase()+'.').catch(()=>{});
      return i.reply({content:'Suggestion '+status.toLowerCase()+'.',ephemeral:true});
    }
    return false;
  }
  client.on('interactionCreate',i=>{handle(i).catch(e=>{logError('advanced interaction',e);if(i.isRepliable()&&!i.replied&&!i.deferred)i.reply({content:'That feature could not be completed. Please try again later.',ephemeral:true}).catch(()=>{});});});
  return {finishGiveaways};
}
