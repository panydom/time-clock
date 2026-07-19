/**
 * ResizeObserver 错误修复工具
 * 解决 Arco Design 组件库在某些情况下可能出现的 ResizeObserver loop 错误
 */

const setupResizeObserverFix = () => {
  // 全局捕获 ResizeObserver 错误
  window.addEventListener('error', (event) => {
    if (event.message && event.message.includes('ResizeObserver loop')) {
      console.warn('捕获到 ResizeObserver loop 错误，已阻止报错:', event.message);
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  });

  // 使用 unhandledrejection 捕获异步错误
  window.addEventListener('unhandledrejection', (event) => {
    if (event.reason && event.reason.message && event.reason.message.includes('ResizeObserver loop')) {
      console.warn('捕获到未处理的 ResizeObserver loop 错误，已阻止报错:', event.reason.message);
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  });

  // Monkey patch ResizeObserver 以添加错误处理
  if (window.ResizeObserver) {
    const originalResizeObserver = window.ResizeObserver;
    
    window.ResizeObserver = function(callback) {
      const wrappedCallback = (entries, observer) => {
        try {
          callback(entries, observer);
        } catch (error) {
          console.warn('ResizeObserver 回调执行错误，已阻止:', error);
        }
      };
      
      return new originalResizeObserver(wrappedCallback);
    };
  }
};

// 自动初始化
if (typeof window !== 'undefined') {
  setupResizeObserverFix();
}