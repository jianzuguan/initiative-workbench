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
One entry in the **Tree**: a **Generic node**, a **Chat** or a **Terminal**. Every node can have child nodes of any kind.
_Avoid_: Item, entry, row (a row is only how a node is drawn)

**Generic node**:
A **Node** that is only a name holding other nodes and **Branches**, like a folder. A top-level one has its own working folder, which the nodes inside it share. Created straight away with a **Placeholder name**.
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
The name a **Generic node** gets when it is created, such as "New node", kept until it is renamed.
_Avoid_: Default name, temporary title

**Fork**:
A **Chat** copied from another chat at its latest turn, or at an earlier finished turn with **Fork from here**, shown nested under it. A fork is either kept or an **Aside**.
_Avoid_: Branch (that word is kept for git), clone

**Aside**:
A throwaway **Fork** for a quick side question, archived unless it is kept.
_Avoid_: Temp session, side chat

**Unsorted**:
Where a **Chat** or **Terminal** sits when it is under no other **Node**, or the node above it was archived. It is not a node and can't be renamed or moved.
_Avoid_: Inbox (that is something else), uncategorised

**Archive**:
Taking a **Node** or **Chat** out of the **Tree** while keeping its record.
_Avoid_: Delete, remove, close

### Code

**Repo**:
A git checkout on the server that the workbench may create **Worktrees** from.
_Avoid_: Project, codebase

**Worktree**:
A separate git working folder of a **Repo**, on one **Branch**.
_Avoid_: Workspace, checkout, clone

**Branch**:
A git branch of a **Repo**, tracked on a **Generic node** with its **Pull request**.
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
