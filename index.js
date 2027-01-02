import crypto from 'node:crypto';
import {
  Client, GatewayIntentBits, Partials, EmbedBuilder, ChannelType, PermissionFlagsBits,
  SlashCommandBuilder, REST, Routes, PermissionsBitField, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle
} from 'discord.js';
import { createClient } from '@supabase/supabase-js';
import { installAdvancedFeatures } from './advanced-features.js';
import { installDevelopmentHub } from './staff-operations.js';
import { installStaffQuotas } from './staff-quotas.js';
import { installStaffTicketPanel } from './staff-tickets.js';
import { installStaffActivity } from './staff-activity.js';
import { installLockdownPanel, ensureLockdownPanel } from './owner-lockdown-panel.js';

const env = process.env;
const supabaseSecret = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
const required = ['DISCORD_BOT_TOKEN', 'DISCORD_GUILD_ID', 'SUPABASE_URL'];
const missing = required.filter(k => !env[k]);
if (!supabaseSecret) missing.push('SUPABASE_SECRET_KEY (or legacy SUPABASE_SERVICE_ROLE_KEY)');
if (missing.length) { console.error('[SolaceCore Discord] Missing:', missing.join(', ')); process.exit(1); }

const supabase = createClient(env.SUPABASE_URL, supabaseSecret, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false }
});
const guildId = env.DISCORD_GUILD_ID;
const websiteUrl = (env.SOLACE_WEBSITE_URL || 'https://solacecore.onrender.com').replace(/\/$/, '');
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildExpressions, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.DirectMessages, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.MessageContent],
  partials: [Partials.Channel, Partials.Message, Partials.GuildMember]
});
const clean = (v, n=1000) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0,n);
const embed = (title, description, color=0x67d5ff) => {
  const words=String(title||'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').split(/\s+/).filter(Boolean);
  const mark=solaceEmojiText(words,words.join('').length%40,'✨');
  const footer=solaceEmojiText(['solace','community','brand'],39,'❄️');
  return new EmbedBuilder().setColor(color).setTitle((mark?mark+' ':'')+title).setDescription(description).setFooter({text:(footer?footer+' ':'')+'SolaceCore • One Community. One Experience.'}).setTimestamp();
};
const logError = (where, error) => console.error('[SolaceCore Discord]', where, error?.message || error);
const commands = [
  new SlashCommandBuilder().setName('setup').setDescription('Create missing SolaceCore Discord channels and roles').setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  new SlashCommandBuilder().setName('verify-setup').setDescription('Create or update the member verification panel').addChannelOption(o=>o.setName('channel').setDescription('Channel for the verification panel').addChannelTypes(ChannelType.GuildText).setRequired(true)).addRoleOption(o=>o.setName('verified_role').setDescription('Role granted after verification').setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('tickets-delete-open').setDescription('Permanently delete all open support ticket channels').setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  new SlashCommandBuilder().setName('server').setDescription('Show Minecraft server status and online count'),
  new SlashCommandBuilder().setName('rank').setDescription('View your community XP rank').addUserOption(o=>o.setName('member').setDescription('Member to inspect').setRequired(false)),
  new SlashCommandBuilder().setName('links').setDescription('Show official SolaceCore websites and community links'),
  new SlashCommandBuilder().setName('events').setDescription('Show upcoming SolaceCore events'),
  new SlashCommandBuilder().setName('profile').setDescription('View a linked Minecraft player profile').addStringOption(o=>o.setName('player').setDescription('Minecraft username').setRequired(false)),
  new SlashCommandBuilder().setName('balance').setDescription('View a linked player wallet').addStringOption(o=>o.setName('player').setDescription('Minecraft username').setRequired(false)),
  new SlashCommandBuilder().setName('stats').setDescription('View Minecraft statistics').addStringOption(o=>o.setName('player').setDescription('Minecraft username').setRequired(false)),
  new SlashCommandBuilder().setName('link').setDescription('Complete linking using a code generated in Minecraft').addStringOption(o=>o.setName('code').setDescription('Six-digit code from /website link in Minecraft').setRequired(true)),
  new SlashCommandBuilder().setName('ticket').setDescription('Open a private support ticket').addStringOption(o=>o.setName('topic').setDescription('What do you need help with?').setRequired(true)),
  new SlashCommandBuilder().setName('suggest').setDescription('Submit a community suggestion').addStringOption(o=>o.setName('idea').setDescription('Your suggestion').setRequired(true)),
  new SlashCommandBuilder().setName('poll').setDescription('Create a community poll').addStringOption(o=>o.setName('question').setDescription('Poll question').setRequired(true)).addStringOption(o=>o.setName('option1').setDescription('First option').setRequired(true)).addStringOption(o=>o.setName('option2').setDescription('Second option').setRequired(true)),
  new SlashCommandBuilder().setName('announce').setDescription('Publish a Discord announcement').addStringOption(o=>o.setName('message').setDescription('Announcement text').setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('warn').setDescription('Request a staff-reviewed warning').addUserOption(o=>o.setName('member').setDescription('Member').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('Reason').setRequired(true)).addStringOption(o=>o.setName('evidence').setDescription('Evidence links or context (optional)').setMaxLength(500).setRequired(false)).setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
  new SlashCommandBuilder().setName('timeout').setDescription('Request a staff-reviewed timeout').addUserOption(o=>o.setName('member').setDescription('Member').setRequired(true)).addIntegerOption(o=>o.setName('minutes').setDescription('Duration in minutes').setMinValue(1).setMaxValue(40320).setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('Reason').setRequired(true)).addStringOption(o=>o.setName('evidence').setDescription('Evidence links or context (optional)').setMaxLength(500).setRequired(false)).setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
  new SlashCommandBuilder().setName('kick').setDescription('Request a staff-reviewed kick').addUserOption(o=>o.setName('member').setDescription('Member').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('Reason').setRequired(true)).addStringOption(o=>o.setName('evidence').setDescription('Evidence links or context (optional)').setMaxLength(500).setRequired(false)).setDefaultMemberPermissions(PermissionFlagsBits.KickMembers),
  new SlashCommandBuilder().setName('ban').setDescription('Request a staff-reviewed member ban').addUserOption(o=>o.setName('member').setDescription('Member').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('Reason').setRequired(true)).addIntegerOption(o=>o.setName('delete_message_days').setDescription('Delete recent message history (0–7 days)').setMinValue(0).setMaxValue(7).setRequired(false)).addStringOption(o=>o.setName('evidence').setDescription('Evidence links or context (optional)').setMaxLength(500).setRequired(false)).setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),
  new SlashCommandBuilder().setName('automod').setDescription('Configure basic invite and link filters').addBooleanOption(o=>o.setName('enabled').setDescription('Enable or disable automatic filters').setRequired(false)).addBooleanOption(o=>o.setName('block_invites').setDescription('Remove unapproved Discord invites').setRequired(false)).addIntegerOption(o=>o.setName('max_links').setDescription('Maximum links allowed in one message (0 disables link limit)').setMinValue(0).setMaxValue(10).setRequired(false)).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('config').setDescription('Show configured SolaceCore Discord channels').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('leaderboard').setDescription('Show the Solace community XP leaderboard'),
  new SlashCommandBuilder().setName('staff-application-panel').setDescription('Post the public staff application panel').addChannelOption(o=>o.setName('channel').setDescription('Public channel for applications').addChannelTypes(ChannelType.GuildText).setRequired(true)).addChannelOption(o=>o.setName('review_channel').setDescription('Private staff channel for new applications').addChannelTypes(ChannelType.GuildText).setRequired(false)).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('apply').setDescription('Submit a staff application').addStringOption(o=>o.setName('position').setDescription('Role you are applying for').setRequired(true)).addStringOption(o=>o.setName('minecraft_username').setDescription('Your Minecraft username').setRequired(true)).addStringOption(o=>o.setName('answers').setDescription('Why you want to join staff and relevant experience').setRequired(true)),
  new SlashCommandBuilder().setName('reputation').setDescription('Give or remove community reputation').addUserOption(o=>o.setName('member').setDescription('Community member').setRequired(true)).addIntegerOption(o=>o.setName('points').setDescription('Points to add or remove').setMinValue(-10).setMaxValue(10).setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('Reason for this change').setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('event-register').setDescription('Register for a Solace event').addStringOption(o=>o.setName('event_id').setDescription('Event ID shown by staff').setRequired(true)).addStringOption(o=>o.setName('minecraft_username').setDescription('Your Minecraft username').setRequired(true)),
  new SlashCommandBuilder().setName('rewards').setDescription('View available community rewards'),
  new SlashCommandBuilder().setName('redeem').setDescription('Redeem a community reward using XP').addStringOption(o=>o.setName('reward_id').setDescription('Reward ID shown by /rewards').setRequired(true)),
  new SlashCommandBuilder().setName('reward-review').setDescription('Approve or reject a reward redemption').addStringOption(o=>o.setName('redemption_id').setDescription('Redemption UUID').setRequired(true)).addBooleanOption(o=>o.setName('approve').setDescription('Approve redemption').setRequired(true)).addStringOption(o=>o.setName('note').setDescription('Review note').setRequired(false)).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('bracket-create').setDescription('Create a single-elimination event bracket').addStringOption(o=>o.setName('event_id').setDescription('Event UUID').setRequired(true)).addStringOption(o=>o.setName('name').setDescription('Bracket name').setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('bracket-result').setDescription('Record a match winner').addStringOption(o=>o.setName('match_id').setDescription('Match UUID').setRequired(true)).addUserOption(o=>o.setName('winner').setDescription('Winner').setRequired(true)).addStringOption(o=>o.setName('note').setDescription('Result note').setRequired(false)).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  new SlashCommandBuilder().setName('team-create').setDescription('Create a team and its private Discord channels').addStringOption(o=>o.setName('event_id').setDescription('Event UUID').setRequired(true)).addStringOption(o=>o.setName('name').setDescription('Team name').setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('team-join').setDescription('Join an event team').addStringOption(o=>o.setName('team_id').setDescription('Team UUID').setRequired(true)),
  new SlashCommandBuilder().setName('team-leave').setDescription('Leave your event team').addStringOption(o=>o.setName('team_id').setDescription('Team UUID').setRequired(true)),
  new SlashCommandBuilder().setName('team-list').setDescription('List teams and captains for an event').addStringOption(o=>o.setName('event_id').setDescription('Event UUID').setRequired(true)),
  new SlashCommandBuilder().setName('team-member-add').setDescription('Add a member to an event team').addStringOption(o=>o.setName('team_id').setDescription('Team UUID').setRequired(true)).addUserOption(o=>o.setName('member').setDescription('Member to add').setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('team-member-remove').setDescription('Remove a member from an event team').addStringOption(o=>o.setName('team_id').setDescription('Team UUID').setRequired(true)).addUserOption(o=>o.setName('member').setDescription('Member to remove').setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('team-vote-open').setDescription('Open a captain election for a team').addStringOption(o=>o.setName('team_id').setDescription('Team UUID').setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('team-vote').setDescription('Vote for your team captain').addStringOption(o=>o.setName('team_id').setDescription('Team UUID').setRequired(true)).addUserOption(o=>o.setName('candidate').setDescription('Team member you are voting for').setRequired(true)),
  new SlashCommandBuilder().setName('team-vote-close').setDescription('Close the captain election and appoint the winner').addStringOption(o=>o.setName('team_id').setDescription('Team UUID').setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('bracket-manual-create').setDescription('Create an empty bracket for manual seeding').addStringOption(o=>o.setName('event_id').setDescription('Event UUID').setRequired(true)).addStringOption(o=>o.setName('name').setDescription('Bracket name').setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('bracket-manual-match').setDescription('Add or seed a match manually').addStringOption(o=>o.setName('bracket_id').setDescription('Bracket UUID').setRequired(true)).addIntegerOption(o=>o.setName('round').setDescription('Round number').setMinValue(1).setMaxValue(16).setRequired(true)).addIntegerOption(o=>o.setName('match_number').setDescription('Match number in the round').setMinValue(1).setMaxValue(1024).setRequired(true)).addUserOption(o=>o.setName('participant_a').setDescription('First participant').setRequired(false)).addUserOption(o=>o.setName('participant_b').setDescription('Second participant').setRequired(false)).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('event-unregister').setDescription('Cancel your registration and promote the next waitlisted player').addStringOption(o=>o.setName('event_id').setDescription('Event UUID').setRequired(true)),
  new SlashCommandBuilder().setName('staff-interview').setDescription('Schedule a staff interview').addUserOption(o=>o.setName('member').setDescription('Candidate').setRequired(true)).addStringOption(o=>o.setName('scheduled_at').setDescription('ISO date/time with timezone').setRequired(true)).addChannelOption(o=>o.setName('channel').setDescription('Interview channel').addChannelTypes(ChannelType.GuildText).setRequired(false)).addStringOption(o=>o.setName('notes').setDescription('Private notes').setRequired(false)).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('loa').setDescription('Request staff leave with required start and return dates').addStringOption(o=>o.setName('starts_at').setDescription('Start date (DD/MM/YYYY)').setRequired(true)).addStringOption(o=>o.setName('ends_at').setDescription('Required return date (DD/MM/YYYY)').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('Short reason for your leave').setRequired(true)),

  new SlashCommandBuilder().setName('staff-leave-review').setDescription('Approve or decline a staff leave request').addStringOption(o=>o.setName('request_id').setDescription('Request UUID').setRequired(true)).addStringOption(o=>o.setName('decision').setDescription('Decision').setRequired(true).addChoices({name:'Approve',value:'APPROVED'},{name:'Decline',value:'DECLINED'})).addStringOption(o=>o.setName('note').setDescription('Review note').setRequired(false)).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('staff-action').setDescription('Record a staff action and optionally update a role').addUserOption(o=>o.setName('member').setDescription('Staff member').setRequired(true)).addStringOption(o=>o.setName('action').setDescription('Action').setRequired(true).addChoices({name:'Promotion',value:'PROMOTION'},{name:'Strike',value:'STRIKE'},{name:'Leave started',value:'LEAVE_START'},{name:'Leave ended',value:'LEAVE_END'})).addStringOption(o=>o.setName('details').setDescription('Reason or notes').setRequired(true)).addRoleOption(o=>o.setName('role').setDescription('Role to add/remove').setRequired(false)).setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
  new SlashCommandBuilder().setName('staff-warning').setDescription('Issue and record a formal staff warning').addUserOption(o=>o.setName('member').setDescription('Staff member').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('Reason for the warning').setMaxLength(900).setRequired(true)).addStringOption(o=>o.setName('evidence').setDescription('Evidence link or context').setMaxLength(500).setRequired(false)).setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
  new SlashCommandBuilder().setName('staff-strike').setDescription('Issue and record a formal staff strike').addUserOption(o=>o.setName('member').setDescription('Staff member').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('Reason for the strike').setMaxLength(900).setRequired(true)).addStringOption(o=>o.setName('evidence').setDescription('Evidence link or context').setMaxLength(500).setRequired(false)).setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
  new SlashCommandBuilder().setName('staff-demote').setDescription('Demote a staff member and record the decision').addUserOption(o=>o.setName('member').setDescription('Staff member').setRequired(true)).addRoleOption(o=>o.setName('remove_role').setDescription('Current rank role to remove').setRequired(true)).addRoleOption(o=>o.setName('add_role').setDescription('Lower rank role to assign').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('Reason for the demotion').setMaxLength(900).setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
  new SlashCommandBuilder().setName('staff-discipline-history').setDescription('View warning, strike and demotion history').addUserOption(o=>o.setName('member').setDescription('Staff member to inspect').setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
  new SlashCommandBuilder().setName('raid-protection').setDescription('Configure join-burst alerts and optional quarantine').addBooleanOption(o=>o.setName('enabled').setDescription('Enable protection').setRequired(false)).addIntegerOption(o=>o.setName('threshold').setDescription('Join threshold').setMinValue(3).setMaxValue(30).setRequired(false)).addIntegerOption(o=>o.setName('window_seconds').setDescription('Detection window').setMinValue(10).setMaxValue(120).setRequired(false)).addIntegerOption(o=>o.setName('min_account_days').setDescription('Quarantine accounts younger than this').setMinValue(0).setMaxValue(30).setRequired(false)).addRoleOption(o=>o.setName('quarantine_role').setDescription('Optional restricted role').setRequired(false)).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('minecraft-leaderboard').setDescription('Show top Minecraft players').addStringOption(o=>o.setName('metric').setDescription('Metric').setRequired(true).addChoices({name:'Kills',value:'kills'},{name:'Playtime',value:'playtime_seconds'})).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('staff-record').setDescription('Record a staff workflow action').addUserOption(o=>o.setName('member').setDescription('Staff member').setRequired(true)).addStringOption(o=>o.setName('action').setDescription('Workflow action').setRequired(true).addChoices({name:'Promotion',value:'PROMOTION'},{name:'Strike',value:'STRIKE'},{name:'Leave started',value:'LEAVE_START'},{name:'Leave ended',value:'LEAVE_END'},{name:'Interview',value:'INTERVIEW'})).addStringOption(o=>o.setName('details').setDescription('Reason or notes').setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
,
].map(c=>{
  const normalizeRequiredOptions=options=>{
    if(!Array.isArray(options)) return;
    options.sort((a,b)=>Number(Boolean(b.data?.required))-Number(Boolean(a.data?.required)));
    for(const option of options) normalizeRequiredOptions(option.options);
  };
  normalizeRequiredOptions(c.options);
  return c.toJSON();
});

async function getSettings(gid=guildId) {
  const {data,error}=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',gid).maybeSingle();
  if(error) throw error; return data?.settings || {};
}
async function saveSettings(settings, userId, gid=guildId) {
  const {error}=await supabase.from('discord_guild_settings').upsert({guild_id:gid,settings,updated_by:userId,updated_at:new Date().toISOString()},{onConflict:'guild_id'});
  if(error) throw error;
}
async function audit(interaction, action, target, reason, duration=null) {
  const {error}=await supabase.from('discord_moderation_logs').insert({
    guild_id:interaction.guildId,target_user_id:target?.id||null,target_tag:target?.tag||null,
    moderator_user_id:interaction.user.id,moderator_tag:interaction.user.tag,
    action,reason:clean(reason,1000),duration_seconds:duration
  }); if(error) logError('moderation audit',error);
}
const MODERATION_REVIEWER_ROLE_IDS=['1576974650695491716','1576974656840138863'];
async function isModerationReviewer(interaction, settings) {
  const member=interaction.member;
  if(interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)||interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  const roleIds=[...new Set([
    ...MODERATION_REVIEWER_ROLE_IDS,
    ...(Array.isArray(settings?.moderationReviewerRoleIds)?settings.moderationReviewerRoleIds:[])
  ])];
  return Boolean(member?.roles?.cache?.some(role=>roleIds.includes(role.id)));
}
async function requestModerationCase(interaction, action, target, reason, durationSeconds=null, evidence='', deleteMessageSeconds=0) {
  await interaction.deferReply({ephemeral:true});
  const settings=await getSettings(interaction.guildId);
  const requiredPermission=action==='BAN'?PermissionFlagsBits.BanMembers:action==='KICK'?PermissionFlagsBits.KickMembers:PermissionFlagsBits.ModerateMembers;
  if(!interaction.memberPermissions?.has(requiredPermission)&&!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator))
    return interaction.editReply({content:'You do not have the Discord permission required to request this action.'});
  if(target.bot||target.id===interaction.user.id) return interaction.editReply({content:'You cannot submit a moderation case against yourself or a bot.'});
  const targetMember=await interaction.guild.members.fetch(target.id).catch(()=>null);
  if(action!=='BAN'&&!targetMember) return interaction.editReply({content:'That member is no longer in this server. This action needs a current server member.'});
  if(targetMember) {
    const actor=await interaction.guild.members.fetch(interaction.user.id);
    const botMember=interaction.guild.members.me;
    if(targetMember.id===interaction.guild.ownerId) return interaction.editReply({content:'The server owner cannot be targeted by this workflow.'});
    if(targetMember.roles.highest.position>=actor.roles.highest.position&&!actor.permissions.has(PermissionFlagsBits.Administrator))
      return interaction.editReply({content:'Your highest role must be above the target member’s highest role.'});
    if(targetMember.roles.highest.position>=botMember.roles.highest.position)
      return interaction.editReply({content:'The SolaceCore bot role must be above the target member’s highest role.'});
  }
  const parentId='1588217572568858836';
  const parent=await interaction.guild.channels.fetch(parentId).catch(()=>null);
  if(!parent||parent.type!==ChannelType.GuildCategory) return interaction.editReply({content:'The moderation ticket category is unavailable. Please contact an administrator.'});
  const reviewId=settings.moderationReviewChannelId||'1587775025065492523';
  const review=reviewId?await interaction.guild.channels.fetch(reviewId).catch(()=>null):null;
  if(!review?.isTextBased()||typeof review.send!=='function') return interaction.editReply({content:'The moderation review channel is not configured or is unavailable.'});
  const staffRoleIds=[...new Set([
    ...Object.values(settings.roles||{}).filter(Boolean),
    ...STAFF_APPLICATION_REVIEWER_ROLE_IDS,
    ...MODERATION_REVIEWER_ROLE_IDS
  ])].filter(id=>interaction.guild.roles.cache.has(id));
  const safeName=(target.username||target.id).toLowerCase().replace(/[^a-z0-9-]/g,'').slice(0,18)||target.id.slice(-6);
  const caseInsert=await supabase.from('discord_moderation_cases').insert({
    guild_id:interaction.guildId,target_user_id:target.id,target_tag:target.tag,
    requested_by:interaction.user.id,requested_by_tag:interaction.user.tag,
    action,reason:clean(reason,1000),duration_seconds:durationSeconds,
    delete_message_seconds:deleteMessageSeconds,
    evidence:evidence?[{text:clean(evidence,500),added_by:interaction.user.id,added_at:new Date().toISOString()}]:[]
  }).select('id').single();
  if(caseInsert.error) throw caseInsert.error;
  const caseId=caseInsert.data.id;
  let ticket=null;
  try {
    ticket=await interaction.guild.channels.create({
      name:('mod-'+action.toLowerCase()+'-'+safeName).slice(0,95),
      type:ChannelType.GuildText,parent:parent.id,
      topic:'SolaceCore Moderation Case | PENDING | '+caseId,
      permissionOverwrites:[
        {id:interaction.guild.roles.everyone.id,deny:[PermissionFlagsBits.ViewChannel]},
        {id:target.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.AttachFiles]},
        {id:interaction.user.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.AttachFiles]},
        ...staffRoleIds.map(id=>({id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.EmbedLinks,PermissionFlagsBits.AttachFiles]})),
        {id:interaction.client.user.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.ManageChannels,PermissionFlagsBits.EmbedLinks]}
      ],
      reason:'Open private moderation review case '+caseId
    });
    const {error:ticketUpdateError}=await supabase.from('discord_moderation_cases').update({ticket_channel_id:ticket.id,review_channel_id:review.id,updated_at:new Date().toISOString()}).eq('id',caseId);
    if(ticketUpdateError) throw ticketUpdateError;
    const durationText=durationSeconds?'\n**Requested duration:** '+Math.round(durationSeconds/60)+' minute(s)':'';
    const details='**Case ID:** `'+caseId+'`\n**Member:** <@'+target.id+'> (`'+target.tag+'`)\n**Requested by:** '+interaction.user+'\n**Action requested:** **'+action+'**\n**Reason:** '+clean(reason,1000)+durationText+'\n**Evidence / context:** '+(evidence?clean(evidence,500):'Not supplied')+'\n\n**Status:** 🟠 PENDING — no action has been applied. A reviewer must approve or deny this request.';
    const controls=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('sc_mod_claim_'+caseId).setLabel('Claim case').setEmoji('🙋').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('sc_mod_approve_'+caseId).setLabel('Approve action').setEmoji('✅').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('sc_mod_deny_'+caseId).setLabel('Deny request').setEmoji('✖️').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('sc_mod_note_'+caseId).setLabel('Staff note').setEmoji('📝').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('sc_mod_evidence_'+caseId).setLabel('Add information').setEmoji('📎').setStyle(ButtonStyle.Secondary)
    );
    const reviewerPings=MODERATION_REVIEWER_ROLE_IDS.map(id=>'<@&'+id+'>').join(' ');
    const historyRow=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('sc_mod_history_'+caseId).setLabel('View member history').setEmoji('📚').setStyle(ButtonStyle.Secondary),new ButtonBuilder().setCustomId('sc_mod_close_'+caseId).setLabel('Close & delete case channel').setEmoji('🔒').setStyle(ButtonStyle.Danger));
    await ticket.send({content:reviewerPings+' <@'+target.id+'> <@'+interaction.user.id+'>',embeds:[embed('SolaceCore • Moderation Case',details,0xe0a13a)],components:[controls,historyRow],allowedMentions:{roles:MODERATION_REVIEWER_ROLE_IDS,users:[target.id,interaction.user.id]}});
    const reviewMessage=await review.send({embeds:[embed('🛡️ Moderation approval required',details+'\n\n**Private case ticket:** <#'+ticket.id+'>',0xe0a13a)],components:[controls],allowedMentions:{users:[target.id,interaction.user.id]}});
    const {error:messageUpdateError}=await supabase.from('discord_moderation_cases').update({review_message_id:reviewMessage.id,updated_at:new Date().toISOString()}).eq('id',caseId);
    if(messageUpdateError) throw messageUpdateError;
    await target.send({embeds:[embed('SolaceCore • Moderation review opened','A staff member has submitted a **'+action.toLowerCase()+'** request involving your account. It is **pending review** and no action has been taken.\n\n**Reason:** '+clean(reason,700)+'\n**Case ID:** `'+caseId+'`\n\nYou can discuss the report in the private case ticket if you still have access to the server.',0xe0a13a)]}).catch(()=>{});
    return interaction.editReply({content:'Moderation case submitted for review. No action has been applied. Case: `'+caseId+'` • Private ticket: '+ticket});
  } catch(error) {
    await supabase.from('discord_moderation_cases').update({status:'FAILED',decision_note:'Case setup failed: '+clean(error?.message||error,500),updated_at:new Date().toISOString()}).eq('id',caseId);
    if(ticket) await ticket.delete('Rollback incomplete moderation case setup').catch(()=>{});
    throw error;
  }
}
async function decideModerationCase(interaction, caseId, approve, note='') {
  const settings=await getSettings(interaction.guildId);
  if(!await isModerationReviewer(interaction,settings)) return interaction.reply({content:'Only designated moderation reviewers can decide this case.',ephemeral:true});
  const {data:caseRow,error:readError}=await supabase.from('discord_moderation_cases').select('*').eq('id',caseId).eq('guild_id',interaction.guildId).maybeSingle();
  if(readError) throw readError;
  if(!caseRow||caseRow.status!=='PENDING') return interaction.reply({content:'This case is not pending. It may already have been decided.',ephemeral:true});
  if(caseRow.requested_by===interaction.user.id) return interaction.reply({content:'A moderator cannot approve or deny their own request. Another authorised reviewer must decide it.',ephemeral:true});
  if(caseRow.claimed_by&&caseRow.claimed_by!==interaction.user.id&&!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)&&!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return interaction.reply({content:'This case is claimed by <@'+caseRow.claimed_by+'>. Ask them to review it or request a management handover.',ephemeral:true});
  const {data:claimed,error:claimError}=await supabase.from('discord_moderation_cases').update({status:'PROCESSING',reviewed_by:interaction.user.id,reviewed_by_tag:interaction.user.tag,updated_at:new Date().toISOString()}).eq('id',caseId).eq('guild_id',interaction.guildId).eq('status','PENDING').select('id').maybeSingle();
  if(claimError) throw claimError;
  if(!claimed) return interaction.reply({content:'Another reviewer has already started deciding this case. No duplicate action was applied.',ephemeral:true});
  await interaction.deferUpdate();
  let finalStatus=approve?'APPROVED':'DENIED',failure='';
  const target=await interaction.client.users.fetch(caseRow.target_user_id).catch(()=>null);
  if(approve) {
    try {
      const member=await interaction.guild.members.fetch(caseRow.target_user_id).catch(()=>null);
      const botMember=interaction.guild.members.me;
      if(caseRow.action!=='BAN'&&!member) throw new Error('The target is no longer in the server; the action was not applied.');
      if(member&&member.roles.highest.position>=botMember.roles.highest.position) throw new Error('The bot role is not above the target member; the action was not applied.');
      if(caseRow.action==='WARN') {
        // A warning is recorded only after approval; it does not change Discord permissions.
      } else if(caseRow.action==='TIMEOUT') {
        if(!botMember.permissions.has(PermissionFlagsBits.ModerateMembers)) throw new Error('The bot is missing Moderate Members permission.');
        await member.timeout(Number(caseRow.duration_seconds)*1000,caseRow.reason);
      } else if(caseRow.action==='KICK') {
        if(!botMember.permissions.has(PermissionFlagsBits.KickMembers)) throw new Error('The bot is missing Kick Members permission.');
        await member.kick('Approved moderation case '+caseId+': '+caseRow.reason);
      } else if(caseRow.action==='BAN') {
        if(!botMember.permissions.has(PermissionFlagsBits.BanMembers)) throw new Error('The bot is missing Ban Members permission.');
        await interaction.guild.members.ban(caseRow.target_user_id,{deleteMessageSeconds:Number(caseRow.delete_message_seconds||0),reason:'Approved moderation case '+caseId+': '+caseRow.reason});
      } else throw new Error('Unknown moderation action.');
    } catch(error) {
      finalStatus='FAILED';
      failure=clean(error?.message||error,500);
    }
  }
  const decidedAt=new Date().toISOString();
  const update={status:finalStatus,reviewed_by:interaction.user.id,reviewed_by_tag:interaction.user.tag,decision_note:clean(note||failure,1000),decided_at:decidedAt,updated_at:decidedAt,...(finalStatus==='APPROVED'?{executed_at:decidedAt}:{})};
  const {data:updated,error:updateError}=await supabase.from('discord_moderation_cases').update(update).eq('id',caseId).eq('status','PROCESSING').select('id').maybeSingle();
  if(updateError) throw updateError;
  if(!updated) return interaction.followUp({content:'Another reviewer changed this case first. No duplicate decision was recorded.',ephemeral:true});
  if(finalStatus==='APPROVED') {
    const {error:moderationLogError}=await supabase.from('discord_moderation_logs').insert({
      guild_id:interaction.guildId,target_user_id:caseRow.target_user_id,target_tag:caseRow.target_tag,
      moderator_user_id:caseRow.requested_by,moderator_tag:caseRow.requested_by_tag,
      action:caseRow.action,reason:caseRow.reason,duration_seconds:caseRow.duration_seconds
    });
    if(moderationLogError) logError('moderation log insert',moderationLogError);
  }
  const statusText=finalStatus==='APPROVED'?'APPROVED — action applied':finalStatus==='DENIED'?'DENIED — no action applied':'FAILED — action not applied';
  const updatedEmbed=embed('SolaceCore • Moderation Case • '+finalStatus,
    '**Case ID:** `'+caseId+'`\n**Member:** <@'+caseRow.target_user_id+'>\n**Action:** '+caseRow.action+'\n**Requested by:** <@'+caseRow.requested_by+'>\n**Reviewed by:** '+interaction.user+'\n**Reason:** '+clean(caseRow.reason,900)+'\n**Decision:** **'+statusText+'**\n**Reviewer note:** '+(note||failure||'None')+'\n**Ticket:** '+(caseRow.ticket_channel_id?'<#'+caseRow.ticket_channel_id+'>':'Unavailable'),
    finalStatus==='APPROVED'?0x2ecc71:finalStatus==='DENIED'?0xe74c3c:0xe67e22);
  const closedControls=[];
  if(caseRow.review_channel_id&&caseRow.review_message_id) {
    const review=await interaction.client.channels.fetch(caseRow.review_channel_id).catch(()=>null);
    const msg=review?.isTextBased()?await review.messages.fetch(caseRow.review_message_id).catch(()=>null):null;
    if(msg) await msg.edit({embeds:[updatedEmbed],components:closedControls,allowedMentions:{parse:[]}});
  }
  if(caseRow.ticket_channel_id) {
    const ticket=await interaction.client.channels.fetch(caseRow.ticket_channel_id).catch(()=>null);
    if(ticket?.isTextBased()) {
      await ticket.setTopic('SolaceCore Moderation Case | '+finalStatus+' | '+caseId).catch(()=>{});
      const controls=finalStatus==='APPROVED'&&['WARN','TIMEOUT'].includes(caseRow.action)
        ?[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('sc_mod_note_'+caseId).setLabel('Add staff note').setStyle(ButtonStyle.Secondary))]
        :[];
      await ticket.send({embeds:[updatedEmbed],components:controls,allowedMentions:{parse:[]}});
      if(finalStatus==='APPROVED'&&['KICK','BAN'].includes(caseRow.action)) await ticket.permissionOverwrites.edit(caseRow.target_user_id,{ViewChannel:false,SendMessages:false,ReadMessageHistory:false}).catch(()=>{});
    }
  }
  if(target) await target.send({embeds:[embed('SolaceCore • Moderation decision',
    'Your case **'+caseId+'** has been **'+finalStatus.toLowerCase()+'**.\n**Action:** '+caseRow.action+'\n**Reason:** '+clean(caseRow.reason,700)+'\n**Reviewer:** '+interaction.user.tag+'\n**Note:** '+(note||failure||'No additional note.')+
    (finalStatus==='APPROVED'?'\nThe approved action has been applied.':finalStatus==='DENIED'?'\nNo moderation action was applied.':'\nThe action could not be applied. Please contact staff for clarification.'),finalStatus==='APPROVED'?0xe74c3c:0x3498db)]}).catch(()=>{});
  return interaction.followUp({content:'Case `'+caseId+'` updated: **'+statusText+'**.',ephemeral:true});
}
async function linkedPlayer(userId, username=null) {
  let q=supabase.from('linked_accounts').select('player_uuid,player_name,discord_user_id').eq('discord_user_id',userId);
  if(username) q=q.ilike('player_name',username);
  const {data,error}=await q.maybeSingle(); if(error) throw error; return data;
}
async function findPlayer(username) {
  const {data,error}=await supabase.from('player_profiles').select('player_uuid,player_name,first_joined_at,last_seen_at').ilike('player_name',username).limit(1).maybeSingle();
  if(error) throw error; return data;
}
async function postEventMirror() {
  const s=await getSettings(); const channelId=s.eventChannelId || env.DISCORD_EVENT_CHANNEL_ID;
  if(!channelId) return;
  const channel=await client.channels.fetch(channelId).catch(()=>null);
  if(!channel?.isTextBased()) return;
  const {data:events,error}=await supabase.from('server_events').select('*').order('starts_at',{ascending:true}).limit(1000);
  if(error) throw error;
  for(const e of events||[]) {
    const status=clean(e.status,30).toUpperCase();
    const cancelled=['CANCELLED','CANCELED'].includes(status);
    const end=e.ends_at?new Date(e.ends_at).getTime():null;
    const start=e.starts_at?new Date(e.starts_at).getTime():null;
    const ended=['ENDED','COMPLETED','FINISHED'].includes(status)||(end&&end<=Date.now());
    const live=!cancelled&&!ended&&(status==='LIVE'||(start&&start<=Date.now()));
    const fields=[{name:'Status',value:cancelled?'CANCELLED':ended?'ENDED':live?'🟢 LIVE':'🗓️ SCHEDULED',inline:true}];
    if(start&&!live&&!ended&&!cancelled) fields.push({name:'Starts',value:`<t:${Math.floor(start/1000)}:F> • <t:${Math.floor(start/1000)}:R>`,inline:true});
    if(end&&live) fields.push({name:'Ends',value:`<t:${Math.floor(end/1000)}:R>`,inline:true});
    if(e.location) fields.push({name:'Location',value:clean(e.location,200),inline:true});
    const {data:old}=await supabase.from('discord_event_messages').select('discord_message_id,content_hash').eq('event_id',e.id).maybeSingle();
    const hash=crypto.createHash('sha256').update(JSON.stringify({e,live,ended,cancelled})).digest('hex');
    if(old?.content_hash===hash) continue;
    let msg=old?.discord_message_id?await channel.messages.fetch(old.discord_message_id).catch(()=>null):null;
    const card=embed(clean(e.title,240)||'Solace Event',clean(e.description,3000)||'Event details on the website.',cancelled||ended?0x7b8490:live?0x39c987:0x67d5ff).setURL(websiteUrl+'/#events').addFields([{name:'Category',value:clean(e.category||'COMMUNITY',40),inline:true},{name:'Teams',value:e.teams_enabled?'Enabled · create/join in Discord':'Disabled · managed on website',inline:true},{name:'Registration',value:e.registration_required?'Required':'Open',inline:true},...fields]);
    const content=cancelled?'❌ Event cancelled':ended?'🏁 Event ended':live?'🟢 Event is LIVE': '📢 New / updated SolaceCore event';
    if(msg) await msg.edit({content,embeds:[card],allowedMentions:{parse:[]}});
    else if(!cancelled&&!ended) msg=await channel.send({content,embeds:[card],allowedMentions:{parse:[]}});
    if(msg) { const {error}=await supabase.from('discord_event_messages').upsert({event_id:e.id,discord_channel_id:channelId,discord_message_id:msg.id,content_hash:hash,last_status:status,updated_at:new Date().toISOString()},{onConflict:'event_id'}); if(error) throw error; }
  }
}

async function processEventDeletionQueue() {
  const {data:jobs,error}=await supabase.from('event_deletion_queue')
    .select('id,discord_channel_ids,discord_message_refs')
    .is('processed_at',null).order('created_at',{ascending:true}).limit(10);
  if(error) throw error;
  for(const job of jobs||[]) {
    let complete=true;
    for(const ref of Array.isArray(job.discord_message_refs)?job.discord_message_refs:[]) {
      try {
        const channel=await client.channels.fetch(String(ref.channel_id)).catch(()=>null);
        if(channel?.isTextBased()) {
          const message=await channel.messages.fetch(String(ref.message_id)).catch(()=>null);
          if(message) await message.delete().catch(error=>{ if(error?.code!==10008) throw error; });
        }
      } catch(error) { complete=false; logError('delete cancelled event message',error); }
    }
    for(const channelId of Array.isArray(job.discord_channel_ids)?job.discord_channel_ids:[]) {
      try {
        const channel=await client.channels.fetch(String(channelId)).catch(()=>null);
        if(channel) await channel.delete('SolaceCore event permanently deleted');
      } catch(error) { if(error?.code!==10003) { complete=false; logError('delete cancelled event channel',error); } }
    }
    if(complete) {
      const {error:doneError}=await supabase.from('event_deletion_queue')
        .update({processed_at:new Date().toISOString()}).eq('id',job.id);
      if(doneError) throw doneError;
    }
  }
}

async function setupGuild(interaction) {
  const guild=interaction.guild; await guild.channels.fetch(); await guild.roles.fetch();
  const ensureRole=async(name,color,hoist=false)=>{
    let r=guild.roles.cache.find(x=>x.name===name);
    if(!r) r=await guild.roles.create({name,color,hoist,reason:'SolaceCore initial setup'});
    return r.id;
  };
  const roles={};
  for(const [name,color,hoist] of [['Solace Member',0x67d5ff,false],['Solace Staff',0x3498db,true],['Solace Moderator',0x5865f2,true],['Solace Admin',0x1f8b4c,true]]) roles[name]=await ensureRole(name,color,hoist);
  const ensureCategory=async(name)=>{
    let category=guild.channels.cache.find(x=>x.type===ChannelType.GuildCategory&&x.name===name);
    const created=!category;
    if(!category) category=await guild.channels.create({name,type:ChannelType.GuildCategory,reason:'SolaceCore initial setup'});
    return {category,created};
  };
  const communityResult=await ensureCategory('SOLACE • COMMUNITY');
  const infoResult=await ensureCategory('SOLACE • INFORMATION');
  const supportResult=await ensureCategory('SOLACE • SUPPORT');
  const staffResult=await ensureCategory('SOLACE • STAFF (PRIVATE)');
  const community=communityResult.category, info=infoResult.category, support=supportResult.category, staff=staffResult.category;
  // Never rewrite permissions on a pre-existing category; only configure a category we just created.
  if(staffResult.created) await staff.permissionOverwrites.set([
    {id:guild.roles.everyone.id,deny:[PermissionFlagsBits.ViewChannel]},
    ...['Solace Staff','Solace Moderator','Solace Admin'].filter(n=>roles[n]).map(n=>({id:roles[n],allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory]}))
  ],'Keep new SolaceCore staff category private');
  const ensureText=async(name,parent,topic)=>{
    let c=guild.channels.cache.find(x=>x.type===ChannelType.GuildText&&x.name===name&&x.parentId===parent.id);
    if(!c) c=await guild.channels.create({name,type:ChannelType.GuildText,parent:parent.id,topic,reason:'SolaceCore initial setup'});
    return c.id;
  };
  const ensureVoice=async(name,parent)=>{
    let c=guild.channels.cache.find(x=>x.type===ChannelType.GuildVoice&&x.name===name);
    if(!c) c=await guild.channels.create({name,type:ChannelType.GuildVoice,parent:parent.id,reason:'SolaceCore initial setup'});
    return c.id;
  };
  const channels={
    rules:await ensureText('rules',info,'Solace SMP rules and community guidelines.'),
    announcements:await ensureText('announcements',info,'Official SolaceCore announcements.'),
    serverStatus:await ensureText('server-status',info,'Live Minecraft server status.'),
    events:await ensureText('events',community,'Events, registrations and live countdowns.'),
    general:await ensureText('general',community,'Community discussion.'),
    media:await ensureText('media',community,'Share community screenshots and creations.'),
    suggestions:await ensureText('suggestions',community,'Submit ideas for Solace SMP.'),
    minecraftChat:await ensureText('minecraft-chat',community,'Minecraft and Discord chat relay.'),
    tickets:await ensureText('create-a-ticket',support,'Open a private support ticket.'),
    staffChat:await ensureText('staff-chat',staff,'Private staff coordination.'),
    modLogs:await ensureText('mod-logs',staff,'Moderation audit log.')
  };
  channels.voice=await ensureVoice('Community Voice',community);
  const settings={channels,roles,eventChannelId:channels.events,announcementChannelId:channels.announcements,chatRelayChannelId:channels.minecraftChat,modLogChannelId:channels.modLogs,ticketCategoryId:'1588217572568858836',suggestionChannelId:channels.suggestions,setupCompletedAt:new Date().toISOString()};
  await saveSettings(settings,interaction.user.id);
  const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('solace_ticket_open').setLabel('Open a Support Ticket').setStyle(ButtonStyle.Primary).setEmoji('🎫'));
  const ticketChannel=await guild.channels.fetch(channels.tickets);
  const recent=await ticketChannel.messages.fetch({limit:100}).catch(()=>new Map());
  const existing=[...recent.values()].find(m=>m.author.id===client.user.id&&m.components.some(r=>r.components.some(b=>b.customId==='solace_ticket_open')));
  const ticketPanelPayload={embeds:[embed('SolaceCore Support','Need help? Click below to open a private support ticket.')],components:[row],allowedMentions:{parse:[]}};
  if(existing) await existing.edit(ticketPanelPayload);
  else await ticketChannel.send(ticketPanelPayload);
  const previousSettings=await getSettings(interaction.guildId);
  if(!previousSettings.setupCompletedAt) {
    const announce=await guild.channels.fetch(channels.announcements);
    await announce.send({embeds:[embed('SolaceCore is configured','Discord integration setup completed. Existing channels and roles were preserved; missing defaults were added.')]});
  }
  return settings;
}
const LEADERBOARD_CHANNEL_ID = env.DISCORD_LEADERBOARD_CHANNEL_ID || '1577585154178682960';
const TICKET_PANEL_CHANNEL_ID = env.DISCORD_TICKET_PANEL_CHANNEL_ID || '1577586400730026034';
const MINECRAFT_RANKS_CHANNEL_ID = '1584773769313124413';
const MINECRAFT_RANKS = ["MEMBER","VIP","VIP_PLUS","MVP","MVP_PLUS","ELITE","ELITE_PLUS","HERO","HERO_PLUS","LEGEND","LEGEND_PLUS","MYTHIC","MYTHIC_PLUS","TITAN","TITAN_PLUS","CHAMPION","CHAMPION_PLUS","NOBLE","NOBLE_PLUS","KNIGHT","KNIGHT_PLUS","PALADIN","PALADIN_PLUS","WARRIOR","WARRIOR_PLUS","GUARDIAN","GUARDIAN_PLUS","SENTINEL","SENTINEL_PLUS","RANGER","RANGER_PLUS","ASSASSIN","ASSASSIN_PLUS","MAGE","MAGE_PLUS","ARCHON","ARCHON_PLUS","OVERLORD","OVERLORD_PLUS","EMPYREAN","EMPYREAN_PLUS","CELESTIAL","CELESTIAL_PLUS","DIVINE","DIVINE_PLUS","IMMORTAL","IMMORTAL_PLUS","HELPER","TRIAL_MOD","MOD","SENIOR_MOD","EVENT_MANAGER","BUILDER","DEVELOPER","ADMIN","SENIOR_ADMIN","MANAGER","COMMUNITY_MANAGER","CO_OWNER","OWNER"];

async function syncMinecraftRanksPost() {
  const channel=await client.channels.fetch(MINECRAFT_RANKS_CHANNEL_ID).catch(()=>null);
  if(!channel?.isTextBased()||!channel.messages) throw new Error('Configured Minecraft ranks channel is unavailable or not text-based.');
  const playerRanks=MINECRAFT_RANKS.slice(0,20);
  const progressionRanks=MINECRAFT_RANKS.slice(20,47);
  const staffRanks=MINECRAFT_RANKS.slice(47);
  const numbered=(ranks,offset)=>ranks.map((rank,n)=>'**'+(n+offset+1)+'.** '+rank.replaceAll('_',' ')).join('\n');
  const fields=[
    {name:'🌱 Player & Donor Ranks · 1–20',value:numbered(playerRanks,0)},
    {name:'⚔️ Progression Ranks · 21–47',value:numbered(progressionRanks,20)},
    {name:'🛡️ Staff Hierarchy · 48–60',value:numbered(staffRanks,47)}
  ];
  const card=embed('⛏️ SolaceCore Minecraft Rank Catalogue','All 60 ranks, ordered from the default player rank through the highest progression rank, then from junior staff to senior leadership.')
    .addFields(fields)
    .setFooter({text:'SolaceCore • minecraft-ranks-auto'})
    .setTimestamp();
  const recent=await channel.messages.fetch({limit:50}).catch(()=>null);
  const existing=recent?.find(message=>message.author.id===client.user.id&&message.embeds.some(item=>item.footer?.text==='SolaceCore • minecraft-ranks-auto'));
  if(existing) await existing.edit({embeds:[card],allowedMentions:{parse:[]}});
  else await channel.send({embeds:[card],allowedMentions:{parse:[]}});
}


async function syncLeaderboardPost() {
  const channel=await client.channels.fetch(LEADERBOARD_CHANNEL_ID).catch(()=>null);
  if(!channel?.isTextBased()||!channel.messages) throw new Error('Configured leaderboard channel is unavailable or not text-based.');
  const [{data:xpRows,error:xpError},{data:mcRows,error:mcError}]=await Promise.all([
    supabase.from('discord_member_progress').select('discord_user_id,xp,level,reputation').eq('guild_id',guildId).order('xp',{ascending:false}).limit(10),
    supabase.from('player_stats').select('player_uuid,kills,playtime_seconds').order('kills',{ascending:false}).limit(10)
  ]);
  if(xpError) throw xpError;
  if(mcError) throw mcError;
  const uuids=(mcRows||[]).map(row=>row.player_uuid).filter(Boolean);
  const {data:profiles,error:profileError}=uuids.length
    ? await supabase.from('player_profiles').select('player_uuid,player_name').in('player_uuid',uuids)
    : {data:[],error:null};
  if(profileError) throw profileError;
  const names=new Map((profiles||[]).map(row=>[row.player_uuid,row.player_name]));
  const discordText=(xpRows||[]).map((row,n)=>'**'+(n+1)+'.** <@'+row.discord_user_id+'> — Level **'+(row.level||0)+'**, **'+(row.xp||0)+' XP**, ⭐ '+(row.reputation||0)).join('\n')||'No Discord XP records yet.';
  const minecraftText=(mcRows||[]).map((row,n)=>'**'+(n+1)+'.** '+clean(names.get(row.player_uuid)||row.player_uuid,32)+' — **'+(row.kills||0)+' kills**, '+Math.floor((row.playtime_seconds||0)/3600)+'h played').join('\n')||'No Minecraft statistics have synced yet.';
  const card=embed('🏆 SolaceCore Leaderboards','Live community rankings • refreshed automatically')
    .addFields(
      {name:'💬 Discord Community',value:discordText.slice(0,1024)},
      {name:'⛏️ Minecraft Players',value:minecraftText.slice(0,1024)}
    )
    .setFooter({text:'SolaceCore • leaderboard-auto'})
    .setTimestamp();
  const recent=await channel.messages.fetch({limit:50}).catch(()=>null);
  const existing=recent?.find(message=>message.author.id===client.user.id&&message.embeds.some(item=>item.footer?.text==='SolaceCore • leaderboard-auto'));
  if(existing) await existing.edit({embeds:[card],allowedMentions:{parse:[]}});
  else await channel.send({embeds:[card],allowedMentions:{parse:[]}});
}

const MC_TICKET_CATEGORIES = [
  ['mc_general','General Minecraft Help'],['mc_login','Cannot Join Server'],['mc_connection','Connection / Lag Issues'],['mc_account','Minecraft Account Help'],['mc_link','Link Minecraft to Discord'],
  ['mc_rank','Player Rank Help'],['mc_rankup','Rank-up Request'],['mc_purchase','Purchase / Store Support'],['mc_payment','Payment Problem'],['mc_refund','Refund Request'],
  ['mc_lifesteal','Lifesteal Support'],['mc_survival','Survival Support'],['mc_prison','Prison Support'],['mc_oneblock','OneBlock Support'],['mc_ffa','FFA Support'],
  ['mc_items','Lost / Missing Items'],['mc_inventory','Inventory Issue'],['mc_economy','Money / Shards / Credits'],['mc_trade','Player Trade Issue'],['mc_clan','Clan Support'],
  ['mc_claim','Land / Claim Support'],['mc_grief','Griefing Report'],['mc_player','Report a Player'],['mc_staff','Staff Conduct Report'],['mc_bug','Bug Report'],
  ['mc_suggestion','Server Suggestion'],['mc_event','Minecraft Event Help'],['mc_ban','Ban / Mute Appeal'],['mc_recovery','Progress / Data Recovery'],['mc_other','Other Minecraft Issue']
];
const DC_TICKET_CATEGORIES = [
  ['dc_emergency','🚨 Emergency / Urgent Help'],
  ['dc_general','General Discord Help'],['dc_verify','Verification / Access'],['dc_roles','Roles / Role Requests'],['dc_channels','Channel Access Issue'],['dc_account','Discord Account Help'],
  ['dc_bot','Bot Not Responding'],['dc_commands','Bot Commands Help'],['dc_link','Account Linking Help'],['dc_events','Discord Event Support'],['dc_teams','Teams / Captain Voting'],
  ['dc_brackets','Tournament Brackets'],['dc_tickets','Ticket System Issue'],['dc_voice','Voice Channel Issue'],['dc_text','Text Channel Issue'],['dc_messages','Message / Chat Issue'],
  ['dc_moderation','Moderation Report'],['dc_appeal','Discord Punishment Appeal'],['dc_staff','Staff Conduct Report'],['dc_application','Staff Application Help'],['dc_partnership','Partnership Request'],
  ['dc_community','Community Issue'],['dc_safety','Safety / Harassment Report'],['dc_bug','Discord Bot Bug Report'],['dc_suggestion','Discord Suggestion'],['dc_permissions','Permissions Issue'],
  ['dc_notifications','Notifications / Pings'],['dc_profile','Profile / Nickname Help'],['dc_media','Media / Emoji Help'],['dc_server','Server Setup Issue'],['dc_other','Other Discord Issue']
];

let customEmojiPool=[];
function solaceCustomEmoji(keywords=[],slot=0,fallback='🎫') {
  const guild=client.guilds.cache.get(guildId);
  const local=guild?[...guild.emojis.cache.values()]:[];
  const emojis=local.length?local:customEmojiPool;
  if(!emojis.length) return fallback;
  const terms=(Array.isArray(keywords)?keywords:[keywords]).map(x=>String(x).toLowerCase());
  const match=emojis.find(e=>terms.some(term=>term&&e.name.toLowerCase().includes(term)));
  const chosen=match||emojis[((slot%emojis.length)+emojis.length)%emojis.length];
  return {id:chosen.id,name:chosen.name,animated:chosen.animated};
}

function solaceEmojiText(keywords=[],slot=0,fallback='✨') {
  const emoji=solaceCustomEmoji(keywords,slot,fallback);
  return typeof emoji==='string'?emoji:(emoji.animated?'<a:'+emoji.name+':'+emoji.id+'>':'<:'+emoji.name+':'+emoji.id+'>');
}
const TICKET_CATEGORY_HELP = {
  general:'General questions or help that does not fit another topic.',
  emergency:'Urgent SolaceCore server or Discord issue requiring immediate staff attention.',
  login:'Cannot join, login errors, whitelist or access problems.',
  connection:'Lag, high ping, timeouts or frequent disconnects.',
  account:'Account access, profile or username-related help.',
  link:'Linking your Minecraft and Discord accounts.',
  rank:'Rank permissions, benefits or missing rank access.',
  rankup:'Rank progression or rank-up requests.',
  purchase:'Store orders, purchases or missing purchased items.',
  payment:'Failed, pending or duplicate payment issues.',
  refund:'Request a review of an eligible refund.',
  lifesteal:'Lifesteal mode gameplay or mode-specific issues.',
  survival:'Survival world gameplay and server features.',
  prison:'Prison mines, cells, progression or prison features.',
  oneblock:'OneBlock island, progression or challenges.',
  ffa:'Free-for-all mode and match issues.',
  items:'Lost, missing or incorrectly delivered items.',
  inventory:'Inventory, ender chest or item display problems.',
  economy:'Money, shards, credits, balances or transactions.',
  trade:'Player-to-player trade disputes or failed trades.',
  clan:'Clan membership, permissions or clan features.',
  claim:'Land claims, protections or region access.',
  grief:'Report suspected griefing; include evidence if available.',
  player:'Report a player for a rule concern.',
  staff:'Raise a concern about staff conduct for review.',
  bug:'Report a reproducible bug or technical fault.',
  suggestion:'Suggest an improvement or new feature.',
  event:'Event registration, participation or event questions.',
  ban:'Request a review of a Minecraft ban or mute.',
  recovery:'Missing progress or data recovery enquiry.',
  other:'Use this if none of the listed topics fit.',
  verify:'Verification, membership access or onboarding.',
  roles:'Role access, missing roles or role requests.',
  channels:'Cannot see or access a Discord channel.',
  bot:'Bot outage, errors or unexpected bot behaviour.',
  commands:'How to use a bot command or command errors.',
  events:'Discord event registration or participation.',
  teams:'Teams, team membership or captain voting.',
  brackets:'Tournament brackets, seeding or match results.',
  tickets:'A problem with the ticket system itself.',
  voice:'Voice channel access, audio or connection problems.',
  text:'Text channel access, sending or viewing messages.',
  messages:'Message delivery, formatting or chat problems.',
  moderation:'Report a moderation concern for staff review.',
  appeal:'Request a review of a Discord moderation action.',
  application:'Questions about the staff application process.',
  partnership:'Partnership enquiries and applications.',
  community:'General community concerns or member support.',
  safety:'Report harassment or a safety concern privately.',
  permissions:'Role permissions or channel permission problems.',
  notifications:'Notification settings, pings or role mentions.',
  profile:'Nickname, profile or server identity help.',
  media:'Images, attachments, stickers or emoji issues.',
  server:'Discord server setup or configuration issue.'
};
const TICKET_CATEGORY_EMOJI = {
  emergency:'🚨',general:'💬',login:'🚪',connection:'📶',account:'👤',link:'🔗',rank:'🏅',rankup:'⬆️',
  purchase:'🛒',payment:'💳',refund:'↩️',lifesteal:'❤️',survival:'🌲',prison:'⛓️',
  oneblock:'🧱',ffa:'⚔️',items:'📦',inventory:'🎒',economy:'💰',trade:'🤝',clan:'🛡️',
  claim:'🏡',grief:'🚨',player:'👮',staff:'🧑‍💼',bug:'🐛',suggestion:'💡',event:'📅',
  ban:'⚖️',recovery:'♻️',other:'❔',verify:'✅',roles:'🎭',channels:'📁',bot:'🤖',
  commands:'⌨️',events:'📅',teams:'👥',brackets:'🏆',tickets:'🎫',voice:'🎙️',text:'💬',
  messages:'✉️',moderation:'🛡️',appeal:'⚖️',application:'📝',partnership:'🤝',
  community:'🌐',safety:'🆘',permissions:'🔐',notifications:'🔔',profile:'🪪',media:'🖼️',
  server:'🖥️'
};
function ticketMenuEmoji(value) {
  const suffix=value.split('_').slice(1).join('_');
  const guild=client.guilds.cache.get(guildId);
  const pool=guild?[...guild.emojis.cache.values()]:customEmojiPool;
  const terms=suffix.split('_');
  const match=pool.find(e=>terms.some(term=>term.length>2&&e.name.toLowerCase().includes(term)));
  if(match) return {id:match.id,name:match.name,animated:match.animated};
  return TICKET_CATEGORY_EMOJI[suffix]||'🎫';
}
function ticketPanelComponents(mcPage=0,dcPage=0) {
  const makeMenu=(kind,items,page,placeholder)=>new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('solace_ticket_select_'+kind)
      .setPlaceholder(placeholder+' — choose a topic (page '+(page+1)+'/2)')
      .addOptions(items.slice(page*25,(page+1)*25).map(([value,label])=>({
        label,
        value,
        description:TICKET_CATEGORY_HELP[value.split('_').slice(1).join('_')]||'Choose this topic to open a private support ticket.',
        emoji:ticketMenuEmoji(value)
      })))
  );
  const makePager=(kind,page)=>new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('solace_ticket_page_'+kind+'_0').setLabel('Previous '+(kind==='mc'?'Minecraft':'Discord')).setStyle(ButtonStyle.Secondary).setDisabled(page===0),
    new ButtonBuilder().setCustomId('solace_ticket_page_'+kind+'_1').setLabel('Next '+(kind==='mc'?'Minecraft':'Discord')).setStyle(ButtonStyle.Secondary).setDisabled(page===1)
  );
  return [
    makeMenu('mc',MC_TICKET_CATEGORIES,mcPage,'⛏️ Minecraft support'),
    makeMenu('dc',DC_TICKET_CATEGORIES,dcPage,'💬 Discord support'),
    makePager('mc',mcPage),
    makePager('dc',dcPage),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('solace_ticket_guide').setLabel('How tickets work').setEmoji('📘').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('solace_ticket_mine').setLabel('My open tickets').setEmoji('📂').setStyle(ButtonStyle.Primary)
    )
  ];
}

