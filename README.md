# Agent Office

A 3D office on your computer where every one of your Claude agents sits at a desk. Walk up to them, see what they are doing, talk to them and start new ones. On the shared floor, up to six friends build one project together, each with their own agents.

It runs on Windows 10 and 11 and on a Mac.

## Get it

You need [Node.js](https://nodejs.org) (22 or newer), [Git](https://git-scm.com) and [Claude Code](https://claude.com/claude-code), signed in. Then open a terminal and type:

```
git clone https://github.com/RyanNorouzi/agent-office
cd agent-office
node start
```

The download is about 300 MB. The first start fetches one more thing (Electron, the program that opens the window) and takes a minute or two. Altogether it needs about 1 GB on your disk.

## Start it again

In the `agent-office` folder:

```
node start
```

## Get the newest version

Everybody on a shared floor needs the same version. The friends list needs 1.2 or newer. Close the office, then in the `agent-office` folder:

```
git pull
node start
```

`node start` tells you when there is a newer version. It never changes anything by itself.

## Work together with friends

**Add a friend.** Press F. Send your friend code (it starts with `AF-`) to your friend, or paste theirs. The other one says yes, once. From then on you see when your friend is online.

**Make a floor.** Press Esc, choose **Take the lift**, then **Make a shared floor**, and pick the project's folder. Friends on your list can walk in without asking you; there is a tick box for each floor to turn that off. Whoever comes in gets a copy of the whole project folder.

**Join a friend.** Press F, or take the lift, and choose their floor. You get your own copy of the project. You keep your own floors and can go back and forth with the lift. Your friend's office has to be open.

**Without the friends list.** On the team page (G) of your floor, choose **Invite friends** and send that code (it starts with `AO-`). The other person takes the lift, chooses **Join with a code** and pastes it in. You are asked before they come in.

Only add and join people you trust: your agents read and run what they wrote.

**Bring your agents.** On the shared floor press G and choose **Bring agents from your office**, or open an agent's card in your own office and choose **Send to the shared floor**. You can send them back at any time.

If your computer asks whether Agent Office or Electron may use your network, choose Allow. Electron is the program that opens the window.

## Keys

| Key | What it does |
| --- | --- |
| W A S D, Shift | walk, faster |
| E | look at an agent, use the lift or the big screen |
| T | talk to an agent |
| N | add an agent or an orchestrator |
| F | friends |
| G | team page (shared floor) |
| Tab | list of all agents |
| Esc | menu |
| F11 (Mac: Ctrl+Cmd+F) | full screen |

## If something goes wrong

- **It is slow.** Esc, then **Picture quality**, then **Low**.
- **You can see your agents but not talk to them.** Claude Code is missing or not signed in. Type `claude` in a terminal to check.
- **You and a friend cannot connect.** Some company, school and mobile networks do not allow a direct connection. Try another network.
- **It does not start.** Delete the `node_modules` folder and type `node start` again.
- **To remove it,** delete the folder. Its settings are in `%APPDATA%\Agent Office` (Windows) or `~/Library/Application Support/Agent Office` (Mac).

## Good to know

- Agents you start or talk to use your own Claude plan and your own permission settings.
- Friends on your floor see the names, status and summaries of your agents there, not their conversations.
- It has been tested on Windows. It has not been tried on a real Mac yet.
- [How it works](docs/HOW-IT-WORKS.md) explains the details. The 3D people, models and textures were made by others: see [THIRD-PARTY.md](THIRD-PARTY.md).
