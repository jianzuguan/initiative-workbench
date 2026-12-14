import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { applyTokens } from '../tokens.ts';
import '../global.css';
import { Catalogue } from './Catalogue.tsx';

applyTokens();
const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');
createRoot(root).render(
  <StrictMode>
    <Catalogue />
  </StrictMode>,
);