async function ensureTicketPanel() {
  const channel=await client.channels.fetch(TICKET_PANEL_CHANNEL_ID).catch(()=>null);
  if(!channel?.isTextBased()||!channel.messages) throw new Error('Configured ticket panel channel is unavailable or not text-based.');
  const settings=await getSettings(guildId);
  const marker='SolaceCore • ticket-panel-v3';
  let existing=null;
  if(settings.ticketPanelMessageId) {
    existing=await channel.messages.fetch(settings.ticketPanelMessageId).catch(()=>null);
    if(existing?.author?.id!==client.user.id) existing=null;
  }
  const recent=await channel.messages.fetch({limit:100});
  const isPanel=message=>message.author.id===client.user.id&&(
    message.embeds.some(item=>item.footer?.text===marker||item.title==='🎫 SolaceCore Support Centre')||
    message.components.some(row=>row.components.some(component=>['solace_ticket_select_mc','solace_ticket_select_dc','solace_ticket_open'].includes(component.customId)))
  );
  const matches=[...recent.values()].filter(isPanel).sort((a,b)=>a.createdTimestamp-b.createdTimestamp);
  if(!existing) existing=matches[0]||null;
  const panel=embed('SolaceCore Support Centre',
    '**Need help? You are in the right place.**\n\n'+
    'Choose the closest matching topic from the **Minecraft** or **Discord** menu. Each option explains what it covers. Use the page buttons to see every topic.\n\n'+
    '**Not sure which one to pick?** Choose General Help or Other Issue — staff can redirect your ticket.\n\n'+
    '**What happens next**\n'+
    '1. Select one topic.\n'+
    '2. A private ticket opens for you and the support team.\n'+
    '3. Explain what happened and include useful screenshots or error messages.\n\n'+
    '**Privacy:** Never share passwords, login codes, recovery keys or payment details. Staff will never ask for them.'
  ).addFields(
    {name:'⛏️ Minecraft help',value:'Joining • Ranks • Store • Survival • Lifesteal • Prison • OneBlock • Reports',inline:true},
    {name:'💬 Discord help',value:'Verification • Roles • Channels • Bot • Events • Appeals • Partnerships',inline:true},
    {name:'📂 Quick tools',value:'**How tickets work** explains the process. **My open tickets** shows your existing support rooms.',inline:false}
  ).setFooter({text:marker+' • Select a topic to begin'});
  const payload={embeds:[panel],components:ticketPanelComponents(),allowedMentions:{parse:[]}};
  if(existing) await existing.edit(payload);
  else existing=await channel.send(payload);
  const duplicates=matches.filter(message=>message.id!==existing.id);
  for(const duplicate of duplicates) await duplicate.delete().catch(error=>logError('remove duplicate ticket panel',error));
  if(settings.ticketPanelMessageId!==existing.id) {
    settings.ticketPanelMessageId=existing.id;
    await saveSettings(settings,client.user.id,guildId);
  }
  console.log('[SolaceCore Discord] Ticket panel synced; one persistent panel is active.');
}

const ticketCreationLocks = new Set();
async function createTicket(interaction, topic, category='general') {
  await interaction.deferReply({ephemeral:true});
  const lockKey=interaction.guildId+':'+interaction.user.id;
  if(ticketCreationLocks.has(lockKey)) return interaction.editReply({content:'Your ticket is already being created. Please wait a moment.',ephemeral:true});
  ticketCreationLocks.add(lockKey);
  let channel=null;
  let ticketRecordCreated=false;
  try {
    const s=await getSettings();
    const parent='1588217572568858836';
    const ticketCategory=await interaction.guild.channels.fetch(parent).catch(()=>null);
    if(!ticketCategory||ticketCategory.type!==ChannelType.GuildCategory) {
      return interaction.editReply({content:'The configured ticket category is missing or is not a category. Please contact the server team.',ephemeral:true});
    }
    if(s.ticketCategoryId!==parent) { s.ticketCategoryId=parent; await saveSettings(s,client.user.id,interaction.guildId); }
    const existing=await supabase.from('discord_tickets').select('channel_id').eq('guild_id',interaction.guildId).eq('opener_user_id',interaction.user.id).eq('status','OPEN').maybeSingle();
    if(existing.error) throw existing.error;
    if(existing.data?.channel_id) {
      const activeChannel=await interaction.guild.channels.fetch(existing.data.channel_id).catch(()=>null);
      if(activeChannel) return interaction.editReply({content:'You already have an open ticket: '+activeChannel+'.',ephemeral:true});
      const {error:staleError}=await supabase.from('discord_tickets').update({status:'CLOSED',closed_at:new Date().toISOString(),close_reason:'Ticket channel no longer exists'}).eq('guild_id',interaction.guildId).eq('channel_id',existing.data.channel_id).eq('status','OPEN');
      if(staleError) throw staleError;
    }
    channel=await interaction.guild.channels.create({
      name:`ticket-${interaction.user.username.toLowerCase().replace(/[^a-z0-9-]/g,'').slice(0,18)||'member'}`,
      type:ChannelType.GuildText,parent,
      permissionOverwrites:[
        {id:interaction.guild.roles.everyone.id,deny:[PermissionFlagsBits.ViewChannel]},
        {id:interaction.user.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory]},
        ...[...new Set([...Object.values(s.roles||{}).filter(Boolean),'1576974687240585347','1576974689572757654','1576974691841609750','1576974695645847573','1576974699185971231','1576974656840138863','1576974653933752453','1576974650695491716','1576974641329868941','1576974669351755837','1576974673068036126','1576974675400200333','1587524164938629211'])].map(id=>({id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory]}))
      ]
    });
    const {error}=await supabase.from('discord_tickets').insert({guild_id:interaction.guildId,channel_id:channel.id,opener_user_id:interaction.user.id,opener_tag:interaction.user.tag,category});
    if(error) throw error;
    ticketRecordCreated=true;
    await syncTicketChannelMeta(channel,{status:'OPEN',priority:'NORMAL',category,claimed_by:null});
    const ticketPanelEmbed=embed('🎫 Support Ticket',
      '**Opened by:** '+interaction.user+'\n**Topic:** '+clean(topic,100)+'\n**Category:** '+clean(category,80)+'\n**Status:** 🟢 OPEN\n**Priority:** 🔵 Normal\n**Claimed by:** Not claimed\n\nPlease describe your issue clearly and include relevant screenshots or error messages. A staff member will respond here. Never share passwords, login codes or payment details.');
    const ticketControls=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('solace_ticket_claim').setLabel('Claim').setEmoji('🙋').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('solace_ticket_details').setLabel('Details').setEmoji('📋').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('solace_ticket_rename').setLabel('Rename').setEmoji('✏️').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('solace_ticket_request_staff').setLabel('Request Staff').setEmoji('🔔').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('solace_ticket_add_member').setLabel('Add Member').setEmoji('➕').setStyle(ButtonStyle.Secondary)
    );
    const priorityMenu=new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId('solace_ticket_priority').setPlaceholder('Set ticket priority (staff only)').addOptions(
        {label:'Low',value:'LOW',emoji:'🟢'},
        {label:'Normal',value:'NORMAL',emoji:'🔵'},
        {label:'High',value:'HIGH',emoji:'🟠'},
        {label:'Urgent',value:'URGENT',emoji:'🔴'}
      )
    );
    const closeControls=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('solace_ticket_close').setLabel('Close Ticket').setEmoji('🔒').setStyle(ButtonStyle.Danger)
    );
    await channel.send({
      content:interaction.user.toString()+(emergency?' <@&1587776567449362512>':''),
      embeds:[ticketPanelEmbed],
      components:[ticketControls,priorityMenu,closeControls],
      allowedMentions:{users:[interaction.user.id],roles:emergency?['1587776567449362512']:[]}
    });
    return interaction.editReply({content:`Your private ticket is ready: ${channel}`,ephemeral:true});
  } catch(error) {
    if(ticketRecordCreated&&channel) {
      await supabase.from('discord_tickets').update({status:'CLOSED',closed_at:new Date().toISOString(),close_reason:'Ticket setup failed'}).eq('guild_id',interaction.guildId).eq('channel_id',channel.id).eq('status','OPEN').catch(()=>{});
    }
    if(channel) await channel.delete('Ticket setup failed; cleaning up the incomplete ticket').catch(()=>{});
    throw error;
  } finally {
    ticketCreationLocks.delete(lockKey);
  }
}

async function eventTeamForGuild(teamId,gid) {
  const {data,error}=await supabase.from('discord_event_teams').select('*').eq('id',teamId).eq('guild_id',gid).maybeSingle();
  if(error) throw error; return data;
}
async function syncTeamChannelAccess(guild,team,userId,allow) {
  for(const channelId of [team.text_channel_id,team.voice_channel_id].filter(Boolean)) {
    const channel=await guild.channels.fetch(channelId).catch(()=>null);
    if(!channel) continue;
    if(allow) await channel.permissionOverwrites.edit(userId,{ViewChannel:true,ReadMessageHistory:true,SendMessages:channel.type===ChannelType.GuildText,Connect:channel.type===ChannelType.GuildVoice});
    else await channel.permissionOverwrites.delete(userId).catch(()=>{});
  }
}

function ticketPriorityLabel(priority='NORMAL') { return ({LOW:'🟢 Low',NORMAL:'🔵 Normal',HIGH:'🟠 High',URGENT:'🔴 Urgent'})[priority]||'🔵 Normal'; }
async function syncTicketChannelMeta(channel,ticket) {
  if(!channel?.setTopic||!ticket) return;
  const topic='SolaceCore Ticket | Status: '+(ticket.status||'OPEN')+' | Priority: '+ticketPriorityLabel(ticket.priority)+' | Category: '+clean(ticket.category||'General',80)+' | Claimed: '+(ticket.claimed_by?'Yes':'No');
  await channel.setTopic(topic.slice(0,1024)).catch(error=>logError('sync ticket status/priority',error));
}
async function canManageTicket(i) {
  if(i.memberPermissions?.has(PermissionFlagsBits.ManageChannels)||i.memberPermissions?.has(PermissionFlagsBits.Administrator)) return true;
  const settings=await getSettings(i.guildId);
  const staffRoleIds=Object.values(settings.roles||{}).filter(Boolean);
  return Boolean(i.member?.roles?.cache?.some(role=>staffRoleIds.includes(role.id)));
}

