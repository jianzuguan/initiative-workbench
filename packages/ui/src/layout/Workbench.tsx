import type { ReactNode } from 'react';
import { Group, Panel, Separator, useDefaultLayout } from 'react-resizable-panels';

type Props = { tree: ReactNode; inbox: ReactNode; conversation: ReactNode; composer: ReactNode };

/** The four resizable panels. Sizes are saved in localStorage per group. */
export function Workbench({ tree, inbox, conversation, composer }: Props) {
  const columns = useDefaultLayout({ id: 'iw-columns', storage: localStorage });
  const main = useDefaultLayout({ id: 'iw-main', storage: localStorage });
  return (
    <Group id="iw-columns" orientation="horizontal" className="workbench" {...columns}>
      <Panel id="tree" defaultSize="20" minSize="10">
        {tree}
      </Panel>
      <Separator className="separator" />
      <Panel id="inbox" defaultSize="20" minSize="10">
        {inbox}
      </Panel>
      <Separator className="separator" />
      <Panel id="main" minSize="30">
        <Group id="iw-main" orientation="vertical" {...main}>
          <Panel id="conversation" minSize="20">
            {conversation}
          </Panel>
          <Separator className="separator" />
          <Panel id="composer" defaultSize="20" minSize="10">
            {composer}
          </Panel>
        </Group>
      </Panel>
    </Group>
  );
}
