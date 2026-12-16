import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { SignInNeeded } from './api/token.ts';
import { ThemeRoot } from './design-system/index.ts';

// Any 401 (the token changed or was removed) re-checks health, which brings up the sign-in page.
const recheck = (error: Error, key?: readonly unknown[]) => {
  if (error instanceof SignInNeeded && key?.[0] !== 'health') queryClient.invalidateQueries({ queryKey: ['health'] });
};
const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError: (error, query) => recheck(error, query.queryKey) }),
  mutationCache: new MutationCache({ onError: (error) => recheck(error) }),
});
const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeRoot>
        <App />
      </ThemeRoot>
    </QueryClientProvider>
  </StrictMode>,
);