const STAFF_APPLICATION_REVIEWER_ROLE_IDS = ['1576974656840138863','1576974669351755837','1576974673068036126','1576974675400200333'];
const STAFF_ON_LEAVE_ROLE_ID = '1588756062830596117';
const STAFF_LOA_ROLE_IDS = ['1587750613263847445','1576974656840138863','1576974669351755837','1576974673068036126','1576974675400200333','1576974678776352848','1576974687240585347','1576974695645847573','1576974691841609750','1576974689572757654','1576974699185971231','1576974702285693029','1576974713715163196','1587524164938629211','1587776567449362512','1588221823055823080','1588221824490147983','1588221826046103723','1588221827996713071','1588221829951135846','1576974641329868941','1576974650695491716'];

async function findActiveLOARequest(userId,guildId) {
  const {data,error}=await supabase.from('discord_staff_leave_requests')
    .select('id,status,ends_at')
    .eq('guild_id',guildId)
    .eq('discord_user_id',userId)
    .in('status',['PENDING','APPROVED'])
    .order('created_at',{ascending:false})
    .limit(25);
  if(error) throw error;
  const now=Date.now();
  return (data||[]).find(row=>row.status==='PENDING'||(row.status==='APPROVED'&&Number.isFinite(new Date(row.ends_at).getTime())&&new Date(row.ends_at).getTime()>=now))||null;
}

const STAFF_APPLICATION_QUESTIONS = [
  {key:'availability',label:'Availability',title:'Availability',prompt:'When are you generally available to help? Give approximate days/times and your timezone. No need to share a detailed school or work timetable.',placeholder:'For example: evenings, weekends • IST',max:350},
  {key:'experience',label:'Relevant experience',title:'Relevant experience',prompt:'What experience or skills would help you in this team? Previous staff experience is not required — explain what you have learned, made or helped with.',placeholder:'A few genuine sentences are enough',max:850},
  {key:'motivation',label:'Why this team?',title:'Why you want to join',prompt:'Why did you choose this team, and what useful contribution would you like to make to SolaceCore?',placeholder:'Tell us what interests you and what you can contribute',max:850},
  {key:'teamwork',label:'Teamwork',title:'Teamwork and communication',prompt:'If you are unsure how to handle a task or cannot finish something on time, what would you do?',placeholder:'Explain how you would communicate and ask for help',max:700},
  {key:'final_note',label:'Anything else?',title:'Anything else? (optional)',prompt:'Is there anything else you want the review team to know? You can type SKIP if you have nothing else to add.',placeholder:'Optional final note',max:700}
];

const STAFF_APPLICATION_CATEGORIES = [
  {label:'Discord Staff',value:'Discord Staff',description:'Moderation, administration and community management',emoji:'🛡️'},
  {label:'Minecraft Staff',value:'Minecraft Staff',description:'In-game support, gameplay moderation and server help',emoji:'⛏️'},
  {label:'Developer',value:'Developer',description:'Plugins, bots, websites and technical development',emoji:'💻'},
  {label:'Builder',value:'Builder',description:'World building, maps, spawns and structures',emoji:'🏗️'},
  {label:'Designer',value:'Designer',description:'Graphics, branding, UI and visual design',emoji:'🎨'},
  {label:'Media & Content',value:'Media & Content',description:'Videos, clips, social posts and community content',emoji:'🎬'},
  {label:'Event Team',value:'Event Team',description:'Planning, hosting and managing community events',emoji:'🎉'},
  {label:'Support Team',value:'Support Team',description:'Member assistance, tickets and troubleshooting',emoji:'🎧'},
  {label:'Community & Partnerships',value:'Community & Partnerships',description:'Partnerships, outreach and community relations',emoji:'🤝'},
  {label:'Other',value:'Other',description:'A different skill or contribution to SolaceCore',emoji:'✨'}
];

const STAFF_APPLICATION_EXTRA_QUESTIONS = {
  'Discord Staff': [
    {key:'staff_judgement',label:'Moderation judgement',title:'Moderation judgement',prompt:'How would you make a fair moderation decision when two people give different accounts of the same incident?',placeholder:'Explain how you would check context and apply rules consistently',max:1000}
  ],
  'Minecraft Staff': [
    {key:'minecraft_username',label:'Minecraft username',title:'Minecraft username',prompt:'What is your Minecraft username? If you do not have one yet, type N/A.',placeholder:'In-game username or N/A',max:16},
    {key:'mc_experience',label:'Minecraft experience',title:'Minecraft experience',prompt:'Which SolaceCore game modes do you know best, and what common player issues could you help with?',placeholder:'Describe your game knowledge and relevant experience',max:1000},
    {key:'mc_scenario',label:'In-game scenario',title:'In-game scenario',prompt:'A player reports suspected cheating but you did not witness it. How would you gather information and handle the report fairly?',placeholder:'Describe the checks you would make and when you would escalate',max:1000}
  ],
  'Developer': [
    {key:'dev_skills',label:'Technical skills',title:'Technical skills',prompt:'Which programming languages, frameworks or development tools do you know, and how would you rate your experience with each?',placeholder:'List tools and describe what you have built',max:1200},
    {key:'dev_work',label:'Projects or portfolio',title:'Projects and portfolio',prompt:'Describe a project you have built or contributed to. What did you personally work on? You may share public project links, but never share passwords or private keys.',placeholder:'Project details, your contribution and optional public links',max:1200},
    {key:'dev_debug',label:'Problem solving',title:'Debugging and problem solving',prompt:'A feature you built suddenly stops working after an update. How would you investigate, test and communicate the fix?',placeholder:'Walk us through your debugging process',max:1000}
  ],
  'Builder': [
    {key:'build_style',label:'Building experience',title:'Building experience',prompt:'What styles of builds are you comfortable creating, and which building tools do you use?',placeholder:'Describe your style and tools',max:1000},
    {key:'build_portfolio',label:'Build portfolio',title:'Build portfolio',prompt:'Describe or share examples of builds you have made. Explain what you personally created.',placeholder:'Public screenshots or portfolio links are welcome',max:1200},
    {key:'build_feedback',label:'Working from a brief',title:'Working from a brief',prompt:'How would you handle a build request with a fixed theme, size and deadline when your first design does not match the brief?',placeholder:'Explain how you would revise and communicate',max:1000}
  ],
  'Designer': [
    {key:'design_tools',label:'Design tools',title:'Design tools and skills',prompt:'Which design tools do you use, and what types of graphics or interfaces can you create?',placeholder:'Describe tools and experience',max:1000},
    {key:'design_portfolio',label:'Design portfolio',title:'Design portfolio',prompt:'Share public examples of your design work and explain which parts you created.',placeholder:'Public portfolio links are optional',max:1200},
    {key:'design_feedback',label:'Design feedback',title:'Responding to feedback',prompt:'How do you handle feedback when a design needs several revisions or a different direction?',placeholder:'Explain your revision process',max:1000}
  ],
  'Media & Content': [
    {key:'media_tools',label:'Content tools',title:'Content creation tools',prompt:'Which tools do you use for video, audio, streaming or social content?',placeholder:'List tools and experience',max:1000},
    {key:'media_examples',label:'Content examples',title:'Content examples',prompt:'Describe or share public examples of content you have created and your role in making it.',placeholder:'Optional public links',max:1200},
    {key:'media_plan',label:'Content planning',title:'Content planning',prompt:'How would you plan a piece of content that represents SolaceCore accurately and respectfully?',placeholder:'Describe your planning and review steps',max:1000}
  ],
  'Event Team': [
    {key:'event_ideas',label:'Event ideas',title:'Event ideas',prompt:'Suggest one event for SolaceCore. Explain its rules, how members would join and how you would keep it fair.',placeholder:'Give a practical event idea',max:1200},
    {key:'event_management',label:'Event management',title:'Managing an event',prompt:'What would you do if an event is delayed, a host becomes unavailable or players disagree about the result?',placeholder:'Describe communication and backup plans',max:1000}
  ],
  'Support Team': [
    {key:'support_process',label:'Support process',title:'Support process',prompt:'A member asks for help with an issue you do not understand. How would you investigate it and keep the member updated?',placeholder:'Describe your support steps',max:1000},
    {key:'support_example',label:'Support example',title:'Support example',prompt:'Give an example of how you would explain a technical or game-related solution to a new player in simple language.',placeholder:'Write a short example reply',max:1000}
  ],
  'Community & Partnerships': [
    {key:'partner_outreach',label:'Partnership outreach',title:'Partnership outreach',prompt:'How would you decide whether another community is a suitable partner for SolaceCore?',placeholder:'Explain your checks and communication',max:1000},
    {key:'partner_conflict',label:'Partnership issue',title:'Handling partnership issues',prompt:'A partner community does something that concerns our members. How would you raise the issue professionally and escalate it if needed?',placeholder:'Describe your approach',max:1000}
  ],
  'Other': [
    {key:'other_contribution',label:'Your contribution',title:'Your proposed contribution',prompt:'What specific skill or role would you like to contribute, and what would you need to get started?',placeholder:'Describe your idea and relevant experience',max:1200}
  ]
};

function getStaffApplicationQuestions(applicationType) {
  return [...STAFF_APPLICATION_QUESTIONS,...(STAFF_APPLICATION_EXTRA_QUESTIONS[applicationType]||STAFF_APPLICATION_EXTRA_QUESTIONS.Other)];
}

async function sendStaffApplicationDM(user,applicationId,applicationType,index) {
  const questions=getStaffApplicationQuestions(applicationType),q=questions[index];
  if(!q) return;
  const progress=Math.round(((index+1)/questions.length)*100);
  const questionEmbed=embed(applicationType+' application • '+(index+1)+'/'+questions.length,'**Progress:** '+progress+'%\n\n'+q.prompt+'\n\n**Reply to this DM with your answer.**'+(q.key==='final_note'?' Type **SKIP** if you have nothing to add.':'')+'\n\nType `!cancel` or use the button below to cancel at any time.',0x263b57);
  questionEmbed.setFooter({text:'SolaceCore • Your answers are saved privately.'});
  const controls=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('sc_staff_cancel_'+applicationId).setLabel('Cancel application').setEmoji('✖️').setStyle(ButtonStyle.Danger));
  await user.send({embeds:[questionEmbed],components:[controls]});
}

function staffApplicationReviewEmbeds(app,answers,applicationType='Discord Staff',revealAnswers=false) {
  const questions=getStaffApplicationQuestions(applicationType);
  const embeds=[embed('Staff application • '+(revealAnswers?'Private answer review':'New submission'),
    '**Applicant:** <@'+app.discord_user_id+'>\n**Discord:** '+clean(app.discord_tag,80)+
    '\n**Category:** '+clean(applicationType,80)+
    '\n**Preferred role:** '+clean(answers.preferred_role||app.position||applicationType,80)+
    '\n**Minecraft:** '+clean(answers.minecraft_username||'Not provided',16)+
    '\n**Status:** '+clean(revealAnswers?(app.status||'SUBMITTED'):'SUBMITTED',40)+
    '\n**Application ID:** '+app.id+
    (revealAnswers?'\n\n**Private reviewer view — do not share outside the recruitment team.**':'\n\n**Answers are hidden. Use the View full answers button to reveal them privately.**'),
    0x263b57)];
  if(revealAnswers) {
    for(let start=0;start<questions.length;start+=5) {
      const part=questions.slice(start,start+5);
      const e=embed('Private answers • '+(start+1)+'–'+Math.min(start+5,questions.length),'Answers submitted by <@'+app.discord_user_id+'>.',0x1d2d45);
      e.addFields(part.map(q=>({name:q.title,value:clean(answers[q.key]||'No answer',950)||'No answer',inline:false})));
      embeds.push(e);
    }
    const extra=Object.entries(answers||{}).filter(([key])=>!questions.some(q=>q.key===key)&&key!=='minecraft_username'&&key!=='preferred_role');
    if(extra.length) {
      const e=embed('Additional application information','Other submitted details.',0x1d2d45);
      e.addFields(extra.slice(0,10).map(([key,value])=>({name:clean(key.replace(/_/g,' '),200),value:clean(value,950)||'No answer',inline:false})));
      embeds.push(e);
    }
  }
  return embeds;
}

async function handleLOAInteraction(i) {
  if(i.isButton()&&i.customId==='sc_loa_request') {
    const settings=await getSettings(i.guildId);
    const allowed=[...STAFF_LOA_ROLE_IDS,...Object.values(settings.roles||{}).filter(Boolean),STAFF_ON_LEAVE_ROLE_ID];
    if(!i.member?.roles?.cache?.some(r=>allowed.includes(r.id))&&!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return i.reply({content:'Only current SolaceCore staff, Owner and Co-Owners can request leave.',ephemeral:true});
    const active=await findActiveLOARequest(i.user.id,i.guildId);
    if(active) return i.reply({content:'You already have an active leave request ('+active.id+', '+active.status+'). Finish or withdraw that request before submitting another.',ephemeral:true});
    const modal=new ModalBuilder().setCustomId('sc_loa_request_modal').setTitle('Submit a staff leave request');
    modal.addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('starts_at').setLabel('When does your leave start? (DD/MM/YYYY)').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(10).setPlaceholder('02/01/2027')),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('ends_at').setLabel('Return date (DD/MM/YYYY) — required').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(10).setPlaceholder('05/01/2027')),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('reason').setLabel('Reason (avoid sensitive personal details)').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(700))
    );
    return i.showModal(modal);
  }
  if(i.isButton()&&i.customId==='sc_loa_mine') {
    const {data,error}=await supabase.from('discord_staff_leave_requests').select('id,starts_at,ends_at,reason,status,created_at,reviewed_at').eq('guild_id',i.guildId).eq('discord_user_id',i.user.id).order('created_at',{ascending:false}).limit(8);
    if(error) throw error;
    if(!data?.length) return i.reply({content:'You have no leave requests yet. Use Request leave to submit one.',ephemeral:true});
    const body=data.map((r,n)=>'**'+(n+1)+'. '+r.status+'**\nStart: '+formatLOADate(r.starts_at)+'\nReturn date: '+formatLOADate(r.ends_at,'end')+'\nReason: '+clean(r.reason,180)+(r.reviewed_at?'\nReviewed: <t:'+Math.floor(new Date(r.reviewed_at).getTime()/1000)+':R>':'')).join('\n\n');
    const pending=data.find(r=>r.status==='PENDING');
    const components=pending?[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('sc_loa_withdraw_'+pending.id).setLabel('Withdraw pending request').setStyle(ButtonStyle.Danger))]:[];
    return i.reply({embeds:[embed('Your staff leave requests',body,0x263b57)],components,ephemeral:true});
  }
  if(i.isButton()&&i.customId==='sc_loa_policy') {
    return i.reply({embeds:[embed('Staff leave • Guidelines',
      '**How to request leave**\n1. Click **Request leave**.\n2. Enter your start date.\n3. Enter your required return date.\n4. Add a short reason and submit.\n5. Wait for the private approval or decline DM.\n\n**While on leave**\nYour staff access is paused automatically when approved leave begins. You can still use this portal to check your request.\n\n**If plans change**\nWithdraw a request while it is pending. If it is already approved, contact management to change or end your leave early.\n\n**Date format**\nUse `DD/MM/YYYY` for both dates. Dates use India Standard Time; no time or timezone is needed.\n\n**Privacy**\nKeep your reason brief. Internal reviewer notes remain private.',0x263b57)],ephemeral:true});
  }
  if(i.isButton()&&i.customId.startsWith('sc_loa_withdraw_')) {
    const id=i.customId.slice('sc_loa_withdraw_'.length);
    const {data,error}=await supabase.from('discord_staff_leave_requests').update({status:'WITHDRAWN',reviewed_by:i.user.id,reviewed_at:new Date().toISOString()}).eq('id',id).eq('guild_id',i.guildId).eq('discord_user_id',i.user.id).eq('status','PENDING').select('id').maybeSingle();
    if(error) throw error;
    if(!data) return i.reply({content:'That request is no longer pending or does not belong to you.',ephemeral:true});
    await supabase.from('discord_staff_records').insert({guild_id:i.guildId,discord_user_id:i.user.id,action:'LEAVE_WITHDRAWN',details:{request_id:id},actor_id:i.user.id});
    return i.reply({content:'Your pending leave request has been withdrawn. The record remains in your history.',ephemeral:true});
  }
  if(i.isModalSubmit()&&i.customId==='sc_loa_request_modal') {
    await i.deferReply({ephemeral:true});
    const starts=parseLOADate(i.fields.getTextInputValue('starts_at').trim(),'start');
    const endsRaw=i.fields.getTextInputValue('ends_at').trim();
    const ends=parseLOADate(endsRaw,'end');
    const reason=clean(i.fields.getTextInputValue('reason'),700);
    if(!starts||!Number.isFinite(starts.getTime())||starts.getTime()<Date.now()-60000||!ends||!Number.isFinite(ends.getTime())||ends<=starts) return i.editReply({content:'Enter both dates as DD/MM/YYYY. The return date is required and must be after the start date.'});
    const active=await findActiveLOARequest(i.user.id,i.guildId);
    if(active) return i.editReply({content:'You already have an active leave request ('+active.id+', '+active.status+'). Finish or withdraw that request before submitting another.'});
    const {data,error}=await supabase.from('discord_staff_leave_requests').insert({guild_id:i.guildId,discord_user_id:i.user.id,starts_at:starts.toISOString(),ends_at:ends.toISOString(),reason}).select('id,guild_id,discord_user_id,starts_at,ends_at,reason,status,created_at').single();
    if(error) throw error;
    try {
      await sendLOAReviewCard(data);
      await supabase.from('discord_staff_records').insert({guild_id:i.guildId,discord_user_id:i.user.id,action:'LEAVE_SUBMITTED',details:{request_id:data.id,starts_at:data.starts_at,ends_at:data.ends_at},actor_id:i.user.id});
      return i.editReply({content:'Your request has been submitted to management. Request ID: '+data.id+'. You can track it using My requests.'});
    } catch(e) {
      logError('LOA review card delivery',e);
      return i.editReply({content:'Your request was saved, but the review queue could not be notified. Please contact management and provide request ID: '+data.id+'.'});
    }
  }
  if(i.isButton()&&i.customId.startsWith('sc_loa_review_')) {
    const parts=i.customId.split('_');
    const action=parts[3], id=parts.slice(4).join('_');
    const settings=await getSettings(i.guildId);
    if(!isLOAReviewer(i,settings)) return i.reply({content:'Only authorised LOA reviewers can use these controls.',ephemeral:true});
    const {data:row,error}=await supabase.from('discord_staff_leave_requests').select('id,guild_id,discord_user_id,starts_at,ends_at,reason,status,created_at').eq('id',id).eq('guild_id',i.guildId).maybeSingle();
    if(error) throw error;
    if(!row) return i.reply({content:'Leave request not found.',ephemeral:true});
    if(action==='history') {
      const {data:records,error:historyError}=await supabase.from('discord_staff_records').select('action,details,actor_id,created_at').eq('guild_id',i.guildId).eq('discord_user_id',row.discord_user_id).order('created_at',{ascending:false}).limit(15);
      if(historyError) throw historyError;
      const body=(records||[]).filter(x=>String(x.action).startsWith('LEAVE_')).map(x=>'**'+x.action+'** • <t:'+Math.floor(new Date(x.created_at).getTime()/1000)+':R>\nBy <@'+(x.actor_id||'0')+'> • '+clean(JSON.stringify(x.details||{}),220)).join('\n\n')||'No previous leave history.';
      return i.reply({embeds:[embed('Staff leave history • <@'+row.discord_user_id+'>',body,0x263b57)],ephemeral:true});
    }
    if(action==='note'||action==='info') {
      const modal=new ModalBuilder().setCustomId('sc_loa_'+action+'_modal_'+id).setTitle(action==='note'?'Private internal note':'Request more information');
      modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('text').setLabel(action==='note'?'Internal note (reviewers only)':'Question for the applicant').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(900)));
      return i.showModal(modal);
    }
    if(!['approve','decline'].includes(action)) return i.reply({content:'Unknown LOA action.',ephemeral:true});
    if(row.status!=='PENDING') return i.reply({content:'This request is already '+row.status+'.',ephemeral:true});
    const status=action==='approve'?'APPROVED':'DECLINED';
    const {data:updated,error:updateError}=await supabase.from('discord_staff_leave_requests').update({status,reviewed_by:i.user.id,reviewed_at:new Date().toISOString()}).eq('id',id).eq('guild_id',i.guildId).eq('status','PENDING').select('id').maybeSingle();
    if(updateError) throw updateError;
    if(!updated) return i.reply({content:'Another reviewer has already processed this request.',ephemeral:true});
    await supabase.from('discord_staff_records').insert({guild_id:i.guildId,discord_user_id:row.discord_user_id,action:'LEAVE_'+status,details:{request_id:id},actor_id:i.user.id});
    const user=await client.users.fetch(row.discord_user_id).catch(()=>null);
    if(user) await user.send('Your SolaceCore staff leave request ('+id+') was '+status.toLowerCase()+'. Reviewed by '+i.user.tag+'.').catch(()=>{});
    if(status==='APPROVED') await processLOAAccess().catch(e=>logError('apply approved LOA access',e));
    const revised=EmbedBuilder.from(i.message.embeds[0]).setTitle('🗓️ Staff leave request • '+status).setDescription((i.message.embeds[0].description||'')+'\n\n**Decision:** '+status+' by <@'+i.user.id+'>');
    await i.message.edit({embeds:[revised],components:[],allowedMentions:{parse:[]}});
    return i.reply({content:'Leave request '+status.toLowerCase()+'. Applicant notification attempted and audit record saved.',ephemeral:true});
  }
  if(i.isModalSubmit()&&(i.customId.startsWith('sc_loa_note_modal_')||i.customId.startsWith('sc_loa_info_modal_'))) {
    const isNote=i.customId.startsWith('sc_loa_note_modal_');
    const id=i.customId.slice(isNote?'sc_loa_note_modal_'.length:'sc_loa_info_modal_'.length);
    const settings=await getSettings(i.guildId);
    if(!isLOAReviewer(i,settings)) return i.reply({content:'Only authorised LOA reviewers can use this form.',ephemeral:true});
    const textValue=clean(i.fields.getTextInputValue('text'),900);
    const {data:row,error}=await supabase.from('discord_staff_leave_requests').select('id,discord_user_id,status').eq('id',id).eq('guild_id',i.guildId).maybeSingle();
    if(error) throw error;
    if(!row) return i.reply({content:'Leave request not found.',ephemeral:true});
    if(isNote) {
      const {error:recordError}=await supabase.from('discord_staff_records').insert({guild_id:i.guildId,discord_user_id:row.discord_user_id,action:'LEAVE_INTERNAL_NOTE',details:{request_id:id,note:textValue},actor_id:i.user.id});
      if(recordError) throw recordError;
      return i.reply({content:'Internal note saved to the staff audit history. It was not sent to the applicant.',ephemeral:true});
    }
    const user=await client.users.fetch(row.discord_user_id).catch(()=>null);
    if(!user) return i.reply({content:'Could not DM the applicant. Ask them to enable DMs or contact them through staff channels.',ephemeral:true});
    await user.send('Management needs more information about your SolaceCore leave request '+id+':\n\n'+textValue).catch(()=>null);
    await supabase.from('discord_staff_records').insert({guild_id:i.guildId,discord_user_id:row.discord_user_id,action:'LEAVE_INFO_REQUESTED',details:{request_id:id,question:textValue},actor_id:i.user.id});
    return i.reply({content:'Information request sent privately to the applicant.',ephemeral:true});
  }
  return false;
}

