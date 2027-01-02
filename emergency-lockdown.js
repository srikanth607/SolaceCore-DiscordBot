import { SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder } from 'discord.js';

const ANNOUNCEMENT_CHANNEL_ID = '1576974849010565300';
const OWNER_ROLE_IDS = ['1576974641329868941', '1576974650695491716'];
const RESTRICTED = [
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.AddReactions,
  PermissionFlagsBits.CreatePublicThreads,
  PermissionFlagsBits.CreatePrivateThreads,
  PermissionFlagsBits.SendMessagesInThreads
];

export const lockdownCommands = [
  new SlashCommandBuilder()
    .setName('lockdown')
    .setDescription('Activate the SolaceCore emergency server lockdown')
    .addStringOption(o => o.setName('reason').setDescription('Short reason for the emergency lockdown').setMaxLength(500).setRequired(false)),
  new SlashCommandBuilder()
    .setName('unlockdown')
    .setDescription('Restore channel permissions after an emergency lockdown')
];

function authorised(i) {
  return i.guild?.ownerId === i.user.id ||
    i.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
    OWNER_ROLE_IDS.some(id => i.member?.roles?.cache?.has(id));
}

function permissionState(overwrite, permission) {
  if (!overwrite) return null;
  if (overwrite.allow.has(permission)) return true;
  if (overwrite.deny.has(permission)) return false;
  return null;
}

function lockdownEmbed(title, description, colour) {
  return new EmbedBuilder()
    .setColor(colour)
    .setTitle(title)
    .setDescription(description)
    .setFooter({ text: 'SolaceCore Emergency Operations • One Community. One Experience.' })
    .setTimestamp();
}

async function applyLockdown(i, getSettings, saveSettings, logError) {
  await i.deferReply({ ephemeral: true });
  if (!authorised(i)) return i.editReply('Only the server Owner, Co-Owners, or an Administrator can activate an emergency lockdown.');
  if (!i.guild.members.me?.permissions.has(PermissionFlagsBits.ManageChannels))
    return i.editReply('The bot needs **Manage Channels** permission before it can activate lockdown.');

  const settings = await getSettings(i.guildId);
  const categoryIds = [...new Set((Array.isArray(settings.emergencyLockdownCategoryIds) ? settings.emergencyLockdownCategoryIds : [])
    .map(String).filter(id => /^\d{17,20}$/.test(id)))];
  if (!categoryIds.length)
    return i.editReply('Lockdown is not configured yet. Send the category IDs to management; no permissions were changed and no announcement was sent.');

  const announcement = await i.guild.channels.fetch(ANNOUNCEMENT_CHANNEL_ID).catch(() => null);
  if (!announcement?.isTextBased() || typeof announcement.send !== 'function')
    return i.editReply('The emergency announcement channel is unavailable. No permissions were changed.');

  if (settings.emergencyLockdown?.active)
    return i.editReply('A lockdown is already active. Use /unlockdown after the emergency has been resolved.');

  const targets = new Map();
  for (const categoryId of categoryIds) {
    const category = await i.guild.channels.fetch(categoryId).catch(() => null);
    if (!category || category.type !== ChannelType.GuildCategory)
      return i.editReply('Configured category ' + categoryId + ' is missing or is not a category. No permissions were changed.');
    targets.set(category.id, category);
    for (const child of category.children.cache.values()) targets.set(child.id, child);
  }

  const everyoneId = i.guild.roles.everyone.id;
  const snapshots = [];
  for (const channel of targets.values()) {
    const overwrite = channel.permissionOverwrites.cache.get(everyoneId);
    snapshots.push({
      channelId: channel.id,
      permissions: RESTRICTED.map(permission => [permission, permissionState(overwrite, permission)])
    });
  }

  settings.emergencyLockdown = {
    active: true,
    status: 'APPLYING',
    activatedBy: i.user.id,
    activatedAt: new Date().toISOString(),
    reason: String(i.options.getString('reason') || 'Emergency server lockdown').slice(0, 500),
    snapshots
  };
  await saveSettings(settings, i.user.id, i.guildId);

  const changed = [];
  try {
    for (const channel of targets.values()) {
      const overwrite = {};
      for (const permission of RESTRICTED) overwrite[permission] = false;
      await channel.permissionOverwrites.edit(everyoneId, overwrite, 'SolaceCore emergency lockdown activated by ' + i.user.tag);
      changed.push(channel);
    }
    settings.emergencyLockdown.status = 'ACTIVE';
    settings.emergencyLockdown.appliedChannelIds = changed.map(c => c.id);
    await saveSettings(settings, i.user.id, i.guildId);
  } catch (error) {
    logError('apply emergency lockdown', error);
    for (const snapshot of snapshots) {
      const channel = await i.guild.channels.fetch(snapshot.channelId).catch(() => null);
      if (!channel) continue;
      const restore = {};
      for (const [permission, value] of snapshot.permissions) restore[permission] = value;
      await channel.permissionOverwrites.edit(everyoneId, restore, 'Rollback incomplete SolaceCore lockdown').catch(e => logError('rollback lockdown permissions', e));
    }
    delete settings.emergencyLockdown;
    await saveSettings(settings, i.user.id, i.guildId).catch(e => logError('save lockdown rollback', e));
    return i.editReply('Lockdown could not be fully applied. Permission changes were rolled back where possible. No announcement was sent; contact an Administrator.');
  }

  const reason = settings.emergencyLockdown.reason;
  const content = '@everyone @here';
  const card = lockdownEmbed(
    '🚨 SOLACECORE • SERVER LOCKDOWN',
    '**The server is currently under emergency lockdown.**\n\n' +
    '**Reason:** ' + reason.replace(/@/g, '@​') + '\n' +
    '**Activated by:** <@' + i.user.id + '>\n' +
    '**Status:** 🔒 Active\n\n' +
    'Please remain calm and follow official staff instructions. Further updates will be posted here.',
    0xd83c3e
  );
  try {
    await announcement.send({ content, embeds: [card], allowedMentions: { parse: ['everyone'], users: [i.user.id] } });
    await i.editReply('🔒 **Emergency lockdown activated.** ' + changed.length + ' categories/channels restricted, and the emergency announcement was posted in <#' + ANNOUNCEMENT_CHANNEL_ID + '>.');
  } catch (error) {
    logError('post lockdown announcement', error);
    await i.editReply('🔒 Lockdown is active across ' + changed.length + ' categories/channels, but the announcement could not be posted. Check the bot’s channel permissions.');
  }
}

