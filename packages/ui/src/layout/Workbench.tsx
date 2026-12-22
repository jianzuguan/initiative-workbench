import type { ReactNode } from 'react';
import { ResizableGroup, ResizablePanel, ResizeHandle } from '../design-system/index.ts';

type Props = {
  tree: ReactNode;
  inbox: ReactNode;
  conversation: ReactNode;
  composer: ReactNode;
  /** For a terminal, or a chat in its terminal view: shown instead of the conversation and composer. */
  terminal?: ReactNode;
};

/**
 * Herdr-style layout (docs/PLAN.md §8a): a left column with the tree over the inbox,
 * and the selected session (history over the input box) filling the rest. Sizes are saved per browser.
 */
export function Workbench({ tree, inbox, conversation, composer, terminal }: Props) {
  return (
    <ResizableGroup id="iw-layout" orientation="horizontal">
      <ResizablePanel id="left" defaultSize="26" minSize="15">
        <ResizableGroup id="iw-left" orientation="vertical">
          <ResizablePanel id="tree" defaultSize="60" minSize="20">
            {tree}
          </ResizablePanel>
          <ResizeHandle />
          <ResizablePanel id="inbox" minSize="15">
            {inbox}
          </ResizablePanel>
        </ResizableGroup>
      </ResizablePanel>
      <ResizeHandle />
      <ResizablePanel id="main" minSize="40">
        {terminal ?? (
          <ResizableGroup id="iw-main" orientation="vertical">
            <ResizablePanel id="conversation" minSize="20">
              {conversation}
            </ResizablePanel>
            <ResizeHandle />
            <ResizablePanel id="composer" defaultSize="20" minSize="10">
              {composer}
            </ResizablePanel>
          </ResizableGroup>
        )}
      </ResizablePanel>
    </ResizableGroup>
  );
}