async function handleInteraction(i) {
  const loaHandled=await handleLOAInteraction(i);
  if(loaHandled!==false) return loaHandled;
  if(i.isButton()&&(i.customId.startsWith('sc_staff_demote_accept_')||i.customId.startsWith('sc_staff_demote_deny_'))) {
    if(!i.member?.roles?.cache?.has('1576974641329868941')) return i.reply({content:'Only an Owner can accept or deny staff demotion requests. Co-Owners are not authorised for this review.',ephemeral:true});
    const accepting=i.customId.startsWith('sc_staff_demote_accept_');
    const recordId=i.customId.slice(accepting?'sc_staff_demote_accept_'.length:'sc_staff_demote_deny_'.length);
    const {data:record,error}=await supabase.from('discord_staff_records').select('id,discord_user_id,action,details,actor_id').eq('id',recordId).eq('guild_id',i.guildId).maybeSingle();
    if(error) throw error;
    if(!record||record.action!=='DEMOTION_PENDING') return i.reply({content:'This demotion request is no longer pending or could not be found.',ephemeral:true});
    const {data:claimed,error:claimError}=await supabase.from('discord_staff_records').update({action:'DEMOTION_PROCESSING'}).eq('id',recordId).eq('action','DEMOTION_PENDING').select('id').maybeSingle();
    if(claimError) throw claimError;
    if(!claimed) return i.reply({content:'Another Owner has already reviewed or is processing this request.',ephemeral:true});
    const targetMember=await i.guild.members.fetch(record.discord_user_id).catch(()=>null);
    const details=record.details||{};
    if(accepting) {
      const removeRole=i.guild.roles.cache.get(details.removed_role_id);
      const addRole=i.guild.roles.cache.get(details.added_role_id);
      if(!targetMember||!removeRole||!addRole||!targetMember.roles.cache.has(removeRole.id)||removeRole.managed||addRole.managed||removeRole.position>=i.guild.members.me.roles.highest.position||addRole.position>=i.guild.members.me.roles.highest.position) {
        await supabase.from('discord_staff_records').update({action:'DEMOTION_PENDING'}).eq('id',recordId);
        return i.reply({content:'The member or one of the selected roles is unavailable, or the bot cannot manage the roles. The request remains pending.',ephemeral:true});
      }
      try {
        await targetMember.roles.remove(removeRole,'Owner-approved SolaceCore staff demotion');
        try { await targetMember.roles.add(addRole,'Owner-approved SolaceCore staff demotion'); }
        catch(error) { await targetMember.roles.add(removeRole,'Rollback failed Owner-approved demotion').catch(()=>{}); throw error; }
      } catch(error) {
        await supabase.from('discord_staff_records').update({action:'DEMOTION_PENDING'}).eq('id',recordId);
        throw error;
      }
      const {error:updateError}=await supabase.from('discord_staff_records').update({action:'DEMOTION',actor_id:i.user.id,details:{...details,decision:'ACCEPTED',reviewed_by:i.user.id,reviewed_at:new Date().toISOString()}}).eq('id',recordId);
      if(updateError) {
        await targetMember.roles.remove(addRole,'Rollback unrecorded demotion').catch(()=>{});
        await targetMember.roles.add(removeRole,'Rollback unrecorded demotion').catch(()=>{});
        await supabase.from('discord_staff_records').update({action:'DEMOTION_PENDING'}).eq('id',recordId);
        throw updateError;
      }
      await targetMember.send({embeds:[embed('SolaceCore • Demotion approved','An Owner approved the staff demotion. **Rank:** '+removeRole.name+' → '+addRole.name+'\n**Reason:** '+clean(details.reason||'Not provided',900),0xe0a13a)]}).catch(()=>{});
    } else {
      const {error:updateError}=await supabase.from('discord_staff_records').update({action:'DEMOTION_DENIED',actor_id:i.user.id,details:{...details,decision:'DENIED',reviewed_by:i.user.id,reviewed_at:new Date().toISOString()}}).eq('id',recordId);
      if(updateError) {
        await supabase.from('discord_staff_records').update({action:'DEMOTION_PENDING'}).eq('id',recordId);
        throw updateError;
      }
      if(targetMember) await targetMember.send({embeds:[embed('SolaceCore • Demotion request denied','An Owner denied the demotion request. **Reason:** '+clean(details.reason||'Not provided',900),0x8b95a5)]}).catch(()=>{});
    }
    const decisionText=accepting?'✅ **ACCEPTED** by <@'+i.user.id+'>':'❌ **DENIED** by <@'+i.user.id+'>';
    await i.message.edit({content:'**Owner review completed** • '+decisionText,components:[],allowedMentions:{parse:[]}}).catch(()=>{});
    return i.reply({content:accepting?'Demotion approved and rank updated.':'Demotion request denied. No rank changes were made.',ephemeral:true});
  }
  if(i.isButton()&&i.customId.startsWith('sc_mod_history_')) {
    const caseId=i.customId.slice('sc_mod_history_'.length);
    const settings=await getSettings(i.guildId);
    if(!await isModerationReviewer(i,settings)) return i.reply({content:'Only authorised reviewers can view moderation history.',ephemeral:true});
    const {data:current,error:currentError}=await supabase.from('discord_moderation_cases').select('target_user_id').eq('id',caseId).eq('guild_id',i.guildId).maybeSingle();
    if(currentError) throw currentError;
    if(!current) return i.reply({content:'Moderation case not found.',ephemeral:true});
    const {data:rows,error}=await supabase.from('discord_moderation_cases').select('id,action,reason,status,requested_by,reviewed_by,created_at,duration_seconds,decision_note').eq('guild_id',i.guildId).eq('target_user_id',current.target_user_id).order('created_at',{ascending:false}).limit(10);
    if(error) throw error;
    const body=(rows||[]).map((x,n)=>'**'+(n+1)+'. '+x.action+' — '+x.status+'**\nCase: `'+x.id+'`\nReason: '+clean(x.reason,160)+'\nRequested by <@'+x.requested_by+'>'+(x.reviewed_by?' • Reviewed by <@'+x.reviewed_by+'>':'')+' • <t:'+Math.floor(new Date(x.created_at).getTime()/1000)+':R>').join('\n\n')||'No previous moderation cases found.';
    return i.reply({embeds:[embed('Moderation history • <@'+current.target_user_id+'>',body,0x263b57)],ephemeral:true});
  }
  if(i.isButton()&&i.customId.startsWith('sc_mod_close_')) {
    const caseId=i.customId.slice('sc_mod_close_'.length);
    const settings=await getSettings(i.guildId);
    if(!await isModerationReviewer(i,settings)) return i.reply({content:'Only authorised moderation reviewers can close and delete this case channel.',ephemeral:true});
    const {data:caseRow,error:readError}=await supabase.from('discord_moderation_cases').select('id,status,ticket_channel_id,review_channel_id,review_message_id,decision_note').eq('id',caseId).eq('guild_id',i.guildId).maybeSingle();
    if(readError) throw readError;
    if(!caseRow) return i.reply({content:'Moderation case not found.',ephemeral:true});
    if(caseRow.status==='CLOSED') return i.reply({content:'This moderation case is already closed.',ephemeral:true});
    if(!['APPROVED','DENIED','FAILED','PENDING','PROCESSING'].includes(caseRow.status)) return i.reply({content:'This case cannot be closed from its current status.',ephemeral:true});
    await i.deferReply({ephemeral:true});
    const {error:updateError}=await supabase.from('discord_moderation_cases').update({status:'CLOSED',decision_note:[caseRow.decision_note,'Case channel closed and deleted by '+i.user.tag+' ('+i.user.id+') at '+new Date().toISOString()].filter(Boolean).join('\n').slice(0,2000),updated_at:new Date().toISOString()}).eq('id',caseId).eq('guild_id',i.guildId);
    if(updateError) throw updateError;
    const reviewChannel=caseRow.review_channel_id?await i.guild.channels.fetch(caseRow.review_channel_id).catch(()=>null):null;
    if(reviewChannel?.isTextBased()&&caseRow.review_message_id) {
      const reviewMessage=await reviewChannel.messages.fetch(caseRow.review_message_id).catch(()=>null);
      if(reviewMessage) {
        const reviewEmbed=reviewMessage.embeds[0]?EmbedBuilder.from(reviewMessage.embeds[0]):embed('Moderation case closed','Case '+caseId+' has been closed.');
        reviewEmbed.setDescription((reviewEmbed.data.description||'')+'\n\n**Case status:** 🔒 CLOSED — case channel deleted by <@'+i.user.id+'>.');
        await reviewMessage.edit({embeds:[reviewEmbed],components:[],allowedMentions:{parse:[]}}).catch(()=>{});
      }
    }
    const channel=caseRow.ticket_channel_id?await i.guild.channels.fetch(caseRow.ticket_channel_id).catch(()=>null):null;
    if(channel) await channel.delete('Moderation case '+caseId+' closed by '+i.user.tag);
    return i.editReply({content:'Moderation case `'+caseId+'` is now closed. Its Discord channel has been deleted; the case record and audit history remain saved.'});
  }
  if(i.isButton()&&i.customId.startsWith('sc_mod_claim_')) {
    const caseId=i.customId.slice('sc_mod_claim_'.length);
    const settings=await getSettings(i.guildId);
    if(!await isModerationReviewer(i,settings)) return i.reply({content:'Only authorised reviewers can claim moderation cases.',ephemeral:true});
    const {data:caseRow,error}=await supabase.from('discord_moderation_cases').select('id,status,claimed_by').eq('id',caseId).eq('guild_id',i.guildId).maybeSingle();
    if(error) throw error;
    if(!caseRow||caseRow.status!=='PENDING') return i.reply({content:'This moderation case is no longer pending.',ephemeral:true});
    if(caseRow.claimed_by&&caseRow.claimed_by!==i.user.id) return i.reply({content:'This case is already claimed by <@'+caseRow.claimed_by+'>.',ephemeral:true});
    const {error:updateError}=await supabase.from('discord_moderation_cases').update({claimed_by:i.user.id,updated_at:new Date().toISOString()}).eq('id',caseId).eq('status','PENDING');
    if(updateError) throw updateError;
    return i.reply({content:'You have claimed moderation case `'+caseId+'`. Another reviewer cannot decide it unless they have management override.',ephemeral:true});
  }
  if(i.isButton()&&i.customId.startsWith('sc_mod_evidence_')) {
    const caseId=i.customId.slice('sc_mod_evidence_'.length);
    const {data:caseRow,error}=await supabase.from('discord_moderation_cases').select('id,target_user_id,status').eq('id',caseId).eq('guild_id',i.guildId).maybeSingle();
    if(error) throw error;
    if(!caseRow||caseRow.target_user_id!==i.user.id||!['PENDING','PROCESSING'].includes(caseRow.status)) return i.reply({content:'Only the member involved can add information while this case is under review.',ephemeral:true});
    const modal=new ModalBuilder().setCustomId('sc_mod_evidence_modal_'+caseId).setTitle('Add information to case');
    modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('evidence').setLabel('Your response or evidence').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000).setPlaceholder('Explain your side or add relevant evidence links.')));
    return i.showModal(modal);
  }
  if(i.isModalSubmit()&&i.customId.startsWith('sc_mod_evidence_modal_')) {
    const caseId=i.customId.slice('sc_mod_evidence_modal_'.length);
    const response=clean(i.fields.getTextInputValue('evidence'),1000);
    const {data:caseRow,error}=await supabase.from('discord_moderation_cases').select('id,target_user_id,status,evidence,ticket_channel_id,review_channel_id,review_message_id').eq('id',caseId).eq('guild_id',i.guildId).maybeSingle();
    if(error) throw error;
    if(!caseRow||caseRow.target_user_id!==i.user.id||!['PENDING','PROCESSING'].includes(caseRow.status)) return i.reply({content:'This case is no longer accepting member responses.',ephemeral:true});
    const evidence=[...(Array.isArray(caseRow.evidence)?caseRow.evidence:[]),{text:response,added_by:i.user.id,added_at:new Date().toISOString(),type:'member_response'}];
    const {error:updateError}=await supabase.from('discord_moderation_cases').update({evidence,updated_at:new Date().toISOString()}).eq('id',caseId);
    if(updateError) throw updateError;
    const ticket=caseRow.ticket_channel_id?await client.channels.fetch(caseRow.ticket_channel_id).catch(()=>null):null;
    if(ticket?.isTextBased()) await ticket.send({embeds:[embed('Member response • '+i.user.tag,response,0x3498db)],allowedMentions:{parse:[]}});
    const review=caseRow.review_channel_id?await client.channels.fetch(caseRow.review_channel_id).catch(()=>null):null;
    if(review?.isTextBased()) await review.send({content:'📎 New member response for moderation case `'+caseId+'` • <#'+(caseRow.ticket_channel_id||'')+'>',allowedMentions:{parse:[]}});
    return i.reply({content:'Your response has been added to the moderation case for staff to review.',ephemeral:true});
  }
  if(i.isButton()&&i.customId.startsWith('sc_mod_approve_')) {
    const caseId=i.customId.slice('sc_mod_approve_'.length);
    return decideModerationCase(i,caseId,true);
  }
  if(i.isButton()&&i.customId.startsWith('sc_mod_deny_')) {
    const caseId=i.customId.slice('sc_mod_deny_'.length);
    return decideModerationCase(i,caseId,false);
  }
  if(i.isButton()&&i.customId.startsWith('sc_mod_note_')) {
    const caseId=i.customId.slice('sc_mod_note_'.length);
    const settings=await getSettings(i.guildId);
    if(!await isModerationReviewer(i,settings)) return i.reply({content:'Only authorised reviewers can add internal staff notes.',ephemeral:true});
    const {data:caseRow,error}=await supabase.from('discord_moderation_cases').select('id,status').eq('id',caseId).eq('guild_id',i.guildId).maybeSingle();
    if(error) throw error;
    if(!caseRow) return i.reply({content:'Moderation case not found.',ephemeral:true});
    const modal=new ModalBuilder().setCustomId('sc_mod_note_modal_'+caseId).setTitle('Add internal staff note');
    modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('note').setLabel('Private note (not sent to member)').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000)));
    return i.showModal(modal);
  }
  if(i.isModalSubmit()&&i.customId.startsWith('sc_mod_note_modal_')) {
    const caseId=i.customId.slice('sc_mod_note_modal_'.length);
    const settings=await getSettings(i.guildId);
    if(!await isModerationReviewer(i,settings)) return i.reply({content:'Only authorised reviewers can add internal staff notes.',ephemeral:true});
    const note=clean(i.fields.getTextInputValue('note'),1000);
    const {data:caseRow,error}=await supabase.from('discord_moderation_cases').select('id,notes,status,ticket_channel_id').eq('id',caseId).eq('guild_id',i.guildId).maybeSingle();
    if(error) throw error;
    if(!caseRow) return i.reply({content:'Moderation case not found.',ephemeral:true});
    const notes=[...(Array.isArray(caseRow.notes)?caseRow.notes:[]),{author_id:i.user.id,author_tag:i.user.tag,note,created_at:new Date().toISOString()}];
    const {error:updateError}=await supabase.from('discord_moderation_cases').update({notes,updated_at:new Date().toISOString()}).eq('id',caseId);
    if(updateError) throw updateError;
    const ticket=caseRow.ticket_channel_id?await client.channels.fetch(caseRow.ticket_channel_id).catch(()=>null):null;
    if(ticket?.isTextBased()) await ticket.send({embeds:[embed('🔒 Internal staff note','**Added by:** '+i.user+'\n**Note:** '+note,0x5865f2)],allowedMentions:{parse:[]}});
    return i.reply({content:'Internal staff note saved. It was not sent to the member by DM.',ephemeral:true});
  }

  if(i.isButton()&&i.customId==='sc_staff_reapply') {
    const menu=new StringSelectMenuBuilder().setCustomId('sc_staff_category_select').setPlaceholder('Choose the team for your new application').addOptions(STAFF_APPLICATION_CATEGORIES.map(c=>({label:c.label,value:c.value,description:c.description,emoji:c.emoji})));
    return i.reply({ephemeral:true,content:'Start a fresh application. Your previous application and its review history will remain available to staff.',components:[new ActionRowBuilder().addComponents(menu)]});
  }
  if(i.isButton()&&i.customId.startsWith('sc_staff_stage_')) {
    const raw=i.customId.slice('sc_staff_stage_'.length);
    const split=raw.lastIndexOf('_');
    const id=raw.slice(0,split), stage=raw.slice(split+1);
    const isReviewer=i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.Administrator)||STAFF_APPLICATION_REVIEWER_ROLE_IDS.some(r=>i.member?.roles?.cache?.has(r));
    if(!isReviewer) return i.reply({content:'Only authorised application reviewers can update application stages.',ephemeral:true});
    const stages={SHORTLISTED:'SHORTLISTED',HOLD:'ON_HOLD',SECOND:'SECOND_OPINION',REVIEW:'REVIEWING'};
    const next=stages[stage];
    if(!next) return i.reply({content:'Unknown application stage.',ephemeral:true});
    const {data:app,error}=await supabase.from('discord_staff_applications').select('id,status,discord_user_id,application_type').eq('id',id).eq('guild_id',i.guildId).maybeSingle();
    if(error) throw error;
    if(!app) return i.reply({content:'Application not found.',ephemeral:true});
    if(['APPROVED','DECLINED','WITHDRAWN'].includes(String(app.status||'').toUpperCase())) return i.reply({content:'This application has a final decision. Reopen it before changing its review stage.',ephemeral:true});
    const {error:updateError}=await supabase.from('discord_staff_applications').update({status:next,updated_at:new Date().toISOString()}).eq('id',id).eq('guild_id',i.guildId);
    if(updateError) throw updateError;
    const labels={SHORTLISTED:'Shortlisted',ON_HOLD:'Placed on hold',SECOND_OPINION:'Second opinion requested',REVIEWING:'Returned to review'};
    const {error:activityError}=await supabase.from('discord_staff_application_activity').insert({guild_id:i.guildId,application_id:id,actor_user_id:i.user.id,action:next,details:{previous_status:app.status||'SUBMITTED',new_status:next}});
    if(activityError) throw activityError;
    const updated=EmbedBuilder.from(i.message.embeds[0]);
    const desc=updated.data.description||'';
    updated.setDescription(desc.replace(/\\*\\*Review status:\\*\\*[^\\n]*/,'**Review status:** **'+labels[next]+'**'));
    await i.message.edit({embeds:[updated],allowedMentions:{parse:[]}}).catch(()=>{});
    const applicant=await client.users.fetch(app.discord_user_id).catch(()=>null);
    if(applicant) await applicant.send('Your **'+clean(app.application_type||'staff',70)+'** application is now: **'+labels[next]+'**.').catch(()=>{});
    return i.reply({content:'Application stage updated: **'+labels[next]+'**. The review card, applicant update and history have been updated.',ephemeral:true});
  }
  if(i.isButton()&&i.customId==='sc_staff_status') {
    const {data:apps,error}=await supabase.from('discord_staff_applications').select('id,application_type,status,created_at,updated_at,application_channel_id').eq('guild_id',i.guildId).eq('discord_user_id',i.user.id).order('created_at',{ascending:false}).limit(5);
    if(error) throw error;
    if(!apps?.length) return i.reply({content:'You do not have a staff application yet. Use Start Application to begin.',ephemeral:true});
    const labels={DRAFT:'In progress — answer your latest DM question',SUBMITTED:'Submitted — waiting for review',REVIEWING:'Under review',SHORTLISTED:'Shortlisted',ON_HOLD:'On hold',SECOND_OPINION:'Additional review requested',INTERVIEW:'Interview stage',APPROVED:'Accepted',DECLINED:'Not accepted',WITHDRAWN:'Withdrawn',UNDER_REVIEW:'Under review'};
    const description=apps.map((a,n)=>'**'+(n+1)+'. '+clean(a.application_type||'Staff',70)+'**\nStatus: **'+(labels[String(a.status||'').toUpperCase()]||String(a.status||'Unknown').replace(/_/g,' '))+'**\nApplication: '+a.id.slice(0,8)+(a.application_channel_id?' • <#'+a.application_channel_id+'>':'')+'\nUpdated: <t:'+Math.floor(new Date(a.updated_at||a.created_at).getTime()/1000)+':R>').join('\n\n');
    const latest=apps[0],active=['DRAFT','SUBMITTED','REVIEWING','SHORTLISTED','ON_HOLD','SECOND_OPINION','INTERVIEW','UNDER_REVIEW'].includes(String(latest.status||'').toUpperCase());
    const controls=active&&String(latest.status).toUpperCase()!=='DRAFT'?[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('sc_staff_withdraw_'+latest.id).setLabel('Withdraw latest application').setEmoji('↩️').setStyle(ButtonStyle.Danger))]:[];
    return i.reply({ephemeral:true,embeds:[embed('Your SolaceCore applications',description,0x263b57)],components:controls});
  }
  if(i.isButton()&&i.customId.startsWith('sc_staff_withdraw_')) {
    const id=i.customId.slice('sc_staff_withdraw_'.length);
    const {data:app,error}=await supabase.from('discord_staff_applications').select('id,status,application_type').eq('id',id).eq('guild_id',i.guildId).eq('discord_user_id',i.user.id).maybeSingle();
    if(error) throw error;
    if(!app) return i.reply({content:'Application not found. You can only withdraw your own application.',ephemeral:true});
    if(!['DRAFT','SUBMITTED','REVIEWING','SHORTLISTED','ON_HOLD','SECOND_OPINION','INTERVIEW','UNDER_REVIEW'].includes(String(app.status||'').toUpperCase())) return i.reply({content:'This application is already final and cannot be withdrawn.',ephemeral:true});
    const {error:updateError}=await supabase.from('discord_staff_applications').update({status:'WITHDRAWN',updated_at:new Date().toISOString()}).eq('id',id).eq('guild_id',i.guildId).eq('discord_user_id',i.user.id);
    if(updateError) throw updateError;
    const {error:activityError}=await supabase.from('discord_staff_application_activity').insert({guild_id:i.guildId,application_id:id,actor_user_id:i.user.id,action:'WITHDRAWN',details:{previous_status:app.status}});
    if(activityError) throw activityError;
    return i.update({content:'Your '+clean(app.application_type||'staff',70)+' application has been withdrawn.',embeds:[],components:[]});
  }
  if(i.isButton()&&i.customId.startsWith('sc_staff_claim_')) {
    const id=i.customId.slice('sc_staff_claim_'.length);
    const isReviewer=i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.Administrator)||STAFF_APPLICATION_REVIEWER_ROLE_IDS.some(r=>i.member?.roles?.cache?.has(r));
    if(!isReviewer) return i.reply({content:'Only authorised application reviewers can claim applications.',ephemeral:true});
    const {data:app,error}=await supabase.from('discord_staff_applications').select('id,reviewer_id,status').eq('id',id).eq('guild_id',i.guildId).maybeSingle();
    if(error) throw error;
    if(!app) return i.reply({content:'Application not found.',ephemeral:true});
    const manager=i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.Administrator);
    if(app.reviewer_id&&app.reviewer_id!==i.user.id&&!manager) return i.reply({content:'Already claimed by <@'+app.reviewer_id+'>. A manager can reassign it.',ephemeral:true});
    const {error:updateError}=await supabase.from('discord_staff_applications').update({reviewer_id:i.user.id,updated_at:new Date().toISOString()}).eq('id',id).eq('guild_id',i.guildId);
    if(updateError) throw updateError;
    const {error:activityError}=await supabase.from('discord_staff_application_activity').insert({guild_id:i.guildId,application_id:id,actor_user_id:i.user.id,action:app.reviewer_id&&app.reviewer_id!==i.user.id?'REASSIGNED':'CLAIMED',details:{previous_reviewer_id:app.reviewer_id||null,reviewer_tag:i.user.tag}});
    if(activityError) throw activityError;
    return i.reply({content:(app.reviewer_id&&app.reviewer_id!==i.user.id?'Application reassigned to ':'Application claimed by ')+i.user+'.',ephemeral:true});
  }
  if(i.isButton()&&['sc_staff_note_','sc_staff_ask_','sc_staff_score_'].some(prefix=>i.customId.startsWith(prefix))) {
    const prefix=['sc_staff_note_','sc_staff_ask_','sc_staff_score_'].find(p=>i.customId.startsWith(p));
    const id=i.customId.slice(prefix.length);
    const isReviewer=i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.Administrator)||STAFF_APPLICATION_REVIEWER_ROLE_IDS.some(r=>i.member?.roles?.cache?.has(r));
    if(!isReviewer) return i.reply({content:'Only authorised application reviewers can use this control.',ephemeral:true});
    const modal=new ModalBuilder().setCustomId(prefix.replace('sc_staff_','sc_staff_modal_')+id).setTitle(prefix==='sc_staff_note_'?'Private reviewer note':prefix==='sc_staff_ask_'?'Request applicant information':'Application evaluation');
    if(prefix==='sc_staff_note_') modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('body').setLabel('Internal note (reviewers only)').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1500)));
    if(prefix==='sc_staff_ask_') modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('body').setLabel('Question for the applicant').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000)));
    if(prefix==='sc_staff_score_') {
      modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('scores').setLabel('Skills, communication, reliability (0-10)').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(30)));
      modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('summary').setLabel('Evaluation summary').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000)));
    }
    return i.showModal(modal);
  }
  if(i.isButton()&&i.customId.startsWith('sc_staff_history_')) {
    const id=i.customId.slice('sc_staff_history_'.length);
    const isReviewer=i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.Administrator)||STAFF_APPLICATION_REVIEWER_ROLE_IDS.some(r=>i.member?.roles?.cache?.has(r));
    if(!isReviewer) return i.reply({content:'Only authorised reviewers can view application history.',ephemeral:true});
    const {data:rows,error}=await supabase.from('discord_staff_application_activity').select('action,actor_user_id,details,created_at').eq('guild_id',i.guildId).eq('application_id',id).order('created_at',{ascending:false}).limit(12);
    if(error) throw error;
    const body=(rows||[]).map(x=>'• **'+clean(x.action,50)+'** — <@'+x.actor_user_id+'> • <t:'+Math.floor(new Date(x.created_at).getTime()/1000)+':R>'+((x.details?.note||x.details?.summary||x.details?.question)?'\n'+clean(x.details.note||x.details.summary||x.details.question,220):'')).join('\n')||'No recorded actions yet.';
    return i.reply({ephemeral:true,embeds:[embed('Application activity history',body,0x5865f2)]});
  }
  if(i.isModalSubmit()&&['sc_staff_modal_note_','sc_staff_modal_ask_','sc_staff_modal_score_'].some(p=>i.customId.startsWith(p))) {
    const prefix=['sc_staff_modal_note_','sc_staff_modal_ask_','sc_staff_modal_score_'].find(p=>i.customId.startsWith(p));
    const id=i.customId.slice(prefix.length);
    const isReviewer=i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.Administrator)||STAFF_APPLICATION_REVIEWER_ROLE_IDS.some(r=>i.member?.roles?.cache?.has(r));
    if(!isReviewer) return i.reply({content:'Only authorised application reviewers can use this control.',ephemeral:true});
    const {data:app,error}=await supabase.from('discord_staff_applications').select('id,discord_user_id,reviewer_notes').eq('id',id).eq('guild_id',i.guildId).maybeSingle();
    if(error) throw error;
    if(!app) return i.reply({content:'Application not found.',ephemeral:true});
    if(prefix==='sc_staff_modal_note_') {
      const note=clean(i.fields.getTextInputValue('body'),1500);
      const {error:e}=await supabase.from('discord_staff_applications').update({reviewer_notes:(app.reviewer_notes?app.reviewer_notes+'\n':'')+'['+new Date().toISOString()+'] '+i.user.tag+': '+note,updated_at:new Date().toISOString()}).eq('id',id);
      if(e) throw e;
      await supabase.from('discord_staff_application_activity').insert({guild_id:i.guildId,application_id:id,actor_user_id:i.user.id,action:'INTERNAL_NOTE',details:{note}});
      return i.reply({content:'Private reviewer note saved. It is not sent to the applicant.',ephemeral:true});
    }
    if(prefix==='sc_staff_modal_ask_') {
      const question=clean(i.fields.getTextInputValue('body'),1000);
      const applicant=await client.users.fetch(app.discord_user_id).catch(()=>null);
      if(!applicant) return i.reply({content:'Could not DM the applicant. Their privacy settings may block messages.',ephemeral:true});
      await applicant.send({embeds:[embed('SolaceCore • More information requested','The review team has a follow-up question about your application.\n\n'+question+'\n\nReply to this DM with your answer.',0x3498db)]});
      await supabase.from('discord_staff_application_activity').insert({guild_id:i.guildId,application_id:id,actor_user_id:i.user.id,action:'INFO_REQUESTED',details:{question}});
      return i.reply({content:'Question sent to the applicant by DM.',ephemeral:true});
    }
    const scores=clean(i.fields.getTextInputValue('scores'),30),summary=clean(i.fields.getTextInputValue('summary'),1000);
    await supabase.from('discord_staff_application_activity').insert({guild_id:i.guildId,application_id:id,actor_user_id:i.user.id,action:'EVALUATED',details:{scores,summary}});
    return i.reply({content:'Evaluation saved to application history.',ephemeral:true});
  }
  if(i.isButton()&&i.customId==='sc_staff_apply_guidelines') {
    return i.reply({ephemeral:true,embeds:[embed('Staff Application Guidelines',
      `**Before applying**
• Be respectful, honest and patient.
• Give detailed, genuine answers.
• Previous staff experience is helpful, not required.
• Never share passwords or private account details.

**What we look for**
Good judgement, calm communication, fairness, reliability, teamwork and willingness to ask senior staff for help.

**Application format**
After you choose a team category, the bot sends your questions directly to your Discord DMs, one at a time. Reply to each DM; every answer is saved before the next question is sent. A private interview channel is created only if the review team invites you to interview.

**Review process**
Your completed application goes to the private staff review channel. Shortlisted applicants may be invited to an interview. Applying does not guarantee a position.`,0x263b57)]});
  }
  if(i.isButton()&&i.customId==='sc_staff_apply_open') {
    const menu=new StringSelectMenuBuilder().setCustomId('sc_staff_category_select').setPlaceholder('Choose the team you want to apply for').addOptions(
      STAFF_APPLICATION_CATEGORIES.map(c=>({label:c.label,value:c.value,description:c.description,emoji:c.emoji}))
    );
    return i.reply({ephemeral:true,content:'**Which SolaceCore team would you like to apply for?** Choose the category that best matches what you want to contribute.',components:[new ActionRowBuilder().addComponents(menu)]});
  }
  if(i.isStringSelectMenu()&&i.customId==='sc_staff_category_select') {
    await i.deferReply({ephemeral:true});
    const applicationType=i.values[0];
    if(!STAFF_APPLICATION_CATEGORIES.some(c=>c.value===applicationType)) return i.editReply({content:'Please choose a valid application category.'});
    const {data:existing,error:lookupError}=await supabase.from('discord_staff_applications').select('id,application_channel_id,status,application_type').eq('guild_id',i.guildId).eq('discord_user_id',i.user.id).in('status',['DRAFT','SUBMITTED','REVIEWING','INTERVIEW','ON_HOLD']).limit(1);
    if(lookupError) throw lookupError;
    if(existing?.length) {
      const active=existing[0];
      if(active.application_channel_id) return i.editReply({content:'You already have an active application/interview ticket: <#'+active.application_channel_id+'>.'});
      if(active.status==='DRAFT') return i.editReply({content:'You already have an application in progress. Check your DMs from SolaceCore and reply to the latest question.'});
      return i.editReply({content:'You already have an active **'+clean(active.application_type||'staff',80)+'** application. Its current status is **'+active.status.replace('_',' ')+'**. You do not need to apply again.'});
    }
    const settings=await getSettings(i.guildId);
    const reviewId=settings.staffApplicationsChannelId||settings.channels?.staffApplications;
    const review=reviewId?await client.channels.fetch(reviewId).catch(()=>null):null;
    if(!review?.isTextBased()||typeof review.send!=='function') return i.editReply({content:'Applications are temporarily unavailable because the private review channel is not configured. Please contact management.'});
    const {data:app,error}=await supabase.from('discord_staff_applications').insert({
      guild_id:i.guildId,discord_user_id:i.user.id,discord_tag:i.user.tag,minecraft_username:null,
      position:applicationType,application_type:applicationType,application_mode:'DM',answers:{},status:'DRAFT',current_question:0
    }).select('id').single();
    if(error) throw error;
    try {
      await i.user.send({embeds:[embed('SolaceCore • '+applicationType+' application','Thanks for applying to the **'+applicationType+'** team. I will ask you a series of questions here, one at a time. Reply directly to each DM; your answers are saved automatically.\n\nYou can take your time. Please do not send passwords, login codes or private account details.',0x263b57)]});
      await sendStaffApplicationDM(i.user,app.id,applicationType,0);
      return i.editReply({content:'Your **'+applicationType+'** application has started. I have sent the first question to your Discord DMs. Reply to the bot there to continue.'});
    } catch(dmError) {
      await supabase.from('discord_staff_applications').delete().eq('id',app.id).eq('guild_id',i.guildId);
      return i.editReply({content:'I could not DM you. Please enable direct messages from this server, then select your application category again.'});
    }
  }
  if(i.isButton()&&i.customId.startsWith('sc_staff_cancel_')) {
    const applicationId=i.customId.slice('sc_staff_cancel_'.length);
    const {data:app,error}=await supabase.from('discord_staff_applications').select('id,guild_id,status,application_type').eq('id',applicationId).eq('discord_user_id',i.user.id).eq('status','DRAFT').maybeSingle();
    if(error) throw error;
    if(!app) return i.reply({content:'This application is no longer active.',ephemeral:true});
    const {data:cancelled,error:updateError}=await supabase.from('discord_staff_applications').update({status:'WITHDRAWN',updated_at:new Date().toISOString()}).eq('id',applicationId).eq('guild_id',app.guild_id).eq('discord_user_id',i.user.id).eq('status','DRAFT').select('id').maybeSingle();
    if(updateError) throw updateError;
    if(!cancelled) return i.reply({content:'This application has already been submitted or cancelled.',ephemeral:true});
    await supabase.from('discord_staff_application_activity').insert({guild_id:app.guild_id,application_id:app.id,actor_user_id:i.user.id,action:'WITHDRAWN',details:{source:'DM cancel button',previous_status:'DRAFT'}});
    await i.update({content:'Your **'+clean(app.application_type||'staff',70)+'** application has been cancelled. Your saved answers were not sent for review. You can start again from the staff application panel.',embeds:[],components:[]});
    return;
  }
  if(i.isButton()&&i.customId.startsWith('sc_staff_done_')) {
    await i.deferUpdate();
    const applicationId=i.customId.slice('sc_staff_done_'.length);
    const {data:app,error}=await supabase.from('discord_staff_applications')
      .select('id,guild_id,discord_user_id,discord_tag,application_type,application_mode,current_question,answers,status,position,minecraft_username')
      .eq('id',applicationId).eq('discord_user_id',i.user.id).eq('status','DRAFT').eq('application_mode','DM').maybeSingle();
    if(error) throw error;
    if(!app) { await i.message.edit({components:[]}).catch(()=>{}); return i.user.send('This application is no longer active. If you need help, contact the staff team.').catch(()=>{}); }
    const questions=getStaffApplicationQuestions(app.application_type||'Discord Staff');
    const index=Number(app.current_question||0),q=questions[index];
    if(!q||!Object.prototype.hasOwnProperty.call(app.answers||{},q.key)) { await i.user.send('Please answer the current question before moving on.').catch(()=>{}); return; }
    const nextIndex=index+1;
    if(nextIndex<questions.length) {
      const {data:updated,error:updateError}=await supabase.from('discord_staff_applications').update({current_question:nextIndex}).eq('id',app.id).eq('status','DRAFT').eq('current_question',index).select('id').maybeSingle();
      if(updateError) throw updateError;
      if(!updated) { await i.message.edit({components:[]}).catch(()=>{}); return i.user.send('This question has already been advanced. Check your latest DM from SolaceCore.').catch(()=>{}); }
      await i.message.edit({components:[]}).catch(()=>{});
      await sendStaffApplicationDM(i.user,app.id,app.application_type||'Discord Staff',nextIndex);
      return;
    }
    const settings=await getSettings(app.guild_id);
    const reviewId=settings.staffApplicationsChannelId||settings.channels?.staffApplications;
    const review=reviewId?await client.channels.fetch(reviewId).catch(()=>null):null;
    if(!review?.isTextBased()||typeof review.send!=='function') { await i.user.send('Your answers are saved, but the staff review queue is unavailable. Your application has not been lost.').catch(()=>{}); return; }
    const reviewEmbeds=staffApplicationReviewEmbeds(app,app.answers||{},app.application_type||'Discord Staff');
    const reviewButtons=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('sc_staff_review_'+app.id+'_REVIEWING').setLabel('Start review').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('sc_staff_review_'+app.id+'_INTERVIEW').setLabel('Interview').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('sc_staff_review_'+app.id+'_ON_HOLD').setLabel('Hold').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('sc_staff_review_'+app.id+'_APPROVED').setLabel('Accept').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('sc_staff_review_'+app.id+'_DECLINED').setLabel('Deny').setStyle(ButtonStyle.Danger)
    );
    const answerButtons=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('sc_staff_answers_'+app.id).setLabel('View full answers').setEmoji('📋').setStyle(ButtonStyle.Secondary)
    );
    const workflowButtons=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('sc_staff_claim_'+app.id).setLabel('Claim').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('sc_staff_note_'+app.id).setLabel('Internal note').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('sc_staff_ask_'+app.id).setLabel('Ask applicant').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('sc_staff_score_'+app.id).setLabel('Evaluate').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('sc_staff_history_'+app.id).setLabel('History').setStyle(ButtonStyle.Secondary)
    );
    const stageButtons=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('sc_staff_stage_'+app.id+'_SHORTLISTED').setLabel('Shortlist').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('sc_staff_stage_'+app.id+'_HOLD').setLabel('Hold').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('sc_staff_stage_'+app.id+'_SECOND').setLabel('Second opinion').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('sc_staff_stage_'+app.id+'_REVIEW').setLabel('Return to review').setStyle(ButtonStyle.Secondary)
    );
    const posted=await review.send({embeds:reviewEmbeds,components:[reviewButtons,answerButtons,workflowButtons,stageButtons],allowedMentions:{users:[app.discord_user_id]}});
    const {data:submitted,error:submitError}=await supabase.from('discord_staff_applications').update({status:'SUBMITTED',current_question:questions.length,minecraft_username:app.answers?.minecraft_username||null,position:app.answers?.preferred_role||app.application_type}).eq('id',app.id).eq('status','DRAFT').select('id').maybeSingle();
    if(submitError||!submitted) {
      await posted.delete().catch(()=>{});
      if(submitError) throw submitError;
      return i.user.send('Your application status changed before submission. Please contact the staff team.').catch(()=>{});
    }
    await i.message.edit({components:[]}).catch(()=>{});
    await i.user.send('All '+questions.length+' answers have been saved. Your application has been submitted to the private staff review team.').catch(()=>{});
    return;
  }
  if(i.isButton()&&i.customId.startsWith('sc_interview_claim_')) {
    const applicationId=i.customId.slice('sc_interview_claim_'.length);
    const isReviewer=i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.Administrator)||STAFF_APPLICATION_REVIEWER_ROLE_IDS.some(id=>i.member?.roles?.cache?.has(id));
    if(!isReviewer) return i.reply({content:'Only designated application reviewers can claim this interview.',ephemeral:true});
    const {data:interviewApp,error:interviewError}=await supabase.from('discord_staff_applications').select('id,reviewer_id').eq('id',applicationId).eq('guild_id',i.guildId).maybeSingle();
    if(interviewError) throw interviewError;
    if(!interviewApp) return i.reply({content:'Application not found.',ephemeral:true});
    if(interviewApp.reviewer_id&&interviewApp.reviewer_id!==i.user.id&&!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)&&!i.memberPermissions?.has(PermissionFlagsBits.Administrator)) return i.reply({content:'This application is assigned to <@'+interviewApp.reviewer_id+'>. Ask a manager to reassign it first.',ephemeral:true});
    const {error:claimError}=await supabase.from('discord_staff_applications').update({reviewer_id:i.user.id,updated_at:new Date().toISOString()}).eq('id',applicationId).eq('guild_id',i.guildId);
    if(claimError) throw claimError;
    const {error:claimLogError}=await supabase.from('discord_staff_application_activity').insert({guild_id:i.guildId,application_id:applicationId,actor_user_id:i.user.id,action:'INTERVIEW_CLAIMED',details:{reviewer_tag:i.user.tag}});
    if(claimLogError) throw claimLogError;
    await i.deferUpdate();
    const topic='SolaceCore Interview Ticket | OPEN | Application '+applicationId+' | Claimed by '+i.user.id;
    await i.channel.setTopic(topic).catch(()=>{});
    const updatedEmbed=EmbedBuilder.from(i.message.embeds[0]);
    updatedEmbed.setDescription((updatedEmbed.data.description||'').replace('**Claimed by:** Not claimed','**Claimed by:** <@'+i.user.id+'>'));
    const closeRow=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('sc_interview_claim_'+applicationId).setLabel('Claim interview').setEmoji('🙋').setStyle(ButtonStyle.Success).setDisabled(true),
      new ButtonBuilder().setCustomId('sc_staff_answers_'+applicationId).setLabel('View answers').setEmoji('📋').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('sc_interview_close_'+applicationId).setLabel('Close interview').setEmoji('🔒').setStyle(ButtonStyle.Danger)
    );
    await i.message.edit({embeds:[updatedEmbed],components:[closeRow]});
    return i.followUp({content:'Interview ticket claimed by you.',ephemeral:true});
  }
  if(i.isButton()&&i.customId.startsWith('sc_staff_answers_')) {
    const applicationId=i.customId.slice('sc_staff_answers_'.length);
    const isReviewer=i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.Administrator)||STAFF_APPLICATION_REVIEWER_ROLE_IDS.some(id=>i.member?.roles?.cache?.has(id));
    if(!isReviewer) return i.reply({content:'Only designated application reviewers can view these answers.',ephemeral:true});
    const {data:app,error}=await supabase.from('discord_staff_applications').select('id,discord_user_id,discord_tag,application_type,position,answers').eq('id',applicationId).eq('guild_id',i.guildId).maybeSingle();
    if(error) throw error;
    if(!app) return i.reply({content:'Application not found.',ephemeral:true});
    const answerEmbeds=staffApplicationReviewEmbeds(app,app.answers||{},app.application_type||'Discord Staff',true);
    return i.reply({embeds:answerEmbeds,ephemeral:true});
  }
  if(i.isButton()&&i.customId.startsWith('sc_interview_close_')) {
    const applicationId=i.customId.slice('sc_interview_close_'.length);
    const isReviewer=i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.Administrator)||STAFF_APPLICATION_REVIEWER_ROLE_IDS.some(id=>i.member?.roles?.cache?.has(id));
    if(!isReviewer) return i.reply({content:'Only designated application reviewers can close this interview.',ephemeral:true});
    await i.deferUpdate();
    const {data:app,error}=await supabase.from('discord_staff_applications').select('id,discord_user_id,discord_tag,application_type,position,status').eq('id',applicationId).eq('guild_id',i.guildId).maybeSingle();
    if(error) throw error;
    if(app?.discord_user_id) await i.channel.permissionOverwrites.edit(app.discord_user_id,{ViewChannel:true,SendMessages:false,ReadMessageHistory:true}).catch(()=>{});
    const closedName=i.channel.name.startsWith('closed-')?i.channel.name:('closed-'+i.channel.name).slice(0,100);
    await i.channel.setName(closedName).catch(()=>{});
    await i.channel.setTopic('SolaceCore Interview Ticket | CLOSED | Application '+applicationId).catch(()=>{});
    const closedEmbed=embed('SolaceCore • Interview closed','This interview ticket has been closed by <@'+i.user.id+'>. The applicant can still view the conversation, but cannot send messages. Authorised reviewers can retain access for reference.',0x747f8d);
    await i.message.edit({embeds:[closedEmbed],components:[]});
    const settings=await getSettings(i.guildId);
    const reviewId=settings.staffApplicationsChannelId||settings.channels?.staffApplications||'1587775021353541645';
    const review=await client.channels.fetch(reviewId).catch(()=>null);
    if(review?.isTextBased()) {
      const recent=await review.messages.fetch({limit:100}).catch(()=>null);
      const reviewMessage=recent?.find(m=>m.author.id===client.user.id&&m.embeds.some(e=>(e.description||'').includes(applicationId)));
      if(reviewMessage) {
        const card=embed('Staff application • INTERVIEW • TICKET CLOSED',
          '**Applicant:** <@'+app.discord_user_id+'>\n**Category:** '+clean(app.application_type||'Discord Staff',80)+'\n**Role:** '+clean(app.position,80)+'\n**Application ID:** '+applicationId+'\n**Review status:** **INTERVIEW — TICKET CLOSED**\n**Interview room:** 🔒 <#'+i.channel.id+'> (closed)',
          0x747f8d);
        const controls=new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('sc_staff_review_'+applicationId+'_REVIEWING').setLabel('Return to review').setStyle(ButtonStyle.Primary),
          new ButtonBuilder().setCustomId('sc_staff_review_'+applicationId+'_APPROVED').setLabel('Accept').setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId('sc_staff_review_'+applicationId+'_DECLINED').setLabel('Deny').setStyle(ButtonStyle.Danger)
        );
        await reviewMessage.edit({embeds:[card],components:[controls],allowedMentions:{parse:[]}});
      }
    }
    return i.followUp({content:'Interview ticket closed. The review card now clearly shows that the interview ticket is closed; the application remains pending a final decision.',ephemeral:true});
  }
  if(i.isButton()&&i.customId.startsWith('sc_staff_review_')) {
    const parts=i.customId.split('_'),applicationId=parts[3],nextStatus=parts[4];
    const allowedStatuses=['REVIEWING','INTERVIEW','ON_HOLD','APPROVED','DECLINED'];
    if(!allowedStatuses.includes(nextStatus)) return i.reply({content:'That review action is not valid.',ephemeral:true});
    const isReviewer=i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.Administrator)||STAFF_APPLICATION_REVIEWER_ROLE_IDS.some(id=>i.member?.roles?.cache?.has(id));
    if(!isReviewer) return i.reply({content:'Only the designated application reviewers can review staff applications.',ephemeral:true});
    await i.deferUpdate();
    const {data:app,error}=await supabase.from('discord_staff_applications').select('id,discord_user_id,position,application_type,application_channel_id,discord_tag').eq('id',applicationId).eq('guild_id',i.guildId).maybeSingle();
    if(error) throw error;
    if(!app) return i.followUp({content:'Application not found. It may already have been removed.',ephemeral:true});
    let interviewChannel=app.application_channel_id?await i.guild.channels.fetch(app.application_channel_id).catch(()=>null):null;
    if(nextStatus==='INTERVIEW'&&!interviewChannel) {
      const parent=await i.guild.channels.fetch('1588217572568858836').catch(()=>null);
      if(!parent||parent.type!==ChannelType.GuildCategory) return i.followUp({content:'The configured interview ticket category is unavailable. Please contact an administrator.',ephemeral:true});
      const applicant=await client.users.fetch(app.discord_user_id).catch(()=>null);
      const reviewerRoles=(await Promise.all(STAFF_APPLICATION_REVIEWER_ROLE_IDS.map(id=>i.guild.roles.fetch(id).catch(()=>null)))).filter(Boolean);
      interviewChannel=await i.guild.channels.create({
        name:'interview-'+(applicant?.username||app.discord_user_id).toLowerCase().replace(/[^a-z0-9-]/g,'').slice(0,18),
        type:ChannelType.GuildText,parent:parent.id,
        topic:'SolaceCore Interview Ticket | OPEN | Application '+applicationId,
        permissionOverwrites:[
          {id:i.guild.roles.everyone.id,deny:[PermissionFlagsBits.ViewChannel]},
          {id:app.discord_user_id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.AttachFiles]},
          ...reviewerRoles.map(role=>({id:role.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.EmbedLinks,PermissionFlagsBits.AttachFiles]}))
        ],
        reason:'Create private staff application interview room'
      });
      const interviewPanel=embed('SolaceCore • Staff Interview Ticket','**Applicant:** <@'+app.discord_user_id+'>\n**Category:** '+clean(app.application_type||'Staff',80)+'\n**Application ID:** '+applicationId+'\n**Status:** 🟢 OPEN\n**Claimed by:** Not claimed\n\nUse this private channel to conduct the interview. Review the submitted application answers in the staff application review channel. Keep notes professional and never request passwords or login codes.',0x3498db);
      const interviewControls=new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('sc_interview_claim_'+applicationId).setLabel('Claim interview').setEmoji('🙋').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('sc_staff_answers_'+applicationId).setLabel('View answers').setEmoji('📋').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('sc_interview_close_'+applicationId).setLabel('Close interview').setEmoji('🔒').setStyle(ButtonStyle.Danger)
      );
      await interviewChannel.send({content:'<@'+app.discord_user_id+'>',embeds:[interviewPanel],components:[interviewControls],allowedMentions:{users:[app.discord_user_id]}});
    }
    const applicant=await i.guild.members.fetch(app.discord_user_id).catch(()=>null);
    const applicationRoleIds={
      'Discord Staff':'1576974702285693029',
      'Minecraft Staff':'1588221823055823080',
      'Developer':'1576974678776352848',
      'Builder':'1588221824490147983',
      'Designer':'1588221826046103723',
      'Media & Content':'1576974713715163196',
      'Event Team':'1588221827996713071',
      'Support Team':'1576974699185971231',
      'Community & Partnerships':'1587524164938629211',
      'Other':'1588221829951135846'
    };
    const mappedRoleId=applicationRoleIds[app.application_type]||null;
    const normalizeRoleName=value=>String(value||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
    const staffRole=(mappedRoleId?await i.guild.roles.fetch(mappedRoleId).catch(()=>null):null)
      ||i.guild.roles.cache.find(role=>normalizeRoleName(role.name)===normalizeRoleName(app.position));
    let roleNote='';
    if(nextStatus==='APPROVED') {
      if(applicant&&staffRole) {
        if(!applicant.roles.cache.has(staffRole.id)) await applicant.roles.add(staffRole,'Accepted SolaceCore staff application '+applicationId);
        roleNote='\n**Staff role:** '+staffRole;
      } else if(!staffRole) {
        roleNote='\n**Staff role:** No matching Discord role was found. Create a role named **'+clean(app.position||app.application_type||'Staff',80)+'** to enable automatic role assignment.';
      }
    } else if(nextStatus==='DECLINED') {
      if(applicant&&staffRole&&applicant.roles.cache.has(staffRole.id)) {
        await applicant.roles.remove(staffRole,'Staff application '+applicationId+' declined or acceptance revoked');
        roleNote='\n**Staff role:** '+staffRole+' removed.';
      }
    }
    const updateData={status:nextStatus};
    if(nextStatus==='INTERVIEW'&&interviewChannel) updateData.application_channel_id=interviewChannel.id;
    const {error:updateError}=await supabase.from('discord_staff_applications').update(updateData).eq('id',applicationId).eq('guild_id',i.guildId);
    if(updateError) throw updateError;
    const {error:decisionLogError}=await supabase.from('discord_staff_application_activity').insert({guild_id:i.guildId,application_id:applicationId,actor_user_id:i.user.id,action:'STATUS_'+nextStatus,details:{new_status:nextStatus,interview_channel_id:interviewChannel?.id||null}});
    if(decisionLogError) throw decisionLogError;
    const statusLabel=nextStatus.replace('_',' ');
    const reviewEmbeds=i.message.embeds.map(e=>EmbedBuilder.from(e));
    reviewEmbeds[0]=embed('Staff application • '+statusLabel,'**Applicant:** <@'+app.discord_user_id+'>\n**Category:** '+clean(app.application_type||'Discord Staff',80)+'\n**Role:** '+clean(app.position,80)+'\n**Application ID:** '+app.id+'\n**Review status:** **'+statusLabel+'**'+(interviewChannel?'\n**Interview room:** <#'+interviewChannel.id+'>':'')+roleNote,nextStatus==='APPROVED'?0x2ecc71:nextStatus==='DECLINED'?0xe74c3c:nextStatus==='INTERVIEW'?0x9b59b6:0x3498db);
    const reviewControls=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('sc_staff_review_'+app.id+'_REVIEWING').setLabel('Reopen review').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('sc_staff_review_'+app.id+'_INTERVIEW').setLabel('Interview').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('sc_staff_review_'+app.id+'_ON_HOLD').setLabel('Hold').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('sc_staff_review_'+app.id+(nextStatus==='APPROVED'?'_DECLINED':'_APPROVED')).setLabel(nextStatus==='APPROVED'?'Revoke / Deny':'Accept').setStyle(nextStatus==='APPROVED'?ButtonStyle.Danger:ButtonStyle.Success)
    );
    const answerControls=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('sc_staff_answers_'+app.id).setLabel('View full answers').setEmoji('📋').setStyle(ButtonStyle.Secondary)
    );
    const workflowControls=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('sc_staff_claim_'+app.id).setLabel('Claim / Assign').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('sc_staff_note_'+app.id).setLabel('Internal note').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('sc_staff_ask_'+app.id).setLabel('Ask applicant').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('sc_staff_score_'+app.id).setLabel('Evaluate').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('sc_staff_history_'+app.id).setLabel('History').setStyle(ButtonStyle.Secondary)
    );
    const stageControls=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('sc_staff_stage_'+app.id+'_SHORTLISTED').setLabel('Shortlist').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('sc_staff_stage_'+app.id+'_HOLD').setLabel('Hold').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('sc_staff_stage_'+app.id+'_SECOND').setLabel('Second opinion').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('sc_staff_stage_'+app.id+'_REVIEW').setLabel('Return to review').setStyle(ButtonStyle.Secondary)
    );
    await i.message.edit({embeds:reviewEmbeds,components:[reviewControls,answerControls,workflowControls,stageControls],allowedMentions:{parse:[]}});
    if(applicant) {
      const message='Your SolaceCore **'+clean(app.application_type||'staff',80)+'** application status has changed to **'+statusLabel+'**.'+(interviewChannel?' Your private interview room is ready in <#'+interviewChannel.id+'>.':'')+(nextStatus==='APPROVED'&&staffRole?' Your staff role has been assigned.':'')+(nextStatus==='DECLINED'?' If you previously received an application role, it has been removed.':'');
      await applicant.send({content:message+(nextStatus==='DECLINED'?'\n\nYou can submit a fresh application when you are ready. Your previous application will remain in the review history.':''),
        components:nextStatus==='DECLINED'?[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('sc_staff_reapply').setLabel('Redo application').setEmoji('🔄').setStyle(ButtonStyle.Primary))]:[]}).catch(()=>{});
    }
    if(interviewChannel) return i.followUp({content:'Private interview room ready: '+interviewChannel,ephemeral:true});
    return;
  }
  if(i.isButton()&&i.customId.startsWith('solace_ticket_page_')) {
    const parts=i.customId.split('_');
    const kind=parts[3],page=Number(parts[4]);
    const currentPage=(which)=>{
      const row=i.message.components.find(r=>r.components.some(c=>c.customId==='solace_ticket_page_'+which+'_0'));
      const disabled=row?.components.find(c=>c.disabled);
      return disabled?.customId?.endsWith('_1')?1:0;
    };
    const mcPage=kind==='mc'?page:currentPage('mc');
    const dcPage=kind==='dc'?page:currentPage('dc');
    return i.update({components:ticketPanelComponents(mcPage,dcPage)});
  }
  if(i.isStringSelectMenu()&&i.customId==='solace_ticket_select_mc') {
    const item=MC_TICKET_CATEGORIES.find(([value])=>value===i.values[0]);
    if(!item) return i.reply({content:'That ticket category is unavailable. Please reopen the panel.',ephemeral:true});
    return createTicket(i,item[1],item[0]);
  }
  if(i.isStringSelectMenu()&&i.customId==='solace_ticket_select_dc') {
    const item=DC_TICKET_CATEGORIES.find(([value])=>value===i.values[0]);
    if(!item) return i.reply({content:'That ticket category is unavailable. Please reopen the panel.',ephemeral:true});
    return createTicket(i,item[1],item[0]);
  }
  if(i.isButton()&&i.customId==='solace_ticket_open') return createTicket(i,'General support','general');
  if(i.isButton()&&i.customId==='solace_verify') {
    const settings=await getSettings(i.guildId),roleId=settings.verificationRoleId;
    if(!roleId) return i.reply({content:'Verification is not configured yet. Please contact a server administrator.',ephemeral:true});
    const member=await i.guild.members.fetch(i.user.id);
    if(member.roles.cache.has(roleId)) return i.reply({content:'You are already verified. Welcome to SolaceCore!',ephemeral:true});
    const role=i.guild.roles.cache.get(roleId);
    if(!role||!role.editable) return i.reply({content:'The verification role is unavailable or is above the bot role. Please contact an administrator.',ephemeral:true});
    await member.roles.add(role,'SolaceCore member verification');
    await supabase.from('discord_security_incidents').insert({guild_id:i.guildId,incident_type:'VERIFICATION_COMPLETE',actor_user_id:i.user.id,severity:'LOW',details:{roleId}});
    return i.reply({content:'✅ Verification complete. Welcome to SolaceCore!',ephemeral:true});
  }
  if(i.isButton()&&i.customId==='solace_ticket_guide') return i.reply({ephemeral:true,embeds:[embed('How SolaceCore tickets work','**1. Choose a topic** from the Minecraft or Discord menu. Each option includes a short explanation.\n\n**2. Explain the issue** in the private channel that opens. Include the relevant username, what you were trying to do, what happened, and any useful screenshot or error message.\n\n**3. Wait for staff** — a team member can claim the ticket and help you. Please keep replies in the same ticket.\n\n**Choose General Help or Other Issue** if you are unsure. Staff can move your request to the right place.\n\n**Account safety:** Never share passwords, one-time codes, recovery keys or payment details.') ]});
  if(i.isButton()&&i.customId==='solace_ticket_mine') {
    const {data,error}=await supabase.from('discord_tickets').select('channel_id,category,created_at').eq('guild_id',i.guildId).eq('opener_user_id',i.user.id).eq('status','OPEN').order('created_at',{ascending:false}).limit(10);
    if(error) throw error;
    const body=(data||[]).map((t,n)=>'**'+(n+1)+'.** <#'+t.channel_id+'> — '+clean(t.category,80)).join('\n')||'You have no open tickets.';
    return i.reply({ephemeral:true,embeds:[embed('📂 Your Open Tickets',body)]});
  }
  if(i.isButton()&&['solace_ticket_details','solace_ticket_rename','solace_ticket_request_staff'].includes(i.customId)) {
    const {data:ticket,error}=await supabase.from('discord_tickets').select('*').eq('channel_id',i.channelId).eq('status','OPEN').maybeSingle();
    if(error) throw error;
    if(!ticket) return i.reply({content:'This ticket is not open.',ephemeral:true});
    const isOpener=ticket.opener_user_id===i.user.id, isStaff=await canManageTicket(i);
    if(i.customId==='solace_ticket_details') {
      return i.reply({ephemeral:true,embeds:[embed('🎫 Ticket Details','**Opened by:** <@'+ticket.opener_user_id+'>\n**Category:** '+clean(ticket.category,100)+'\n**Priority:** '+ticketPriorityLabel(ticket.priority)+'\n**Claimed by:** '+(ticket.claimed_by?'<@'+ticket.claimed_by+'>':'Not claimed')+'\n**Created:** '+(ticket.created_at?new Date(ticket.created_at).toUTCString():'Unknown')+'\n**Status:** '+clean(ticket.status||'OPEN',20))]});
    }
    if(i.customId==='solace_ticket_rename') {
      if(!isOpener&&!isStaff) return i.reply({content:'Only the ticket opener or support staff can rename this ticket.',ephemeral:true});
      const modal=new ModalBuilder().setCustomId('solace_ticket_rename_modal').setTitle('Rename support ticket');
      modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('ticket_name').setLabel('New ticket name').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(80).setValue(i.channel.name)));
      return i.showModal(modal);
    }
    if(!isOpener&&!isStaff) return i.reply({content:'Only the ticket opener or support staff can request an update.',ephemeral:true});
    const settings=await getSettings();
    const roleIds=[...new Set(Object.values(settings.roles||{}).filter(Boolean))];
    const mentions=roleIds.map(id=>'<@&'+id+'>').join(' ');
    if(!mentions) return i.reply({content:'No support staff roles are configured yet. Please contact a server administrator.',ephemeral:true});
    await i.channel.send({content:mentions+' — an update has been requested by '+i.user+'. Please check this ticket.',allowedMentions:{roles:roleIds,users:[i.user.id]}});
    return i.reply({content:'Support staff have been notified in this ticket.',ephemeral:true});
  }
  if(i.isModalSubmit()&&i.customId==='solace_ticket_rename_modal') {
    const {data:ticket,error}=await supabase.from('discord_tickets').select('*').eq('channel_id',i.channelId).eq('status','OPEN').maybeSingle();
    if(error) throw error;
    if(!ticket) return i.reply({content:'This ticket is not open.',ephemeral:true});
    if(ticket.opener_user_id!==i.user.id&&!await canManageTicket(i)) return i.reply({content:'Only the ticket opener or support staff can rename this ticket.',ephemeral:true});
    const name=i.fields.getTextInputValue('ticket_name').toLowerCase().trim().replace(/[^a-z0-9-]+/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'').slice(0,85);
    if(!name) return i.reply({content:'Enter a valid name using letters or numbers.',ephemeral:true});
    await i.channel.setName(name);
    return i.reply({content:'Ticket renamed to **#'+name+'**.',ephemeral:true});
  }
  if(i.isButton()&&i.customId==='solace_ticket_claim') {
    const {data:ticket,error}=await supabase.from('discord_tickets').select('*').eq('channel_id',i.channelId).eq('status','OPEN').maybeSingle();
    if(error) throw error;
    if(!ticket) return i.reply({content:'This ticket is not open.',ephemeral:true});
    if(!await canManageTicket(i)) return i.reply({content:'Only support staff can claim tickets.',ephemeral:true});
    if(ticket.claimed_by&&ticket.claimed_by!==i.user.id) return i.reply({content:'This ticket is already claimed by <@'+ticket.claimed_by+'>.',ephemeral:true});
    const {error:updateError}=await supabase.from('discord_tickets').update({claimed_by:i.user.id}).eq('channel_id',i.channelId).eq('status','OPEN');
    if(updateError) throw updateError;
    await syncTicketChannelMeta(i.channel,{...ticket,claimed_by:i.user.id});
    return i.reply({embeds:[embed('🙋 Ticket Claimed',i.user+' is now handling this ticket. <@'+ticket.opener_user_id+'>, staff have picked up your request.')],allowedMentions:{users:[ticket.opener_user_id]}});
  }
  if(i.isButton()&&i.customId==='solace_ticket_add_member') {
    if(!await canManageTicket(i)) return i.reply({content:'Only support staff can add another member.',ephemeral:true});
    const modal=new ModalBuilder().setCustomId('solace_ticket_add_modal').setTitle('Add member to ticket');
    const field=new TextInputBuilder().setCustomId('member_id').setLabel('Discord user ID or @mention').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(30);
    modal.addComponents(new ActionRowBuilder().addComponents(field));
    return i.showModal(modal);
  }
  if(i.isModalSubmit()&&i.customId==='solace_ticket_add_modal') {
    if(!await canManageTicket(i)) return i.reply({content:'Only support staff can add another member.',ephemeral:true});
    const raw=i.fields.getTextInputValue('member_id'),id=(raw.match(/\d{17,20}/)||[])[0];
    const member=id?await i.guild.members.fetch(id).catch(()=>null):null;
    if(!member||member.user.bot) return i.reply({content:'I could not find that server member.',ephemeral:true});
    await i.channel.permissionOverwrites.edit(member.id,{ViewChannel:true,SendMessages:true,ReadMessageHistory:true});
    await i.channel.send({content:member+' was added to this ticket.',allowedMentions:{users:[member.id]}});
    return i.reply({content:'Member added to this ticket.',ephemeral:true});
  }
  if(i.isStringSelectMenu()&&i.customId==='solace_ticket_priority') {
    if(!await canManageTicket(i)) return i.reply({content:'Only support staff can change priority.',ephemeral:true});
    const labels={LOW:'🟢 Low',NORMAL:'🔵 Normal',HIGH:'🟠 High',URGENT:'🔴 Urgent'};
    const {data:ticket,error:readError}=await supabase.from('discord_tickets').select('*').eq('channel_id',i.channelId).eq('status','OPEN').maybeSingle();
    if(readError) throw readError;
    if(!ticket) return i.reply({content:'This ticket is no longer open.',ephemeral:true});
    const {error:updateError}=await supabase.from('discord_tickets').update({priority:i.values[0]}).eq('channel_id',i.channelId).eq('status','OPEN');
    if(updateError) throw updateError;
    await syncTicketChannelMeta(i.channel,{...ticket,priority:i.values[0]});
    return i.reply({embeds:[embed('Ticket Priority Updated', '**Status:** OPEN\n**Priority:** '+labels[i.values[0]]+'\n**Changed by:** '+i.user+'.')]});
  }
  if(i.isButton()&&i.customId==='solace_ticket_close') {
    const {data:ticket,error}=await supabase.from('discord_tickets').select('*').eq('channel_id',i.channelId).eq('status','OPEN').maybeSingle();
    if(error) throw error;
    if(!ticket) return i.reply({content:'This ticket is already closed.',ephemeral:true});
    if(ticket.opener_user_id!==i.user.id&&!await canManageTicket(i))
      return i.reply({content:'Only the ticket opener or support staff can close this ticket.',ephemeral:true});
    const modal=new ModalBuilder().setCustomId('solace_ticket_close_modal').setTitle('Close support ticket');
    const field=new TextInputBuilder().setCustomId('reason').setLabel('Closing reason (optional)').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(500).setPlaceholder('Issue resolved, duplicate, no response…');
    modal.addComponents(new ActionRowBuilder().addComponents(field));
    return i.showModal(modal);
  }
  if(i.isButton()&&i.customId.startsWith('solace_ticket_delete_confirm_')) {
    const ticketId=i.customId.slice('solace_ticket_delete_confirm_'.length);
    const {data:ticket,error}=await supabase.from('discord_tickets').select('id,channel_id,opener_user_id,closed_by,status').eq('id',ticketId).eq('guild_id',i.guildId).maybeSingle();
    if(error) throw error;
    if(!ticket||ticket.status!=='CLOSED'||ticket.channel_id!==i.channelId) return i.reply({content:'This ticket is no longer eligible for deletion. It may have been reopened or already removed.',ephemeral:true});
    if(i.user.id!==ticket.closed_by&&i.user.id!==ticket.opener_user_id&&!await canManageTicket(i)) return i.reply({content:'Only the person who closed this ticket, the ticket owner, or support staff can confirm deletion.',ephemeral:true});
    await i.reply({content:'Deletion confirmed. The closed ticket channel is being removed; its database history and transcript are retained.',ephemeral:true});
    await i.channel.delete('Ticket channel deletion explicitly confirmed by '+i.user.tag);
    return;
  }
  if(i.isButton()&&i.customId.startsWith('solace_ticket_delete_keep_')) {
    const ticketId=i.customId.slice('solace_ticket_delete_keep_'.length);
    const {data:ticket,error}=await supabase.from('discord_tickets').select('id,channel_id,status,closed_by,opener_user_id').eq('id',ticketId).eq('guild_id',i.guildId).maybeSingle();
    if(error) throw error;
    if(!ticket||ticket.status!=='CLOSED'||ticket.channel_id!==i.channelId) return i.reply({content:'This ticket is no longer available.',ephemeral:true});
    if(i.user.id!==ticket.closed_by&&i.user.id!==ticket.opener_user_id&&!await canManageTicket(i)) return i.reply({content:'Only the ticket owner, closer, or support staff can choose this option.',ephemeral:true});
    return i.reply({content:'The ticket channel will be kept. Staff can still reopen it if needed.',ephemeral:true});
  }
  if(i.isModalSubmit()&&i.customId==='solace_ticket_close_modal') {
    const {data:ticket,error}=await supabase.from('discord_tickets').select('*').eq('channel_id',i.channelId).eq('status','OPEN').maybeSingle();
    if(error) throw error;
    if(!ticket) return i.reply({content:'This ticket is already closed.',ephemeral:true});
    if(ticket.opener_user_id!==i.user.id&&!await canManageTicket(i))
      return i.reply({content:'Only the ticket opener or support staff can close this ticket.',ephemeral:true});
    const reason=clean(i.fields.getTextInputValue('reason')||'No reason provided',500);
    const {error:closeError}=await supabase.from('discord_tickets').update({status:'CLOSED',closed_by:i.user.id,closed_at:new Date().toISOString(),close_reason:reason}).eq('channel_id',i.channelId);
    if(closeError) throw closeError;
    await syncTicketChannelMeta(i.channel,{...ticket,status:'CLOSED'});
    const settings=await getSettings(),logId=settings.ticketLogChannelId||env.DISCORD_TICKET_LOG_CHANNEL_ID;
    if(logId) {
      const log=await client.channels.fetch(logId).catch(()=>null);
      if(log?.isTextBased()&&log.send) {
        const msgs=await i.channel.messages.fetch({limit:100});
        const ordered=[...msgs.values()].sort((a,b)=>a.createdTimestamp-b.createdTimestamp);
        await log.send({embeds:[embed('📄 Ticket Transcript','**Ticket:** #'+i.channel.name+'\n**Opened by:** <@'+ticket.opener_user_id+'>\n**Closed by:** '+i.user+'\n**Category:** '+clean(ticket.category,100)+'\n**Priority:** '+clean(ticket.priority||'NORMAL',20)+'\n**Reason:** '+reason+'\n**Messages:** '+ordered.length)]});
        let chunk='';
        for(const m of ordered) {
          const attachmentLinks=m.attachments?.size?' [Attachments: '+[...m.attachments.values()].map(a=>a.url).join(', ')+']':'';
          const line='['+new Date(m.createdTimestamp).toISOString()+'] '+(m.author?.tag||'Unknown')+': '+clean(m.content,500)+attachmentLinks;
          if((chunk+'\n'+line).length>1800) { await log.send({content:chunk}); chunk=line; } else chunk+=(chunk?'\n':'')+line;
        }
        if(chunk) await log.send({content:chunk});
      }
    }
    await i.channel.permissionOverwrites.edit(ticket.opener_user_id,{SendMessages:false});
    await i.channel.setName(('closed-'+i.channel.name).slice(0,90)).catch(()=>{});
    return i.reply({embeds:[embed('🔒 Ticket Closed','Closed by '+i.user+'. <@'+ticket.opener_user_id+'>, this ticket has been closed.\n**Status:** CLOSED\n**Priority:** '+ticketPriorityLabel(ticket.priority)+'\n**Reason:** '+reason+'\nA transcript was sent to the configured staff log channel when available.\n\nRate your support experience below. To remove this channel, use the separate confirmation button.')],allowedMentions:{users:[ticket.opener_user_id]},components:[new ActionRowBuilder().addComponents(...[1,2,3,4,5].map(rating=>new ButtonBuilder().setCustomId('solace_ticket_rate_'+ticket.id+'_'+rating).setLabel(String(rating)+' ★').setStyle(rating>=4?ButtonStyle.Success:rating>=3?ButtonStyle.Secondary:ButtonStyle.Danger))),new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('solace_ticket_delete_confirm_'+ticket.id).setLabel('Confirm Delete Channel').setEmoji('🗑️').setStyle(ButtonStyle.Danger),new ButtonBuilder().setCustomId('solace_ticket_delete_keep_'+ticket.id).setLabel('Keep Channel').setEmoji('📌').setStyle(ButtonStyle.Secondary))]});
  }
  if(!i.isChatInputCommand()) return;
  const cmd=i.commandName;
  try {
    if(cmd==='tickets-delete-open') {
      if(!i.memberPermissions?.has(PermissionFlagsBits.Administrator))
        return i.reply({content:'Administrator permission is required for this destructive action.',ephemeral:true});
      if(!i.guild.members.me?.permissions.has(PermissionFlagsBits.ManageChannels))
        return i.reply({content:'The bot needs Manage Channels permission before it can delete ticket channels.',ephemeral:true});
      await i.deferReply({ephemeral:true});
      const {data:tickets,error:readError}=await supabase.from('discord_tickets').select('id,channel_id').eq('guild_id',i.guildId).eq('status','OPEN');
      if(readError) throw readError;
      let deletedChannels=0,removedRecords=0,failed=0;
      for(const ticket of tickets||[]) {
        try {
          const channel=ticket.channel_id?await i.guild.channels.fetch(ticket.channel_id).catch(error=>error?.code===10003?null:Promise.reject(error)):null;
          if(channel) await channel.delete('Administrator requested permanent deletion of all open SolaceCore tickets');
          deletedChannels+=channel?1:0;
          const {error:deleteError}=await supabase.from('discord_tickets').delete().eq('id',ticket.id).eq('guild_id',i.guildId).eq('status','OPEN');
          if(deleteError) throw deleteError;
          removedRecords++;
        } catch(error) {
          failed++;
          logError('permanent open ticket deletion',error);
        }
      }
      return i.editReply('🧹 **Open ticket cleanup finished.**\nChannels deleted: **'+deletedChannels+'**\nTicket records removed: **'+removedRecords+'**\nFailed items: **'+failed+'**\nOnly open tickets were targeted; closed tickets were left untouched.');
    }
    if(cmd==='verify-setup') {
      const channel=i.options.getChannel('channel'),role=i.options.getRole('verified_role');
      if(!channel?.isTextBased()||!role) return i.reply({content:'Choose a text channel and a valid verified-member role.',ephemeral:true});
      if(!role.editable) return i.reply({content:'Move the SolaceCore bot role above the verified-member role, then try again.',ephemeral:true});
      const settings=await getSettings(i.guildId);
      settings.verificationChannelId=channel.id;
      settings.verificationRoleId=role.id;
      await saveSettings(settings,i.user.id,i.guildId);
      const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('solace_verify').setLabel('Verify Me').setStyle(ButtonStyle.Success).setEmoji(solaceCustomEmoji(['verify','check','tick'],8,'✅')));
      const marker='solacecore-verification-panel-v1';
      const panel=embed('🔐 SolaceCore Member Verification','Welcome to SolaceCore! Press **Verify Me** below to receive the verified-member role and unlock the community.',0x67d5ff).setFooter({text:'SolaceCore • '+marker});
      const recent=await channel.messages.fetch({limit:100});
      let existing=settings.verificationPanelMessageId?await channel.messages.fetch(settings.verificationPanelMessageId).catch(()=>null):null;
      if(existing?.author?.id!==client.user.id) existing=null;
      const matches=[...recent.values()].filter(m=>m.author.id===client.user.id&&(m.embeds.some(e=>e.footer?.text?.includes(marker))||m.components.some(r=>r.components.some(b=>b.customId==='solace_verify'))));
      if(!existing) existing=matches.shift()||null;
      const payload={embeds:[panel],components:[row],allowedMentions:{parse:[]}};
      if(existing) await existing.edit(payload); else existing=await channel.send(payload);
      for(const duplicate of matches) if(duplicate.id!==existing.id) await duplicate.delete().catch(()=>{});
      settings.verificationPanelMessageId=existing.id;
      await saveSettings(settings,i.user.id,i.guildId);
      return i.reply({content:'Verification panel updated in '+channel+'. Verified role: '+role+'.',ephemeral:true});
    }
    if(cmd==='link') {
      const code=String(i.options.getString('code')||'').trim();
      if(!/^\\d{6}$/.test(code)) return i.reply({content:'Enter the six-digit code generated in Minecraft.',ephemeral:true});
      await i.deferReply({ephemeral:true});
      const codeHash=crypto.createHash('sha256').update(code,'utf8').digest('hex');
      const {data,error}=await supabase.rpc('solace_link_discord_account',{
        p_code_hash:codeHash,
        p_discord_user_id:i.user.id
      });
      if(error) {
        logError('Discord account linking',error);
        return i.editReply('Account linking is temporarily unavailable. Please try again later.');
      }
      const status=data?.status;
      if(status==='LINKED') return i.editReply('✅ Your Discord account is now linked to Minecraft player **'+clean(data.playerName,16)+'**. SolaceCore account linking is complete.');
      if(status==='INVALID_OR_EXPIRED') return i.editReply('That code is invalid or expired. In Minecraft, run **/website link** to generate a fresh six-digit code, then use **/link** here within five minutes.');
      if(status==='DISCORD_ALREADY_LINKED') return i.editReply('Your Discord account is already linked to a different Minecraft account. Contact SolaceCore staff if you need help changing it.');
      if(status==='PLAYER_ALREADY_LINKED') return i.editReply('That Minecraft account is already linked to a different Discord account. Contact SolaceCore staff if you believe this is a mistake.');
      if(status==='LINK_CONFLICT') return i.editReply('This account could not be linked because it conflicts with an existing link. No existing account was changed. Please contact SolaceCore staff.');
      return i.editReply('The link request could not be completed. Please generate a new code and try again.');
    }
    if(cmd==='links') {
      const links=[
        '[SolaceCore Website]('+websiteUrl+')',
        '[Discord Community](https://discord.gg/APeK9GY7xu)',
        '[Discord Control Dashboard](https://solacecore-discord-control.onrender.com)',
        '[Minecraft Server Portal]('+websiteUrl+'/portal)',
        '[Member Hub]('+websiteUrl+'/member)'
      ];
      return i.reply({embeds:[embed('SolaceCore • Official Links',links.join('\n')+'\n\nOne Community. One Experience.')],ephemeral:true});
    }
    if(cmd==='rank') {
      const target=i.options.getUser('member')||i.user;
      const {data,error}=await supabase.from('discord_member_progress').select('xp,level,reputation').eq('guild_id',i.guildId).eq('discord_user_id',target.id).maybeSingle();
      if(error)throw error;
      const xp=Number(data?.xp||0),level=Number(data?.level||0),reputation=Number(data?.reputation||0);
      const floor=level*level*100,next=(level+1)*(level+1)*100,percent=next>floor?Math.max(0,Math.min(100,Math.floor((xp-floor)/(next-floor)*100))):100;
      const filled=Math.round(percent/10),bar='🟦'.repeat(filled)+'⬛'.repeat(10-filled);
      return i.reply({embeds:[embed('🏅 '+target.username+' • Community Rank','**Level:** '+level+'\n**XP:** '+xp.toLocaleString()+' / '+next.toLocaleString()+'\n**Reputation:** ⭐ '+reputation+'\n\n'+bar+' **'+percent+'%** to the next level',0x67d5ff)]});
    }
    if(cmd==='leaderboard') {
      const {data,error}=await supabase.from('discord_member_progress').select('discord_user_id,xp,level,reputation').eq('guild_id',i.guildId).order('xp',{ascending:false}).limit(10);
      if(error) throw error;
      const body=(data||[]).map((x,n)=>`**${n+1}.** <@${x.discord_user_id}> — Level **${x.level}**, **${x.xp} XP**, ⭐ ${x.reputation}`).join('\n')||'No XP records yet. Chat participation earns XP over time.';
      return i.reply({embeds:[embed('🏆 Solace Community Leaderboard',body)]});
    }
    if(cmd==='staff-application-panel') {
      if(!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild))return i.reply({content:'Manage Server permission is required.',ephemeral:true});
      const channel=i.options.getChannel('channel');
      const reviewChannel=i.options.getChannel('review_channel');
      if(reviewChannel) {
        const current=await getSettings(i.guildId), next={...current,staffApplicationsChannelId:reviewChannel.id};
        const {error:saveError}=await supabase.from('discord_guild_settings').upsert({guild_id:i.guildId,settings:next,updated_by:i.user.id,updated_at:new Date().toISOString()},{onConflict:'guild_id'});
        if(saveError) throw saveError;
      }
      const panel=embed('<:staff:1587772235517792378> SolaceCore • Staff Applications',`🧊 **Want to be part of the team?**

We're looking for people who are helpful, fair and dependable — people who want to make SolaceCore a better place for everyone.

⭐ **Who can apply?**
• Members who are respectful and active in the community
• People who can stay calm and communicate clearly
• Anyone willing to learn, work with the team and take feedback
• New applicants are welcome — previous staff experience isn't required

📋 **What's in the application?**
Choose from **10 team categories**. The bot will DM you around **6–8 short questions** tailored to that team. Reply to each question; answers save automatically. No application ticket is needed while you answer.

🛡️ **What we'll ask about**
• Your experience, availability and reasons for applying
• Teamwork, responsibility and communication
• Realistic community and moderation situations
• How you handle feedback, fairness and private information

🔎 **What happens after you apply?**
**Choose category → Answer DM questions → Management review → Possible interview ticket → Final decision**

Your application is private and only the designated application reviewers can access it. Be honest and give answers in your own words. Never share passwords, login codes or private contact details. Applying does not guarantee a position.`,0x263b57).setFooter({text:'SolaceCore • Staff Applications • solacecore-staff-application-panel-v5'});
      const rows=[new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('sc_staff_apply_open').setLabel('Start Application').setStyle(ButtonStyle.Primary).setEmoji('🛡️'),
        new ButtonBuilder().setCustomId('sc_staff_apply_guidelines').setLabel('Guidelines & Process').setStyle(ButtonStyle.Secondary).setEmoji('📋')
      )];
      const recent=await channel.messages.fetch({limit:100});
      const marker='solacecore-staff-application-panel-v7';
      panel.setFooter({text:'SolaceCore • Staff Applications • '+marker});
      const matches=[...recent.values()].filter(m=>m.author.id===client.user.id&&(m.embeds.some(e=>(e.footer?.text||'').includes('solacecore-staff-application-panel-')||e.title?.includes('Staff Applications'))||m.components.some(r=>r.components.some(b=>b.customId==='sc_staff_apply_open'))));
      const existing=matches.shift();
      const payload={embeds:[panel,categoryEmbed],components:rows,allowedMentions:{parse:[]}};
      if(existing) await existing.edit(payload); else await channel.send(payload);
      for(const duplicate of matches) await duplicate.delete().catch(()=>{});
      return i.reply({content:'Staff application panel updated in '+channel+'.'+(reviewChannel?' Private reviews will go to '+reviewChannel+'.':' The existing private review-channel setting was kept.')+' The panel now includes clearer eligibility, application questions, guidelines and staff review controls.',ephemeral:true});
    }
    if(cmd==='apply') {
      return i.reply({content:'Please use the official **Apply for Staff** panel in <#1587777697864491008>. It opens your private ticket and sends your completed application to the staff review queue.',ephemeral:true});
    }
    if(cmd==='reputation') {
      const target=i.options.getUser('member'), points=i.options.getInteger('points'), reason=clean(i.options.getString('reason'),300);
      if(target.bot||target.id===i.user.id) return i.reply({content:'Reputation changes must be for another community member.',ephemeral:true});
      const {data:old,error:readError}=await supabase.from('discord_member_progress').select('reputation').eq('guild_id',i.guildId).eq('discord_user_id',target.id).maybeSingle();
      if(readError) throw readError;
      const reputation=Math.max(0,Math.min(10000,(old?.reputation||0)+points));
      const {error}=await supabase.from('discord_member_progress').upsert({guild_id:i.guildId,discord_user_id:target.id,reputation,updated_at:new Date().toISOString()},{onConflict:'guild_id,discord_user_id'});
      if(error) throw error;
      await supabase.from('discord_staff_records').insert({guild_id:i.guildId,discord_user_id:target.id,action:'REPUTATION_CHANGE',details:{points,reason,newTotal:reputation},actor_id:i.user.id});
      return i.reply({content:`Updated ${target.username}'s reputation to **${reputation}**. Reason: ${reason}`});
    }
    if(cmd==='event-register') {
      const eventId=i.options.getString('event_id'), mc=clean(i.options.getString('minecraft_username'),16);
      if(!/^[A-Za-z0-9_]{3,16}$/.test(mc)) return i.reply({content:'Enter a valid Minecraft username.',ephemeral:true});
      const {data:event,error:eventError}=await supabase.from('server_events').select('id,title').eq('id',eventId).maybeSingle();
      if(eventError) throw eventError;
      if(!event) return i.reply({content:'That event was not found.',ephemeral:true});
      const linked=await linkedPlayer(i.user.id);
      if(linked&&String(linked.player_name||'').toLowerCase()!==mc.toLowerCase()) return i.reply({content:'Your Discord account is linked to Minecraft player **'+clean(linked.player_name,16)+'**. Use that username for this event.',ephemeral:true});
      const {data:registration,error}=await supabase.rpc('register_discord_event_entry',{p_event_id:eventId,p_discord_user_id:i.user.id,p_player_uuid:linked?.player_uuid||null,p_player_name:linked?.player_name||mc,p_discord_username:i.user.username});
      if(error) {
        const message=error.message||'';
        const friendly=message.includes('ALREADY_REGISTERED')?'You are already registered for this event.':message.includes('EVENT_FULL')?'This event is full and its waitlist is closed.':message.includes('REGISTRATION_DISABLED')?'Registration is disabled for this event.':message.includes('EVENT_UNAVAILABLE')?'That event is unavailable for registration.':'Registration could not be completed. Please contact staff.';
        return i.reply({content:friendly,ephemeral:true});
      }
      const result=registration?.result;
      if(result==='ALREADY_REGISTERED') return i.reply({content:'You are already registered for this event.',ephemeral:true});
      if(result==='FULL') return i.reply({content:'This event is full and its waitlist is closed.',ephemeral:true});
      if(result==='REGISTRATION_DISABLED') return i.reply({content:'Registration is disabled for this event.',ephemeral:true});
      if(result==='CLOSED'||result==='NOT_FOUND') return i.reply({content:'That event is no longer available for registration.',ephemeral:true});
      if(result==='INVALID_PLAYER') return i.reply({content:'Your Discord or Minecraft account details could not be validated.',ephemeral:true});
      if(!['REGISTERED','WAITLISTED'].includes(result)) return i.reply({content:'Registration could not be completed. Please contact staff.',ephemeral:true});
      return i.reply({content:result==='WAITLISTED'?'You are #'+registration.queue_position+' on the waitlist for **'+clean(event.title,120)+'**.':'You are registered for **'+clean(event.title,120)+'**. Minecraft name: **'+mc+'**.',ephemeral:true});
    }
    if(cmd==='event-unregister') {
      const eventId=i.options.getString('event_id');
      const {data:result,error}=await supabase.rpc('cancel_discord_event_entry',{p_event_id:eventId,p_discord_user_id:i.user.id});
      if(error) throw error;
      if(result?.result!=='CANCELLED') return i.reply({content:'You do not have an active registration for that event.',ephemeral:true});
      const promoted=Array.isArray(result.promoted)?result.promoted:[];
      return i.reply({content:'Your event registration has been cancelled.'+(promoted.length?' A place has opened; the next waitlisted player will be notified.':''),ephemeral:true});
    }
    if(cmd==='rewards') {
      const {data,error}=await supabase.from('discord_rewards').select('id,name,description,cost_xp').eq('guild_id',i.guildId).eq('enabled',true).order('cost_xp',{ascending:true}).limit(20);
      if(error) throw error;
      const body=(data||[]).map(x=>'**'+clean(x.name,80)+'** — '+x.cost_xp+' XP\nID: '+x.id+'\n'+clean(x.description,180)).join('\n\n')||'No rewards are available yet.';
      return i.reply({embeds:[embed('Solace Community Rewards',body)],ephemeral:true});
    }
    if(cmd==='redeem') {
      const rewardId=i.options.getString('reward_id');
      if(!/^[0-9a-f-]{36}$/i.test(rewardId)) return i.reply({content:'Enter a valid reward ID from /rewards.',ephemeral:true});
      const {data,error}=await supabase.rpc('solace_redeem_discord_reward',{p_reward_id:rewardId,p_guild_id:i.guildId,p_discord_user_id:i.user.id});
      if(error) {
        const message=error.message||'';
        return i.reply({content:message.includes('NOT_ENOUGH_XP')?'You do not have enough XP for that reward.':message.includes('REWARD_UNAVAILABLE')?'That reward is unavailable.':'Redemption could not be completed.',ephemeral:true});
      }
      return i.reply({content:'Your request for **'+clean(data.reward,100)+'** was submitted. '+data.cost_xp+' XP is reserved until staff approve or reject it. Redemption: '+data.id,ephemeral:true});
    }
    if(cmd==='reward-review') {
      const id=i.options.getString('redemption_id'), approve=i.options.getBoolean('approve'), note=clean(i.options.getString('note'),1000);
      const {data:owned}=await supabase.from('discord_reward_redemptions').select('id,guild_id').eq('id',id).maybeSingle();
      if(!owned||owned.guild_id!==i.guildId) return i.reply({content:'Redemption not found in this server.',ephemeral:true});
      const {data,error}=await supabase.rpc('solace_review_discord_reward',{p_redemption_id:id,p_reviewer:i.user.id,p_approve:approve,p_note:note});
      if(error) throw error;
      if(approve) {
        const {data:reward}=await supabase.from('discord_rewards').select('role_id').eq('id',data.reward_id).maybeSingle();
        if(reward?.role_id) {
          const member=await i.guild.members.fetch(data.discord_user_id).catch(()=>null);
          if(member) {
            await member.roles.add(reward.role_id,'Approved SolaceCore community reward');
            await supabase.from('discord_reward_redemptions').update({role_granted_at:new Date().toISOString(),role_grant_error:null}).eq('id',id);
          }
        }
      }
      const user=await client.users.fetch(data.discord_user_id).catch(()=>null);
      if(user) await user.send(approve?'Your SolaceCore reward redemption was approved.':'Your SolaceCore reward redemption was declined and the XP was refunded.').catch(()=>{});
      return i.reply({content:'Redemption '+data.status.toLowerCase()+'.',ephemeral:true});
    }

    if(cmd==='team-create') {
      const eventId=i.options.getString('event_id'), teamName=clean(i.options.getString('name'),70);
      if(!teamName) return i.reply({content:'Enter a valid team name.',ephemeral:true});
      const {data:event,error:eventError}=await supabase.from('server_events').select('id,title,teams_enabled').eq('id',eventId).maybeSingle();
      if(eventError) throw eventError;
      if(!event) return i.reply({content:'Event not found.',ephemeral:true});
      if(!event.teams_enabled) return i.reply({content:'Teams are disabled for this event. Enable them in the SolaceCore website event manager first.',ephemeral:true});
      const {data:existing,error:existingError}=await supabase.from('discord_event_teams').select('id').eq('event_id',eventId).ilike('name',teamName).maybeSingle();
      if(existingError) throw existingError;
      if(existing) return i.reply({content:'A team with that name already exists for this event.',ephemeral:true});
      const slug=v=>clean(v,80).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,80)||'event';
      const categoryName=clean(event.title,90);
      const s=await getSettings(i.guildId);
      const staffIds=['Solace Staff','Solace Moderator','Solace Admin'].map(name=>s.roles?.[name]).filter(Boolean);
      let category=i.guild.channels.cache.find(c=>c.type===ChannelType.GuildCategory&&c.name.toLowerCase()===categoryName.toLowerCase());
      let createdCategory=false, textChannel=null, voiceChannel=null, createdTeamId=null;
      const teamSlug=slug(teamName);
      try {
        if(!category) {
          category=await i.guild.channels.create({name:categoryName,type:ChannelType.GuildCategory,permissionOverwrites:[
            {id:i.guild.roles.everyone.id,deny:[PermissionFlagsBits.ViewChannel]},
            ...staffIds.map(id=>({id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.SendMessages,PermissionFlagsBits.Connect]}))
          ],reason:'SolaceCore event team category'});
          createdCategory=true;
        }
        if(i.guild.channels.cache.find(c=>c.parentId===category.id&&c.name===teamSlug))
          return i.reply({content:'A channel with that team name already exists in this event category. Review it before creating the team.',ephemeral:true});
        textChannel=await i.guild.channels.create({name:teamSlug,type:ChannelType.GuildText,parent:category.id,topic:'Private team channel for '+teamName+' • '+event.title,permissionOverwrites:[
          {id:i.guild.roles.everyone.id,deny:[PermissionFlagsBits.ViewChannel]},
          ...staffIds.map(id=>({id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.SendMessages]})),
          {id:i.user.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory]}
        ],reason:'SolaceCore event team'});
        voiceChannel=await i.guild.channels.create({name:(teamSlug+'-vc').slice(0,100),type:ChannelType.GuildVoice,parent:category.id,permissionOverwrites:[
          {id:i.guild.roles.everyone.id,deny:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.Connect]},
          ...staffIds.map(id=>({id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.Connect]})),
          {id:i.user.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.Connect]}
        ],reason:'SolaceCore event team voice'});
        const {data:team,error}=await supabase.from('discord_event_teams').insert({event_id:eventId,guild_id:i.guildId,name:teamName,category_id:category.id,text_channel_id:textChannel.id,voice_channel_id:voiceChannel.id,created_by:i.user.id}).select('*').single();
        if(error) throw error;
        createdTeamId=team.id;
        const {error:memberError}=await supabase.from('discord_event_team_members').insert({team_id:team.id,event_id:eventId,guild_id:i.guildId,discord_user_id:i.user.id});
        if(memberError) throw memberError;
        return i.reply({content:'Created '+teamName+' for '+clean(event.title,100)+'. '+textChannel+' • '+voiceChannel+'. You were added as the first member. Team ID: '+team.id+'. Captain selection is by team vote.',ephemeral:true});
      } catch(error) {
        if(createdTeamId) await supabase.from('discord_event_teams').delete().eq('id',createdTeamId);
        if(textChannel) await textChannel.delete('Rollback incomplete SolaceCore team creation').catch(()=>{});
        if(voiceChannel) await voiceChannel.delete('Rollback incomplete SolaceCore team creation').catch(()=>{});
        if(createdCategory&&category) await category.delete('Rollback incomplete SolaceCore event category').catch(()=>{});
        throw error;
      }
    }
    if(cmd==='team-join') {
      const team=await eventTeamForGuild(i.options.getString('team_id'),i.guildId);
      if(!team) return i.reply({content:'Team not found in this server.',ephemeral:true});
      const {data:event,error:eventError}=await supabase.from('server_events').select('teams_enabled').eq('id',team.event_id).maybeSingle();
      if(eventError) throw eventError;
      if(!event?.teams_enabled) return i.reply({content:'Team joining is currently disabled for this event.',ephemeral:true});
      const {error}=await supabase.from('discord_event_team_members').insert({team_id:team.id,event_id:team.event_id,guild_id:i.guildId,discord_user_id:i.user.id});
      if(error) return i.reply({content:error.code==='23505'?'You are already on a team for this event.':'Could not join this team.',ephemeral:true});
      try { await syncTeamChannelAccess(i.guild,team,i.user.id,true); }
      catch(error) { await supabase.from('discord_event_team_members').delete().eq('team_id',team.id).eq('discord_user_id',i.user.id); throw error; }
      return i.reply({content:'You joined '+clean(team.name,80)+'. Your private team text and voice channels are ready.',ephemeral:true});
    }
    if(cmd==='team-leave') {
      const team=await eventTeamForGuild(i.options.getString('team_id'),i.guildId);
      if(!team) return i.reply({content:'Team not found in this server.',ephemeral:true});
      if(team.captain_discord_user_id===i.user.id) return i.reply({content:'The elected captain cannot leave until staff appoints a replacement or closes the team.',ephemeral:true});
      const {data:member,error}=await supabase.from('discord_event_team_members').delete().eq('team_id',team.id).eq('discord_user_id',i.user.id).select('id').maybeSingle();
      if(error) throw error;
      if(!member) return i.reply({content:'You are not a member of that team.',ephemeral:true});
      try { await syncTeamChannelAccess(i.guild,team,i.user.id,false); }
      catch(error) { await supabase.from('discord_event_team_members').insert({team_id:team.id,event_id:team.event_id,guild_id:i.guildId,discord_user_id:i.user.id}); throw error; }
      return i.reply({content:'You left '+clean(team.name,80)+' and lost access to its private channels.',ephemeral:true});
    }

    if(cmd==='team-member-add'||cmd==='team-member-remove') {
      const team=await eventTeamForGuild(i.options.getString('team_id'),i.guildId), target=i.options.getUser('member');
      if(!team) return i.reply({content:'Team not found in this server.',ephemeral:true});
      if(cmd==='team-member-add') {
        const {error}=await supabase.from('discord_event_team_members').insert({team_id:team.id,event_id:team.event_id,guild_id:i.guildId,discord_user_id:target.id});
        if(error) return i.reply({content:error.code==='23505'?'That member is already on a team for this event.':'Could not add that member.',ephemeral:true});
        try { await syncTeamChannelAccess(i.guild,team,target.id,true); }
        catch(error) { await supabase.from('discord_event_team_members').delete().eq('team_id',team.id).eq('discord_user_id',target.id); throw error; }
        return i.reply({content:'Added '+target+' to '+clean(team.name,80)+' and granted private channel access.',ephemeral:true});
      }
      const {data:removed,error}=await supabase.from('discord_event_team_members').delete().eq('team_id',team.id).eq('discord_user_id',target.id).select('id').maybeSingle();
      if(error) throw error;
      if(!removed) return i.reply({content:'That member is not on this team.',ephemeral:true});
      try { await syncTeamChannelAccess(i.guild,team,target.id,false); }
      catch(syncError) { await supabase.from('discord_event_team_members').insert({team_id:team.id,event_id:team.event_id,guild_id:i.guildId,discord_user_id:target.id}); throw syncError; }
      if(team.captain_discord_user_id===target.id) {
        const {error:captainError}=await supabase.from('discord_event_teams').update({captain_discord_user_id:null}).eq('id',team.id);
        if(captainError) {
          await supabase.from('discord_event_team_members').insert({team_id:team.id,event_id:team.event_id,guild_id:i.guildId,discord_user_id:target.id});
          await syncTeamChannelAccess(i.guild,team,target.id,true).catch(()=>{});
          throw captainError;
        }
      }
      return i.reply({content:'Removed '+target+' from '+clean(team.name,80)+' and revoked private channel access.',ephemeral:true});
    }
    if(cmd==='team-list') {
      const eventId=i.options.getString('event_id');
      const {data:event}=await supabase.from('server_events').select('title').eq('id',eventId).maybeSingle();
      if(!event) return i.reply({content:'Event not found.',ephemeral:true});
      const {data:teams,error}=await supabase.from('discord_event_teams').select('id,name,captain_discord_user_id,text_channel_id').eq('event_id',eventId).eq('guild_id',i.guildId).order('created_at');
      if(error) throw error;
      const lines=[];
      for(const team of teams||[]) {
        const {count,error:countError}=await supabase.from('discord_event_team_members').select('id',{count:'exact',head:true}).eq('team_id',team.id);
        if(countError) throw countError;
        lines.push('**'+clean(team.name,80)+'** — '+(team.captain_discord_user_id?'<@'+team.captain_discord_user_id+'>':'No captain')+' • '+(count||0)+' members'+(team.text_channel_id?' • <#'+team.text_channel_id+'>':'')+'\nID: '+team.id);
      }
      return i.reply({embeds:[embed('Teams • '+clean(event.title,100),lines.join('\n\n')||'No teams created yet.')],ephemeral:true});
    }
    if(cmd==='team-vote-open') {
      const team=await eventTeamForGuild(i.options.getString('team_id'),i.guildId);
      if(!team) return i.reply({content:'Team not found in this server.',ephemeral:true});
      const {data:members,error}=await supabase.from('discord_event_team_members').select('discord_user_id').eq('team_id',team.id);
      if(error) throw error;
      if((members||[]).length<2) return i.reply({content:'At least two team members are needed for a captain election.',ephemeral:true});
      const {error:updateError}=await supabase.from('discord_event_teams').update({captain_vote_open:true}).eq('id',team.id);
      if(updateError) throw updateError;
      const {error:clearError}=await supabase.from('discord_event_team_votes').delete().eq('team_id',team.id);
      if(clearError) throw clearError;
      const channel=team.text_channel_id?await i.guild.channels.fetch(team.text_channel_id).catch(()=>null):null;
      if(channel?.isTextBased()) await channel.send({embeds:[embed('Captain election • '+clean(team.name,80),'Voting is open. Team members can use /team-vote with their chosen candidate. One vote per member; votes can be changed until staff closes the election.')],allowedMentions:{parse:[]}});
      return i.reply({content:'Captain election opened for '+clean(team.name,80)+'. Team members can vote with /team-vote.',ephemeral:true});
    }
    if(cmd==='team-vote') {
      const team=await eventTeamForGuild(i.options.getString('team_id'),i.guildId), candidate=i.options.getUser('candidate');
      if(!team) return i.reply({content:'Team not found in this server.',ephemeral:true});
      if(!team.captain_vote_open) return i.reply({content:'Captain voting is not open for this team.',ephemeral:true});
      const {data:voter}=await supabase.from('discord_event_team_members').select('id').eq('team_id',team.id).eq('discord_user_id',i.user.id).maybeSingle();
      const {data:eligible}=await supabase.from('discord_event_team_members').select('id').eq('team_id',team.id).eq('discord_user_id',candidate.id).maybeSingle();
      if(!voter) return i.reply({content:'Only current team members can vote.',ephemeral:true});
      if(!eligible||candidate.bot) return i.reply({content:'You can only vote for a real member of your team.',ephemeral:true});
      const {error}=await supabase.from('discord_event_team_votes').upsert({team_id:team.id,voter_discord_user_id:i.user.id,candidate_discord_user_id:candidate.id},{onConflict:'team_id,voter_discord_user_id'});
      if(error) throw error;
      return i.reply({content:'Your vote for <@'+candidate.id+'> has been recorded. You can change it until voting closes.',ephemeral:true});
    }
    if(cmd==='team-vote-close') {
      const team=await eventTeamForGuild(i.options.getString('team_id'),i.guildId);
      if(!team) return i.reply({content:'Team not found in this server.',ephemeral:true});
      const {data:votes,error}=await supabase.from('discord_event_team_votes').select('candidate_discord_user_id').eq('team_id',team.id);
      if(error) throw error;
      const counts=new Map(); for(const vote of votes||[]) counts.set(vote.candidate_discord_user_id,(counts.get(vote.candidate_discord_user_id)||0)+1);
      const ranked=[...counts.entries()].sort((a,b)=>b[1]-a[1]);
      const {error:closeError}=await supabase.from('discord_event_teams').update({captain_vote_open:false}).eq('id',team.id);
      if(closeError) throw closeError;
      if(!ranked.length||(ranked.length>1&&ranked[0][1]===ranked[1][1])) return i.reply({content:'Voting closed with no clear winner (no votes or a tie). Staff can reopen a fresh election.',ephemeral:true});
      const winner=ranked[0][0];
      const {error:updateError}=await supabase.from('discord_event_teams').update({captain_discord_user_id:winner}).eq('id',team.id);
      if(updateError) throw updateError;
      const channel=team.text_channel_id?await i.guild.channels.fetch(team.text_channel_id).catch(()=>null):null;
      if(channel?.isTextBased()) await channel.send({content:'<@'+winner+'>',embeds:[embed('New team captain','<@'+winner+'> was elected captain of '+clean(team.name,80)+' with '+ranked[0][1]+' vote(s).')],allowedMentions:{users:[winner]}});
      return i.reply({content:'<@'+winner+'> is now the elected captain of '+clean(team.name,80)+'.',ephemeral:false});
    }
    if(cmd==='bracket-manual-create') {
      const eventId=i.options.getString('event_id'), name=clean(i.options.getString('name'),100);
      const {data:event,error:eventError}=await supabase.from('server_events').select('id').eq('id',eventId).maybeSingle();
      if(eventError) throw eventError;
      if(!event) return i.reply({content:'Event not found.',ephemeral:true});
      const {data:bracket,error}=await supabase.from('discord_event_brackets').insert({event_id:eventId,guild_id:i.guildId,name,created_by:i.user.id}).select('id').single();
      if(error) throw error;
      return i.reply({content:'Created empty manual bracket '+name+'. Add seeded matchups with /bracket-manual-match. Bracket ID: '+bracket.id,ephemeral:true});
    }
    if(cmd==='bracket-manual-match') {
      const bracketId=i.options.getString('bracket_id'), round=i.options.getInteger('round'), number=i.options.getInteger('match_number');
      const a=i.options.getUser('participant_a'), b=i.options.getUser('participant_b');
      if(!a&&!b) return i.reply({content:'Select at least one participant.',ephemeral:true});
      if(a?.bot||b?.bot) return i.reply({content:'Bots cannot be bracket participants.',ephemeral:true});
      const {data:bracket,error:bracketError}=await supabase.from('discord_event_brackets').select('id,event_id,guild_id').eq('id',bracketId).maybeSingle();
      if(bracketError) throw bracketError;
      if(!bracket||bracket.guild_id!==i.guildId) return i.reply({content:'Bracket not found in this server.',ephemeral:true});
      const {data:existing,error:existingError}=await supabase.from('discord_event_bracket_matches').select('id').eq('bracket_id',bracketId).eq('round_number',round).eq('match_number',number).maybeSingle();
      if(existingError) throw existingError;
      if(existing) return i.reply({content:'That round/match slot already exists. Choose another slot; existing match data was not overwritten.',ephemeral:true});
      const {data:match,error}=await supabase.from('discord_event_bracket_matches').insert({bracket_id:bracketId,round_number:round,match_number:number,participant_a:a?.id||null,participant_b:b?.id||null,status:a&&b?'PENDING':'BYE',winner_discord_user_id:a&&!b?a.id:b&&!a?b.id:null}).select('id').single();
      if(error) throw error;
      if(!a||!b) { const {error:propagateError}=await supabase.rpc('solace_propagate_bracket_match',{p_match_id:match.id}); if(propagateError) throw propagateError; }
      return i.reply({content:'Added manual matchup for round '+round+', match '+number+'. Match ID: '+match.id,ephemeral:true});
    }
    if(cmd==='bracket-create') {
      const eventId=i.options.getString('event_id'), name=clean(i.options.getString('name'),100);
      const {data:entrants,error:entrantError}=await supabase.from('event_registrations').select('discord_user_id').eq('event_id',eventId).not('discord_user_id','is',null).in('status',['REGISTERED','ATTENDED']).order('registered_at',{ascending:true});
      if(entrantError) throw entrantError;
      if(!entrants||entrants.length<2) return i.reply({content:'At least two registered players are required.',ephemeral:true});
      const size=2**Math.ceil(Math.log2(entrants.length)), rounds=Math.log2(size);
      const {data:bracket,error}=await supabase.from('discord_event_brackets').insert({event_id:eventId,guild_id:i.guildId,name,created_by:i.user.id}).select('id').single();
      if(error) throw error;
      const matches=[];
      for(let round=1;round<=rounds;round++) {
        const count=size/(2**round);
        for(let number=1;number<=count;number++) {
          if(round===1) {
            const a=entrants[(number-1)*2]?.discord_user_id||null, b=entrants[(number-1)*2+1]?.discord_user_id||null;
            const status=a&&b?'PENDING':a||b?'BYE':'EMPTY';
            matches.push({bracket_id:bracket.id,round_number:round,match_number:number,participant_a:a,participant_b:b,status,winner_discord_user_id:status==='BYE'?(a||b):null});
          } else matches.push({bracket_id:bracket.id,round_number:round,match_number:number,participant_a:null,participant_b:null,status:'PENDING'});
        }
      }
      const {data:created,error:matchError}=await supabase.from('discord_event_bracket_matches').insert(matches).select('id,status');
      if(matchError) throw matchError;
      for(const m of created.filter(x=>['BYE','EMPTY'].includes(x.status))) {
        const {error:propagateError}=await supabase.rpc('solace_propagate_bracket_match',{p_match_id:m.id});
        if(propagateError) throw propagateError;
      }
      return i.reply({content:'Created **'+name+'** with '+entrants.length+' entrants and '+created.length+' match slots. Bracket ID: '+bracket.id,ephemeral:true});
    }
    if(cmd==='bracket-result') {
      const matchId=i.options.getString('match_id'), winner=i.options.getUser('winner'), note=clean(i.options.getString('note'),1000);
      const {data:match}=await supabase.from('discord_event_bracket_matches').select('bracket_id').eq('id',matchId).maybeSingle();
      const {data:bracket}=match?await supabase.from('discord_event_brackets').select('guild_id').eq('id',match.bracket_id).maybeSingle():{data:null};
      if(!bracket||bracket.guild_id!==i.guildId) return i.reply({content:'Match not found in this server.',ephemeral:true});
      const {data,error}=await supabase.rpc('solace_record_bracket_winner',{p_match_id:matchId,p_winner_discord_user_id:winner.id,p_note:note});
      if(error) return i.reply({content:error.message.includes('WINNER_NOT_IN_MATCH')?'That member is not in this match.':'Could not record this result. Check the match ID and status.',ephemeral:true});
      return i.reply({content:'Result recorded. <@'+winner.id+'> advances to the next round.',allowedMentions:{users:[winner.id]},ephemeral:true});
    }
    if(cmd==='staff-interview') {
      const target=i.options.getUser('member'), scheduledAt=new Date(i.options.getString('scheduled_at'));
      if(!Number.isFinite(scheduledAt.getTime())||scheduledAt.getTime()<Date.now()+5*60*1000) return i.reply({content:'Choose a valid interview time at least five minutes in the future.',ephemeral:true});
      const channel=i.options.getChannel('channel'), notes=clean(i.options.getString('notes'),1000);
      const {data,error}=await supabase.from('discord_staff_interviews').insert({guild_id:i.guildId,candidate_discord_user_id:target.id,interviewer_discord_user_id:i.user.id,scheduled_at:scheduledAt.toISOString(),channel_id:channel?.id||null,notes}).select('id').single();
      if(error) throw error;
      await target.send('A SolaceCore staff interview has been scheduled for <t:'+Math.floor(scheduledAt.getTime()/1000)+':F>.'+(channel?' Join '+channel.toString()+'.':'')).catch(()=>{});
      const {error:recordError}=await supabase.from('discord_staff_records').insert({guild_id:i.guildId,discord_user_id:target.id,action:'INTERVIEW_SCHEDULED',details:{interview_id:data.id,scheduled_at:scheduledAt.toISOString(),channel_id:channel?.id||null,notes},actor_id:i.user.id});
      if(recordError) logError('interview audit',recordError);
      return i.reply({content:'Interview scheduled for '+target.tag+' at <t:'+Math.floor(scheduledAt.getTime()/1000)+':F>. ID: '+data.id,ephemeral:true});
    }
    if(cmd==='staff-leave'||cmd==='loa') {
      const loaSettings=await getSettings(i.guildId);
      const configuredLoaRoles=[...STAFF_LOA_ROLE_IDS,...Object.values(loaSettings.roles||{}).filter(Boolean)];
      const isStaff=Boolean(i.member?.roles?.cache?.some(role=>configuredLoaRoles.includes(role.id)))||i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.Administrator);
      if(!isStaff) return i.reply({content:'The staff leave system is available to current SolaceCore staff only.',ephemeral:true});
      const starts=parseLOADate(i.options.getString('starts_at'),'start'), ends=parseLOADate(i.options.getString('ends_at'),'end'), reason=clean(i.options.getString('reason'),500);
      if(!starts||!Number.isFinite(starts.getTime())||starts.getTime()<Date.now()-60000||!ends||!Number.isFinite(ends.getTime())||ends<=starts) return i.reply({content:'Enter both dates as DD/MM/YYYY. The return date is required and must be after the start date.',ephemeral:true});
      const active=await findActiveLOARequest(i.user.id,i.guildId);
      if(active) return i.reply({content:'You already have an active leave request ('+active.id+', '+active.status+'). Finish or withdraw that request before submitting another.',ephemeral:true});
      const {data,error}=await supabase.from('discord_staff_leave_requests').insert({guild_id:i.guildId,discord_user_id:i.user.id,starts_at:starts.toISOString(),ends_at:ends.toISOString(),reason}).select('id,guild_id,discord_user_id,starts_at,ends_at,reason,status,created_at').single();
      if(error) throw error;
      try { await sendLOAReviewCard(data); } catch(reviewError) { logError('LOA review card delivery',reviewError); }
      await supabase.from('discord_staff_records').insert({guild_id:i.guildId,discord_user_id:i.user.id,action:'LEAVE_SUBMITTED',details:{request_id:data.id,starts_at:data.starts_at,ends_at:data.ends_at},actor_id:i.user.id});
      return i.reply({content:'Your leave request has been submitted to management. ID: '+data.id,ephemeral:true});
    }
    if(cmd==='staff-leave-review') {
      const id=i.options.getString('request_id'), decision=i.options.getString('decision'), note=clean(i.options.getString('note'),1000);
      const {data,error}=await supabase.from('discord_staff_leave_requests').update({status:decision,reviewed_by:i.user.id,reviewed_at:new Date().toISOString()}).eq('id',id).eq('guild_id',i.guildId).eq('status','PENDING').select('discord_user_id').maybeSingle();
      if(error) throw error;
      if(!data) return i.reply({content:'Leave request not found or already reviewed.',ephemeral:true});
      const {error:recordError}=await supabase.from('discord_staff_records').insert({guild_id:i.guildId,discord_user_id:data.discord_user_id,action:'LEAVE_'+decision,details:{request_id:id,note},actor_id:i.user.id});
      if(recordError) logError('leave review record',recordError);
      if(decision==='APPROVED') await processLOAAccess().catch(e=>logError('apply slash-approved LOA access',e));
      const user=await client.users.fetch(data.discord_user_id).catch(()=>null);
      if(user) await user.send('Your SolaceCore leave request was '+decision.toLowerCase()+'.').catch(()=>{});
      return i.reply({content:'Leave request '+decision.toLowerCase()+'.',ephemeral:true});
    }
    if(['staff-warning','staff-strike','staff-demote','staff-discipline-history'].includes(cmd)) {
      if(!i.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) return i.reply({content:'You need Manage Roles permission to use staff discipline tools.',ephemeral:true});
      const target=i.options.getUser('member');
      const member=await i.guild.members.fetch(target.id).catch(()=>null);
      if(!member) return i.reply({content:'That staff member is not in this server.',ephemeral:true});
      if(member.roles.cache.has('1576974641329868941')||member.roles.cache.has('1576974650695491716')) return i.reply({content:'Owner and Co-Owner accounts are excluded from staff discipline actions.',ephemeral:true});
      if(!member.roles.cache.has('1587776567449362512')) return i.reply({content:'The selected member does not have the shared staff role.',ephemeral:true});
      if(member.id===i.user.id||member.roles.highest.position>=i.member.roles.highest.position) return i.reply({content:'You cannot apply staff discipline to yourself or someone at/equal to your highest role.',ephemeral:true});
      if(cmd==='staff-discipline-history') {
        const {data,error}=await supabase.from('discord_staff_records').select('action,details,actor_id,created_at').eq('guild_id',i.guildId).eq('discord_user_id',target.id).in('action',['WARNING','STRIKE','DEMOTION','DEMOTION_PENDING','DEMOTION_DENIED']).order('created_at',{ascending:false}).limit(15);
        if(error) throw error;
        const body=(data||[]).map((x,n)=>'**'+(n+1)+'. '+x.action.replaceAll('_',' ')+'** • <t:'+Math.floor(new Date(x.created_at).getTime()/1000)+':R>\nBy <@'+x.actor_id+'> • '+clean(x.details?.reason||x.details?.notes||'No reason recorded',180)).join('\n\n')||'No warning, strike or demotion records found.';
        return i.reply({embeds:[embed('Staff discipline history • '+target.username,body,0xe0a13a)],ephemeral:true});
      }
      const reason=clean(i.options.getString('reason'),900);
      const action=cmd==='staff-warning'?'WARNING':cmd==='staff-strike'?'STRIKE':'DEMOTION';
      let removedRole=null,addedRole=null;
      const evidence=clean(i.options.getString('evidence')||'',500);
      if(cmd==='staff-demote') {
        removedRole=i.options.getRole('remove_role');
        addedRole=i.options.getRole('add_role');
        if(removedRole.id===addedRole.id) return i.reply({content:'Choose two different roles for a demotion.',ephemeral:true});
        if(!member.roles.cache.has(removedRole.id)) return i.reply({content:'The member does not currently have the selected role to remove.',ephemeral:true});
        if(removedRole.managed||addedRole.managed||removedRole.position>=i.guild.members.me.roles.highest.position||addedRole.position>=i.guild.members.me.roles.highest.position) return i.reply({content:'The bot cannot manage one of those roles. Check the bot role hierarchy.',ephemeral:true});
        if(removedRole.position>=i.member.roles.highest.position||addedRole.position>=i.member.roles.highest.position) return i.reply({content:'You cannot request a role change at or above your highest role.',ephemeral:true});
        const {data:pending,error}=await supabase.from('discord_staff_records').insert({
          guild_id:i.guildId,discord_user_id:target.id,action:'DEMOTION_PENDING',
          details:{reason,evidence,removed_role_id:removedRole.id,added_role_id:addedRole.id,requested_by:i.user.id},
          actor_id:i.user.id
        }).select('id').single();
        if(error) throw error;
        const reviewChannel=await i.guild.channels.fetch('1588256795304919241').catch(()=>null);
        if(!reviewChannel?.isTextBased()) {
          await supabase.from('discord_staff_records').delete().eq('id',pending.id);
          return i.reply({content:'The existing Staff Desk channel is unavailable. No demotion request was saved.',ephemeral:true});
        }
        const row=new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('sc_staff_demote_accept_'+pending.id).setLabel('Accept demotion').setEmoji('✅').setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId('sc_staff_demote_deny_'+pending.id).setLabel('Deny request').setEmoji('✖️').setStyle(ButtonStyle.Danger)
        );
        const reviewMessage=await reviewChannel.send({
          content:'<@&1576974641329868941> **Owner review required**',
          embeds:[embed('Staff demotion • Pending Owner review','**Member:** <@'+target.id+'>\n**Requested by:** <@'+i.user.id+'>\n**Current rank:** '+removedRole.name+'\n**Proposed rank:** '+addedRole.name+'\n**Reason:** '+reason+(evidence?'\n**Evidence:** '+evidence:'')+'\n\nNo role changes have been made. Only an Owner can accept or deny this request.',0xe0a13a)],
          components:[row],
          allowedMentions:{roles:['1576974641329868941'],users:[target.id,i.user.id]}
        });
        await supabase.from('discord_staff_records').update({details:{reason,evidence,removed_role_id:removedRole.id,added_role_id:addedRole.id,requested_by:i.user.id,review_channel_id:reviewChannel.id,review_message_id:reviewMessage.id}}).eq('id',pending.id);
        await target.send({embeds:[embed('SolaceCore • Demotion review requested','A demotion request has been submitted for Owner review. **No rank change has been made.**\n**Reason:** '+reason,0xe0a13a)]}).catch(()=>{});
        return i.reply({content:'Demotion request submitted to the Owner review queue in #staff-desk. No role changes have been made.',ephemeral:true});
      }
      const {error}=await supabase.from('discord_staff_records').insert({
        guild_id:i.guildId,discord_user_id:target.id,action,
        details:{reason,evidence},
        actor_id:i.user.id
      });
      if(error) throw error;
      const notice=cmd==='staff-warning'?'formal warning':'formal strike';
      await target.send({embeds:[embed('SolaceCore • Staff '+notice,'**Action:** '+action+'\n**Reason:** '+reason+(evidence?'\n**Evidence:** '+evidence:''),0xe0a13a)]}).catch(()=>{});
      return i.reply({content:'Recorded **'+action+'** for '+target+'.',ephemeral:true});
    }
    if(cmd==='staff-action'||cmd==='staff-record') {
      const target=i.options.getUser('member'), action=i.options.getString('action'), details=clean(i.options.getString('details'),1000);
      const role=cmd==='staff-action'?i.options.getRole('role'):null;
      const member=await i.guild.members.fetch(target.id).catch(()=>null);
      if(role&&member&&['PROMOTION','LEAVE_START','LEAVE_END'].includes(action)) {
        if(action==='LEAVE_START') await member.roles.remove(role,'SolaceCore approved staff leave');
        else await member.roles.add(role,'SolaceCore staff workflow');
      }
      const {error}=await supabase.from('discord_staff_records').insert({guild_id:i.guildId,discord_user_id:target.id,action,details:{notes:details,role_id:role?.id||null},actor_id:i.user.id});
      if(error) throw error;
      return i.reply({content:'Recorded **'+action.replace('_',' ')+'** for '+target.tag+'.'+(role?' Discord role updated.':''),ephemeral:true});
    }
    if(cmd==='raid-protection') {
      const settings=await getSettings(), current=settings.raidProtection||{enabled:true,threshold:8,windowSeconds:30,minAccountAgeDays:7,quarantineRoleId:null};
      const enabled=i.options.getBoolean('enabled'), threshold=i.options.getInteger('threshold'), windowSeconds=i.options.getInteger('window_seconds'), minDays=i.options.getInteger('min_account_days'), role=i.options.getRole('quarantine_role');
      if(enabled===null&&threshold===null&&windowSeconds===null&&minDays===null&&!role) return i.reply({content:'Raid protection '+(current.enabled?'enabled':'disabled')+'; threshold '+current.threshold+' joins / '+current.windowSeconds+'s; quarantine accounts younger than '+current.minAccountAgeDays+' days. '+(current.quarantineRoleId?'Quarantine role configured.':'No quarantine role configured.'),ephemeral:true});
      const next={...settings,raidProtection:{...current,...(enabled===null?{}:{enabled}),...(threshold===null?{}:{threshold}),...(windowSeconds===null?{}:{windowSeconds}),...(minDays===null?{}:{minAccountAgeDays:minDays}),...(role?{quarantineRoleId:role.id}:{})}};
      await saveSettings(next,i.user.id,i.guildId);
      return i.reply({content:'Raid protection settings saved. Quarantine applies only when enabled and a role is configured.',ephemeral:true});
    }
    if(['warn','timeout','kick','ban'].includes(cmd)) {
      const target=i.options.getUser('member');
      const reason=clean(i.options.getString('reason'),1000);
      const evidence=clean(i.options.getString('evidence')||'',500);
      const duration=cmd==='timeout'?i.options.getInteger('minutes')*60:null;
      const deleteDays=cmd==='ban'?(i.options.getInteger('delete_message_days')??0):0;
      return requestModerationCase(i,cmd.toUpperCase(),target,reason,duration,evidence,deleteDays*86400);
    }
    if(cmd==='mod-pending') {
      const settings=await getSettings(i.guildId);
      if(!await isModerationReviewer(i,settings)) return i.reply({content:'Only designated moderation reviewers can view pending cases.',ephemeral:true});
      const {data:cases,error}=await supabase.from('discord_moderation_cases').select('id,target_user_id,action,reason,requested_by,claimed_by,created_at').eq('guild_id',i.guildId).eq('status','PENDING').order('created_at',{ascending:true}).limit(15);
      if(error) throw error;
      const body=(cases||[]).map((x,n)=>'**'+(n+1)+'. '+x.action+'** — <@'+x.target_user_id+'>\nCase: `'+x.id+'` • Requested by <@'+x.requested_by+'>\nClaimed: '+(x.claimed_by?'<@'+x.claimed_by+'>':'Unclaimed')+' • <t:'+Math.floor(new Date(x.created_at).getTime()/1000)+':R>\n'+clean(x.reason,180)).join('\n\n')||'There are no pending moderation cases.';
      return i.reply({embeds:[embed('Pending moderation cases',body,0xe0a13a)],ephemeral:true});
    }
    if(cmd==='mod-history') {
      const settings=await getSettings(i.guildId);
      if(!await isModerationReviewer(i,settings)) return i.reply({content:'Only designated moderation reviewers can view moderation history.',ephemeral:true});
      const target=i.options.getUser('member');
      const {data:cases,error}=await supabase.from('discord_moderation_cases')
        .select('id,action,reason,status,requested_by,reviewed_by,created_at,duration_seconds,decision_note')
        .eq('guild_id',i.guildId).eq('target_user_id',target.id).order('created_at',{ascending:false}).limit(10);
      if(error) throw error;
      const body=(cases||[]).map((c,n)=>'**'+(n+1)+'. '+c.action+' — '+c.status+'**\nCase: `'+c.id+'`\nReason: '+clean(c.reason,180)+'\nRequested by: <@'+c.requested_by+'>'+(c.reviewed_by?' • Reviewed by: <@'+c.reviewed_by+'>':'')+'\n<t:'+Math.floor(new Date(c.created_at).getTime()/1000)+':R>').join('\n\n')||'No moderation cases found for this member.';
      return i.reply({embeds:[embed('Moderation history • '+target.tag,body,0x263b57)],ephemeral:true});
    }
    if(cmd==='minecraft-leaderboard') {
      const metric=i.options.getString('metric');
      const {data:stats,error}=await supabase.from('player_stats').select('player_uuid,kills,playtime_seconds').order(metric,{ascending:false}).limit(10);
      if(error) throw error;
      const ids=(stats||[]).map(x=>x.player_uuid);
      const {data:profiles,error:profileError}=ids.length?await supabase.from('player_profiles').select('player_uuid,player_name').in('player_uuid',ids):{data:[],error:null};
      if(profileError) throw profileError;
      const names=new Map((profiles||[]).map(x=>[x.player_uuid,x.player_name]));
      const body=(stats||[]).map((x,n)=>'**'+(n+1)+'.** '+clean(names.get(x.player_uuid)||x.player_uuid,32)+' — '+(metric==='kills'?x.kills+' kills':Math.floor((x.playtime_seconds||0)/3600)+' hours')).join('\n')||'No Minecraft statistics have synced yet.';
      return i.reply({embeds:[embed('Minecraft Leaderboard',body)]});
    }
  } catch(error) { logError('command '+cmd,error); if(i.deferred||i.replied) return i.followUp({content:'That action failed. Check bot logs; no success is being reported.',ephemeral:true}).catch(()=>{}); return i.reply({content:'That action failed. Check bot logs.',ephemeral:true}).catch(()=>{}); }
}

