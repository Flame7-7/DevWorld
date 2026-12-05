# Add a DevWorld slash command to Discord

Register `/room` in an existing Discord bot. The command takes a required string option called `username`. DevWorld provides the embed data over HTTPS and uses the same public room builder as a browser visit.

## Register the command

Send this command object using your existing registration code. To test in one server, use Discord’s **Create Guild Application Command** route. [Discord application commands](https://docs.discord.com/developers/interactions/application-commands)

```json
{
  "name": "room",
  "description": "Visit a GitHub user’s DevWorld room",
  "type": 1,
  "options": [
    {
      "name": "username",
      "description": "GitHub username",
      "type": 3,
      "required": true,
      "max_length": 40
    }
  ]
}
```

## Build the embed

Set `PUBLIC_ORIGIN` to your public DevWorld URL in your bot’s environment. This example is a Discord.js interaction handler. Defer the reply before fetching because a new room may need to build. [Discord interaction responses](https://docs.discord.com/developers/interactions/receiving-and-responding)

```js
async function onInteraction(interaction) {
  if (!interaction.isChatInputCommand() || interaction.commandName !== 'room') return;
  await interaction.deferReply();
  try {
    const username = interaction.options.getString('username', true).trim();
    const url = new URL(`/api/card/${encodeURIComponent(username)}.json`, process.env.PUBLIC_ORIGIN);
    const response = await fetch(url, { signal: AbortSignal.timeout(25_000) });
    if (response.status === 404 || response.status === 410) {
      return await interaction.editReply('There is no public DevWorld room for that username.');
    }
    if (response.status === 400) return await interaction.editReply('Enter a valid GitHub username.');
    if (!response.ok) return await interaction.editReply('The DevWorld workshop is busy. Try again shortly.');
    const { title, description, imageUrl, roomUrl } = await response.json();
    await interaction.editReply({ embeds: [{ title, description, url: roomUrl, image: { url: imageUrl } }] });
  } catch {
    await interaction.editReply('The DevWorld workshop is temporarily unavailable.');
  }
}
```

Connect the handler to your bot’s `interactionCreate` event and run `/room username:octocat`. Give the bot permission to embed links in the channel.
