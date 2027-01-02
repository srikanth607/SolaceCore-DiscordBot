import { SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder } from 'discord.js';

// The three categories explicitly approved for SolaceCore emergency lockdown.
const CONFIGURED_CATEGORY_IDS = [
  '1577584804319207474',
  '1576974839317667940',
  '1577492493031973074'
];
const ANNOUNCEMENT_CHANNEL_ID = '1576974849010565300';
const OWNER_ROLE_IDS = ['1576974641329868941', '1576974650695491716'];
// Staff keep emergency communication access while ordinary members are restricted.
const STAFF_BYPASS_ROLE_IDS = [
  '1587750613263847445','1576974656840138863','1576974669351755837','1576974673068036126',
  '1576974675400200333','1576974678776352848','1576974687240585347','1576974695645847573',
  '1576974691841609750','1576974689572757654','1576974699185971231','1576974702285693029',
  '1576974713715163196','1587524164938629211','1587776567449362512','1588221823055823080',
  '1588221824490147983','1588221826046103723','1588221827996713071','1588221829951135846',
  ...OWNER_ROLE_IDS
];
const RESTRICTED = [
  'SendMessages',
  'AddReactions',
  'CreatePublicThreads',
  'CreatePrivateThreads',
  'SendMessagesInThreads'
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
    OWNER_ROLE_IDS.some(id => i.member?.roles?.cache?.has(id) || i.member?.roles?.includes?.(id));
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
  // Use the approved IDs directly: older settings rows may not contain this field,
  // and /setup replaces the settings object. This keeps lockdown configured reliably.
  const categoryIds = [...new Set(CONFIGURED_CATEGORY_IDS)];
  if (!categoryIds.length)
    return i.editReply('Lockdown is not configured yet. Send the category IDs to management; no permissions were changed and no announcement was sent.');

  const announcement = await i.guild.channels.fetch(ANNOUNCEMENT_CHANNEL_ID).catch(() => null);
  if (!announcement?.isTextBased() || typeof announcement.send !== 'function')
    return i.editReply('The emergency announcement channel is unavailable. No permissions were changed.');

  if (settings.emergencyLockdown?.active)
    return i.editReply('A lockdown is already active. Use /unlockdown after the emergency has been resolved.');

  await i.guild.channels.fetch();
  const targets = new Map();
  for (const categoryId of categoryIds) {
    const category = await i.guild.channels.fetch(categoryId).catch(() => null);
    if (!category || category.type !== ChannelType.GuildCategory)
      return i.editReply('Configured category ' + categoryId + ' is missing or is not a category. No permissions were changed.');
    targets.set(category.id, category);
    for (const child of category.children.cache.values()) targets.set(child.id, child);
  }

  const everyoneId = i.guild.roles.everyone.id;
  const settingsStaffRoles = Object.values(settings.roles || {}).filter(Boolean).map(String);
  const NON_STAFF_ROLE_IDS = new Set(['1576974733042520155']); // Member role must never bypass lockdown.
  const staffRoleIds = [...new Set([...STAFF_BYPASS_ROLE_IDS, ...settingsStaffRoles])]
    .filter(id => !NON_STAFF_ROLE_IDS.has(id) && id !== '1588756062830596117' && i.guild.roles.cache.has(id));
  // Snapshot every existing overwrite, not just @everyone and staff.
  // Role/member-specific ALLOW overwrites can otherwise bypass an @everyone deny.
  const snapshots = [];
  for (const channel of targets.values()) {
    const overwrites = [...channel.permissionOverwrites.cache.values()].map(overwrite => ({
      id: overwrite.id,
      exists: true,
      permissions: RESTRICTED.map(permission => [permission, permissionState(overwrite, permission)])
    }));
    if (!overwrites.some(entry => entry.id === everyoneId)) {
      overwrites.push({ id: everyoneId, exists: false, permissions: RESTRICTED.map(permission => [permission, null]) });
    }
    for (const roleId of staffRoleIds) {
      if (!overwrites.some(entry => entry.id === roleId)) {
        overwrites.push({ id: roleId, exists: false, permissions: RESTRICTED.map(permission => [permission, null]) });
      }
    }
    snapshots.push({ channelId: channel.id, overwrites });
  }

  settings.emergencyLockdown = {
    active: true,
    status: 'APPLYING',
    activatedBy: i.user.id,
    activatedAt: new Date().toISOString(),
    reason: String(i.options?.getString?.('reason') || 'Owner-authorised emergency lockdown').slice(0, 500),
    snapshots
  };
  await saveSettings(settings, i.user.id, i.guildId);

  const changed = [];
  try {
    for (const channel of targets.values()) {
      // Deny restricted actions for @everyone and every existing non-staff overwrite.
      // This prevents a role/member-specific allow from defeating the @everyone deny.
      const denyMembers = Object.fromEntries(RESTRICTED.map(permission => [permission, false]));
      const staffSet = new Set(staffRoleIds);
      const existingTargets = [...channel.permissionOverwrites.cache.values()];
      const denyTargets = new Set([everyoneId, ...existingTargets.filter(o => !staffSet.has(o.id)).map(o => o.id)]);
      for (const targetId of denyTargets) {
        await channel.permissionOverwrites.edit(targetId, denyMembers, 'SolaceCore emergency lockdown: deny non-staff communication');
      }
      // Explicit role allows ensure staff can still coordinate.
      for (const roleId of staffRoleIds) {
        const allowStaff = Object.fromEntries(RESTRICTED.map(permission => [permission, true]));
        await channel.permissionOverwrites.edit(roleId, allowStaff, 'Preserve staff emergency communications during lockdown');
      }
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
      const entries = snapshot.overwrites || [{ id: everyoneId, permissions: snapshot.permissions || [] }];
      for (const entry of entries) {
        if (entry.exists === false) {
          await channel.permissionOverwrites.delete(entry.id, 'Rollback incomplete SolaceCore lockdown').catch(e => logError('rollback lockdown permissions', e));
        } else {
          const restore = Object.fromEntries((entry.permissions || []).map(([permission, value]) => [permission, value]));
          await channel.permissionOverwrites.edit(entry.id, restore, 'Rollback incomplete SolaceCore lockdown').catch(e => logError('rollback lockdown permissions', e));
        }
      }
    }
    delete settings.emergencyLockdown;
    await saveSettings(settings, i.user.id, i.guildId).catch(e => logError('save lockdown rollback', e));
    return i.editReply('Lockdown could not be fully applied. Permission changes were rolled back where possible. No announcement was sent; contact an Administrator.');
  }

  const content = '@everyone @here';
  const card = lockdownEmbed(
    '🚨・S O L A C E C O R E  |  E M E R G E N C Y  A L E R T',
    '━━━━━━━━━━━━━━━━━━━━━━━━━━\\n\\n' +
    '🔴 **EMERGENCY LOCKDOWN ACTIVATED**\\n\\n' +
    '⚠️ **Attention, SolaceCore Community!**\\n\\n' +
    'An emergency lockdown has officially been activated. Our security protocol is now in effect, and temporary restrictions have been applied to designated server categories.\\n\\n' +
    '╭━━━━━━━━━━━━━━━━━━━━━━╮\\n' +
    '┃ 🔐 **SECURITY STATUS**\\n' +
    '┃\\n' +
    '┃ 🔴・Lockdown: **ACTIVE**\\n' +
    '┃ 🔒・Category Access: **RESTRICTED**\\n' +
    '┃ 🛡️・Staff Access: **MAINTAINED**\\n' +
    '┃ 📡・Updates: **MONITOR ANNOUNCEMENTS**\\n' +
    '╰━━━━━━━━━━━━━━━━━━━━━━╯\\n\\n' +
    '📌 **WHAT YOU NEED TO KNOW**\\n' +
    '> 🔹 Certain channels and categories are temporarily inaccessible.\\n' +
    '> 🔹 Authorised staff can continue coordinating during the lockdown.\\n' +
    '> 🔹 Normal access will be restored once management lifts the restrictions.\\n\\n' +
    '📢 **MEMBER INSTRUCTIONS**\\n' +
    '・Please remain calm and patient.\\n' +
    '・Do not spread unverified information.\\n' +
    '・Follow official instructions from the staff team.\\n' +
    '・Keep an eye on announcements for further updates.\\n\\n' +
    '━━━━━━━━━━━━━━━━━━━━━━━━━━\\n\\n' +
    '🛡️ **YOUR COMMUNITY. OUR PRIORITY.**\\n\\n' +
    'We appreciate everyone\'s cooperation while our team handles the situation.\\n\\n' +
    '**SOLACECORE MANAGEMENT**\\n' +
    '🌐 *One Community. One Experience.*\\n\\n' +
    '━━━━━━━━━━━━━━━━━━━━━━━━━━\\n' +
    '🔴 EMERGENCY PROTOCOL • LOCKDOWN IN PROGRESS',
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
    const entries = snapshot.overwrites || [{ id: i.guild.roles.everyone.id, permissions: snapshot.permissions || [] }];
    let channelOk = true;
    for (const entry of entries) {
      const permissions = Object.fromEntries((entry.permissions || []).map(([permission, value]) => [permission, value]));
      try {
        if (entry.exists === false) await channel.permissionOverwrites.delete(entry.id, 'SolaceCore emergency lockdown ended by ' + i.user.tag);
        else await channel.permissionOverwrites.edit(entry.id, permissions, 'SolaceCore emergency lockdown ended by ' + i.user.tag);
      } catch (error) {
        channelOk = false;
        logError('restore lockdown overwrite ' + snapshot.channelId + '/' + entry.id, error);
      }
    }
    if (channelOk) restored++; else failed++;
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

export function runLockdownFromPanel(i, getSettings, saveSettings, logError = () => {}) {
  return applyLockdown(i, getSettings, saveSettings, logError);
}

export function runRestoreFromPanel(i, getSettings, saveSettings, logError = () => {}) {
  return restoreLockdown(i, getSettings, saveSettings, logError);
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
