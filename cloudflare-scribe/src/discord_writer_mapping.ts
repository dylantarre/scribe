export interface DiscordWriterMappingEnv {
  DISCORD_GHOST_AUTHOR_VERIFIED_MAP?: string;
  DISCORD_GHOST_AUTHOR_DISABLED_EMAILS?: string;
  DISCORD_GHOST_AUTHOR_MAP?: string;
  DISCORD_GHOST_AUTHOR_MAP_OVERRIDES?: string;
  DISCORD_GHOST_AUTHOR_USERNAME_MAP?: string;
  DISCORD_GHOST_AUTHOR_USERNAME_MAP_OVERRIDES?: string;
}

function parseMap(value: string | undefined) {
  const parsed = JSON.parse(value || "{}") as Record<string, unknown>;
  if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") throw new Error("Writer map must be an object");
  return parsed;
}

function disabledEmails(value: string | undefined) {
  const parsed = JSON.parse(value || "[]") as unknown;
  if (!Array.isArray(parsed) || parsed.some((email) => typeof email !== "string")) {
    throw new Error("Disabled writer emails must be an array");
  }
  return new Set(parsed.map((email) => email.toLowerCase()));
}

function validEmail(value: unknown): value is string {
  return typeof value === "string" && /^\S+@\S+\.\S+$/.test(value);
}

function allowedEmail(value: unknown, disabled: Set<string>) {
  return validEmail(value) && !disabled.has(value.toLowerCase()) ? value : undefined;
}

export function resolveDiscordGhostAuthor(
  env: DiscordWriterMappingEnv,
  discordUserId: string,
  discordUsername?: string | string[],
) {
  try {
    const disabled = disabledEmails(env.DISCORD_GHOST_AUTHOR_DISABLED_EMAILS);
    const verified = parseMap(env.DISCORD_GHOST_AUTHOR_VERIFIED_MAP);
    const overrides = parseMap(env.DISCORD_GHOST_AUTHOR_MAP_OVERRIDES);
    const mapping = parseMap(env.DISCORD_GHOST_AUTHOR_MAP);
    const idEmail = allowedEmail(verified[discordUserId], disabled)
      || allowedEmail(overrides[discordUserId], disabled)
      || allowedEmail(mapping[discordUserId], disabled);
    if (idEmail) return idEmail;

    const usernames = (Array.isArray(discordUsername) ? discordUsername : [discordUsername])
      .filter((name): name is string => typeof name === "string" && Boolean(name.trim()))
      .map((name) => name.toLowerCase());
    if (!usernames.length) return undefined;
    const usernameOverrides = parseMap(env.DISCORD_GHOST_AUTHOR_USERNAME_MAP_OVERRIDES);
    const usernameMapping = parseMap(env.DISCORD_GHOST_AUTHOR_USERNAME_MAP);
    for (const username of usernames) {
      const email = allowedEmail(usernameOverrides[username], disabled)
        || allowedEmail(usernameMapping[username], disabled);
      if (email) return email;
    }
    return undefined;
  } catch {
    // Invalid configuration must fail closed instead of granting assignment access.
    return undefined;
  }
}

export function configuredDiscordGhostWriterEmails(env: DiscordWriterMappingEnv) {
  try {
    const disabled = disabledEmails(env.DISCORD_GHOST_AUTHOR_DISABLED_EMAILS);
    const maps = [
      parseMap(env.DISCORD_GHOST_AUTHOR_VERIFIED_MAP),
      parseMap(env.DISCORD_GHOST_AUTHOR_MAP_OVERRIDES),
      parseMap(env.DISCORD_GHOST_AUTHOR_MAP),
      parseMap(env.DISCORD_GHOST_AUTHOR_USERNAME_MAP_OVERRIDES),
      parseMap(env.DISCORD_GHOST_AUTHOR_USERNAME_MAP),
    ];
    return new Set(maps.flatMap((mapping) => Object.values(mapping))
      .filter((value): value is string => validEmail(value) && !disabled.has(value.toLowerCase()))
      .map((email) => email.toLowerCase()));
  } catch {
    return new Set<string>();
  }
}
