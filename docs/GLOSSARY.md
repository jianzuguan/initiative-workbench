# Initiative Workbench

A personal workbench for running many Claude Code agents at once, organized as a tree of nodes and watched through one inbox.

## Language

### The tree

**Tree panel**:
The panel on the left that shows the **Tree**. In code it is the tree panel, whatever its on-screen heading says.
_Avoid_: Initiative panel, initiative tree, sidebar

**Tree**:
Every **Node** the workbench knows about, nested inside one another.
_Avoid_: Hierarchy, outline

**Node**:
One entry in the **Tree**: a name, child nodes, and at most one **Chat** or **Terminal**. Everything in the tree is a node, and any node can sit under any other. A top-level one gets its own working folder with its first chat, which the nodes inside it share.
_Avoid_: Item, entry, row (a row is only how a node is drawn), initiative, direction, group, feature, folder

**Empty node**:
A **Node** holding neither a **Chat** nor a **Terminal** yet. It may have child nodes and **Branches**; picking it offers to start one in it.
_Avoid_: Generic node, folder

**Chat**:
One conversation with a Claude Code agent, held by a **Node**.
_Avoid_: Session (in the UI), conversation, agent, thread

**Terminal**:
A shell running on the server, held by a **Node**. Claude Code may be running in it.
_Avoid_: Console, shell node

**Claude session id**:
Claude Code's own id for a conversation, stored on the **Node** whose **Chat** or **Terminal** it runs in. It is what lets a node turn from one into the other.
_Avoid_: Engine session id (the code's name for it), conversation id

**Turn into a terminal / a chat**:
Changing what a **Node** holds, with the switch in its title bar, on the same Claude session id: the terminal opens Claude Code on the conversation, the chat brings in what was typed there. The node keeps its name, place and children.
_Avoid_: Chat view, terminal view, mode

**Placeholder name**.
_Avoid_: Initiative, direction, group, feature, folder (all of these are now generic nodes)

**Chat**:
A **Node** that is one conversation with a Claude Code agent. At the top level it sits in **Unsorted**.
_Avoid_: Session (in the UI), conversation, agent, thread

**Terminal**:
A **Node** that is a shell running on the server. At the top level it sits in **Unsorted**.
_Avoid_: Console, shell node

**Chat view** / **Terminal view**:
The two ways to show a **Chat**, switched in its title bar: the workbench's own chat with its prompt box, or Claude Code itself running in a terminal on the same conversation. What is typed in the terminal view joins the chat when you switch back.
_Avoid_: Mode, UI mode, CLI mode, Terminal (that is a node)

**Placeholder name**:
The name a **Node** gets when it is created, such as "New node", kept until it is renamed.
_Avoid_: Default name, temporary title

**Fork**:
A **Chat** copied from another chat at its latest turn, or at an earlier finished turn with **Fork from here**. It starts nested under that chat and can be moved like any node. A fork is either kept or an **Aside**.
_Avoid_: Branch (that word is kept for git), clone

**Aside**:
A throwaway **Fork** for a quick side question, archived unless it is kept.
_Avoid_: Temp session, side chat

**Archive**:
Taking a **Node** and everything under it out of the **Tree**, and stopping what runs there, while keeping the record.
_Avoid_: Delete, remove, close

### Code

**Repo**:
A git checkout on the server that the workbench may create **Worktrees** from.
_Avoid_: Project, codebase

**Worktree**:
A separate git working folder of a **Repo**, on one **Branch**.
_Avoid_: Workspace, checkout, clone

**Branch**:
A git branch of a **Repo**, tracked on a **Node** with its **Pull request**.
_Avoid_: Work item (the code's name for it), fork

**Pull request**:
The GitHub pull request for a **Branch**, shown as a badge on it.
_Avoid_: PR (fine in speech), merge request

**Close workspace**:
Archiving the **Chats** of a **Worktree** and removing the worktree folder if the workbench made it.
_Avoid_: Delete worktree, clean up

### Extending

**Plugin**:
A folder you add that gives the workbench one more panel, switched on in Settings. Its page is sandboxed: it sees the **Tree** and the **Inbox** and can open a **Node**, nothing more.
_Avoid_: Extension, add-on, widget

**Main panel** / **Side panel**:
Where a **Plugin** shows: in the large area where chats open, or in a column on the right that stays put.
_Avoid_: Page, sidebar

### Attention

**Inbox**:
The queue of things waiting on you: questions, permission requests, errors and finished turns to review.
_Avoid_: Notifications, queue, alerts

**Final answer**:
The last text of a **Chat**'s turn that finished cleanly, shown as its result.
_Avoid_: Response, summary, output

**Working out**:
Everything an agent did in a turn before its **Final answer**: thinking, tool calls and interim text, folded away.
_Avoid_: Trace, log, transcript

**Idea**:
A thought captured in one click, by voice or typing, to look at later.
_Avoid_: Note, todo

**Template**:
A saved prompt that can be put into a **Chat**'s message box with one click or a hotkey.
_Avoid_: Quick action, snippet, macro

### Look

**Mode**:
Whether the workbench is light or dark: **Light**, **Dark**, or **System**, which follows the computer.
_Avoid_: Theme (that is the colours), appearance, colour scheme

**Theme**:
A named set of colours for one of light or dark. Settings holds one for each; the built-in one is called Workbench.
_Avoid_: Skin, palette, style
