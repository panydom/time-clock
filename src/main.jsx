import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import '@arco-design/web-react/dist/css/arco.css';
import App from './App';

const root = createRoot(document.getElementById('root'));
root.render(
    <StrictMode>
        <App />
    </StrictMode>
);
