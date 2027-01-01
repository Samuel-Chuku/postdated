// What the two setup buttons copy: commands for a terminal, or instructions for an assistant. In English, like the tools.
// Shell comments here have no quotes, brackets or other marks, because a zsh prompt reads them as commands.
const REPO = "https://github.com/Samuel-Chuku/postdated";

/** `more`: this wallet already has an agent, so the next one needs a name of its own. */
export function commands(more: boolean): string {
  const [connect, server] = more ? [" --name research", "postdated-research --env POSTDATED_AGENT=research"] : ["", "postdated"];
  return `# 1. Get the Postdated code. Needs Node 22 and pnpm. Skip this if you have it
git clone ${REPO}.git
cd postdated

# 2. Install it
pnpm install

# 3. Make the key for your agent on this computer${more ? ". Change research to any name, here and in step 4" : ""}
#    It prints a link. Open it in the browser with your wallet and set the limits
pnpm --filter @postdated/mcp agent:connect${connect}

# 4. Once you have approved, give Claude Code the tools
claude mcp add ${server} -- node "$PWD/packages/mcp/dist/main.mjs"
`;
}

export function instructions(more: boolean): string {
  const name = more ? "Ask me for a short name for this agent, such as research. Use it wherever these steps say NAME.\n" : "";
  const [connect, server] = more ? [" --name NAME", "postdated-NAME --env POSTDATED_AGENT=NAME"] : ["", "postdated"];
  return `Set up the Postdated tools on this computer, so you can pay for me by cheque or tab on Stellar testnet within limits I choose. It uses test money only.
${name}
1. If this computer has no copy of ${REPO}, clone it. It needs Node 22 and pnpm. Then run "pnpm install" in it.
2. In that folder, run "pnpm --filter @postdated/mcp agent:connect${connect}" in the background. It makes your key, prints a link and waits up to 15 minutes.
3. Give me the link. I open it in the browser that has my wallet, choose the limits and approve. That part is mine: don't open the link, choose limits or approve for me.
4. When the command says the allowance is open, show me the owner account it names, so I can check it's my wallet.
5. Add the tools. In Claude Code: claude mcp add ${server} -- node "<the folder>/packages/mcp/dist/main.mjs". In another assistant, add that same node command as a stdio MCP server${more ? " with POSTDATED_AGENT=NAME in its environment" : ""}.
6. Tell me to start a new session. There, call my_account and tell me your limits.

Rules: never open, print or copy the .env files in packages/mcp, because they hold keys. If a step fails, show me the message and stop.
`;
}
