interface Todo {
    id: string;
    title: string;
    reminderTime: string | Date;
    repeat?: 'daily' | 'weekly' | 'monthly' | 'yearly' | null;
    completed?: boolean;
    reminded?: boolean;
    createdAt?: Date;
}

interface ElectronAPI {
    addTodo: (todo: Omit<Todo, 'id' | 'completed' | 'reminded' | 'createdAt'>) => Promise<Todo>;
    getTodos: () => Promise<Todo[]>;
    deleteTodo: (id: string) => Promise<boolean>;
    updateTodo: (id: string, updates: Partial<Todo>) => Promise<Todo | null>;
    onReminder: (callback: (event: any, reminder: { id: string; title: string }) => void) => void;
    toggleDevTools: () => Promise<{ success: boolean; error?: string }>;
    
    // 窗口控制
    minimize: () => void;
    maximize: () => void;
    close: () => void;
    closeApp: () => Promise<void>;
    minimizeToTray: () => Promise<void>;
    isMaximized: () => Promise<boolean>;
    onMaximizeChange: (callback: (isMaximized: boolean) => void) => (() => void);
    
// 其他功能
isDev: () => Promise<boolean>;
getAppVersion: () => Promise<string>;
hasAvailableUpdate: () => Promise<boolean>;
    
    // 更新系统
    checkForUpdates: (silent: boolean) => Promise<any>;
    downloadUpdate: () => Promise<boolean>;
    installUpdate: () => Promise<boolean>;
    getUpdateStatus: () => Promise<any>;
    getUpdatePreferences: () => Promise<any>;
    updatePreferences: (prefs: any) => Promise<any>;
    on: (eventName: string, callback: (...args: any[]) => void) => (() => void);
}

declare global {
    interface Window {
        electron: ElectronAPI;
    }
}

export { };
