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
One entry in the **Tree**: an **Initiative**, **Direction**, **Feature**, **Group**, **Chat** or **Terminal**. Any node can have child nodes. A new node is created straight away with a **Placeholder name**.
_Avoid_: Item, entry, row (a row is only how a node is drawn)

**Group**:
A **Node** that only holds other nodes, with no agent or status of its own.
_Avoid_: Folder, category

**Chat**:
A **Node** that is one conversation with a Claude Code agent.
_Avoid_: Session (in the UI), conversation, agent, thread

**Terminal**:
A **Node** that is a shell running on the server.
_Avoid_: Console, shell node

**Placeholder name**:
The name a **Node** gets when it is created, such as "New group", kept until it is renamed.
_Avoid_: Default name, temporary title

**Fork**:
A **Chat** copied from another chat at its latest turn, shown nested under it. A fork is either kept or an **Aside**.
_Avoid_: Branch (that word is kept for git), clone

**Aside**:
A throwaway **Fork** for a quick side question, archived unless it is kept.
_Avoid_: Temp session, side chat

**Unsorted**:
Where a **Chat** or **Terminal** sits when it has no place in the **Tree**. It is not a **Folder** and can't be renamed or moved.
_Avoid_: Inbox (that is something else), uncategorised

**Archive**:
Taking a **Node** out of the **Tree** while keeping its record.
_Avoid_: Delete, remove, close

### Planning

**Initiative**:
A **Node** for a piece of work big enough to run several agents on, with its own working folder on disk.
_Avoid_: Project, workspace, epic

**Direction**:
A **Node** for one of several ways an **Initiative** might go: exploring, chosen or dropped.
_Avoid_: Option, approach, alternative

**Feature**:
A **Node** for a deliverable part of an **Initiative** whose status comes from its **Chats** and their **Pull requests**.
_Avoid_: Task, ticket, story

### Code

**Repo**:
A git checkout on the server that the workbench may create **Worktrees** from.
_Avoid_: Project, codebase

**Worktree**:
A separate git working folder of a **Repo**, on one **Branch**.
_Avoid_: Workspace, checkout, clone

**Branch**:
A git branch of a **Repo**, tracked under a **Feature** with its **Pull request**.
_Avoid_: Work item (the code's name for it), fork

**Pull request**:
The GitHub pull request for a **Branch**, whose state feeds its **Feature**'s status.
_Avoid_: PR (fine in speech), merge request

**Close workspace**:
Archiving the **Chats** of a **Worktree** and removing the worktree folder if the workbench made it.
_Avoid_: Delete worktree, clean up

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
