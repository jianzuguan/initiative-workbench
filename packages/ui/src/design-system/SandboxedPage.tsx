import type { Ref } from 'react';

type Props = {
  title: string;
  page: string;
  /** The page has loaded, and hears messages from now on. */
  onLoad?(): void;
  ref?: Ref<HTMLIFrameElement>;
};

/**
 * A page someone else wrote (a plugin's), filling its panel. `allow-same-origin` is left out on
 * purpose: without it the page can't read the app's page, storage or server token, and the server
 * refuses its requests. It can only talk to the app by messages.
 */
export function SandboxedPage({ title, page, onLoad, ref }: Props) {
  return (
    <iframe
      ref={ref}
      title={title}
      srcDoc={page}
      onLoad={onLoad}
      sandbox="allow-scripts allow-forms"
      className="min-h-0 w-full flex-1 border-0"
    />
  );
}
