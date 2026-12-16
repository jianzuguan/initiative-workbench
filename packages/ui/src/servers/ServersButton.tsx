import { useState } from 'react';
import { Button, Dialog, EmptyState, Icons, ServerRow, TextInput } from '../design-system/index.ts';
import { addServer, loadServers, removeServer, type Server, saveServers } from './list.ts';

/** Jump to another workbench server: each one opens its own UI, with its own sign-in. */
export function ServersButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="xs" variant="ghost" onClick={() => setOpen(true)}>
        <Icons.Server size={12} />
        Servers
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Servers"
        description="Other machines running the workbench. Opening one loads its own page."
      >
        <ServersBody />
      </Dialog>
    </>
  );
}

function ServersBody() {
  const here = window.location.origin;
  const [servers, setServers] = useState(() => loadServers());
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [problem, setProblem] = useState<string>();

  const keep = (next: Server[]) => {
    if (!saveServers(next)) return setProblem("This browser won't keep the list: allow site data for this page");
    setServers(next);
    setProblem(undefined);
  };
  const add = () => {
    const result = addServer(servers, name, address, here);
    if ('problem' in result) return setProblem(result.problem);
    keep(result.servers);
    setName('');
    setAddress('');
  };
  const onEnter = (e: { key: string }) => {
    if (e.key === 'Enter') add();
  };

  return (
    <>
      <ServerRow name="This server" url={here} current />
      {servers.map((s) => (
        <ServerRow
          key={s.url}
          name={s.name}
          url={s.url}
          actions={
            <>
              <Button size="xs" variant="ghost" onClick={() => window.location.assign(s.url)}>
                <Icons.OpenElsewhere size={12} />
                Open
              </Button>
              <Button
                size="xs"
                variant="ghost"
                aria-label={`Remove ${s.name}`}
                onClick={() => keep(removeServer(servers, s.url))}
              >
                <Icons.Close size={12} />
              </Button>
            </>
          }
        />
      ))}
      {servers.length === 0 && <EmptyState>No other servers yet.</EmptyState>}
      <span>
        <TextInput
          aria-label="Server name"
          placeholder="Name, e.g. Laptop"
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={onEnter}
        />
        <TextInput
          aria-label="Server address"
          placeholder="Address, e.g. laptop.tail1234.ts.net:4317"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          onKeyDown={onEnter}
        />
        <Button size="xs" variant="primary" disabled={!address.trim()} onClick={add}>
          <Icons.Plus size={12} />
          Add
        </Button>
      </span>
      {problem && <EmptyState>{problem}</EmptyState>}
    </>
  );
}
