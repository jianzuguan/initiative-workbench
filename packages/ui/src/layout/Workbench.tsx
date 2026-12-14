import type { ReactNode } from 'react';
import { ResizableGroup, ResizablePanel, ResizeHandle } from '../design-system/index.ts';

type Props = { tree: ReactNode; inbox: ReactNode; conversation: ReactNode; composer: ReactNode };

/** The four resizable panels. Sizes are saved per browser. */
export function Workbench({ tree, inbox, conversation, composer }: Props) {
  return (
    <ResizableGroup id="iw-columns" orientation="horizontal">
      <ResizablePanel id="tree" defaultSize="20" minSize="10">
        {tree}
      </ResizablePanel>
      <ResizeHandle />
      <ResizablePanel id="inbox" defaultSize="20" minSize="10">
        {inbox}
      </ResizablePanel>
      <ResizeHandle />
      <ResizablePanel id="main" minSize="30">
        <ResizableGroup id="iw-main" orientation="vertical">
          <ResizablePanel id="conversation" minSize="20">
            {conversation}
          </ResizablePanel>
          <ResizeHandle />
          <ResizablePanel id="composer" defaultSize="20" minSize="10">
            {composer}
          </ResizablePanel>
        </ResizableGroup>
      </ResizablePanel>
    </ResizableGroup>
  );
}
