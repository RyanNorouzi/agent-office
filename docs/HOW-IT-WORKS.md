# How Agent Office works

## The parts

- `app/src/collector.js` reads the agents (read-only): Claude desktop sessions, helpers, scheduled tasks, terminal sessions, Claude Fleet, Hive and OpenCode.
- `app/src/talk.js` carries your messages to the agents.
- `app/src/projects.js` starts new agents and remembers them.
- `app/src/board.js` is the browser behind the smart boards and the agent's controls for it; `app/src/game/boards.js` is the board in the office.
- `app/src/room.js` is one shared floor, `app/src/house.js` keeps all of them, `app/src/friends.js` is the friends list. They work with `link.js` (the door for new people, and finding each other), `share.js` (the project's code), `tools.js` (the agents' team tools), `decor.js` (what the room may look like) and `bigscreen.js` (mouse capture for the game on the big screen); in the game `game/net.js` (the direct lines), `game/floor.js` (the room), `game/team.js` (its pages) and `game/friends.js` (the friends page).
- `app/src/places.js` knows where Windows and macOS keep things.
- `app/src/main.js` is the app shell (Electron), `app/src/game/` is the 3D game (three.js), `app/ui/` is the page and styles. `app/ui/game.js` is made from `app/src/game/` with `npm install` and `npm run build`.
- `app/assets/` holds the models, people, textures and calculated light. The light belongs to one exact version of the model.

## Adding an agent

Press N, or “+ Add agent” at the top left, in the Esc menu, the list of agents and the team page. “New project” opens the same window. Pick a folder, type what you want, and a new Claude session starts there with `claude -p --session-id`.

- Agent or Orchestrator: an orchestrator is told, when it starts, to plan the work, split it up and give the parts to helpers of its own (`LEAD` in `app/src/projects.js`). It is marked in `projects.json` and on its card.
- It uses your own default permission mode from `~/.claude/settings.json`. The window says which one that is.
- A folder that brings its own Claude setup (`.mcp.json`, `.claude/settings.json`, skills) can run programs as soon as Claude starts there, and Claude does not ask about that for sessions started this way. So the office asks, once per folder, unless you already trusted it in Claude.
- Projects started here are listed in `%APPDATA%\Agent Office\projects.json`. They keep their desk for 14 days after their last activity. "Open in Claude" hands one to the Claude app (`claude --desktop --resume`); from then on it stays until you archive or delete it there.
- It keeps working if the game is closed.

## Talking

Press T, or the Talk button on a card. Helpers cannot be reached themselves, so T on a helper takes you to its orchestrator.

- An agent that is not running is started again in its own folder with `claude -p --resume`, with its own model, effort and permission mode. Your message counts as yours. It keeps working if the game is closed. Close the chat before opening the same session in Claude.
- An agent that is open in Claude gets your message as a note from a small helper session called "Agent Office" (Haiku, only able to send messages). Claude does not treat such a note as your approval, so approve things in Claude itself.
- OpenCode sessions and the Hive's queen go through `opencode run`.
- Cloud schedules cannot be reached from the PC. Their button opens them on the web.
- Replies in progress are logged in `%APPDATA%\Agent Office\talk` and removed afterwards.

## Smart board

When you talk to a Claude agent, a screen on wheels stands ready next to its desk. The agent can put a website, a server on this PC (`localhost:3000`) or an HTML file from its own folder on it, and click, type and scroll there. So can you: click the board (or "Open a site" / "Use it" in the chat), or walk up to one and press E. Esc steps back.

- The agent waits while you are clicking or typing, and is told when you used the board since it last looked.
- Every board is its own private browser: none of your sign-ins, nothing shared between boards, nothing kept after it is cleared or the game is closed, no downloads, no camera or microphone. Sign in on the board yourself if a site needs it; the agent then uses that site as you.
- The agent gets the controls when it is started from the game (New project, or a message to one that was not running). They are a small tool server on 127.0.0.1 with a secret key per agent, passed with `--mcp-config`. An agent that is open in the Claude app cannot use the board from there; you can.
- At most six boards have a page on them at once; the one used longest ago is cleared first. While an agent has a page up, the game keeps its session for up to an hour after its last answer, because a server it started would stop with it.