const xpCooldown = new Map();
const recentJoins = new Map();

async function syncApprovedRewardRoles() {
  const {data:rows,error}=await supabase.from('discord_reward_redemptions')
    .select('id,guild_id,discord_user_id,reward_id')
    .eq('status','APPROVED').is('role_granted_at',null).limit(25);
  if(error) throw error;
  for(const row of rows||[]) {
    try {
      const {data:reward,error:rewardError}=await supabase.from('discord_rewards').select('role_id')
        .eq('id',row.reward_id).maybeSingle();
      if(rewardError) throw rewardError;
      if(!reward?.role_id) {
        await supabase.from('discord_reward_redemptions').update({role_granted_at:new Date().toISOString(),role_grant_error:null}).eq('id',row.id);
        continue;
      }
      const guild=client.guilds.cache.get(row.guild_id)||await client.guilds.fetch(row.guild_id);
      const member=await guild.members.fetch(row.discord_user_id);
      const role=guild.roles.cache.get(reward.role_id);
      if(!role||!role.editable) throw new Error('Configured reward role is missing or not manageable by the bot.');
      await member.roles.add(role,'Approved SolaceCore community reward');
      await supabase.from('discord_reward_redemptions').update({role_granted_at:new Date().toISOString(),role_grant_error:null}).eq('id',row.id);
    } catch(e) {
      await supabase.from('discord_reward_redemptions').update({role_grant_error:clean(e?.message||'Role grant failed',500)}).eq('id',row.id);
      logError('approved reward role delivery',e);
    }
  }
}

