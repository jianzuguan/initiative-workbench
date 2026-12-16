import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/http.ts';
import { Button, Dialog, EmptyState, Icons } from '../design-system/index.ts';
import { closeSummary } from './close.ts';

/**
 * Confirms closing a work item's worktree: what gets archived and deleted, and any work that would
 * be lost. Deleting lost work is a separate, red button.
 */
export function CloseWorkspaceDialog({
  worktreeId,
  label,
  onClose,
}: {
  worktreeId: string;
  label: string;
  onClose(): void;
}) {
  const queryClient = useQueryClient();
  const preview = useQuery({
    queryKey: ['close-preview', worktreeId],
    queryFn: () => api.closePreview(worktreeId),
    gcTime: 0,
  });
  const close = useMutation({
    mutationFn: (force: boolean) => api.closeWorktree(worktreeId, { force }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tree'] });
      queryClient.invalidateQueries({ queryKey: ['sessions'] });
      onClose();
    },
  });
  const summary = preview.data && closeSummary(preview.data);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`Close workspace: ${label}`}
      description="Archives the sessions working in it and removes its worktree."
    >
      {preview.isPending && <EmptyState>Checking the worktree…</EmptyState>}
      {preview.error && <EmptyState>Couldn't check it: {preview.error.message}</EmptyState>}
      {summary?.lines.map((line) => (
        <EmptyState key={line}>{line}</EmptyState>
      ))}
      {summary && (
        <span>
          {summary.force ? (
            <Button size="xs" variant="danger" disabled={close.isPending} onClick={() => close.mutate(true)}>
              <Icons.Delete size={12} />
              Delete anyway
            </Button>
          ) : (
            <Button size="xs" variant="primary" disabled={close.isPending} onClick={() => close.mutate(false)}>
              <Icons.CloseWorkspace size={12} />
              Close workspace
            </Button>
          )}
          <Button size="xs" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </span>
      )}
      {close.error && <EmptyState>Couldn't close it: {close.error.message}</EmptyState>}
    </Dialog>
  );
}
