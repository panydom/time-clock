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
}

declare global {
    interface Window {
        electron: ElectronAPI;
    }
}

export { };
