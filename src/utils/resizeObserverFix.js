/**
 * ResizeObserver loop 错误修复
 *
 * 问题：Arco Design 的 Select / DatePicker 等弹出组件内部使用 ResizeObserver
 * 监听触发元素尺寸，弹出时尺寸变化触发回调，回调又引起布局变化，
 * 形成同一帧内的循环 → 浏览器抛出 "ResizeObserver loop completed with undelivered notifications"。
 *
 * 修复策略：
 * 1. 用 requestAnimationFrame 对回调做防抖，打断同帧循环
 * 2. 正确继承原始 ResizeObserver，保留 prototype 链和 instanceof 检查
 * 3. 全局 error 事件兜底拦截
 */

const setupResizeObserverFix = () => {
  if (!window.ResizeObserver) return;

  const OriginalResizeObserver = window.ResizeObserver;

  // 正确继承，保留原型链
  class PatchedResizeObserver extends OriginalResizeObserver {
    constructor(callback) {
      let scheduled = false;
      let pendingEntries = [];
      let pendingObserver = null;

      const flush = () => {
        scheduled = false;
        const entries = pendingEntries;
        const observer = pendingObserver;
        pendingEntries = [];
        pendingObserver = null;
        try {
          callback(entries, observer);
        } catch (err) {
          // ResizeObserver loop 错误本身无害，静默丢弃
          if (err && err.message && err.message.includes('ResizeObserver loop')) {
            return;
          }
          throw err;
        }
      };

      const wrappedCallback = (entries, observer) => {
        pendingEntries = entries;
        pendingObserver = observer;
        if (scheduled) return;
        scheduled = true;
        requestAnimationFrame(flush);
      };

      super(wrappedCallback);
    }
  }

  window.ResizeObserver = PatchedResizeObserver;

  // 全局兜底：即使防抖漏网，也阻止 error 事件传播
  window.addEventListener(
    'error',
    (event) => {
      if (event.message && event.message.includes('ResizeObserver loop')) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true // 捕获阶段，优先于其他 handler
  );
};

if (typeof window !== 'undefined') {
  setupResizeObserverFix();
}