## Friends

Press F, or choose "Friends" in the lift or the Esc menu. Everybody has a friend code that starts with `AF-`. One of two people types the other's code, the other one says yes, once. From then on each sees when the other is online, and walks into the other's floors without a code and without asking.

- "People on my friends list can walk in" on the team page (and when you make a floor) turns that off for one floor. Somebody taken off a floor cannot walk back in until "Let back in".
- The first time on a friend's floor you see where your copy of the project goes: `Agent Office` in your user folder, unless you pick another place.
- A friend code is made from the key of its owner, so nobody can answer in their place, not even somebody who has seen the code. After the yes, two friends share a secret nobody else knows. A new code stops the old one; friends stay friends.
- While two friends have their offices open there is a direct line between them, like on a shared floor, so each computer knows the other's internet address. Over it go your name and the names of the floors that are open to them, with how many people are there. Nothing is contacted before you open the Friends page for the first time.
- You can be on eight floors. All of them stay connected: work goes round and the agents there keep their team tools. The lift takes you from one to the other. The big screen, and the pictures the room designer takes, only work on the floor you are on. Agents who work on another floor sit in your own office meanwhile, and their card says where they work.
- Kept in `%APPDATA%\Agent Office\friends.json`. It holds secrets: never pass it on.

## Shared floor

Press E at a lift, or choose "Take the lift" in the Esc menu. One project, up to six people, each with their own computer and their own Claude. Everybody's agents at their desks, one task list, one copy of the code on each computer.

- Making one: pick the project's folder, send the code to the friends, let each of them in when they knock. They pick a folder and get a copy of the project. The code works for all of them for seven days or until "Stop inviting"; it only gets somebody to the door. Whoever is let in gets a secret of their own for every other person, and the offices remember each other. "Take off" on the team page removes somebody.
- Every two offices talk directly (WebRTC, encrypted). When two friends cannot reach each other, the office that made the floor passes everything on between them. When that office is closed, those two are apart until it is back, and the others go on over their direct lines. To find each other they leave short encrypted notes at ntfy.sh, under an address made from the code, and ask Google's and Cloudflare's STUN servers for their own internet address. There is no other relay: when somebody cannot reach the office that made the floor (strict company or mobile networks), the team page says so.
- Code travels as git bundles between the copies. When several people finish at once, whoever sits first puts the pieces together and the others take the result. Work is saved and sent when an agent uses team_share, when an agent finishes, or with "Save and send now". Files that usually hold passwords and downloaded packages stay out. If both changed the same lines, an agent on the side that received it is asked to solve it. A file that is not text (a Roblox place, a picture) cannot be put together: both versions are kept, the friend's as `name (from Sam)`. Files that can run programs by themselves (`.claude`, `.mcp.json` and so on) are named on the team page when the other side changes them.
- Which agents are there: every Claude session working in the project's folder, and those you send down from your own office ("Send to the shared floor" on a card, or "Bring agents from your office" on the team page). Those keep their conversation and their own folder, and get the shared folder (`--add-dir`) and the team tools until you send them back. The friends see their names, status and summaries, not their conversations.
- Agents get the team tools when they are started or continued from the game, like the smart board. A message from a friend or their agents that would start one of your agents waits for your yes, unless you tick "Their messages go straight to my agents" (at most 30 an hour; it uses your own plan).
- Big screen: a page or HTML file of the project, or `localhost:3000`. It runs on one computer; the others see it as live video and can play along with keyboard and mouse. If two people put something on, the later one stays. "Show a window" is for games outside a browser, like Roblox Studio: the friends can only watch. They hear no sound.
- The designer in the corner is a Claude session (Sonnet) that has only the room tools: colours, light, furniture, signs, and a picture to check its work. Its limits are in `app/src/decor.js`.
- Kept in `%APPDATA%\Agent Office\shared-floor.json`, further floors in files of the same kind. A floor from when there could only be two people is taken over. Everybody needs this version; somebody with the older one is connected with the office that made the floor only.
