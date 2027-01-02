import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {ModuleErrorBoundary} from './utils/lazyWithRetry';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ModuleErrorBoundary fallbackLabel="ELEVA TEXTILE could not finish loading">
    <App />
  </ModuleErrorBoundary>
);