async function restoreLockdown(i, getSettings, saveSettings, logError) {
  await i.deferReply({ ephemeral: true });
  if (!authorised(i)) return i.editReply('Only the server Owner, Co-Owners, or an Administrator can end an emergency lockdown.');
  if (!i.guild.members.me?.permissions.has(PermissionFlagsBits.ManageChannels))
    return i.editReply('The bot needs **Manage Channels** permission before it can restore channel permissions.');

  const settings = await getSettings(i.guildId);
  const state = settings.emergencyLockdown;
  if (!state?.active || !Array.isArray(state.snapshots) || !state.snapshots.length)
    return i.editReply('There is no active lockdown record to restore.');

  let restored = 0, failed = 0;
  for (const snapshot of state.snapshots) {
    const channel = await i.guild.channels.fetch(snapshot.channelId).catch(() => null);
    if (!channel) { failed++; continue; }
    const permissions = {};
    for (const [permission, value] of snapshot.permissions || []) permissions[permission] = value;
    try {
      await channel.permissionOverwrites.edit(i.guild.roles.everyone.id, permissions, 'SolaceCore emergency lockdown ended by ' + i.user.tag);
      restored++;
    } catch (error) {
      failed++;
      logError('restore lockdown channel ' + snapshot.channelId, error);
    }
  }

  if (failed === 0) {
    settings.emergencyLockdown = {
      active: false,
      endedBy: i.user.id,
      endedAt: new Date().toISOString(),
      restoredChannels: restored
    };
    await saveSettings(settings, i.user.id, i.guildId);
    return i.editReply('🔓 **Lockdown ended.** Original @everyone send permissions were restored for ' + restored + ' channels.');
  }

  settings.emergencyLockdown.status = 'RESTORE_INCOMPLETE';
  settings.emergencyLockdown.restoreFailures = failed;
  await saveSettings(settings, i.user.id, i.guildId);
  return i.editReply('Lockdown restoration is incomplete: ' + restored + ' restored, ' + failed + ' failed. The lockdown remains marked active; fix the bot permissions and run /unlockdown again.');
}

export function installLockdown(client, getSettings, saveSettings, logError = () => {}) {
  client.on('interactionCreate', async i => {
    if (!i.isChatInputCommand() || !['lockdown', 'unlockdown'].includes(i.commandName)) return;
    try {
      if (i.commandName === 'lockdown') await applyLockdown(i, getSettings, saveSettings, logError);
      else await restoreLockdown(i, getSettings, saveSettings, logError);
    } catch (error) {
      logError('emergency lockdown interaction', error);
      const response = { content: 'The emergency lockdown action failed safely. Check the bot logs and permissions.', ephemeral: true };
      if (i.deferred || i.replied) await i.followUp(response).catch(() => {});
      else await i.reply(response).catch(() => {});
    }
  });
}