async function syncEventWaitlistNotifications() {
  const {data:rows,error}=await supabase.from('event_registrations')
    .select('id,discord_user_id,event_id,player_name')
    .not('discord_user_id','is',null).not('promoted_at','is',null)
    .is('promotion_notified_at',null).limit(25);
  if(error) throw error;
  for(const row of rows||[]) {
    const user=await client.users.fetch(row.discord_user_id).catch(e=>{logError('waitlist user lookup',e);return null;});
    if(!user) continue;
    try {
      await user.send('A place has opened and you have been promoted from the SolaceCore event waitlist for **'+clean(row.player_name,16)+'**.');
      const {error:updateError}=await supabase.from('event_registrations')
        .update({promotion_notified_at:new Date().toISOString()}).eq('id',row.id).is('promotion_notified_at',null);
      if(updateError) throw updateError;
    } catch(e) { logError('waitlist promotion DM',e); }
  }
}

async function syncMinecraftRelay() {
  const s=await getSettings(), channelId=s.chatRelayChannelId;
  if(!channelId) return;
  const channel=await client.channels.fetch(channelId).catch(()=>null);
  if(!channel?.isTextBased()) return;
  const {data,error}=await supabase.from('discord_chat_relay').select('id,minecraft_username,message').eq('guild_id',guildId).eq('direction','MINECRAFT_TO_DISCORD').is('delivered_at',null).order('created_at',{ascending:true}).limit(20);
  if(error) throw error;
  for(const row of data||[]) {
    const msg=await channel.send({content:`**[Minecraft] ${clean(row.minecraft_username,16)||'Player'}:** ${clean(row.message,1500)}`,allowedMentions:{parse:[]}});
    await supabase.from('discord_chat_relay').update({delivered_at:new Date().toISOString(),discord_message_id:msg.id}).eq('id',row.id);
  }
}

