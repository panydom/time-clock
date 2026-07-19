import React from 'react';

/**
 * ResizeObserver错误边界组件
 * 专门用于捕获和防止ResizeObserver loop错误导致的页面崩溃
 */
class ResizeObserverErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorCount: 0 };
  }

  static getDerivedStateFromError(error) {
    // 如果是ResizeObserver相关错误，捕获但不显示完整错误页面
    if (error && error.message && error.message.includes('ResizeObserver loop')) {
      console.warn('ResizeObserver错误已捕获:', error.message);
      return { hasError: true, isResizeObserverError: true };
    }
    
    // 其他错误按正常流程处理
    return { hasError: true, isResizeObserverError: false };
  }

  componentDidCatch(error, errorInfo) {
    if (error && error.message && error.message.includes('ResizeObserver loop')) {
      console.warn('ResizeObserver错误详情:', {
        message: error.message,
        stack: error.stack,
        componentStack: errorInfo.componentStack
      });
      
      // 延迟5秒后重置错误状态，允许组件重新渲染
      setTimeout(() => {
        if (this.state.hasError && this.state.isResizeObserverError) {
          this.setState({ hasError: false, errorCount: this.state.errorCount + 1 });
        }
      }, 5000);
    } else {
      // 其他类型的错误可以上报或记录
      console.error('组件错误:', error);
      console.error('错误位置:', errorInfo.componentStack);
    }
  }

  render() {
    // 如果是ResizeObserver错误，简单隐藏问题组件或者显示降级UI
    if (this.state.hasError) {
      if (this.state.isResizeObserverError) {
        // 对于ResizeObserver错误，显示一个简单的降级UI
        return this.props.fallback || (
          <div style={{ 
            padding: '16px', 
            background: '#fffbe6', 
            border: '1px solid #ffe58f',
            borderRadius: '4px',
            color: '#d48806'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>⚠️</span>
              <span>组件渲染遇到问题，正在自动恢复...</span>
            </div>
            {this.state.errorCount > 2 && (
              <div style={{ marginTop: '8px', fontSize: '12px', color: '#8c6803' }}>
                多次遇到同类问题，建议刷新页面
              </div>
            )}
          </div>
        );
      }
      
      // 其他错误的正常处理
      return this.props.fallback || (
        <div style={{ 
          padding: '20px', 
          background: '#fff2f0', 
          border: '1px solid #ffccc7',
          borderRadius: '4px',
          color: '#cf1322'
        }}>
          <h3>组件加载出错</h3>
          <p>请刷新页面重试</p>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ResizeObserverErrorBoundary;