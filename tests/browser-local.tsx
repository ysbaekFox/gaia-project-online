// Vite-only fixture for isolated board interaction tests; not included in production.
import {createRoot} from 'react-dom/client';
import {App} from '../src/App.tsx';
import '../src/style.css';
createRoot(document.getElementById('root')!).render(<App/>);