async function syncWeeklyStaffActivity() {
  const guild=await client.guilds.fetch(guildId);
  const channel=await guild.channels.fetch('1588274574032637982').catch(()=>null);
  if(!channel?.isTextBased()) throw new Error('Configured #staff-activity channel 1588274574032637982 is unavailable.');
  const marker='solace-weekly-staff-activity-v1';
  // Remove any earlier report from the old destination so the report lives only in #staff-activity.
  const oldDestination=await guild.channels.fetch('1588256802783498291').catch(()=>null);
  if(oldDestination?.isTextBased()) {
    const oldMessages=await oldDestination.messages.fetch({limit:100}).catch(()=>null);
    for(const message of oldMessages?.values()||[]) {
      if(message.author.id===client.user.id&&message.embeds.some(e=>e.footer?.text?.includes(marker)))
        await message.delete().catch(e=>logError('old weekly staff activity report cleanup',e));
    }
  }
  const now=Date.now();
  const recent=await channel.messages.fetch({limit:100});
  const reports=[...recent.values()].filter(m=>m.author.id===client.user.id&&m.embeds.some(e=>e.footer?.text?.includes(marker)));
  for(const message of reports) {
    if(now-message.createdTimestamp>=24*60*60*1000) await message.delete().catch(e=>logError('expired weekly staff activity deletion',e));
  }
  const latest=reports.sort((a,b)=>b.createdTimestamp-a.createdTimestamp)[0];
  if(latest&&now-latest.createdTimestamp<7*24*60*60*1000) return;

  const since=new Date(now-7*24*60*60*1000).toISOString();
  const {data:records,error}=await supabase.from('discord_staff_records')
    .select('discord_user_id,actor_id,action,created_at')
    .eq('guild_id',guildId).gte('created_at',since)
    .order('created_at',{ascending:false}).limit(1000);
  if(error) throw error;
  const excludedRoles=new Set(['1576974641329868941','1576974650695491716']); // Owner and Co-Owner
  const counts=new Map();
  for(const record of records||[]) {
    const userId=record.actor_id||record.discord_user_id;
    if(!userId) continue;
    let member;
    try { member=await guild.members.fetch(userId); } catch { continue; }
    if(member.roles.cache.some(role=>excludedRoles.has(role.id))) continue;
    const current=counts.get(userId)||{count:0,last:record.created_at,actions:new Map()};
    current.count++;
    const action=safe(record.action||'Staff action',45);
    current.actions.set(action,(current.actions.get(action)||0)+1);
    if(new Date(record.created_at).getTime()>new Date(current.last).getTime()) current.last=record.created_at;
    counts.set(userId,current);
  }
  const ranked=[...counts.entries()].sort((a,b)=>b[1].count-a[1].count).slice(0,10);
  const body=ranked.length?ranked.map(([userId,data],index)=>'**'+(index+1)+'.** <@'+userId+'> — **'+data.count+'** recorded actions • latest '+new Date(data.last).toLocaleDateString()).join('\n'):'No eligible staff activity was recorded in the last seven days.';
  const report=new EmbedBuilder().setColor(0x263b57).setTitle('✦ Weekly Staff Activity')
    .setDescription('**Reporting period:** <t:'+Math.floor((now-7*24*60*60*1000)/1000)+':d> – <t:'+Math.floor(now/1000)+':d>\n\n'+body)
    .addFields({name:'Report rules',value:'Owner and Co-Owner activity is excluded. This report is visible for 24 hours, then automatically removed.'})
    .setFooter({text:marker+' • SolaceCore Staff Operations'});
  await channel.send({embeds:[report],allowedMentions:{parse:[]}});
  console.log('[SolaceCore StaffOps] Weekly activity report posted in #staff-activity; expires after 24 hours; Owner and Co-Owner excluded.');
}

async function ensureStaffPanelCategory() {
  const categoryId='1587774018662961224';
  const configuredStaffRoleId='1587750613263847445';
  const guild=await client.guilds.fetch(guildId);
  await guild.channels.fetch();
  await guild.roles.fetch();
  const category=await guild.channels.fetch(categoryId).catch(()=>null);
  if(!category||category.type!==ChannelType.GuildCategory) {
    throw new Error('Configured staff panel parent is missing or is not a category: '+categoryId);
  }
  const staffRole=await guild.roles.fetch(configuredStaffRoleId).catch(()=>null);
  if(!staffRole) throw new Error('Configured staff role is missing: '+configuredStaffRoleId);
  // Private staff operations workspace. Keep existing channel IDs/history while renaming.
  const operationsStaffRoleId='1587776567449362512';
  const operationsStaffRole=await guild.roles.fetch(operationsStaffRoleId).catch(()=>null);
  if(!operationsStaffRole) throw new Error('Staff Operations shared staff role is missing: '+operationsStaffRoleId);
  const operationsOverwrites=[
    {id:guild.roles.everyone.id,deny:[PermissionFlagsBits.ViewChannel]},
    {id:operationsStaffRole.id,allow:[
      PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,
      PermissionFlagsBits.SendMessagesInThreads,PermissionFlagsBits.CreatePublicThreads,PermissionFlagsBits.CreatePrivateThreads,
      PermissionFlagsBits.AddReactions,PermissionFlagsBits.EmbedLinks,PermissionFlagsBits.AttachFiles,
      PermissionFlagsBits.UseApplicationCommands,PermissionFlagsBits.UseExternalEmojis,PermissionFlagsBits.UseExternalStickers
    ]},
    {id:client.user.id,allow:[
      PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,
      PermissionFlagsBits.SendMessagesInThreads,PermissionFlagsBits.CreatePublicThreads,PermissionFlagsBits.CreatePrivateThreads,
      PermissionFlagsBits.ManageThreads,PermissionFlagsBits.ManageChannels,PermissionFlagsBits.ManageMessages,
      PermissionFlagsBits.AddReactions,PermissionFlagsBits.EmbedLinks,PermissionFlagsBits.AttachFiles
    ]}
  ];
  // Use the exact existing Staff Operations category. This block is intentionally non-creating:
  // it must never make a replacement category or replacement channels.
  const operationsCategory=await guild.channels.fetch('1588256793656823859').catch(()=>null);
  if(!operationsCategory||operationsCategory.type!==ChannelType.GuildCategory) {
    throw new Error('Existing Staff Operations category 1588256793656823859 is missing; refusing to create another.');
  }
  await operationsCategory.permissionOverwrites.set(operationsOverwrites,'Enforce shared staff-only operations permissions');
  const operationsChannels=[
    ['1588256795304919241','staff-desk','Daily staff overview, quick links and live queues.'],
    ['1588256796718661692','moderation','Moderation cases, community reports and member notes.'],
    ['1588256798207377481','support','Open tickets, unclaimed requests and support workload.'],
    ['1588256799344300226','staff-leave','Staff leave requests and availability reviews.'],
    ['1588256801416282131','applications','Staff application and interview tracking.'],
    ['1588256802783498291','handover','Staff activity, notes and shift handovers.']
  ];
  for(const [channelId,expectedName,topic] of operationsChannels) {
    const channel=await guild.channels.fetch(channelId).catch(()=>null);
    if(!channel||channel.type!==ChannelType.GuildText||channel.parentId!==operationsCategory.id) {
      throw new Error('Expected existing Staff Operations channel is missing or outside its category: '+channelId+' ('+expectedName+'). Refusing to create a replacement.');
    }
    if(channel.name!==expectedName) await channel.setName(expectedName,'Keep the existing Staff Operations channel name consistent');
    await channel.setTopic(topic);
    await channel.permissionOverwrites.set(operationsOverwrites,'Enforce shared staff-only operations channel permissions');
  }
  console.log('[SolaceCore Discord] Staff Operations category synced with '+operationsChannels.length+' channels; normal chat enabled for shared staff role '+operationsStaffRoleId+'.');
  const teamRoleIds={
    'Minecraft Staff':'1588221823055823080',
    'Builder':'1588221824490147983',
    'Designer':'1588221826046103723',
    'Event Team':'1588221827996713071',
    'Other Staff':'1588221829951135846'
  };
  const teamRoleOverwrites=[];
  for(const [name,id] of Object.entries(teamRoleIds)) {
    const role=await guild.roles.fetch(id).catch(()=>null);
    if(!role) { console.warn('[SolaceCore Discord] Team role missing; skipped permissions for '+name+' ('+id+').'); continue; }
    teamRoleOverwrites.push({id:role.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.EmbedLinks,PermissionFlagsBits.AttachFiles]});
  }
  const staffOverwrites=[
    {id:guild.roles.everyone.id,deny:[PermissionFlagsBits.ViewChannel]},
    {id:staffRole.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.EmbedLinks,PermissionFlagsBits.AttachFiles,PermissionFlagsBits.UseApplicationCommands]},
    {id:client.user.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.ManageChannels,PermissionFlagsBits.ManageMessages,PermissionFlagsBits.EmbedLinks]}
  ];
  const applicationReviewerRoles=(await Promise.all(STAFF_APPLICATION_REVIEWER_ROLE_IDS.map(id=>guild.roles.fetch(id).catch(()=>null)))).filter(Boolean);
  if(!applicationReviewerRoles.length) throw new Error('No designated staff application reviewer roles were found. Review channel permissions were not changed.');
  const definitions=[
    {key:'staffControlChannelId',name:'staff-command-centre',topic:'Private SolaceCore staff command centre and bot panel.'},
    {key:'staffApplicationsChannelId',name:'staff-applications-review',channelId:'1587775021353541645',topic:'Private staff application review queue.'},
    {key:'partnerReviewChannelId',name:'partner-applications-review',channelId:'1587775023307817011',topic:'Private partnership application review queue.'},
    {key:'reportReviewChannelId',name:'community-reports-review',topic:'Private community report review queue.'},
    {key:'staffNotesChannelId',name:'staff-coordination',topic:'Private staff coordination and handover notes.'}
  ];
  const settings=await getSettings(guildId);
  for(const definition of definitions) {
    const isApplicationReviewChannel=definition.key==='staffApplicationsChannelId'||definition.channelId==='1587775021353541645';
    const permissions=isApplicationReviewChannel
      ? [
          {id:guild.roles.everyone.id,deny:[PermissionFlagsBits.ViewChannel]},
          ...applicationReviewerRoles.map(role=>({id:role.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.EmbedLinks,PermissionFlagsBits.AttachFiles]})),
          {id:client.user.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.ManageChannels,PermissionFlagsBits.ManageMessages,PermissionFlagsBits.EmbedLinks]}
        ]
      : definition.key==='staffNotesChannelId'
        ? [...staffOverwrites,...teamRoleOverwrites]
        : staffOverwrites;
    let channel=definition.channelId?await guild.channels.fetch(definition.channelId).catch(()=>null):null;
    if(channel&&(!channel.isTextBased()||channel.type!==ChannelType.GuildText||channel.guildId!==guildId)) throw new Error('Configured staff application review destination is not a text channel in this server: '+definition.channelId);
    if(!channel) channel=guild.channels.cache.find(c=>c.type===ChannelType.GuildText&&c.parentId===categoryId&&c.name===definition.name);
    if(!channel) channel=await guild.channels.create({
      name:definition.name,type:ChannelType.GuildText,parent:categoryId,topic:definition.topic,
      permissionOverwrites:permissions,reason:'Create private SolaceCore staff panel channel'
    });
    else {
      if(channel.parentId!==categoryId) await channel.setParent(categoryId,{lockPermissions:false,reason:'Keep staff panel inside configured category'});
      await channel.permissionOverwrites.set(permissions,'Enforce SolaceCore staff-only panel permissions');
    }
    if(isApplicationReviewChannel) {
      await channel.permissionOverwrites.delete(configuredStaffRoleId).catch(()=>{});
      for(const overwrite of permissions) {
        const type=guild.roles.cache.has(overwrite.id)?0:1;
        await client.rest.put(Routes.channelPermission(channel.id,overwrite.id),{body:{type,allow:PermissionsBitField.resolve(overwrite.allow||[]).toString(),deny:PermissionsBitField.resolve(overwrite.deny||[]).toString()}});
      }
      console.log('[SolaceCore Discord] Staff application review permissions enforced in '+channel.id+' for '+applicationReviewerRoles.map(role=>role.id).join(', ')+'.');
    }
    settings[definition.key]=channel.id;
  }
  await saveSettings(settings,client.user.id,guildId);
  console.log('[SolaceCore Discord] Team role channel permissions synced for '+teamRoleOverwrites.length+'/'+Object.keys(teamRoleIds).length+' category roles in staff coordination; application-review access remains limited to reviewer roles.');
  const hub=await guild.channels.fetch(settings.staffControlChannelId);
  const recent=await hub.messages.fetch({limit:50});
  const marker='solacecore-staff-control-panel-v1';
  const existing=[...recent.values()].find(m=>m.author.id===client.user.id&&m.embeds.some(e=>e.footer?.text?.includes(marker)||e.title==='SolaceCore • Staff Control Centre'));
  const panel=embed('SolaceCore • Staff Control Centre',
    '**Private staff workspace**\n\n'+
    '• **Staff applications:** review new staff applications in <#'+settings.staffApplicationsChannelId+'>.\n'+
    '• **Partnerships:** review partner requests in <#'+settings.partnerReviewChannelId+'>.\n'+
    '• **Community reports:** review routed reports in <#'+settings.reportReviewChannelId+'>.\n'+
    '• **Staff coordination:** handovers and internal discussion in <#'+settings.staffNotesChannelId+'>.\n\n'+
    '**Useful commands**\n'+
    '`/config` — view configured channels\n'+
    '`/staff-application-panel` — publish the public staff application panel\n'+
    '`/partner-panel` — publish the public partnership panel\n'+
    '`/partner-list` — view approved partners\n'+
    '`/partner-stats` — partnership overview',
    0x263b57).setFooter({text:'SolaceCore • One Community. One Experience. • '+marker});
  if(existing) await existing.edit({embeds:[panel],components:[],allowedMentions:{parse:[]}});
  else await hub.send({embeds:[panel],allowedMentions:{parse:[]}});
  console.log('[SolaceCore Discord] Staff-only panel category synced; permissions restricted to configured staff role.');
}

async function repairLegacyStaffApplicationQueue() {
  const {data:legacy,error}=await supabase.from('discord_staff_applications')
    .select('id,discord_user_id,discord_tag,minecraft_username,position,answers,created_at,status,application_type,application_channel_id')
    .eq('guild_id',guildId).eq('application_mode','LEGACY').neq('status','DRAFT')
    .order('created_at',{ascending:true}).limit(25);
  if(error) throw error;
  if(!legacy?.length) return;
  const settings=await getSettings(guildId);
  const reviewId=settings.staffApplicationsChannelId||settings.channels?.staffApplications;
  const review=reviewId?await client.channels.fetch(reviewId).catch(()=>null):null;
  if(!review?.isTextBased()||typeof review.send!=='function') throw new Error('Cannot sync legacy staff applications: private review channel is unavailable.');
  const recent=await review.messages.fetch({limit:100});
  let posted=0,updated=0;
  for(const app of legacy) {
    const marker='legacy-staff-app-'+app.id;
    const existing=[...recent.values()].find(m=>m.author.id===client.user.id&&m.embeds.some(e=>e.footer?.text?.includes(marker)||e.description?.includes(app.id)));
    const status=String(app.status||'SUBMITTED').toUpperCase();
    const statusLabel=status.replaceAll('_',' ');
    const room=app.application_channel_id?await client.channels.fetch(app.application_channel_id).catch(()=>null):null;
    const roomClosed=!!room&&(room.name.startsWith('closed-')||(room.topic||'').includes('CLOSED'));
    const response=clean(app.answers?.response||'No written response was saved.',1200);
    const card=embed('SolaceCore • Staff application review',
      '**Applicant**\n<@'+app.discord_user_id+'>\n\n'+
      '**Discord account**\n'+clean(app.discord_tag,80)+'\n\n'+
      '**Application category**\n'+clean(app.application_type||'Discord Staff',80)+'\n\n'+
      '**Minecraft username**\n'+clean(app.minecraft_username||'Not provided',32)+'\n\n'+
      '**Requested role**\n'+clean(app.position||'Not specified',100)+'\n\n'+
      '**Review status**\n**'+statusLabel+'**\n\n'+
      '**Interview ticket**\n'+(room?(roomClosed?'🔒 CLOSED • ':'🟢 OPEN • ')+'<#'+room.id+'>':'Not created')+'\n\n'+
      '**Submitted**\n'+new Date(app.created_at).toISOString()+'\n\n'+
      '**Application ID**\n'+app.id+'\n\n'+
      '**Saved response**\n'+response+'\n\n'+
      '⚠️ **Legacy submission:** this record predates the current questionnaire and does not contain the completed application questions.',
      status==='APPROVED'?0x2ecc71:status==='DECLINED'?0xe74c3c:status==='INTERVIEW'?0x9b59b6:status==='ON_HOLD'?0xe0a13a:0x3498db);
    card.setFooter({text:'SolaceCore • Private staff review • '+marker});
    const controls=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('sc_staff_review_'+app.id+'_REVIEWING').setLabel('Reopen review').setStyle(ButtonStyle.Secondary)
    );
    if(existing) { await existing.edit({content:'',embeds:[card],components:[controls],allowedMentions:{parse:[]}}); updated++; }
    else { await review.send({embeds:[card],components:[controls],allowedMentions:{parse:[]}}); posted++; }
  }
  if(posted||updated) console.log('[SolaceCore Discord] Legacy application review cards synced: '+posted+' posted, '+updated+' updated.');
}

async function ensurePartnerApplicationPanel() {
  const channelId='1587778115990458440';
  const marker='solacecore-partner-panel-v1';
  const channel=await client.channels.fetch(channelId).catch(()=>null);
  if(!channel||!channel.isTextBased()||!channel.guild||channel.guild.id!==guildId) {
    throw new Error('Partner panel destination 1587778115990458440 is missing, not a text channel, or belongs to another server.');
  }
  const permissions=channel.permissionsFor(client.user);
  if(!permissions?.has(PermissionFlagsBits.ViewChannel)||!permissions?.has(PermissionFlagsBits.SendMessages)||!permissions?.has(PermissionFlagsBits.EmbedLinks)) {
    throw new Error('Bot needs View Channel, Send Messages, and Embed Links in partner panel channel 1587778115990458440.');
  }
  const panel=embed('SolaceCore Partner Programme',
    '**Grow together. Build stronger communities.**\n\nWant your Discord community to become an official SolaceCore partner? Apply using the button below.\n\n**Application details**\n• Server name and permanent invite\n• What your community is about\n• Activities, events and features\n• Why you would like to partner with SolaceCore\n\n**What happens next?**\n1. Submit the private application form.\n2. Our staff team reviews your application.\n3. If approved, your community can be featured in SolaceCore partner announcements.\n\nPlease keep your invite active and follow Discord community guidelines. Applications are reviewed by the team; approval is not guaranteed.');
  panel.setFooter({text:'SolaceCore • '+marker});
  const row=new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('sc_partner_apply_info').setLabel('Apply to Partner').setEmoji('🤝').setStyle(ButtonStyle.Primary)
  );
  const recent=await channel.messages.fetch({limit:100});
  const matches=[...recent.values()].filter(m=>m.author.id===client.user.id&&(m.embeds.some(e=>e.footer?.text?.includes(marker))||m.components.some(r=>r.components.some(b=>b.customId==='sc_partner_apply_info'))));
  const existing=matches.shift();
  const payload={embeds:[panel],components:[row],allowedMentions:{parse:[]}};
  if(existing) await existing.edit(payload);
  else await channel.send(payload);
  for(const duplicate of matches) await duplicate.delete().catch(()=>{});
  console.log('[SolaceCore Discord] Partner application panel auto-posted/updated in #'+channel.name+' ('+channelId+'); one persistent panel is active.');
}


