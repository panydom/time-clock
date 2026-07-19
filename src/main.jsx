import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import '@arco-design/web-react/dist/css/arco.css';

// 导入ResizeObserver错误修复
import './utils/resizeObserverFix';

import App from './App';

const root = createRoot(document.getElementById('root'));
root.render(
    <StrictMode>
        <App />
    </StrictMode>
);
