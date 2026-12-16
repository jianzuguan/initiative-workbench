import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeRoot } from '../ThemeRoot.tsx';
import { Catalogue } from './Catalogue.tsx';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');
createRoot(root).render(
  <StrictMode>
    <ThemeRoot>
      <Catalogue />
    </ThemeRoot>
  </StrictMode>,
);