function isLOAReviewer(i,settings={}) {
  const ids=[...STAFF_APPLICATION_REVIEWER_ROLE_IDS,'1587750613263847445','1587776567449362512','1576974641329868941','1576974650695491716'];
  return Boolean(i.member?.roles?.cache?.some(role=>ids.includes(role.id)))||Boolean(i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.Administrator));
}


async function ensureLOAAccessRole() {
  const guild=await client.guilds.fetch(guildId);
  await guild.roles.fetch();
  await guild.channels.fetch();
  let role=await guild.roles.fetch(STAFF_ON_LEAVE_ROLE_ID).catch(()=>null);
  if(!role) role=guild.roles.cache.find(r=>r.name==='✦ ON LEAVE')||await guild.roles.create({name:'✦ ON LEAVE',permissions:[],hoist:false,mentionable:false,reason:'Dedicated temporary staff leave access role'});
  const staffCategoryIds=new Set(['1576974839317667940','1587774018662961224','1588256793656823859']);
  for(const channel of guild.channels.cache.values()) {
    if(channel.type===ChannelType.GuildCategory&&staffCategoryIds.has(channel.id)) {
      await channel.permissionOverwrites.edit(role.id,{ViewChannel:false},{reason:'On Leave role cannot view staff-only categories'});
    } else if(channel.parentId&&staffCategoryIds.has(channel.parentId)) {
      if(channel.id==='1587773239508344902') await channel.permissionOverwrites.edit(role.id,{ViewChannel:true,ReadMessageHistory:true,SendMessages:false},{reason:'Keep the LOA self-service portal available'});
      else await channel.permissionOverwrites.edit(role.id,{ViewChannel:false},{reason:'On Leave role cannot view staff-only channels'});
    }
  }
  const review=await guild.channels.fetch('1588228595640176670').catch(()=>null);
  if(review) await review.permissionOverwrites.edit(role.id,{ViewChannel:false},{reason:'On Leave role cannot view private LOA review queue'});
  return role;
}

async function applyLOAAccess(row) {
  const guild=await client.guilds.fetch(row.guild_id||guildId);
  const member=await guild.members.fetch(row.discord_user_id).catch(()=>null);
  if(!member) return false;
  if(member.permissions.has(PermissionFlagsBits.Administrator)||member.roles.cache.has('1576974641329868941')||member.roles.cache.has('1576974650695491716')) {
    await supabase.from('discord_staff_records').insert({guild_id:guild.id,discord_user_id:member.id,action:'LEAVE_ACCESS_ADMIN_BYPASS',details:{request_id:row.id,reason:'Administrator permissions cannot be restricted by a Discord role'},actor_id:client.user.id});
    return false;
  }
  const role=await ensureLOAAccessRole();
  const settings=await getSettings(guild.id);
  const eligibleStaffRoleIds=[...new Set([...STAFF_LOA_ROLE_IDS,...Object.values(settings.roles||{}).filter(Boolean)])];
  const removedRoleIds=eligibleStaffRoleIds.filter(id=>!['1576974641329868941','1576974650695491716',STAFF_ON_LEAVE_ROLE_ID].includes(id)&&member.roles.cache.has(id));
  if(!removedRoleIds.length&&!member.roles.cache.has(role.id)) return false;
  await member.roles.add(role,'Approved staff leave: suspend staff access');
  if(removedRoleIds.length) await member.roles.remove(removedRoleIds,'Approved staff leave: temporarily remove staff access roles');
  const {error}=await supabase.from('discord_staff_records').insert({guild_id:guild.id,discord_user_id:member.id,action:'LEAVE_ACCESS_SUSPENDED',details:{request_id:row.id,removed_role_ids:removedRoleIds,on_leave_role_id:role.id},actor_id:client.user.id});
  if(error) {
    if(removedRoleIds.length) await member.roles.add(removedRoleIds,'Rollback failed LOA access record');
    await member.roles.remove(role,'Rollback failed LOA access record');
    throw error;
  }
  return true;
}

async function restoreLOAAccess(row) {
  const guild=await client.guilds.fetch(row.guild_id||guildId);
  const member=await guild.members.fetch(row.discord_user_id).catch(()=>null);
  if(!member) return false;
  const {data:records,error}=await supabase.from('discord_staff_records').select('details').eq('guild_id',guild.id).eq('discord_user_id',member.id).eq('action','LEAVE_ACCESS_SUSPENDED').contains('details',{request_id:row.id}).order('created_at',{ascending:false}).limit(1);
  if(error) throw error;
  const saved=records?.[0]?.details;
  if(!saved) return false;
  const {data:restored,error:restoreError}=await supabase.from('discord_staff_records').select('id').eq('guild_id',guild.id).eq('discord_user_id',member.id).eq('action','LEAVE_ACCESS_RESTORED').contains('details',{request_id:row.id}).limit(1);
  if(restoreError) throw restoreError;
  if(restored?.length) return false;
  const role=await ensureLOAAccessRole();
  await member.roles.remove(role,'Staff leave period ended: restore staff access');
  const roleIds=(saved.removed_role_ids||[]).filter(id=>guild.roles.cache.has(id));
  if(roleIds.length) await member.roles.add(roleIds,'Staff leave period ended: restore previous staff roles');
  const {error:logErrorResult}=await supabase.from('discord_staff_records').insert({guild_id:guild.id,discord_user_id:member.id,action:'LEAVE_ACCESS_RESTORED',details:{request_id:row.id,restored_role_ids:roleIds},actor_id:client.user.id});
  if(logErrorResult) throw logErrorResult;
  return true;
}

async function processLOAAccess() {
  const {data:rows,error}=await supabase.from('discord_staff_leave_requests').select('id,guild_id,discord_user_id,starts_at,ends_at,status').eq('guild_id',guildId).eq('status','APPROVED').not('ends_at','is',null).limit(1000);
  if(error) throw error;
  const now=Date.now();
  for(const row of rows||[]) {
    const start=new Date(row.starts_at).getTime(), end=new Date(row.ends_at).getTime();
    if(!Number.isFinite(start)||!Number.isFinite(end)) continue;
    const {data:suspended,error:checkError}=await supabase.from('discord_staff_records').select('id').eq('guild_id',guildId).eq('discord_user_id',row.discord_user_id).eq('action','LEAVE_ACCESS_SUSPENDED').contains('details',{request_id:row.id}).limit(1);
    if(checkError) throw checkError;
    if(now>=start&&now<=end&&!suspended?.length) await applyLOAAccess(row);
    if(now>end&&suspended?.length) await restoreLOAAccess(row);
  }
}

function parseLOADate(value, boundary='start') {
  const raw=String(value||'').trim();
  const dayFirst=raw.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  const isoDate=raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(!dayFirst&&!isoDate) {
    const legacy=raw.includes('T')?new Date(raw):null;
    return legacy&&Number.isFinite(legacy.getTime())?legacy:null;
  }
  const day=Number(dayFirst?dayFirst[1]:isoDate[3]);
  const month=Number(dayFirst?dayFirst[2]:isoDate[2]);
  const year=Number(dayFirst?dayFirst[3]:isoDate[1]);
  if(month<1||month>12||day<1||day>new Date(Date.UTC(year,month,0)).getUTCDate()) return null;
  return boundary==='end'?new Date(Date.UTC(year,month-1,day,18,29,59)):new Date(Date.UTC(year,month-1,day,3,30,0));
}

function formatLOADate(value, boundary='start') {
  if(!value) return 'Not specified';
  const date=new Date(value);
  if(!Number.isFinite(date.getTime())) return 'Not specified';
  const formatted=new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}).format(date);
  return formatted+(boundary==='end'?' (end of day, IST)':' (IST)');
}

function loaReviewCard(row) {
  return embed('🗓️ Staff leave request • PENDING',
    '**Applicant:** <@'+row.discord_user_id+'>\n'+
    '**Request ID:** '+row.id+'\n'+
    '**Starts:** '+formatLOADate(row.starts_at)+'\n'+
    '**Return date:** '+formatLOADate(row.ends_at,'end')+'\n'+
    '**Reason:** '+clean(row.reason,700)+'\n\n'+
    'Use the private reviewer controls below. Decisions are logged and sent to the applicant.',
    0x263b57);
}

async function sendLOAReviewCard(row) {
  const channel=await client.channels.fetch('1588228595640176670').catch(()=>null);
  if(!channel?.isTextBased()||typeof channel.send!=='function') throw new Error('Private LOA review channel is unavailable.');
  const buttons=new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('sc_loa_review_approve_'+row.id).setLabel('Approve').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('sc_loa_review_decline_'+row.id).setLabel('Decline').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('sc_loa_review_note_'+row.id).setLabel('Internal note').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('sc_loa_review_info_'+row.id).setLabel('Request info').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('sc_loa_review_history_'+row.id).setLabel('History').setStyle(ButtonStyle.Secondary)
  );
  return channel.send({embeds:[loaReviewCard(row)],components:[buttons],allowedMentions:{parse:[]}});
}

async function ensureStaffLOAPanel() {
  const channelId='1587773239508344902';
  const marker='solacecore-staff-loa-panel-v2';
  const guild=await client.guilds.fetch(guildId);
  await guild.roles.fetch();
  const channel=await guild.channels.fetch(channelId).catch(()=>null);
  if(!channel||channel.type!==ChannelType.GuildText||channel.guildId!==guildId) throw new Error('Staff LOA panel channel '+channelId+' is missing or is not a text channel in this server.');
  const review=await guild.channels.fetch('1588228595640176670').catch(()=>null);
  if(!review||review.type!==ChannelType.GuildText) throw new Error('Private LOA review channel 1588228595640176670 is missing or is not a text channel.');
  const settings=await getSettings(guildId);
  const roleIds=[...new Set([...STAFF_LOA_ROLE_IDS,STAFF_ON_LEAVE_ROLE_ID])];
  const staffRoles=(await Promise.all(roleIds.map(id=>guild.roles.fetch(id).catch(()=>null)))).filter(Boolean);
  if(!staffRoles.length) throw new Error('No eligible staff roles were found; LOA channel permissions were not changed.');
  const staffOverwrites=[
    {id:guild.roles.everyone.id,deny:[PermissionFlagsBits.ViewChannel]},
    ...staffRoles.map(role=>({id:role.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.UseApplicationCommands],deny:[PermissionFlagsBits.SendMessages]})),
    {id:client.user.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.EmbedLinks,PermissionFlagsBits.ManageMessages,PermissionFlagsBits.ManageChannels]}
  ];
  await channel.permissionOverwrites.set(staffOverwrites,'Restrict staff LOA portal to eligible staff, Owner and Co-Owner');
  const reviewRoleIds=[...new Set([...STAFF_APPLICATION_REVIEWER_ROLE_IDS,'1587750613263847445','1587776567449362512','1576974641329868941','1576974650695491716'])];
  const reviewRoles=(await Promise.all(reviewRoleIds.map(id=>guild.roles.fetch(id).catch(()=>null)))).filter(Boolean);
  const reviewOverwrites=[
    {id:guild.roles.everyone.id,deny:[PermissionFlagsBits.ViewChannel]},
    ...reviewRoles.map(role=>({id:role.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.SendMessages,PermissionFlagsBits.EmbedLinks]})),
    {id:client.user.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.EmbedLinks,PermissionFlagsBits.ManageMessages]}
  ];
  await review.permissionOverwrites.set(reviewOverwrites,'Restrict staff LOA reviews to designated reviewers and bot');
  const panel=embed('✦ SOLACECORE • STAFF LEAVE PORTAL',
    '**Need time away from staff duties? Submit it here — privately.**\n'+
    'No public messages or ticket needed. Eligible staff, Owners and Co-Owners can submit requests. Use the buttons below; the bot guides you through each step.\n\n'+
    '**① REQUEST LEAVE**\n'+
    'Choose your start date, expected return date and a short reason in the private form.\n\n'+
    '**② TRACK YOUR REQUEST**\n'+
    'Open **My requests** to see pending, approved, declined or withdrawn requests. You can withdraw a request while it is still pending.\n\n'+
    '**③ WAIT FOR CONFIRMATION**\n'+
    'Management reviews requests in a private queue. You will receive a DM when a decision is made. A request is not approved until you receive confirmation.\n\n'+
    '**DATE FORMAT**\n'+
    'Enter both dates as `DD/MM/YYYY` (example: `02/01/2027`). No time or timezone needed. Dates use India Standard Time. The return date is mandatory.\n\n'+
    '**PRIVACY**\n'+
    'Keep the reason brief. Do not include passwords, login codes or sensitive personal details.',
    0x263b57).setFooter({text:'SolaceCore Staff Operations • '+marker+' • Staff-only portal'});
  const rows=[new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('sc_loa_request').setLabel('Request leave').setEmoji('📝').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('sc_loa_mine').setLabel('My requests').setEmoji('📂').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('sc_loa_policy').setLabel('Guidelines').setEmoji('📖').setStyle(ButtonStyle.Secondary)
  )];
  const recent=await channel.messages.fetch({limit:100});
  const matches=[...recent.values()].filter(m=>m.author.id===client.user.id&&(
    m.embeds.some(e=>(e.footer?.text||'').includes('solacecore-staff-loa-panel-')||e.title?.includes('STAFF LEAVE PORTAL'))||
    m.components.some(r=>r.components.some(b=>['sc_loa_request','sc_loa_mine','sc_loa_policy'].includes(b.customId)))
  ));
  const existing=matches.shift();
  const payload={embeds:[panel],components:rows,allowedMentions:{parse:[]}};
  const message=existing?await existing.edit(payload):await channel.send(payload);
  if(!message.pinned) await message.pin('Pin the interactive SolaceCore staff leave portal');
  for(const duplicate of matches) await duplicate.delete().catch(()=>{});
  console.log('[SolaceCore Discord] Interactive staff LOA portal synced and pinned in '+channelId+'; private reviews routed to 1588228595640176670; '+staffRoles.length+' staff roles enabled.');
}

async function ensureStaffApplicationPanel() {
  const channelId='1587777697864491008';
  const marker='solacecore-staff-application-panel-v7';
  const channel=await client.channels.fetch(channelId).catch(()=>null);
  if(!channel||!channel.isTextBased()||!channel.guild||channel.guild.id!==guildId) throw new Error('Staff application panel destination '+channelId+' is missing, not a text channel, or belongs to another server.');
  const permissions=channel.permissionsFor(client.user);
  if(!permissions?.has(PermissionFlagsBits.ViewChannel)||!permissions?.has(PermissionFlagsBits.SendMessages)||!permissions?.has(PermissionFlagsBits.EmbedLinks)) throw new Error('Bot needs View Channel, Send Messages, and Embed Links in staff application panel channel '+channelId+'.');
  const panel=embed('✦ SOLACECORE • JOIN THE STAFF TEAM',
    '**Got a skill, an idea or time to help the community? There may be a place for you.**\\n'+
    'Choose a team, answer a few guided questions in DMs, then track your application from this panel.\\n\\n'+
    '**HOW TO APPLY**\\n'+
    '**1.** Press **Apply for a role** and choose the closest team.\\n'+
    '**2.** Open your DMs from SolaceCore and answer one question at a time.\\n'+
    '**3.** Your answers save as you go — you do not need to finish in one sitting.\\n'+
    '**4.** Use **My application** to check your current status.\\n\\n'+
    '**NO EXPERIENCE? THAT IS OKAY.**\\n'+
    'Some teams welcome beginners. Be honest about what you know, what you are learning and how you can contribute.',
    0x263b57
  ).addFields(
    {name:'✧ PICK THE TEAM THAT FITS YOU',value:'🛡️ **Discord Staff** · ⛏️ **Minecraft Staff** · 💻 **Developer**\\n🏗️ **Builder** · 🎨 **Designer** · 🎬 **Media & Content**\\n🎉 **Event Team** · 🎧 **Support Team** · 🤝 **Community & Partnerships**\\n✨ **Other Skills**',inline:false},
    {name:'✧ WHAT HAPPENS NEXT?',value:'Your application is reviewed privately. Reviewers may ask a follow-up question or invite you to an interview. You will be notified when your status changes.',inline:false},
    {name:'✧ QUICK REMINDERS',value:'Use your own words • Be respectful and truthful • Share only public portfolio links • Never send passwords or login codes • Applying does not guarantee a position.',inline:false}
  ).setFooter({text:'SOLACECORE RECRUITMENT • '+marker+' • Private applications'});
  const categoryEmbed=embed('✦ TEAMS & OPPORTUNITIES',STAFF_APPLICATION_CATEGORIES.map(c=>c.emoji+' **'+c.label+'** — '+c.description).join('\n'),0x1d2d45).setFooter({text:'Choose Start Application to see the category selector.'});
  const rows=[new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('sc_staff_apply_open').setLabel('Apply for a role').setStyle(ButtonStyle.Success).setEmoji('✨'),
    new ButtonBuilder().setCustomId('sc_staff_status').setLabel('My application').setStyle(ButtonStyle.Primary).setEmoji('📨'),
    new ButtonBuilder().setCustomId('sc_staff_apply_guidelines').setLabel('Application guide').setStyle(ButtonStyle.Secondary).setEmoji('📖')
  )];
  const recent=await channel.messages.fetch({limit:100});
  const matches=[...recent.values()].filter(m=>m.author.id===client.user.id&&m.embeds.some(e=>e.footer?.text?.includes(marker)));
  const existing=matches.shift();
  if(existing) await existing.edit({embeds:[panel,categoryEmbed],components:rows,allowedMentions:{parse:[]}});
  else await channel.send({embeds:[panel,categoryEmbed],components:rows,allowedMentions:{parse:[]}});
  for(const duplicate of matches) await duplicate.delete().catch(()=>{});
  console.log('[SolaceCore Discord] Staff application panel auto-posted/updated in #'+channel.name+' ('+channelId+'); one persistent panel is active.');
}

async function syncBotHeartbeat() {
  const {error}=await supabase.from('discord_bot_heartbeat').upsert({
    guild_id:guildId,bot_user:client.user?.tag||'',bot_version:'2.0.0',
    status:'ONLINE',last_seen_at:new Date().toISOString(),updated_at:new Date().toISOString()
  },{onConflict:'guild_id'});
  if(error) throw error;
}

installAdvancedFeatures(client,supabase,guildId,env.DISCORD_BOT_TOKEN,logError);
installDevelopmentHub(client,supabase,guildId,logError);
installStaffQuotas(client,supabase,guildId,env.DISCORD_BOT_TOKEN,logError);
installStaffTicketPanel(client,supabase,guildId,logError);
installStaffActivity(client,supabase,guildId,logError);
installLockdownPanel(client,guildId,getSettings,saveSettings,logError);

client.once('clientReady',async()=>{
  console.log(`[SolaceCore Discord] Online as ${client.user.tag}`);
  const emojiGuild=await client.guilds.fetch(guildId,{force:true}).catch(e=>{logError('target guild fetch for custom emojis',e);return null;});
  if(emojiGuild) {
    const fetched=await emojiGuild.emojis.fetch().catch(e=>{logError('target guild custom emoji fetch',e);return null;});
    customEmojiPool=fetched?[...fetched.values()]:[...emojiGuild.emojis.cache.values()];
    console.log(`[SolaceCore Discord] Custom emoji source: ${emojiGuild.name} (${emojiGuild.id}); fetched ${customEmojiPool.length} emoji(s).`);
    if(!customEmojiPool.length) {
      for(const other of client.guilds.cache.values()) {
        if(other.id===emojiGuild.id) continue;
        const remote=await other.emojis.fetch().catch(()=>null);
        if(remote?.size) customEmojiPool.push(...remote.values());
      }
      if(customEmojiPool.length) console.log(`[SolaceCore Discord] Found ${customEmojiPool.length} fallback emoji(s) in another bot server; target server has none.`);
    }
  } else console.error('[SolaceCore Discord] Could not resolve the configured Discord guild for custom emojis.');
  await ensureLockdownPanel(client,guildId,getSettings,logError).catch(e=>logError('ensure Owner lockdown panel',e));
  await syncBotHeartbeat().catch(e=>logError('heartbeat',e));
  setInterval(()=>syncBotHeartbeat().catch(e=>logError('heartbeat',e)),30000);
  try {
    const rest=new REST({version:'10'}).setToken(env.DISCORD_BOT_TOKEN);
    const route=Routes.applicationGuildCommands(client.user.id,guildId);
    const current=await rest.get(route);
    const signature=x=>JSON.stringify({
      description:x.description,
      default_member_permissions:x.default_member_permissions??null,
      options:(x.options||[]).map(o=>({name:o.name,description:o.description,type:o.type,required:!!o.required,min_value:o.min_value??null,max_value:o.max_value??null,min_length:o.min_length??null,max_length:o.max_length??null,choices:o.choices||[]} ))
    });
    const byName=new Map(current.map(x=>[x.name,x]));
    for(const staleName of ['lockdown','unlockdown']) {
      const stale=byName.get(staleName);
      if(stale) {
        await rest.delete(Routes.applicationGuildCommand(client.user.id,guildId,stale.id));
        byName.delete(staleName);
        console.log('[SolaceCore Discord] Removed legacy /'+staleName+' command; use the private Owner control panel.');
      }
    }
    let updated=0;
    const missing=[];
    for(const desired of commands) {
      const existing=byName.get(desired.name)||(desired.name==='loa'?byName.get('staff-leave'):null);
      if(!existing) { missing.push(desired.name); continue; }
      if(signature(existing)!==signature(desired)) {
        await rest.patch(Routes.applicationGuildCommand(client.user.id,guildId,existing.id),{body:desired});
        updated++;
      }
    }
    console.log('[SolaceCore Discord] Slash commands reconciled without bulk overwrite; '+updated+' updated, '+missing.length+' new command(s) awaiting Discord command-create quota reset.');
  } catch(e){logError('register commands',e);}
  await ensureTicketPanel().catch(e=>logError('ticket panel setup',e));
  await ensureStaffPanelCategory().catch(e=>logError('staff panel category setup',e));
  await ensureStaffApplicationPanel().catch(e=>logError('staff application panel auto-sync',e));
  await ensureLOAAccessRole().catch(e=>logError('LOA access role setup',e));
  await ensureStaffLOAPanel().catch(e=>logError('staff LOA panel setup',e));
  await processLOAAccess().catch(e=>logError('LOA access sync',e));
  setInterval(()=>processLOAAccess().catch(e=>logError('LOA access sync',e)),60000);
  await repairLegacyStaffApplicationQueue().catch(e=>logError('legacy staff application recovery',e));
  await syncLeaderboardPost().catch(e=>logError('leaderboard sync',e));
  await syncMinecraftRanksPost().catch(e=>logError('Minecraft ranks post',e));
  setInterval(()=>syncLeaderboardPost().catch(e=>logError('leaderboard sync',e)),300000);
  await postEventMirror().catch(e=>logError('event sync',e));
  await processEventDeletionQueue().catch(e=>logError('event deletion queue',e));
  setInterval(()=>processEventDeletionQueue().catch(e=>logError('event deletion queue',e)),15000);
  setInterval(()=>postEventMirror().catch(e=>logError('event sync',e)),Math.max(15000,Number(env.EVENT_POLL_MS||15000)));
  setInterval(()=>syncMinecraftRelay().catch(e=>logError('Minecraft chat relay',e)),5000);
  await syncEventWaitlistNotifications().catch(e=>logError('waitlist notifications',e));
  setInterval(()=>syncEventWaitlistNotifications().catch(e=>logError('waitlist notifications',e)),10000);
  await syncApprovedRewardRoles().catch(e=>logError('reward role sync',e));
  setInterval(()=>syncApprovedRewardRoles().catch(e=>logError('reward role sync',e)),30000);
});
client.on('messageCreate',async message=>{
  if(message.author.bot||message.guild) return;
  try {
    const {data:apps,error}=await supabase.from('discord_staff_applications')
      .select('id,guild_id,discord_user_id,discord_tag,application_type,application_mode,current_question,answers,status')
      .eq('discord_user_id',message.author.id).eq('status','DRAFT').eq('application_mode','DM')
      .order('created_at',{ascending:false}).limit(1);
    if(error) throw error;
    const app=apps?.[0]; if(!app) return;
    if((message.content||'').trim().toLowerCase()==='!cancel') {
      const {data:cancelled,error:cancelError}=await supabase.from('discord_staff_applications').update({status:'WITHDRAWN',updated_at:new Date().toISOString()}).eq('id',app.id).eq('guild_id',app.guild_id).eq('discord_user_id',message.author.id).eq('status','DRAFT').select('id').maybeSingle();
      if(cancelError) throw cancelError;
      if(!cancelled) return message.reply('This application is no longer active, so it could not be cancelled.');
      await supabase.from('discord_staff_application_activity').insert({guild_id:app.guild_id,application_id:app.id,actor_user_id:message.author.id,action:'WITHDRAWN',details:{source:'DM !cancel',previous_status:'DRAFT'}});
      return message.reply('Your staff application has been cancelled. Your saved answers will not be sent for review. You can start a new application from the staff application panel.');
    }
    const questions=getStaffApplicationQuestions(app.application_type||'Discord Staff');
    const index=Number(app.current_question||0),q=questions[index];
    if(!q) return;
    if(Object.prototype.hasOwnProperty.call(app.answers||{},q.key)) {
      return message.reply({content:'Your answer is already saved. Press **Done → Next question** on my previous message when you are ready to continue.'});
    }
    const raw=message.content||'';
    if(!raw.trim()) return message.reply('Please send your answer as a text message so I can save it.');
    const skipped=q.key==='final_note'&&raw.trim().toLowerCase()==='skip';
    const value=skipped?'Skipped':clean(raw,q.max);
    if(value.length<2&&!skipped) return message.reply('Please add a little more detail before saving this answer.');
    if(q.key==='minecraft_username'&&app.application_type==='Minecraft Staff'&&!/^[A-Za-z0-9_]{3,16}$/.test(value)) return message.reply('For Minecraft Staff applications, enter a valid Minecraft username (3–16 letters, numbers or underscores).');
    const answers={...(app.answers||{}),[q.key]:value};
    const {data:updated,error:updateError}=await supabase.from('discord_staff_applications').update({answers}).eq('id',app.id).eq('status','DRAFT').eq('current_question',index).select('id').maybeSingle();
    if(updateError) throw updateError;
    if(!updated) return message.reply('I could not save that answer because the application has moved on. Please send your latest answer again.');
    const isLast=index===questions.length-1;
    const doneRow=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('sc_staff_done_'+app.id).setLabel(isLast?'Submit application':'Continue → Next question').setEmoji(isLast?'📨':'➡️').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('sc_staff_cancel_'+app.id).setLabel('Cancel').setEmoji('✖️').setStyle(ButtonStyle.Danger)
    );
    return message.reply({embeds:[embed(isLast?'Final answer saved • Ready to submit':'Answer saved • '+q.title,isLast?'All questions are complete. Press **Submit application** when you are ready to send your application to the review team.':'Your answer has been saved privately. Press **Continue** whenever you are ready for the next question.',0x263b57)],components:[doneRow]});
  } catch(error) {
    logError('staff application DM answer',error);
    message.reply('I could not process that answer just now. Your previous saved answers are safe; please try again in a moment.').catch(()=>{});
  }
});
client.on('interactionCreate',i=>handleInteraction(i).catch(error=>{logError('interaction '+(i.customId||i.commandName||'unknown'),error);const payload={content:'That action could not be completed. Please try again or contact staff.'};if(i.deferred||i.replied)i.followUp({...payload,ephemeral:true}).catch(()=>{});else i.reply({...payload,ephemeral:true}).catch(()=>{});}));
client.on('voiceStateUpdate',async(oldState,newState)=>{
  try {
    const member=newState.member||oldState.member;if(!member)return;
    const s=await getSettings(member.guild.id), generator=s.voiceGeneratorChannelId||s.channels?.voice;
    if(newState.channelId===generator && oldState.channelId!==generator) {
      const category=newState.channel?.parentId||null;
      const room=await member.guild.channels.create({name:`🔊 ${member.user.username}'s room`,type:ChannelType.GuildVoice,parent:category,permissionOverwrites:[{id:member.guild.roles.everyone.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.Connect]},{id:member.id,allow:[PermissionFlagsBits.ManageChannels,PermissionFlagsBits.MoveMembers,PermissionFlagsBits.Connect]}],reason:'SolaceCore temporary voice room'});
      await supabase.from('discord_voice_rooms').insert({guild_id:member.guild.id,channel_id:room.id,owner_user_id:member.id});
      await member.voice.setChannel(room);
    }
    const left=oldState.channel;
    if(left) {
      const {data:record}=await supabase.from('discord_voice_rooms').select('id').eq('channel_id',left.id).maybeSingle();
      if(record&&left.members.size===0) {
        await supabase.from('discord_voice_rooms').delete().eq('channel_id',left.id);
        await left.delete('Empty SolaceCore temporary voice room').catch(()=>{});
      }
    }
  }catch(e){logError('temporary voice rooms',e);}
});

client.on('guildMemberAdd',async member=>{
  try {
    const now=Date.now(), settings=await getSettings(member.guild.id);
    const raid=settings.raidProtection||{enabled:true,threshold:8,windowSeconds:30,minAccountAgeDays:7};
    const previous=(recentJoins.get(member.guild.id)||[]).filter(x=>now-x.at<Number(raid.windowSeconds||30)*1000);
    previous.push({at:now,userId:member.id});recentJoins.set(member.guild.id,previous);
    const raidBurst=raid.enabled&&previous.length>=Number(raid.threshold||8);
    if(raidBurst) {
      const {error}=await supabase.from('discord_security_incidents').insert({guild_id:member.guild.id,incident_type:'JOIN_BURST',actor_user_id:member.id,severity:'HIGH',details:{joinsInWindow:previous.length,threshold:raid.threshold,windowSeconds:raid.windowSeconds,accountAgeDays:Math.floor((now-member.user.createdTimestamp)/86400000)}});
      if(error) logError('raid incident log',error);
      const logChannel=settings.modLogChannelId?await member.guild.channels.fetch(settings.modLogChannelId).catch(()=>null):null;
      if(logChannel?.isTextBased()) await logChannel.send({embeds:[embed('Possible join raid detected',previous.length+' accounts joined within '+raid.windowSeconds+' seconds. Review the security incident log.',0xe6b422)]});
    }
    const accountAgeDays=(now-member.user.createdTimestamp)/86400000;
    if(raidBurst&&raid.quarantineRoleId&&accountAgeDays<Number(raid.minAccountAgeDays??7)) {
      const role=member.guild.roles.cache.get(raid.quarantineRoleId);
      if(role&&role.editable) await member.roles.add(role,'SolaceCore configured new-account quarantine');
      await supabase.from('discord_security_incidents').insert({guild_id:member.guild.id,incident_type:'NEW_ACCOUNT_QUARANTINED',actor_user_id:member.id,severity:'MEDIUM',details:{accountAgeDays:Math.floor(accountAgeDays),roleId:raid.quarantineRoleId}});
    }
  } catch(e){logError('join burst detection',e);}

  try { const s=await getSettings(member.guild.id); const ch=s.channels?.announcements?await member.guild.channels.fetch(s.channels.announcements).catch(()=>null):null;
    if(ch) await ch.send({embeds:[embed('Welcome to Solace SMP',`Welcome ${member} — read <#${s.channels.rules}> and enjoy your stay!`)]});
    const roleId=s.roles?.['Solace Member']; if(roleId) await member.roles.add(roleId,'SolaceCore automatic member role');
  } catch(e){logError('welcome',e);}
});
client.on('messageCreate',async message=>{
  if(message.author.bot||!message.guild) return;
  try {
    const s=await getSettings(message.guild.id);
    if(message.channelId===s.chatRelayChannelId && (message.content||'').trim()) {
      const {error}=await supabase.from('discord_chat_relay').insert({guild_id:message.guild.id,discord_user_id:message.author.id,discord_tag:message.author.tag,direction:'DISCORD_TO_MINECRAFT',message:clean(message.content,1500)});
      if(error) logError('Discord chat relay queue',error);
    }
    if((message.content||'').trim().length>=3) {
      const key=message.guild.id+':'+message.author.id, now=Date.now(), last=xpCooldown.get(key)||0;
      if(now-last>=60000) {
        xpCooldown.set(key,now);
        const {data:current,error:readError}=await supabase.from('discord_member_progress').select('xp,level').eq('guild_id',message.guild.id).eq('discord_user_id',message.author.id).maybeSingle();
        if(readError) throw readError;
        const xp=(current?.xp||0)+Math.floor(8+Math.random()*8), level=Math.floor(Math.sqrt(xp/100));
        const {error}=await supabase.from('discord_member_progress').upsert({guild_id:message.guild.id,discord_user_id:message.author.id,xp,level,last_xp_at:new Date().toISOString(),updated_at:new Date().toISOString()},{onConflict:'guild_id,discord_user_id'});
        if(error) throw error;
        await supabase.from('discord_xp_transactions').insert({guild_id:message.guild.id,discord_user_id:message.author.id,amount:xp-(current?.xp||0),reason:'message'});
        const previousLevel=Number(current?.level||0);
        if(level>previousLevel) {
          const levelChannelId=s.levelUpChannelId||s.channels?.announcements;
          const levelChannel=levelChannelId?await message.guild.channels.fetch(levelChannelId).catch(()=>null):null;
          if(levelChannel?.isTextBased()) await levelChannel.send({embeds:[embed('✨ Level Up!',message.author+' reached **Level '+level+'**. Keep being part of SolaceCore!',0x67d5ff)],allowedMentions:{users:[message.author.id]}});
        }
      }
    }
    if(s.automod?.enabled) {
      const content=message.content||'';
      const links=(content.match(/https?:\/\//gi)||[]).length;
      const invites=/discord\.gg\/|discord\.com\/invite\//i.test(content);
      if((s.automod.blockInvites&&invites&&!message.member.permissions.has(PermissionFlagsBits.ManageGuild))||
         (s.automod.maxLinks&&links>s.automod.maxLinks&&!message.member.permissions.has(PermissionFlagsBits.ManageMessages))) {
        await message.delete().catch(()=>{});
        await message.channel.send({content:`${message.author}, that message was removed by server filters.`,allowedMentions:{users:[message.author.id]}}).then(m=>setTimeout(()=>m.delete().catch(()=>{}),5000));
      }
    }
  } catch(e){logError('automod',e);}
});
client.on('error',e=>logError('client',e));
process.on('unhandledRejection',e=>logError('unhandled rejection',e));
client.login(env.DISCORD_BOT_TOKEN);

process.on('SIGTERM',async()=>{try{await supabase.from('discord_bot_heartbeat').upsert({guild_id:guildId,bot_user:client.user?.tag||'',bot_version:'2.0.0',status:'OFFLINE',last_seen_at:new Date().toISOString(),updated_at:new Date().toISOString()},{onConflict:'guild_id'});}catch{} client.destroy(); process.exit(0);});
