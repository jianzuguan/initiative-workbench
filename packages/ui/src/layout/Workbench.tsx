import { Fragment, type ReactNode } from 'react';
import { KeepMounted, ResizableGroup, ResizablePanel, ResizeHandle } from '../design-system/index.ts';

type Props = {
  tree: ReactNode;
  inbox: ReactNode;
  conversation: ReactNode;
  composer: ReactNode;
  /** Shown instead of the conversation and composer, which unmount: a terminal, or a chat in its terminal view. */
  main?: ReactNode;
  /**
   * Shown instead of the conversation and composer while they stay mounted, hidden, so an unsent prompt or a voice
   * recording survives: a picked node's start buttons.
   */
  cover?: ReactNode;
  /** Panels plugins add, in a column on the right. No column when there are none. */
  side?: { id: string; panel: ReactNode }[];
};

/**
 * Herdr-style layout (docs/PLAN.md §8a): a left column with the tree over the inbox,
 * and the selected session (history over the input box) filling the rest. Sizes are saved per browser.
 */
export function Workbench({ tree, inbox, conversation, composer, main, cover, side = [] }: Props) {
  const sideIds = side.map(({ id }) => id);
  return (
    <ResizableGroup
      id="iw-layout"
      orientation="horizontal"
      panelIds={side.length ? ['left', 'main', 'side'] : undefined}
    >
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
        {main ?? cover}
        {main === undefined && (
          <KeepMounted hidden={cover !== undefined}>
            <ResizableGroup id="iw-main" orientation="vertical">
              <ResizablePanel id="conversation" minSize="20">
                {conversation}
              </ResizablePanel>
              <ResizeHandle />
              <ResizablePanel id="composer" defaultSize="20" minSize="10">
                {composer}
              </ResizablePanel>
            </ResizableGroup>
          </KeepMounted>
        )}
      </ResizablePanel>
      {side.length > 0 && (
        <>
          <ResizeHandle />
          <ResizablePanel id="side" defaultSize="24" minSize="12">
            <ResizableGroup id="iw-side" orientation="vertical" panelIds={sideIds}>
              {side.map(({ id, panel }, index) => (
                <Fragment key={id}>
                  {index > 0 && <ResizeHandle />}
                  <ResizablePanel id={id} minSize="10">
                    {panel}
                  </ResizablePanel>
                </Fragment>
              ))}
            </ResizableGroup>
          </ResizablePanel>
        </>
      )}
    </ResizableGroup>
  );
}
